from django.conf import settings

from .models import AgentControl, BusinessPolicy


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


def eligible_tariff(policy, tariff):
    if (not tariff.active or tariff.currency != "RUB" or not 0 < tariff.amount <= policy.max_amount):
        return False
    if policy.min_margin_percent <= 0:
        return True
    return (
        tariff.unit_cost is not None and tariff.unit_cost >= 0
        and (tariff.amount - tariff.unit_cost) * 100 >= tariff.amount * policy.min_margin_percent
    )


def validate_checkout(policy, tariff, offer, amount, currency):
    if (
        not settings.PAYMENTS_ENABLED or settings.PAYMENTS_MODE != "test"
        or not policy.checkout_enabled
        or not all(allowed(policy, tool) for tool in ("create_payment", "get_payment", "get_payments_list"))
        or not eligible_tariff(policy, tariff) or currency != "RUB"
        or not 0 < amount <= policy.max_amount
        or (amount, currency) != (offer.amount, offer.currency)
        or (tariff.amount, tariff.currency, tariff.days) != (amount, currency, offer.days)
    ):
        raise CheckoutPolicyRejected("Checkout policy rejected")
