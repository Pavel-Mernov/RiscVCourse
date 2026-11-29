import logging

from celery import shared_task
from django.db import transaction
from django.utils import timezone

from apps.agents.models import RUNNABLE, AgentGoal, AgentTask, TaskStatus
from apps.agents.orchestrator import claim, run_one
from apps.agents.policies import agent_enabled
from apps.payments.reconciliation import reconcile
from integrations.yookassa import ProviderUnavailable, VerificationError

logger = logging.getLogger(__name__)


@shared_task(name="chiplab.run")
def run(task_id):
    if agent_enabled() and (task := claim(task_id)):
        run_one(task)


@shared_task(name="chiplab.tick")
def tick():
    if not agent_enabled():
        return
    now = timezone.now()
    expired = AgentTask.objects.filter(status=TaskStatus.WAITING_APPROVAL, due_at__lte=now)
    for task_id, goal_id in expired.values_list("pk", "goal_id")[:100]:
        with transaction.atomic():
            if expired.filter(pk=task_id).update(status=TaskStatus.CANCELLED):
                AgentGoal.objects.filter(pk=goal_id, status="awaiting_consent").update(status="expired")
    due = AgentTask.objects.filter(status__in=RUNNABLE, due_at__lte=now).exclude(
        leased_until__gt=now
    ).order_by("due_at", "pk").values_list("pk", flat=True)[:100]
    for task_id in due:
        run.delay(task_id)


@shared_task(name="chiplab.reconcile")
def reconcile_payments():
    if not agent_enabled():
        return
    try:
        reconcile()
    except (ProviderUnavailable, VerificationError):
        logger.warning("YooKassa reconciliation unavailable")
