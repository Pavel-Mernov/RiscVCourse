import logging

from celery import shared_task
from django.db import transaction
from django.db.models import CharField, Exists, OuterRef
from django.db.models.functions import Cast
from django.utils import timezone

from apps.agents.models import AgentGoal, AgentTask, TaskStatus
from apps.agents.orchestrator import claim, run_one, runnable_tasks
from apps.agents.policies import agent_enabled
from apps.events.dispatcher import emit
from apps.events.models import BusinessEvent
from apps.licenses.models import License
from apps.payments.reconciliation import reconcile
from integrations.yookassa import ProviderUnavailable, VerificationError

logger = logging.getLogger(__name__)


@shared_task(name="chiplab.run")
def run(task_id):
    if agent_enabled() and (task := claim(task_id)):
        run_one(task)


def record_expired_licenses(now):
    recorded = BusinessEvent.objects.filter(kind="license.expired", key=Cast(OuterRef("pk"), CharField()))
    expired = License.objects.filter(expires_at__lte=now, order__status="paid").filter(
        ~Exists(recorded),
    ).select_related("order__offer__goal__event").order_by("expires_at")[:100]
    for license_ in expired:
        emit(license_.order.offer.goal.event.user, "license.expired", str(license_.pk), {"order_id": str(license_.order_id)})


@shared_task(name="chiplab.tick")
def tick():
    now = timezone.now()
    record_expired_licenses(now)
    if not agent_enabled():
        return
    expired = AgentTask.objects.filter(status=TaskStatus.WAITING_APPROVAL, due_at__lte=now)
    for task_id, goal_id in expired.values_list("pk", "goal_id")[:100]:
        with transaction.atomic():
            if expired.filter(pk=task_id).update(status=TaskStatus.CANCELLED):
                AgentGoal.objects.filter(pk=goal_id, status="awaiting_consent").update(status="expired")
    due = runnable_tasks(now).values_list("pk", flat=True)[:100]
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
