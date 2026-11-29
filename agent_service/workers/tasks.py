import logging

from celery import shared_task
from django.utils import timezone

from apps.agents.models import AgentGoal, AgentTask
from apps.agents.orchestrator import claim, run_one
from apps.payments.reconciliation import reconcile
from integrations.yookassa import ProviderUnavailable

logger = logging.getLogger(__name__)


@shared_task(name="chiplab.run")
def run(task_id):
    task = claim(task_id)
    if task:
        run_one(task)


@shared_task(name="chiplab.tick")
def tick():
    now = timezone.now()
    expired = AgentTask.objects.filter(status="waiting", due_at__lte=now)
    # The status filter is rechecked after taking an UPDATE lock.
    for task_id, goal_id in expired.values_list("pk", "goal_id")[:100]:
        if expired.filter(pk=task_id).update(status="done"):
            AgentGoal.objects.filter(pk=goal_id, status="awaiting_consent").update(status="expired")
    due = AgentTask.objects.filter(status="ready", due_at__lte=now).exclude(
        leased_until__gt=now
    ).order_by("due_at", "pk").values_list("pk", flat=True)[:100]
    for task_id in due:
        run.delay(task_id)


@shared_task(name="chiplab.reconcile")
def reconcile_payments():
    try:
        reconcile()
    except ProviderUnavailable:
        logger.warning("YooKassa reconciliation unavailable")
