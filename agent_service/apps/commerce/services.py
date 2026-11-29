from django.db import transaction
from django.utils import timezone

from apps.agents.models import AgentAction, AgentGoal, AgentTask, BusinessPolicy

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
    if (
        goal.status != "awaiting_consent" or offer.expires_at <= timezone.now()
        or not policy.checkout_enabled or not tariff.active
        or offer.currency != "RUB" or not 0 < offer.amount <= policy.max_amount
        or (tariff.amount, tariff.currency, tariff.days) != (offer.amount, offer.currency, offer.days)
    ):
        raise ValueError("offer is unavailable")
    order = Order.objects.create(offer=offer, amount=offer.amount, currency=offer.currency)
    goal.status = "checkout"
    goal.save(update_fields=["status"])
    task.phase, task.status = "checkout", "ready"
    task.due_at = timezone.now()
    task.save(update_fields=["phase", "status", "due_at"])
    AgentAction.objects.create(goal=goal, phase="checkout", action="buyer_consented")
    return order, True
