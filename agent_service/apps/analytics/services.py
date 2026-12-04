from django.db.models import Avg, CharField, Count, DecimalField, Exists, OuterRef, Q, Sum, Value
from django.db.models.fields.json import KeyTextTransform
from django.db.models.functions import Cast, NullIf, Replace, Substr

from apps.agents.models import AgentAction, AgentTask, TaskStatus
from apps.commerce.models import Offer, Order
from apps.events.models import BusinessEvent
from apps.licenses.models import License
from apps.payments.models import ReconciliationIssue
from apps.payments.services import ORDER_PREFIX
from evaluation.metrics import ratio


def tariff_performance():
    paid = Q(order__status="paid", order__currency="RUB")
    margin = NullIf(KeyTextTransform("margin_amount", "pricing_snapshot"), Value("null"))
    rows = Offer.objects.values("tariff__code", "tariff__name", "tariff__course_id", "discount_percent").annotate(
        offers=Count("pk"), paid=Count("order", filter=paid),
        average_paid=Avg("order__amount", filter=paid),
        known_margin_count=Count(margin, filter=paid),
        contribution_profit=Sum(
            Cast(margin, output_field=DecimalField(max_digits=12, decimal_places=2)),
            filter=paid,
        ),
    ).order_by("tariff__code", "discount_percent")
    return [
        {
            **row, "conversion": ratio(row["paid"], row["offers"]),
            "discount_percent": str(row["discount_percent"]),
            "average_paid": str(row["average_paid"]) if row["average_paid"] is not None else None,
            "contribution_profit": str(row["contribution_profit"]) if row["contribution_profit"] is not None else None,
        }
        for row in rows if row["offers"]
    ]


def course_sales_funnel():
    def tracked(kind, field, *, before=None):
        events = BusinessEvent.objects.filter(kind=kind, user_id=OuterRef("goal__event__user_id"))
        if before:
            events = events.filter(created_at__lte=OuterRef(before))
        return Exists(events.annotate(normalized=Replace("key", Value("-"), Value(""))).filter(
            normalized=Replace(Cast(OuterRef(field), CharField()), Value("-"), Value("")),
        ))

    # Each later stage also requires all earlier stages to have been observed for the same offer.
    seen = Offer.objects.filter(tracked("offer.displayed", "pk"), catalog_snapshot__course_id__isnull=False)
    accepted = seen.filter(tracked("offer.displayed", "pk", before="order__consent_at"), order__isnull=False)
    opened = accepted.filter(tracked("checkout.opened", "order__pk"))
    paid = opened.filter(tracked("checkout.opened", "order__pk", before="order__payment__checked_at"), order__status="paid")
    counts = [seen.count(), accepted.count(), opened.count(), paid.count()]
    return [
        {"stage": stage, "count": count, "from_previous": ratio(count, counts[index - 1]) if index else None}
        for index, (stage, count) in enumerate(zip(("displayed", "accepted", "checkout_opened", "paid"), counts))
    ]


def metrics():
    offers = Offer.objects.count()
    orders = Order.objects.count()
    paid_orders = Order.objects.filter(status="paid", currency="RUB")
    sales = paid_orders.aggregate(count=Count("pk"), revenue=Sum("amount"), average=Avg("amount"))
    paid = sales["count"]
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
            "learning_signal", "student.progress_updated", "submission.completed", "student.course_path_requested",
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
        "test_revenue_rub": str(sales["revenue"] or 0),
        "test_average_order_rub": str(sales["average"]) if sales["average"] is not None else None,
        "checkout_reminders": reminded.count(),
        "reminders_displayed": BusinessEvent.objects.filter(kind="recovery.reminder_displayed").count(),
        "offers_displayed": BusinessEvent.objects.filter(kind="offer.displayed").count(),
        "course_sales_funnel": course_sales_funnel(),
        "course_views": BusinessEvent.objects.filter(kind="course.viewed").count(),
        "tariff_views": BusinessEvent.objects.filter(kind="tariff.viewed").count(),
        "tariff_performance": tariff_performance(),
        "paid_after_reminder": paid_after_reminder.count(),
        "active_test_licenses": License.objects.active().count(),
        "reconciliation_issues": ReconciliationIssue.objects.count(),
        "reviews": Order.objects.filter(status="review").count(),
    }
