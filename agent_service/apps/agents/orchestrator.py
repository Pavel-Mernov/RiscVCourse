from datetime import timedelta
from decimal import Decimal
from time import monotonic
from uuid import uuid4

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Case, Q, Value, When
from django.utils import timezone

from apps.analytics.models import RecoveryStrategy
from apps.analytics.recovery import enroll
from apps.analytics.strategy import active_mode
from apps.commerce.catalog import buyer_budget, course_can_be_sold, terms
from apps.commerce.models import Offer, Order, Tariff
from apps.commerce.periods import calendar_label, offer_deadline
from apps.commerce.pricing import quote_tariff
from apps.commerce.services import CATALOG_SELECTION
from apps.events.dispatcher import emit
from apps.events.models import BusinessEvent
from apps.licenses.models import License
from apps.memory.context_builder import purchase_context, sales_context
from apps.memory.services import remember_outcome
from apps.payments.models import Payment
from apps.payments.services import dispatch, refresh, review
from integrations.deepseek import BudgetExceeded, PlannerUnavailable, choose
from integrations.yookassa import ProviderUnavailable, VerificationError, YooKassa

from .insights import insight_for
from .models import RUNNABLE, AgentAction, AgentGoal, AgentTask, BusinessPolicy, TaskStatus
from .policies import allowed
from .tool_registry import SEGMENTS, offer_tools, path_course_ids


@transaction.atomic
def intake(user, key, data, *, source="chiplab", kind="learning_signal", mode="sales"):
    event, _ = BusinessEvent.objects.get_or_create(
        user=user, kind=kind, key=key, defaults={"data": data, "source": source},
    )
    if event.data != data or event.source != source:
        raise ValueError("event key already used for different data")
    goal, _ = AgentGoal.objects.get_or_create(event=event, defaults={"mode": mode})
    AgentTask.objects.get_or_create(goal=goal)
    return goal


def runnable_tasks(now):
    return AgentTask.objects.filter(status__in=RUNNABLE, paused=False, due_at__lte=now).filter(
        Q(leased_until__isnull=True) | Q(leased_until__lte=now)
    ).order_by(Case(When(phase__in=["checkout", "recovery"], then=Value(0)), default=Value(1)),
               "-priority", "due_at", "pk")


@transaction.atomic
def claim(task_id=None):
    now = timezone.now()
    ready = runnable_tasks(now)
    if task_id:
        ready = ready.filter(pk=task_id)
    task = ready.select_for_update(skip_locked=True).first()
    if task:
        task.lease = uuid4()
        task.leased_until = now + timedelta(minutes=12)
        fields = ["lease", "leased_until"]
        if task.phase == "plan" and task.context.pop("awaiting_delta", None):
            fields.append("context")
        task.save(update_fields=fields)
    return task


def log(task, action, *, outcome="recorded", duration_ms=None, **details):
    mode = {"observe": "education", "plan": "commerce", "act": "commerce", "recovery": "retention",
            "checkout": "finance"}.get(task.phase, "supervisor")
    AgentAction.objects.create(goal=task.goal, task=task, agent=mode, phase=task.phase, action=action,
                               outcome=outcome, duration_ms=duration_ms, details=details)


def observe(task):
    return sales_context(task.goal.event, task.goal.mode)


def suppression_reason(goal, context, policy):
    if goal.mode == "sales" and not context.get("course_interest") and context["learning"]["attempts"] == 0:
        return "no_learning_activity"
    active = License.objects.unexpired().filter(
        order__offer__goal__event__user_id=goal.event.user_id,
        order__offer__segment=SEGMENTS[goal.mode],
    )
    if goal.mode == "sales":
        if context.get("prerequisite_course_id") and not context.get("course_id"):
            active = active.none()
        else:
            active = active.filter(order__offer__contest_id=context.get("course_id", ""))
    if not context.get("course_id"):
        active = active.filter(expires_at__isnull=False)
    if goal.mode == "team_sales":
        active = active.filter(order__offer__contest_id=goal.event.data["contest_id"],
                               order__offer__seat_capacity__gte=context["requested_seats"])
    if active.exists():
        return "active_entitlement"
    existing_offers = Offer.objects.filter(
        goal__event__user_id=goal.event.user_id, goal__mode=goal.mode,
    ).exclude(goal_id=goal.pk).exclude(goal__event__kind=CATALOG_SELECTION, order__isnull=True).filter(
        Q(order__isnull=True, goal__status__in=["open", "awaiting_consent"], expires_at__gt=timezone.now())
        | Q(order__status__in=["consented", "confirming", "pending"]),
    )
    if goal.mode == "sales":
        if context.get("prerequisite_course_id") and not context.get("course_id"):
            existing_offers = existing_offers.none()
        else:
            existing_offers = existing_offers.filter(contest_id=context.get("course_id", ""))
    if goal.mode == "team_sales":
        existing_offers = existing_offers.filter(contest_id=goal.event.data["contest_id"],
                                                seat_capacity__gte=context["requested_seats"])
    if existing_offers.exists():
        return "existing_offer_or_checkout"
    if policy.max_offers_per_buyer_24h and Offer.objects.filter(
        goal__event__user_id=goal.event.user_id,
        created_at__gte=timezone.now() - timedelta(hours=24),
    ).exclude(goal__event__kind=CATALOG_SELECTION).count() >= policy.max_offers_per_buyer_24h:
        return "daily_offer_limit"
    if policy.refusal_cooldown_hours and AgentAction.objects.filter(
        goal__event__user_id=goal.event.user_id, goal__mode=goal.mode, action="buyer_declined",
        created_at__gte=timezone.now() - timedelta(hours=policy.refusal_cooldown_hours),
    ).exists():
        return "refusal_cooldown"
    return None


def plan(task):
    goal = task.goal
    policy = BusinessPolicy.objects.get(pk="default")
    observation = task.context["observation"]
    blocked = suppression_reason(goal, observation, policy)
    if blocked:
        return {"tool": "no_offer", "tariff": None, "model_called": False, "reason": blocked}
    insight = insight_for(goal)
    prerequisite = observation.get("prerequisite_course_id")
    candidates = path_course_ids(goal.event.user_id, prerequisite, observation["learning"]) if prerequisite else None
    if candidates is not None and "ranked_courses" in insight:
        candidates = tuple(code for code in insight["ranked_courses"] if code in candidates)
    tools = offer_tools(
        policy, mode=goal.mode, requested_seats=observation.get("requested_seats", 1),
        recommended_tariff=insight.get("recommended_tariff"), course_id=observation.get("course_id", ""),
        course_candidates=candidates, buyer_max=buyer_budget(observation), ranked_courses=insight.get("ranked_courses", ()),
        recovery_tariff=goal.constraints.get("recovery_tariff"),
        previous_discount=Decimal(goal.constraints["previous_discount"]) if "previous_discount" in goal.constraints
        else None,
    )
    options = {"no_offer": "Do not offer a paid product when unnecessary."}
    if not task.context.get("offer_deferred"):
        options["defer_offer"] = "Reconsider once after a short delay."
    options.update({name: tool.description for name, tool in tools.items()})
    eligible = sorted({(tool.tariff.amount, tool.tariff.code) for tool in tools.values()})
    learning = observation.get("learning")
    completed = learning and learning["completed"] == learning["assigned"]
    baseline = eligible[0][1] if eligible and (prerequisite or not completed) else None
    context = {**observation, **purchase_context(goal), "product_segment": SEGMENTS[goal.mode]}
    if insight:
        context["analytical_hint"] = insight
    selected = choose(context, options, task=task) if tools else "no_offer"
    tool = tools.get(selected)
    if prerequisite and not tools:
        return {"tool": "no_offer", "tariff": None, "model_called": False, "reason": "no_eligible_course"}
    return {
        "tool": selected, "tariff": tool.tariff.code if tool else None,
        "strategy": tool.action if tool else ("wait" if selected == "defer_offer" else "no_offer"),
        "discount_percent": str(tool.quote.discount_percent) if tool else "0",
        "selected_quote": {
            "base_amount": str(tool.quote.base_amount), "amount": str(tool.quote.amount),
            "days": tool.tariff.days, "seat_capacity": tool.tariff.seat_capacity, "revision": tool.tariff.revision,
        } if tool else None,
        "eligible_tariffs": [code for _, code in eligible], "baseline_tariff": baseline,
        "model_called": bool(tools), "model": settings.DEEPSEEK_MODEL if tools else None,
        "delta_hint_used": bool(insight),
        **({"ranked_course_ids": list(dict.fromkeys(tool.tariff.course_id for tool in tools.values()))}
           if prerequisite else {}),
    }


def act(task):
    plan = task.context["plan"]
    if not plan["tariff"]:
        return None
    goal = task.goal
    policy = BusinessPolicy.objects.get(pk="default")
    tariff = Tariff.objects.filter(code=plan["tariff"], segment=SEGMENTS[goal.mode]).first()
    observation = task.context["observation"]
    if tariff is None or tariff.seat_capacity < observation.get("requested_seats", 1) or (
        goal.mode == "sales" and not observation.get("prerequisite_course_id")
        and tariff.course_id != observation.get("course_id", "")
    ):
        raise ValueError("Catalog changed")
    # Serialize offers across different goals for the same buyer.
    get_user_model().objects.select_for_update().get(pk=goal.event.user_id)
    if prerequisite := observation.get("prerequisite_course_id"):
        candidates = path_course_ids(goal.event.user_id, prerequisite, observation["learning"])
        if tariff.course_id not in candidates:
            return None
        observation = {**observation, "course_id": tariff.course_id}
    if suppression_reason(goal, observation, policy):
        return None
    discount = Decimal(plan.get("discount_percent", "0"))
    if previous_discount := goal.constraints.get("previous_discount"):
        if (not policy.allow_recovery_discount or tariff.code != goal.constraints["recovery_tariff"]
                or discount <= Decimal(previous_discount)):
            raise ValueError("Recovery pricing changed")
    if tariff.course_id and not course_can_be_sold(tariff.course_id):
        raise ValueError("Course is unavailable")
    quote = quote_tariff(policy, tariff, discount)
    maximum = buyer_budget(observation)
    if maximum is not None and quote.amount > maximum:
        raise ValueError("Price exceeds the buyer budget")
    selected_quote = plan.get("selected_quote")
    if selected_quote and (
        tariff.revision != selected_quote.get("revision", tariff.revision)
        or (quote.base_amount, quote.amount, tariff.days, tariff.seat_capacity) != (
            Decimal(selected_quote["base_amount"]), Decimal(selected_quote["amount"]),
            selected_quote["days"], selected_quote["seat_capacity"],
        )
    ):
        raise ValueError("Catalog quote changed since planning")
    duration = terms(tariff)["duration_hours"]
    if tariff.course_id and not duration:
        rationale = f"Курс «{tariff.name}»: доступ {calendar_label(tariff) or 'без ограничения по сроку'}."
    elif tariff.product_type == Tariff.ProductType.CONSUMABLE:
        rationale = f"Тариф «{tariff.name}»: пакет дополнительных возможностей."
    elif duration and duration % 24:
        rationale = f"Тариф «{tariff.name}»: {duration} ч. доступа."
    else:
        rationale = f"Тариф «{tariff.name}»: {duration // 24 if duration else tariff.days} дн. доступа."
    if observation.get("prerequisite_course_id"):
        rationale += " Подготовительный курс пройден. Цена в пределах указанного бюджета."
    elif learning := observation.get("learning"):
        rationale += f" Выполнено задач: {learning['completed']} из {learning['assigned']}."
    if goal.mode == "team_sales":
        rationale += f" Пакет на {tariff.seat_capacity} мест."
    offer, created = Offer.objects.get_or_create(goal=goal, defaults={
        "tariff": tariff, "amount": quote.amount, "base_amount": quote.base_amount,
        "discount_percent": quote.discount_percent, "seat_capacity": tariff.seat_capacity,
        "segment": tariff.segment,
        "contest_id": goal.event.data["contest_id"] if goal.mode == "team_sales" else tariff.course_id,
        "currency": tariff.currency, "days": tariff.days,
        "rationale": rationale, "catalog_snapshot": terms(tariff), "pricing_snapshot": quote.audit_terms(),
        "expires_at": offer_deadline(tariff, timezone.now() + timedelta(minutes=policy.offer_minutes)),
    })
    if created:
        emit(goal.event.user, "offer.created", str(offer.pk), {"tariff": tariff.code, "source": "agent"})
    return offer


def settle(task):
    order = Order.objects.get(offer__goal=task.goal)
    existing = Payment.objects.filter(order=order, dispatched_at__isnull=False).exists()
    if not existing and order.status == "consented":
        if not settings.PAYMENTS_ENABLED:
            raise VerificationError("Test payments disabled")
        provider = YooKassa()
        provider.verify_test_shop()
        result = dispatch(order.pk, provider)
        return result or "uncertain"
    if order.status in {"paid", "canceled", "review"}:
        return "succeeded" if order.status == "paid" else order.status
    return refresh(order.pk, recover=True)


def reminder_on_cooldown(user, policy):
    return BusinessEvent.objects.filter(
        user=user, kind="checkout_reminder",
        created_at__gte=timezone.now() - timedelta(hours=policy.reminder_cooldown_hours),
    ).exists()


def recovery_plan(task):
    order = Order.objects.get(offer__goal=task.goal)
    if order.status != "pending" or not Payment.objects.filter(order=order).exclude(checkout_url="").exists():
        return None
    policy = BusinessPolicy.objects.get(pk="default")
    if (not allowed(policy, "remind") or not policy.reminder_limit
            or timezone.now() - order.consent_at < timedelta(minutes=policy.recovery_minutes)):
        return None
    if BusinessEvent.objects.filter(user=task.goal.event.user, kind="checkout_reminder", key=str(order.pk)).exists():
        return None
    if reminder_on_cooldown(task.goal.event.user, policy):
        return None
    if task.context.get("recovery_decision"):
        return None
    arm = enroll(order, task.goal.event.user)
    if arm == "holdout":
        return "experiment_holdout"
    if arm is None and active_mode() == RecoveryStrategy.Mode.HOLDOUT:
        return "approved_experiment_holdout"
    options = {
        "remind": "Offer an in-app reminder for the existing checkout.",
        "wait": "Keep monitoring without a reminder.",
    }
    if policy.allow_recovery_discount and not task.goal.constraints.get("recovery_tariff") and offer_tools(
        policy, mode=task.goal.mode, requested_seats=order.offer.seat_capacity,
        recovery_tariff=order.offer.tariff.code, previous_discount=order.offer.discount_percent,
        course_id=order.offer.catalog_snapshot.get("course_id", ""), buyer_max=buyer_budget(task.goal.event.data),
    ):
        options["discount_after_cancel"] = (
            "Wait for confirmed cancellation before creating a new offer eligible for a larger discount."
        )
    return choose({
        "status": "pending",
        "minutes_since_consent": int((timezone.now() - order.consent_at).total_seconds() / 60),
    }, options, task=task)


def schedule_recovery_offer(task):
    if task.context.get("recovery_decision") != "discount_after_cancel":
        return
    policy = BusinessPolicy.objects.get(pk="default")
    if not policy.allow_recovery_discount:
        return
    order = Order.objects.select_for_update().select_related("offer__tariff").get(offer__goal=task.goal)
    if order.status != "canceled" or not Payment.objects.filter(order=order, status="canceled").exists():
        return
    event, _ = BusinessEvent.objects.get_or_create(
        user=task.goal.event.user, kind="checkout.retry_discount", key=str(order.pk),
        defaults={"data": task.goal.event.data},
    )
    goal, _ = AgentGoal.objects.get_or_create(event=event, defaults={
        "mode": task.goal.mode,
        "constraints": {
            "recovery_tariff": order.offer.tariff.code, "previous_discount": str(order.offer.discount_percent),
        },
    })
    AgentTask.objects.get_or_create(goal=goal)
    log(task, "discount_recovery_scheduled", goal_id=goal.pk)


def run_one(task):
    if not AgentTask.objects.filter(pk=task.pk, lease=task.lease, leased_until__gt=timezone.now()).exists():
        return
    started = monotonic()
    try:
        if task.phase in {"observe", "plan", "validate", "act", "verify"} and (
            task.steps >= settings.AGENT_MAX_STEPS
            or (timezone.now() - task.created_at).total_seconds() >= settings.AGENT_MAX_PLANNING_SECONDS
        ):
            raise BudgetExceeded("Agent planning limit")
        result = None
        if task.phase == "observe":
            result = observe(task)
        elif task.phase == "plan":
            result = plan(task)
        elif task.phase == "checkout":
            result = settle(task)
        elif task.phase == "recovery":
            result = recovery_plan(task)
        commit_step(task, result, duration_ms=int((monotonic() - started) * 1000))
    except (PlannerUnavailable, ProviderUnavailable, VerificationError, BusinessPolicy.DoesNotExist, ValueError) as exc:
        handle_failure(task, exc, duration_ms=int((monotonic() - started) * 1000))


@transaction.atomic
def commit_step(snapshot, result, *, duration_ms=None):
    task = AgentTask.objects.select_for_update().filter(
        pk=snapshot.pk, lease=snapshot.lease, leased_until__gt=timezone.now(),
    ).first()
    if not task:
        return
    goal = task.goal
    log(task, "step_completed", outcome="success", duration_ms=duration_ms)
    now = timezone.now()
    task.failures = 0
    if task.phase in {"observe", "plan", "validate", "act", "verify"}:
        task.steps += 1
    task.due_at = now
    if task.phase == "observe":
        task.context["observation"] = result
        log(task, "learning_signal_observed")
        task.phase = "plan"
        if (
            len(settings.DELTA_SERVICE_TOKEN) >= 32 and settings.DELTA_WAIT_SECONDS
            and (not settings.DELTA_CONTINUATION_ONLY or result.get("preferred_topic"))
            and not insight_for(goal)
        ):
            task.context["awaiting_delta"] = True
            task.due_at = now + timedelta(seconds=settings.DELTA_WAIT_SECONDS)
    elif task.phase == "plan":
        task.context["plan"] = result
        if result["tool"] == "defer_offer":
            task.context["offer_deferred"] = True
            task.due_at = now + timedelta(minutes=15)
            log(task, "offer_deferred", **result)
        else:
            log(task, "tool_selected", **result)
            task.phase = "validate"
    elif task.phase == "validate":
        selection = task.context["plan"]
        if (selection["tool"] == "no_offer") != (selection["tariff"] is None):
            raise ValueError("Invalid planned tariff")
        log(task, "plan_validated")
        task.phase = "act"
    elif task.phase == "act":
        offer = act(task)
        log(task, "offer_created" if offer else "no_offer")
        task.phase = "verify"
    elif task.phase == "verify":
        offer = Offer.objects.filter(goal=goal).first()
        outcome = "offer_available" if offer and offer.amount > 0 and offer.expires_at > now else "no_offer"
        task.context["outcome"] = outcome
        log(task, "offer_verified", outcome=outcome)
        task.phase = "reflect"
    elif task.phase == "checkout":
        log(task, "payment_checked", status=result)
        if result in {"succeeded", "canceled", "review"}:
            if result == "canceled":
                schedule_recovery_offer(task)
            task.context["outcome"] = result
            task.phase = "reflect"
        else:
            order = Order.objects.get(offer__goal=goal)
            if now - order.consent_at >= timedelta(days=2):
                review(order.pk)
                task.context["outcome"] = "review"
                task.phase = "reflect"
            else:
                task.phase = "recovery"
    elif task.phase == "recovery":
        if result == "remind":
            order = Order.objects.select_for_update().get(offer__goal=goal)
            user = goal.event.user
            get_user_model().objects.select_for_update().get(pk=user.pk)
            policy = BusinessPolicy.objects.get(pk="default")
            if order.status == "pending" and policy.reminder_limit and not reminder_on_cooldown(user, policy):
                BusinessEvent.objects.get_or_create(
                    user=goal.event.user, kind="checkout_reminder", key=str(order.pk),
                    defaults={"data": {"order_id": str(order.pk)}},
                )
                log(task, "checkout_reminder_created")
        if result:
            task.context["recovery_decision"] = result
            log(task, "recovery_evaluated", decision=result)
        task.phase = "checkout"
        task.due_at = now + timedelta(seconds=30)
    elif task.phase == "reflect":
        log(task, "outcome_recorded", outcome=task.context["outcome"])
        task.phase = "memory"
    elif task.phase == "memory":
        outcome = task.context["outcome"]
        remember_outcome(goal, outcome, now=now)
        goal.status = "awaiting_consent" if outcome == "offer_available" else outcome
        goal.save(update_fields=["status"])
        task.status = {
            "offer_available": TaskStatus.WAITING_APPROVAL, "failed": TaskStatus.FAILED,
            "canceled": TaskStatus.CANCELLED, "review": TaskStatus.NEEDS_REVIEW,
        }.get(outcome, TaskStatus.COMPLETED)
        if task.status == TaskStatus.WAITING_APPROVAL:
            task.due_at = Offer.objects.get(goal=goal).expires_at
        log(task, "memory_saved")
    if task.phase != "memory" and task.status in RUNNABLE:
        task.status = {
            "plan": TaskStatus.PLANNING, "checkout": TaskStatus.WAITING_EXTERNAL_EVENT,
            "recovery": TaskStatus.WAITING_EXTERNAL_EVENT,
        }.get(task.phase, TaskStatus.EXECUTING)
    task.lease = task.leased_until = None
    task.save()


@transaction.atomic
def handle_failure(snapshot, error, *, duration_ms=None):
    task = AgentTask.objects.select_for_update().filter(
        pk=snapshot.pk, lease=snapshot.lease, leased_until__gt=timezone.now(),
    ).first()
    if not task:
        return
    task.failures += 1
    task.status = TaskStatus.RETRYING
    log(task, "replan", outcome="error", duration_ms=duration_ms, cause=type(error).__name__, attempt=task.failures)
    if task.phase == "checkout" and (isinstance(error, VerificationError) or task.failures >= settings.AGENT_MAX_RETRIES):
        review(Order.objects.get(offer__goal=task.goal).pk)
        task.context["outcome"] = "review"
        task.phase = "reflect"
        task.due_at = timezone.now()
    elif task.phase == "recovery":
        task.phase = "checkout"
        task.due_at = timezone.now() + timedelta(seconds=60)
    elif isinstance(error, BudgetExceeded) or task.failures >= settings.AGENT_MAX_RETRIES:
        task.context["outcome"] = "failed"
        task.phase = "reflect"
        task.due_at = timezone.now()
    else:
        if task.phase in {"act", "validate"}:
            task.phase = "plan"
        task.due_at = timezone.now() + timedelta(seconds=min(600, 15 * 2 ** task.failures))
    task.lease = task.leased_until = None
    task.save()
