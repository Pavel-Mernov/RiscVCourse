from datetime import timedelta

from django.utils import timezone

from .models import AgentMemory


def remember_outcome(goal, outcome, *, now=None):
    timestamp = now or timezone.now()
    summary = "sales_summary" if goal.mode == "sales" else f"{goal.mode}_summary"
    previous = {"source_goal": goal, "expires_at": timestamp + timedelta(days=90)}
    AgentMemory.objects.update_or_create(
        user_id=goal.event.user_id, key=summary,
        defaults={**previous, "data": {"outcome": outcome, "goal_id": goal.pk}},
    )
    AgentMemory.objects.update_or_create(
        user_id=goal.event.user_id, key=f"episode:{goal.pk}:{outcome}",
        defaults={**previous, "data": {"outcome": outcome}},
    )
