from django.db.models import Sum
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from apps.agents.models import AgentAction
from apps.commerce.catalog import buyer_budget
from apps.commerce.models import Order

from .models import ReconciliationIssue

PRICING_FIELDS = (
    "unit_cost", "commission", "commission_rate", "margin_amount", "margin_percent",
    "min_margin_percent", "minimum_price",
)
TRACE_ACTIONS = (
    "learning_signal_observed", "tool_selected", "plan_validated", "buyer_selected_tariff",
    "offer_created", "llm_usage", "buyer_consented", "create_payment_dispatched", "mcp_tool",
    "payment_pending", "payment_succeeded", "payment_canceled", "payment_recovered", "manual_review",
    "license_recorded", "outcome_recorded",
)


@api_view(["GET"])
@permission_classes([IsAdminUser])
def order_evidence(request, pk):
    order = Order.objects.filter(pk=pk).select_related(
        "offer__tariff", "offer__goal__event", "payment", "license",
    ).first()
    if order is None:
        raise NotFound

    offer = order.offer
    payment = getattr(order, "payment", None)
    license_ = getattr(order, "license", None)
    confirmed = order.status == "paid" and payment is not None and payment.status == "succeeded"
    budget = buyer_budget(offer.goal.event.data)
    llm_cost = AgentAction.objects.filter(goal_id=offer.goal_id, action="llm_usage").aggregate(value=Sum("cost_usd"))["value"]
    trace = offer.goal.actions.filter(action__in=TRACE_ACTIONS).order_by("-id").values(
        "goal_id", "task_id", "agent", "phase", "action", "outcome", "duration_ms", "cost_usd", "created_at", "details",
    )[:100]
    return Response({
        "order_id": order.pk,
        "offer_id": offer.pk,
        "goal_id": offer.goal_id,
        "status": order.status,
        "course": {"id": offer.contest_id, "name": offer.catalog_snapshot.get("name") or offer.tariff.name},
        "rationale": offer.rationale,
        "currency": order.currency,
        "amount": str(order.amount),
        "base_amount": str(offer.base_amount if offer.base_amount is not None else offer.amount),
        "discount_percent": str(offer.discount_percent),
        "budget_rub": str(budget) if budget is not None else None,
        "consent_at": order.consent_at,
        "pricing": {field: offer.pricing_snapshot.get(field) for field in PRICING_FIELDS},
        "confirmed_test_amount": str(order.amount) if confirmed else None,
        "llm_cost_usd": str(llm_cost) if llm_cost is not None else None,
        "payment": {
            "provider_id": payment.provider_id,
            "status": payment.status,
            "dispatched_at": payment.dispatched_at,
            "checked_at": payment.checked_at,
        } if payment else None,
        "license": {
            "issued_at": license_.issued_at,
            "starts_at": license_.starts_at,
            "expires_at": license_.expires_at,
            "active": (order.status == "paid" and (not license_.starts_at or license_.starts_at <= timezone.now())
                       and (license_.expires_at is None or license_.expires_at > timezone.now())),
        } if license_ else None,
        "reconciliation": list(ReconciliationIssue.objects.filter(order=order).values_list("kind", flat=True).distinct()),
        "trace": [{**row, "cost_usd": str(row["cost_usd"]),
                   "details": {"tool": row["details"].get("tool")} if row["action"] == "mcp_tool" else {}}
                  for row in trace],
    }, headers={"Cache-Control": "private, no-store"})
