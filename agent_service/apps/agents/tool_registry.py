from dataclasses import dataclass

from apps.commerce.models import Tariff
from apps.commerce.pricing import PricingRejected, Quote, discount_options, quote_tariff

SEGMENTS = {
    "sales": Tariff.Segment.STUDENT,
    "teacher_sales": Tariff.Segment.TEACHER,
    "team_sales": Tariff.Segment.UNIVERSITY,
}
MAX_PAID_TOOLS = 10


@dataclass(frozen=True)
class OfferTool:
    tariff: Tariff
    quote: Quote
    description: str


def offer_tools(policy, *, mode, requested_seats, recommended_tariff=None, recovery_tariff=None, previous_discount=None):
    tariffs = Tariff.objects.filter(
        active=True, currency="RUB", amount__gt=0,
        segment=SEGMENTS[mode], seat_capacity__gte=requested_seats,
    ).order_by("amount", "code")
    if recovery_tariff:
        tariffs = tariffs.filter(code=recovery_tariff)
    approved = []
    for tariff in tariffs[:20]:
        for discount in discount_options(policy, tariff):
            if previous_discount is not None and discount <= previous_discount:
                continue
            try:
                quote = quote_tariff(policy, tariff, discount)
            except PricingRejected:
                continue
            approved.append(OfferTool(
                tariff, quote,
                f"{tariff.code}: {tariff.days} days, {tariff.seat_capacity} seats, "
                f"{quote.amount} RUB, {discount}% discount.",
            ))
    approved.sort(key=lambda item: (
        item.tariff.code != recommended_tariff, item.quote.discount_percent != 0, item.tariff.amount, item.tariff.code,
        item.quote.discount_percent,
    ))
    return {f"offer_{index}": item for index, item in enumerate(approved[:MAX_PAID_TOOLS])}
