from dataclasses import dataclass

from django.conf import settings

from apps.commerce.catalog import terms
from apps.commerce.models import Order, Tariff
from apps.commerce.periods import calendar_label
from apps.commerce.pricing import PricingRejected, Quote, discount_budget_left, discount_options, quote_tariff
from apps.licenses.models import License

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
    action: str


def path_course_ids(user_id, prerequisite_id, learning):
    if not learning.get("assigned") or learning.get("completed") != learning["assigned"]:
        return ()
    owned = License.objects.unexpired().filter(order__offer__goal__event__user_id=user_id)
    pending = Order.objects.filter(
        offer__goal__event__user_id=user_id, status__in=("consented", "confirming", "pending", "review"),
    )
    return tuple(Tariff.objects.on_sale().filter(
        segment=Tariff.Segment.STUDENT, prerequisite_course_id=prerequisite_id,
    ).exclude(course_id="").exclude(
        course_id__in=owned.values("order__offer__contest_id"),
    ).exclude(course_id__in=pending.values("offer__contest_id")).order_by("amount", "code").values_list(
        "course_id", flat=True,
    )[:20])


def offer_tools(policy, *, mode, requested_seats, recommended_tariff=None, recovery_tariff=None,
                previous_discount=None, course_id="", course_candidates=None, buyer_max=None, ranked_courses=()):
    if course_candidates is None and not course_id and not settings.LEGACY_PRODUCT_SALES_ENABLED:
        return {}
    tariffs = Tariff.objects.on_sale().filter(
        currency="RUB", amount__gt=0,
        segment=SEGMENTS[mode], seat_capacity__gte=requested_seats,
    ).order_by("amount", "code")
    if mode == "sales":
        tariffs = tariffs.filter(course_id=course_id) if course_candidates is None else tariffs.filter(course_id__in=course_candidates)
    if recovery_tariff:
        tariffs = tariffs.filter(code=recovery_tariff)
    budget = discount_budget_left(policy)
    approved = []
    for tariff in tariffs[:20]:
        for discount in discount_options(policy, tariff):
            if previous_discount is not None and discount <= previous_discount:
                continue
            try:
                quote = quote_tariff(policy, tariff, discount)
            except PricingRejected:
                continue
            if buyer_max is not None and quote.amount > buyer_max:
                continue
            if budget is not None and quote.base_amount - quote.amount > budget:
                continue
            hours = terms(tariff)["duration_hours"]
            if tariff.course_id:
                action = "recommend_course"
                access = calendar_label(tariff) or (f"{hours} hours" if hours else "permanent access")
            elif tariff.product_type == Tariff.ProductType.CONSUMABLE:
                action = "recommend_ai_booster"
                access = f'{tariff.usage_limits.get("ai_hints", 0)} AI hints'
            elif hours and hours <= 168:
                action, access = "recommend_short_term_pass", f"{hours} hours"
            else:
                action, access = "recommend_product", f"{hours} hours"
            if discount:
                action = "offer_discount"
            approved.append(OfferTool(
                tariff, quote,
                f"{tariff.code}: {action}, {tariff.name}, {access}, {tariff.seat_capacity} seats, "
                f"{quote.amount} RUB, {discount}% discount.",
                action,
            ))
    rank = {course: index for index, course in enumerate(ranked_courses)}
    approved.sort(key=lambda item: (
        rank.get(item.tariff.course_id, len(rank)),
        item.tariff.code != recommended_tariff, item.quote.discount_percent != 0, item.tariff.amount, item.tariff.code,
        item.quote.discount_percent,
    ))
    return {f"offer_{index}": item for index, item in enumerate(approved[:MAX_PAID_TOOLS])}
