from django.db import transaction
from django.utils import timezone

from apps.agents.models import AgentAction, AgentGoal, AgentTask, BusinessPolicy, TaskStatus
from apps.agents.policies import validate_checkout
from apps.memory.services import remember_outcome

from .models import Offer, Order, Tariff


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
    policy = BusinessPolicy.objects.get(pk="default")
    tariff = Tariff.objects.get(pk=offer.tariff_id)
    if task.paused or goal.status != "awaiting_consent" or offer.expires_at <= timezone.now():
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
