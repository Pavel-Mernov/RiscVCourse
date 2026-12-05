from django.conf import settings
from django.utils import timezone

from apps.commerce.catalog import buyer_budget
from apps.licenses.models import License
from apps.licenses.usage import feature_access

from .models import AgentMemory

OUTCOMES = {"offer_available", "no_offer", "succeeded", "canceled", "review", "failed", "declined"}


def sales_context(event, mode="sales"):
    key = "sales_summary" if mode == "sales" else f"{mode}_summary"
    summaries = AgentMemory.objects.filter(user_id=event.user_id, key=key)
    summary = summaries.filter(expires_at__gt=timezone.now()).first() or summaries.filter(expires_at=None).first()
    last = summary.data.get("outcome") if summary else None
    context = {"previous_outcome": last if last in OUTCOMES else None}
    if mode == "sales":
        budget = buyer_budget(event.data)
        if budget is not None:
            context.update(prerequisite_course_id=event.data["contest_id"], budget_rub=str(budget))
            if topic := event.data.get("preferred_topic"):
                context["preferred_topic"] = topic
        elif contest_id := event.data.get("contest_id"):
            context["course_id"] = contest_id
        if context.get("course_id") and event.data.get("course_interest") is True:
            context["course_interest"] = True
            return context
        learning = {
            name: value for name in ("assigned", "completed", "attempts")
            if type(value := event.data.get(name)) is int and 0 <= value <= 100000
        }
        if set(learning) != {"assigned", "completed", "attempts"}:
            raise ValueError("Invalid learning aggregates")
        context["learning"] = learning
    else:
        context["requested_seats"] = event.data.get("requested_seats", 1)
    return context


def purchase_context(goal):
    licenses = License.objects.filter(order__offer__goal__event__user_id=goal.event.user_id)
    context = {"previous_purchases": licenses.count(), "active_segments": sorted(set(
        licenses.active().filter(expires_at__isnull=False).values_list("order__offer__segment", flat=True),
    ))}
    if goal.mode == "sales" and "ai_hints" in settings.PRICING_ENABLED_FEATURES:
        balances = feature_access(goal.event.user, "ai_hints")
        context["ai_hints_remaining"] = sum(balance for _, balance in balances) if balances is not None else None
    return context
