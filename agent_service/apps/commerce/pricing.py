from dataclasses import dataclass
from decimal import ROUND_CEILING, ROUND_DOWN, ROUND_HALF_UP, Decimal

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


def calculate(*, base_amount, unit_cost, discount_percent, max_discount_percent, min_margin_percent):
    if (
        base_amount <= 0 or not 0 <= discount_percent < HUNDRED
        or discount_percent > max_discount_percent or not 0 <= min_margin_percent <= HUNDRED
        or (unit_cost is not None and unit_cost < 0)
    ):
        raise PricingRejected("Pricing constraints rejected")
    if unit_cost is None and (discount_percent > 0 or min_margin_percent > 0):
        raise PricingRejected("Unit cost required for a discount or a margin floor")
    amount = (base_amount * (1 - discount_percent / HUNDRED)).quantize(CENT, rounding=ROUND_HALF_UP)
    if amount <= 0:
        raise PricingRejected("A paid offer must have positive value")
    margin_amount = amount - unit_cost if unit_cost is not None else None
    if margin_amount is not None and margin_amount * HUNDRED < amount * min_margin_percent:
        raise PricingRejected("Margin below the policy floor")
    margin_percent = (
        (margin_amount * HUNDRED / amount).quantize(CENT, rounding=ROUND_HALF_UP)
        if margin_amount is not None else None
    )
    return Quote(base_amount, amount, discount_percent, margin_amount, margin_percent)


def quote_tariff(policy, tariff, discount_percent=Decimal(0)):
    if not tariff.active or tariff.currency != "RUB" or tariff.segment == tariff.Segment.FREE:
        raise PricingRejected("Tariff is not available for checkout")
    quote = calculate(
        base_amount=tariff.amount, unit_cost=tariff.unit_cost, discount_percent=discount_percent,
        max_discount_percent=min(policy.max_discount_percent, tariff.max_discount_percent),
        min_margin_percent=policy.min_margin_percent,
    )
    if quote.amount > policy.max_amount:
        raise PricingRejected("Amount exceeds the payment limit")
    return quote


def discount_options(policy, tariff):
    """Return finite server-approved percentages, including the lowest necessary to meet the payment cap."""
    yield Decimal(0)
    maximum = min(policy.max_discount_percent, tariff.max_discount_percent)
    if maximum <= 0 or tariff.amount <= 0:
        return
    modest = min(maximum, Decimal("10"))
    minimum = max(Decimal(0), (HUNDRED * (1 - policy.max_amount / tariff.amount)).quantize(
        CENT, rounding=ROUND_CEILING,
    ))
    margin_discount = Decimal(0)
    if tariff.unit_cost is not None and policy.min_margin_percent < HUNDRED:
        minimum_price = tariff.unit_cost / (1 - policy.min_margin_percent / HUNDRED)
        margin_discount = (HUNDRED * (1 - minimum_price / tariff.amount)).quantize(CENT, rounding=ROUND_DOWN)
    for discount in sorted({modest, maximum, minimum, min(maximum, margin_discount)}):
        if 0 < discount <= maximum:
            yield discount
