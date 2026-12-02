from datetime import timedelta
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from apps.agents.models import AgentAction, AgentGoal, AgentTask, BusinessPolicy, TaskStatus
from apps.agents.policies import agent_enabled, validate_checkout
from apps.events.models import BusinessEvent
from apps.licenses.models import License
from apps.memory.services import remember_outcome

from .models import Offer, Order, Tariff
from .pricing import quote_tariff

OPEN_ORDERS = ("consented", "confirming", "pending", "review")
CATALOG_SELECTION = "catalog_selection"


class StudentPurchaseUnavailable(ValueError):
    pass


def ensure_student_purchase_available(user):
    if Order.objects.filter(
        offer__goal__event__user=user, offer__segment=Tariff.Segment.STUDENT, status__in=OPEN_ORDERS,
    ).exists():
        raise StudentPurchaseUnavailable("Завершите текущий заказ в разделе «Заказы и платежи».")
    if License.objects.filter(
        order__offer__goal__event__user=user, order__offer__segment=Tariff.Segment.STUDENT,
        order__status="paid", expires_at__gt=timezone.now(),
    ).exists():
        raise StudentPurchaseUnavailable("У вас уже есть активный студенческий тариф.")


@transaction.atomic
def select_tariff(code, user):
    get_user_model().objects.select_for_update().get(pk=user.pk)
    tariff = Tariff.objects.get(code=code, active=True, segment=Tariff.Segment.STUDENT)
    ensure_student_purchase_available(user)
    policy = BusinessPolicy.objects.get(pk="default")
    now = timezone.now()
    quote = quote_tariff(policy, tariff)
    existing = Offer.objects.filter(
        goal__event__user=user, goal__event__kind=CATALOG_SELECTION,
        goal__status="awaiting_consent", goal__agenttask__paused=False, order__isnull=True,
        tariff=tariff, amount=quote.amount, base_amount=quote.base_amount, currency=tariff.currency,
        discount_percent=0, days=tariff.days, seat_capacity=tariff.seat_capacity, expires_at__gt=now,
    ).order_by("-created_at").first()
    if existing:
        return existing, False

    event = BusinessEvent.objects.create(
        user=user, kind=CATALOG_SELECTION, key=uuid4().hex, source="catalog", data={"tariff": tariff.code},
    )
    goal = AgentGoal.objects.create(event=event, mode="sales", status="awaiting_consent")
    task = AgentTask.objects.create(
        goal=goal, phase="verify", status=TaskStatus.WAITING_APPROVAL,
        due_at=now + timedelta(minutes=policy.offer_minutes),
    )
    offer = Offer.objects.create(
        goal=goal, tariff=tariff, amount=quote.amount, base_amount=quote.base_amount,
        currency=tariff.currency, days=tariff.days, seat_capacity=tariff.seat_capacity, segment=tariff.segment,
        rationale="Тариф выбран покупателем из каталога.", expires_at=task.due_at,
    )
    AgentAction.objects.create(goal=goal, task=task, phase="verify", action="buyer_selected_tariff")
    return offer, True


@transaction.atomic
def consent(offer_id, user, amount, currency):
    offer = Offer.objects.filter(pk=offer_id, goal__event__user=user).first()
    if not offer:
        raise Offer.DoesNotExist
    task = AgentTask.objects.select_for_update().get(goal_id=offer.goal_id)
    goal = AgentGoal.objects.select_for_update().get(pk=offer.goal_id)
    if (offer.amount, offer.currency) != (amount, currency):
        raise ValueError("offer terms do not match consent")
    existing = Order.objects.filter(offer=offer).first()
    if existing:
        return existing, False
    if offer.segment == Tariff.Segment.STUDENT:
        get_user_model().objects.select_for_update().get(pk=user.pk)
        ensure_student_purchase_available(user)
    policy = BusinessPolicy.objects.get(pk="default")
    tariff = Tariff.objects.get(pk=offer.tariff_id)
    if not agent_enabled() or task.paused or goal.status != "awaiting_consent" or offer.expires_at <= timezone.now():
        raise ValueError("Offer is unavailable")
    validate_checkout(policy, tariff, offer, amount, currency)
    order = Order.objects.create(offer=offer, amount=offer.amount, currency=offer.currency)
    goal.status = "checkout"
    goal.save(update_fields=["status"])
    task.phase, task.status = "checkout", TaskStatus.EXECUTING
    task.due_at = timezone.now()
    task.save(update_fields=["phase", "status", "due_at"])
    AgentAction.objects.create(goal=goal, phase="checkout", action="buyer_consented")
    from apps.events.dispatcher import emit
    emit(user, "offer.accepted", str(offer.pk), {"order_id": str(order.pk)})
    emit(user, "order.created", str(order.pk), {"offer_id": str(offer.pk)})
    return order, True


@transaction.atomic
def decline(offer_id, user):
    offer = Offer.objects.filter(pk=offer_id, goal__event__user=user).first()
    if not offer:
        raise Offer.DoesNotExist
    task = AgentTask.objects.select_for_update().get(goal_id=offer.goal_id)
    goal = AgentGoal.objects.select_for_update().get(pk=offer.goal_id)
    if goal.status == "declined":
        return
    if goal.status != "awaiting_consent" or offer.expires_at <= timezone.now():
        raise ValueError("Offer is unavailable")
    goal.status = "declined"
    goal.save(update_fields=["status"])
    task.status = TaskStatus.CANCELLED
    task.save(update_fields=["status"])
    AgentAction.objects.create(goal=goal, phase="checkout", action="buyer_declined")
    remember_outcome(goal, "declined")
