from django.conf import settings

from apps.commerce.catalog import buyer_budget, terms
from apps.commerce.pricing import PricingRejected, quote_tariff

from .models import AgentControl, BusinessPolicy
from .tool_registry import SEGMENTS


class CheckoutPolicyRejected(ValueError):
    pass


def agent_enabled():
    return settings.AGENT_ENABLED and not AgentControl.objects.filter(pk="default", paused=True).exists()


def allowed(policy, tool):
    return isinstance(policy.operations, list) and tool in policy.operations


def require_finance_tool(tool):
    policy = BusinessPolicy.objects.filter(pk="default").first()
    if not policy or not allowed(policy, tool):
        from integrations.yookassa import VerificationError
        raise VerificationError("Financial operation denied by business policy")


def validate_checkout(policy, tariff, offer, amount, currency):
    maximum = buyer_budget(offer.goal.event.data)
    if (
        not settings.PAYMENTS_ENABLED or settings.PAYMENTS_MODE != "test"
        or not policy.checkout_enabled
        or not all(allowed(policy, tool) for tool in ("create_payment", "get_payment", "get_payments_list"))
        or (maximum is not None and amount > maximum)
        or (amount, currency) != (offer.amount, offer.currency)
        or currency != "RUB"
        or tariff.segment != offer.segment or offer.segment != SEGMENTS.get(offer.goal.mode)
        or (tariff.days, tariff.seat_capacity) != (offer.days, offer.seat_capacity)
        or (tariff.course_id and offer.contest_id != tariff.course_id)
        or (offer.catalog_snapshot and offer.catalog_snapshot != terms(tariff))
    ):
        raise CheckoutPolicyRejected("Checkout policy rejected")
    try:
        quote = quote_tariff(policy, tariff, offer.discount_percent)
    except PricingRejected as exc:
        raise CheckoutPolicyRejected("Checkout pricing rejected") from exc
    if (quote.base_amount, quote.amount) != (offer.base_amount or offer.amount, amount):
        raise CheckoutPolicyRejected("Catalog price changed")
