from django.utils import timezone

from .models import AgentMemory


def sales_context(event):
    summaries = AgentMemory.objects.filter(user_id=event.user_id, key="sales_summary")
    summary = summaries.filter(expires_at__gt=timezone.now()).first() or summaries.filter(expires_at=None).first()
    learning = {
        name: value for name in ("assigned", "completed", "attempts")
        if type(value := event.data.get(name)) is int and 0 <= value <= 100000
    }
    if set(learning) != {"assigned", "completed", "attempts"}:
        raise ValueError("Invalid learning aggregates")
    last = summary.data.get("outcome") if summary else None
    if last not in ("offer_available", "no_offer", "succeeded", "canceled", "review", "failed", "declined"):
        last = None
    return {"learning": learning, "previous_outcome": last}
