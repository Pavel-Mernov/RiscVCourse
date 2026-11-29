from datetime import timedelta
from time import monotonic
from uuid import uuid4

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.analytics.recovery import enroll
from apps.commerce.models import Offer, Order, Tariff
from apps.events.models import BusinessEvent
from apps.memory.context_builder import sales_context
from apps.memory.models import AgentMemory
from apps.payments.models import Payment
from apps.payments.services import dispatch, refresh, review
from integrations.deepseek import BudgetExceeded, PlannerUnavailable, choose
from integrations.yookassa import ProviderUnavailable, VerificationError, YooKassa

from .models import RUNNABLE, AgentAction, AgentGoal, AgentTask, BusinessPolicy, TaskStatus
from .policies import allowed, eligible_tariff


@transaction.atomic
def intake(user, key, data, *, source="chiplab", kind="learning_signal"):
    event, _ = BusinessEvent.objects.get_or_create(
        user=user, kind=kind, key=key, defaults={"data": data, "source": source},
    )
    if event.data != data or event.source != source:
        raise ValueError("event key already used for different data")
    goal, _ = AgentGoal.objects.get_or_create(event=event)
    AgentTask.objects.get_or_create(goal=goal)
    return goal


@transaction.atomic
def claim(task_id=None):
    now = timezone.now()
    ready = AgentTask.objects.filter(status__in=RUNNABLE, due_at__lte=now).filter(
        Q(leased_until__isnull=True) | Q(leased_until__lte=now)
    )
    if task_id:
        ready = ready.filter(pk=task_id)
    task = ready.select_for_update(skip_locked=True).order_by("due_at", "pk").first()
    if task:
        task.lease = uuid4()
        task.leased_until = now + timedelta(minutes=12)
        task.save(update_fields=["lease", "leased_until"])
    return task


def log(task, action, *, outcome="recorded", duration_ms=None, **details):
    mode = {"observe": "education", "plan": "commerce", "act": "commerce", "recovery": "commerce",
            "checkout": "finance"}.get(task.phase, "supervisor")
    AgentAction.objects.create(goal=task.goal, task=task, agent=mode, phase=task.phase, action=action,
                               outcome=outcome, duration_ms=duration_ms, details=details)


def observe(task):
    return sales_context(task.goal.event)

def plan(task):
    options = {"no_offer": "Wait when the learner does not need paid help."}
    tariffs = {}
    policy = BusinessPolicy.objects.get(pk="default")
    for tariff in Tariff.objects.filter(active=True, currency="RUB", amount__gt=0,
                                        amount__lte=policy.max_amount).order_by("amount", "code")[:10]:
        if not eligible_tariff(policy, tariff):
            continue
        name = f"offer_{len(tariffs)}"
        tariffs[name] = tariff.code
        options[name] = f"Offer {tariff.name}, {tariff.days} days, {tariff.amount} RUB."
    observation = task.context["observation"]
    learning = observation["learning"]
    baseline = next(iter(tariffs.values()), None) if learning["completed"] < learning["assigned"] else None
    selected = choose(observation, options, task=task) if tariffs else "no_offer"
    return {
        "tool": selected, "tariff": tariffs.get(selected),
        "eligible_tariffs": list(tariffs.values()), "baseline_tariff": baseline, "model_called": bool(tariffs),
        "model": settings.DEEPSEEK_MODEL if tariffs else None,
    }


def act(task):
    selected = task.context["plan"]["tariff"]
    if not selected:
        return None
    policy = BusinessPolicy.objects.get(pk="default")
    tariff = Tariff.objects.filter(code=selected, active=True, currency="RUB",
                                   amount__gt=0, amount__lte=policy.max_amount).first()
    if tariff is None or not eligible_tariff(policy, tariff):
        raise ValueError("catalog changed")
    learning = task.context["observation"]["learning"]
    rationale = (
        f"Тариф «{tariff.name}»: {tariff.days} дн. доступа. "
        f"Выполнено задач: {learning['completed']} из {learning['assigned']}."
    )
    return Offer.objects.get_or_create(goal=task.goal, defaults={
        "tariff": tariff, "amount": tariff.amount, "currency": tariff.currency, "days": tariff.days,
        "rationale": rationale, "expires_at": timezone.now() + timedelta(minutes=policy.offer_minutes),
    })[0]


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
    if task.context.get("recovery_decision"):
        return None
    if enroll(order, task.goal.event.user) == "holdout":
        return "experiment_holdout"
    return choose({"status": "pending", "minutes_since_consent": int(
        (timezone.now() - order.consent_at).total_seconds() / 60
    )}, {
        "remind": "Offer an in-app reminder for the existing checkout.",
        "wait": "Keep monitoring without a reminder.",
    }, task=task)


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
    elif task.phase == "plan":
        task.context["plan"] = result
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
            if order.status == "pending":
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
        AgentMemory.objects.update_or_create(user=goal.event.user, key="sales_summary", defaults={
            "data": {"outcome": outcome, "goal_id": goal.pk},
            "source_goal": goal, "expires_at": now + timedelta(days=90),
        })
        AgentMemory.objects.update_or_create(user=goal.event.user, key=f"episode:{goal.pk}:{outcome}", defaults={
            "data": {"outcome": outcome}, "source_goal": goal, "expires_at": now + timedelta(days=90),
        })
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
