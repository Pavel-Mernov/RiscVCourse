from datetime import timedelta

from django.utils import timezone

from apps.agents.models import AgentAction
from apps.agents.policies import require_finance_tool
from integrations.yookassa import VerificationError, YooKassa, payment_id

from .models import Payment, ReconciliationIssue
from .services import ORDER_PREFIX, audit, confirm_snapshot, review, tool_call


def record_issue(key, kind, order=None):
    issue, created = ReconciliationIssue.objects.update_or_create(
        key=key, defaults={"kind": kind, "order": order},
    )
    if order and created:
        AgentAction.objects.create(goal=order.offer.goal, phase="finance", action=f"reconcile_{kind}")
    return issue


def reconcile(provider=None):
    provider = provider or YooKassa()
    now = timezone.now()
    start = now - timedelta(days=2)
    require_finance_tool("get_payments_list")
    require_finance_tool("get_payment")
    rows = list(provider.list(start, now))
    by_description = {}
    for row in rows:
        description = row.get("description")
        if isinstance(description, str) and description.startswith(ORDER_PREFIX):
            by_description.setdefault(description, []).append(row)

    payments = Payment.objects.filter(description__in=by_description).select_related("order__offer__goal")
    known = set()
    for payment in payments.iterator():
        known.add(payment.description)
        order = payment.order
        if payment.status == "review":
            continue
        try:
            identifiers = {payment_id(row.get("id")) for row in by_description[payment.description]}
            if not payment.dispatched_at or len(identifiers) != 1:
                raise VerificationError("payment cannot be bound to one dispatched order")
            data = tool_call(order, "get_payment", provider.get, identifiers.pop())
            if payment.status in {"succeeded", "canceled"} and data.get("status") != payment.status:
                raise VerificationError("provider differs from finalized order")
            confirm_snapshot(payment, data, provider)
            if not payment.provider_id and Payment.objects.filter(pk=payment.pk, provider_id__isnull=False).exists():
                audit(order, "payment_recovered")
        except VerificationError:
            record_issue(f"mismatch:{order.pk}", "mismatch", order)
            review(order.pk)

    for description in by_description.keys() - known:
        for row in by_description[description]:
            try:
                identifier = payment_id(row.get("id"))
            except VerificationError:
                continue
            record_issue(f"orphan:{identifier}", "orphan")

    missing = Payment.objects.filter(
        provider_id__isnull=False, dispatched_at__gte=start + timedelta(minutes=5),
        dispatched_at__lt=now - timedelta(minutes=5),
    ).exclude(description__in=by_description).select_related("order__offer__goal")
    for payment in missing.iterator():
        record_issue(f"missing:{payment.order_id}", "missing_from_list", payment.order)
