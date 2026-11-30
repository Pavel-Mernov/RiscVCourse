from django.utils import timezone

from apps.licenses.models import License

from .models import AgentMemory

OUTCOMES = {"offer_available", "no_offer", "succeeded", "canceled", "review", "failed", "declined"}


def sales_context(event, mode="sales"):
    key = "sales_summary" if mode == "sales" else f"{mode}_summary"
    summaries = AgentMemory.objects.filter(user_id=event.user_id, key=key)
    summary = summaries.filter(expires_at__gt=timezone.now()).first() or summaries.filter(expires_at=None).first()
    last = summary.data.get("outcome") if summary else None
    context = {"previous_outcome": last if last in OUTCOMES else None}
    if mode == "sales":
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
    return {"previous_purchases": licenses.count(),
            "active_segments": sorted(set(licenses.filter(expires_at__gt=timezone.now()).values_list(
                "order__offer__segment", flat=True,
            )))}
