from datetime import timedelta
from uuid import uuid4

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from apps.agents.models import AgentAction, AgentGoal, AgentTask, BusinessPolicy, TaskStatus
from apps.agents.policies import agent_enabled, validate_checkout
from apps.events.dispatcher import emit
from apps.events.models import BusinessEvent
from apps.licenses.models import License
from apps.memory.services import remember_outcome

from .catalog import course_can_be_sold, terms
from .models import Offer, Order, Tariff
from .periods import offer_deadline
from .pricing import discount_budget_left, quote_tariff

OPEN_ORDERS = ("consented", "confirming", "pending", "review")
CATALOG_SELECTION = "catalog_selection"


class StudentPurchaseUnavailable(ValueError):
    pass


def ensure_student_purchase_available(user, product_type, course_id=""):
    if Order.objects.filter(
        offer__goal__event__user=user, offer__segment=Tariff.Segment.STUDENT, status__in=OPEN_ORDERS,
        offer__contest_id=course_id,
    ).exists():
        raise StudentPurchaseUnavailable("Завершите текущий заказ в разделе «Заказы и платежи».")
    active = License.objects.unexpired().filter(
        order__offer__goal__event__user=user, order__offer__segment=Tariff.Segment.STUDENT,
        order__offer__contest_id=course_id,
    )
    if not course_id:
        active = active.filter(expires_at__isnull=False)
    if product_type != Tariff.ProductType.CONSUMABLE and active.exists():
        raise StudentPurchaseUnavailable("Доступ к выбранному продукту уже приобретён.")


@transaction.atomic
def select_tariff(code, user, *, course=False):
    if not course and not settings.LEGACY_PRODUCT_SALES_ENABLED:
        raise Tariff.DoesNotExist
    get_user_model().objects.select_for_update().get(pk=user.pk)
    catalog = Tariff.objects.filter(active=True, segment=Tariff.Segment.STUDENT)
    tariff = catalog.get(course_id=code) if course else catalog.get(code=code, course_id="")
    if course and not course_can_be_sold(tariff.course_id):
        raise StudentPurchaseUnavailable("Курс временно недоступен для покупки.")
    ensure_student_purchase_available(user, tariff.product_type, tariff.course_id)
    policy = BusinessPolicy.objects.get(pk="default")
    now = timezone.now()
    quote = quote_tariff(policy, tariff)
    existing = Offer.objects.filter(
        goal__event__user=user, goal__event__kind=CATALOG_SELECTION,
        goal__status="awaiting_consent", goal__agenttask__paused=False, order__isnull=True,
        tariff=tariff, amount=quote.amount, base_amount=quote.base_amount, currency=tariff.currency,
        discount_percent=0, days=tariff.days, seat_capacity=tariff.seat_capacity,
        contest_id=tariff.course_id, catalog_snapshot=terms(tariff), expires_at__gt=now,
    ).order_by("-created_at").first()
    if existing:
        return existing, False

    event = BusinessEvent.objects.create(
        user=user, kind=CATALOG_SELECTION, key=uuid4().hex, source="catalog", data={"tariff": tariff.code, "contest_id": tariff.course_id, "course_interest": course},
    )
    goal = AgentGoal.objects.create(event=event, mode="sales", status="awaiting_consent")
    task = AgentTask.objects.create(
        goal=goal, phase="verify", status=TaskStatus.WAITING_APPROVAL,
        due_at=offer_deadline(tariff, now + timedelta(minutes=policy.offer_minutes)),
    )
    offer = Offer.objects.create(
        goal=goal, tariff=tariff, amount=quote.amount, base_amount=quote.base_amount,
        currency=tariff.currency, days=tariff.days, seat_capacity=tariff.seat_capacity, segment=tariff.segment,
        contest_id=tariff.course_id,
        rationale="Курс выбран покупателем из каталога." if course else "Тариф выбран покупателем из каталога.", expires_at=task.due_at, catalog_snapshot=terms(tariff),
        pricing_snapshot=quote.audit_terms(),
    )
    AgentAction.objects.create(goal=goal, task=task, phase="verify", action="buyer_selected_tariff")
    emit(user, "offer.created", str(offer.pk), {"tariff": tariff.code, "source": "catalog"})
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
        ensure_student_purchase_available(user, offer.catalog_snapshot.get("product_type"), offer.contest_id)
    policy = BusinessPolicy.objects.select_for_update().get(pk="default")
    tariff = Tariff.objects.get(pk=offer.tariff_id)
    if not agent_enabled() or task.paused or goal.status != "awaiting_consent" or offer.expires_at <= timezone.now():
        raise ValueError("Offer is unavailable")
    validate_checkout(policy, tariff, offer, amount, currency)
    if tariff.course_id and not course_can_be_sold(tariff.course_id):
        raise StudentPurchaseUnavailable("Курс временно недоступен для покупки.")
    if offer.discount_percent:
        budget = discount_budget_left(policy)
        if budget is not None and (offer.base_amount or offer.amount) - offer.amount > budget:
            raise ValueError("Бюджет скидок исчерпан.")
    order = Order.objects.create(offer=offer, amount=offer.amount, currency=offer.currency)
    goal.status = "checkout"
    goal.save(update_fields=["status"])
    task.phase, task.status = "checkout", TaskStatus.EXECUTING
    task.due_at = timezone.now()
    task.save(update_fields=["phase", "status", "due_at"])
    AgentAction.objects.create(goal=goal, phase="checkout", action="buyer_consented")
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
    emit(user, "offer.declined", str(offer.pk), {"tariff": offer.tariff.code})
    remember_outcome(goal, "declined")
