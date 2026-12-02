from decimal import ROUND_UP, Decimal

from asgiref.sync import sync_to_async
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from integrations.deepseek import BudgetExceeded
from integrations.deepseek.client import estimate

from .models import AgentAction, AgentTask


def round_cost(cost):
    return cost.quantize(Decimal("0.00000001"), rounding=ROUND_UP)


def reserve_usage(snapshot):
    @sync_to_async
    @transaction.atomic
    def reserve(amount):
        task = AgentTask.objects.select_for_update().filter(
            pk=snapshot.pk, lease=snapshot.lease, leased_until__gt=timezone.now(),
        ).first()
        amount = round_cost(amount)
        if not task or task.llm_committed_usd + amount > settings.DEEPSEEK_BUDGET_USD:
            raise BudgetExceeded("Task planning budget exceeded")
        task.llm_committed_usd += amount
        task.save(update_fields=["llm_committed_usd"])
        AgentAction.objects.create(goal=task.goal, task=task, agent="commerce", phase=task.phase, action="llm_request_reserved",
                                   details={"reserved_usd": str(amount)})
    return reserve


def record_usage(snapshot):
    @sync_to_async
    @transaction.atomic
    def record(reservation, prompt, completion, cached):
        task = AgentTask.objects.select_for_update().get(pk=snapshot.pk)
        cost = round_cost(estimate(prompt, completion, cached))
        task.llm_committed_usd += cost - round_cost(reservation)
        task.llm_cost_usd += cost
        task.save(update_fields=["llm_committed_usd", "llm_cost_usd"])
        AgentAction.objects.create(goal=task.goal, task=task, agent="commerce", phase=snapshot.phase, action="llm_usage", cost_usd=cost, details={
            "prompt_tokens": prompt, "completion_tokens": completion, "cache_hit_tokens": cached, "estimated_usd": str(cost),
        })
    return record
