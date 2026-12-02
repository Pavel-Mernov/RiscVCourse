from dataclasses import dataclass
from datetime import timedelta
from decimal import ROUND_CEILING, ROUND_DOWN, ROUND_HALF_UP, Decimal

from django.db.models import F, Sum
from django.utils import timezone

from .catalog import supported_for_sale
from .models import Order

CENT = Decimal("0.01")
HUNDRED = Decimal("100")


class PricingRejected(ValueError):
    pass


@dataclass(frozen=True)
class Quote:
    base_amount: Decimal
    amount: Decimal
    discount_percent: Decimal
    margin_amount: Decimal | None
    margin_percent: Decimal | None
    commission: Decimal
    minimum_price: Decimal | None
    unit_cost: Decimal | None
    commission_rate: Decimal
    min_margin_percent: Decimal

    def audit_terms(self):
        return {
            "commission": str(self.commission),
            "commission_rate": str(self.commission_rate),
            "min_margin_percent": str(self.min_margin_percent),
            "minimum_price": str(self.minimum_price) if self.minimum_price is not None else None,
            "unit_cost": str(self.unit_cost) if self.unit_cost is not None else None,
            "margin_amount": str(self.margin_amount) if self.margin_amount is not None else None,
            "margin_percent": str(self.margin_percent) if self.margin_percent is not None else None,
        }


def calculate(*, base_amount, unit_cost, discount_percent, max_discount_percent, min_margin_percent,
              commission_rate=Decimal(0)):
    values = [base_amount, discount_percent, max_discount_percent, min_margin_percent, commission_rate]
    if unit_cost is not None:
        values.append(unit_cost)
    if not all(Decimal(value).is_finite() for value in values):
        raise PricingRejected("Pricing inputs must be finite")
    if (
        base_amount <= 0 or not 0 <= discount_percent < HUNDRED
        or not 0 <= max_discount_percent < HUNDRED or discount_percent > max_discount_percent
        or not 0 <= min_margin_percent <= HUNDRED or not 0 <= commission_rate < HUNDRED
        or (unit_cost is not None and unit_cost < 0)
    ):
        raise PricingRejected("Pricing constraints rejected")
    denominator = 1 - (min_margin_percent + commission_rate) / HUNDRED
    if denominator <= 0:
        raise PricingRejected("Commission and minimum margin leave no room for cost")
    if unit_cost is None and (discount_percent > 0 or min_margin_percent > 0):
        raise PricingRejected("Unit cost required for a discount or a margin floor")
    amount = (base_amount * (1 - discount_percent / HUNDRED)).quantize(CENT, rounding=ROUND_HALF_UP)
    if amount <= 0:
        raise PricingRejected("A paid offer must have positive value")
    commission = (amount * commission_rate / HUNDRED).quantize(CENT, rounding=ROUND_HALF_UP)
    margin_amount = amount - unit_cost - commission if unit_cost is not None else None
    if margin_amount is not None and margin_amount * HUNDRED < amount * min_margin_percent:
        raise PricingRejected("Margin below the policy floor")
    margin_percent = (
        (margin_amount * HUNDRED / amount).quantize(CENT, rounding=ROUND_HALF_UP)
        if margin_amount is not None else None
    )
    minimum = (unit_cost / denominator).quantize(CENT, rounding=ROUND_CEILING) if unit_cost is not None else None
    return Quote(
        base_amount, amount, discount_percent, margin_amount, margin_percent, commission, minimum,
        unit_cost, commission_rate, min_margin_percent,
    )


def expected_profit(quote, probability, agent_cost):
    if not probability.is_finite() or not agent_cost.is_finite() or not 0 <= probability <= 1 or agent_cost < 0:
        raise PricingRejected("Probability or operation cost is invalid")
    if quote.margin_amount is None:
        return None
    return (probability * quote.margin_amount - agent_cost).quantize(CENT, rounding=ROUND_HALF_UP)


def quote_tariff(policy, tariff, discount_percent=Decimal(0), *, preview=False):
    if (
        not tariff.active and not preview or tariff.currency != "RUB" or tariff.segment == tariff.Segment.FREE
        or tariff.product_type == tariff.ProductType.FREE
    ):
        raise PricingRejected("Tariff is not available for checkout")
    if policy.allowed_segments and tariff.segment not in policy.allowed_segments:
        raise PricingRejected("Product segment disabled by policy")
    if not preview and not supported_for_sale(tariff):
        raise PricingRejected("Platform entitlements are not enabled for this product")
    quote = calculate(
        base_amount=tariff.amount, unit_cost=tariff.unit_cost, discount_percent=discount_percent,
        max_discount_percent=min(policy.max_discount_percent, tariff.max_discount_percent),
        min_margin_percent=max(policy.min_margin_percent, tariff.minimum_margin), commission_rate=tariff.commission_rate,
    )
    if quote.amount > policy.max_amount:
        raise PricingRejected("Amount exceeds the payment limit")
    return quote


def discount_budget_left(policy):
    if policy.max_discount_budget_24h is None:
        return None
    used = Order.objects.filter(
        consent_at__gte=timezone.now() - timedelta(hours=24),
        offer__base_amount__gt=F("amount"),
    ).exclude(status="canceled").aggregate(total=Sum(F("offer__base_amount") - F("amount")))["total"]
    return max(Decimal(0), policy.max_discount_budget_24h - (used or Decimal(0)))


def discount_options(policy, tariff):
    """Return standard tiers and exact policy boundaries, subject to validation after rounding."""
    yield Decimal(0)
    maximum = min(policy.max_discount_percent, tariff.max_discount_percent)
    if maximum <= 0 or tariff.amount <= 0:
        return
    minimum = max(Decimal(0), (HUNDRED * (1 - policy.max_amount / tariff.amount)).quantize(
        CENT, rounding=ROUND_CEILING,
    ))
    margin_discount = Decimal(0)
    denominator = 1 - (max(policy.min_margin_percent, tariff.minimum_margin) + tariff.commission_rate) / HUNDRED
    if tariff.unit_cost is not None and denominator > 0:
        minimum_price = tariff.unit_cost / denominator
        margin_discount = (HUNDRED * (1 - minimum_price / tariff.amount)).quantize(CENT, rounding=ROUND_DOWN)
    for discount in sorted({Decimal(5), Decimal(10), Decimal(15), maximum, minimum, min(maximum, margin_discount)}):
        if 0 < discount <= maximum:
            yield discount
