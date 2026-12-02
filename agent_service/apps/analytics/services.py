from django.db.models import Avg, Count, Exists, OuterRef, Sum
from django.db.models.functions import Substr
from django.utils import timezone

from apps.agents.models import AgentAction, AgentTask, TaskStatus
from apps.commerce.models import Offer, Order
from apps.events.models import BusinessEvent
from apps.licenses.models import License
from apps.payments.models import ReconciliationIssue
from apps.payments.services import ORDER_PREFIX
from evaluation.metrics import ratio


def metrics():
    offers = Offer.objects.count()
    orders = Order.objects.count()
    paid_orders = Order.objects.filter(status="paid", currency="RUB")
    paid = paid_orders.count()
    reminded = BusinessEvent.objects.filter(kind="checkout_reminder")
    paid_after_reminder = paid_orders.filter(Exists(reminded.filter(
        key=Substr(OuterRef("payment__description"), len(ORDER_PREFIX) + 1),
    )))
    tasks = AgentTask.objects.all()
    terminal = tasks.filter(status__in=[
        TaskStatus.COMPLETED, TaskStatus.FAILED, TaskStatus.CANCELLED, TaskStatus.NEEDS_REVIEW,
    ])
    count = terminal.count()
    completed = terminal.filter(status=TaskStatus.COMPLETED).count()
    manual = terminal.filter(status=TaskStatus.NEEDS_REVIEW).count()
    calls = AgentAction.objects.filter(action="llm_request_reserved").count()
    replies = AgentAction.objects.filter(action="llm_usage").count()
    mcp_calls = AgentAction.objects.filter(action="mcp_tool")
    retries = AgentAction.objects.filter(action="replan").values("goal_id").distinct()
    recovered = AgentAction.objects.filter(action="payment_recovered").values("goal_id").distinct()
    repeats = AgentAction.objects.filter(action="create_payment_dispatched").values("goal_id").annotate(
        n=Count("id"),
    ).filter(n__gt=1)
    policy_attempts = AgentAction.objects.filter(action__in=["policy_violation_attempt", "buyer_consented"])
    return {
        "learning_signals": BusinessEvent.objects.filter(kind__in=[
            "learning_signal", "student.progress_updated", "submission.completed",
        ]).count(),
        "task_success_rate": ratio(completed, count),
        "autonomous_completion_rate": ratio(completed, count),
        "human_intervention_rate": ratio(manual, count),
        "policy_violation_rate": ratio(policy_attempts.filter(action="policy_violation_attempt").count(),
                                       policy_attempts.count()),
        "tool_call_success_rate": ratio(mcp_calls.filter(outcome="success").count(), mcp_calls.count()),
        "recovery_rate": ratio(
            terminal.filter(goal_id__in=retries, status=TaskStatus.COMPLETED).count(),
            terminal.filter(goal_id__in=retries).count(),
        ),
        "payments_recovered": recovered.count(),
        "repeated_create_operations": sum(row["n"] - 1 for row in repeats),
        "mean_completed_task_execution_ms": (
            AgentAction.objects.filter(task_id__in=terminal.values("id")).values("task_id")
            .annotate(total=Sum("duration_ms")).aggregate(value=Avg("total"))["value"]
        ),
        "llm_usage_response_rate": ratio(replies, calls),
        "mean_agent_step_ms": AgentAction.objects.aggregate(value=Avg("duration_ms"))["value"],
        "deepseek_usage_estimated_usd": str(tasks.aggregate(value=Sum("llm_cost_usd"))["value"] or 0),
        "deepseek_reserved_and_used_usd": str(tasks.aggregate(value=Sum("llm_committed_usd"))["value"] or 0),
        "offers": offers,
        "orders": orders,
        "paid": paid,
        "offer_to_payment": paid / offers if offers else None,
        "test_revenue_rub": str(paid_orders.aggregate(total=Sum("amount"))["total"] or 0),
        "checkout_reminders": reminded.count(),
        "paid_after_reminder": paid_after_reminder.count(),
        "active_test_licenses": License.objects.filter(expires_at__gt=timezone.now()).count(),
        "reconciliation_issues": ReconciliationIssue.objects.count(),
        "reviews": Order.objects.filter(status="review").count(),
    }
