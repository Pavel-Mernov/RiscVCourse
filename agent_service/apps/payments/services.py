from datetime import timedelta
from decimal import Decimal, InvalidOperation
from time import monotonic
from urllib.parse import urlsplit

from django.db import transaction
from django.utils import timezone

from apps.agents.models import AgentAction, BusinessPolicy
from apps.agents.policies import require_finance_tool, validate_checkout
from apps.commerce.catalog import course_can_be_sold
from apps.commerce.models import Order, Tariff
from apps.commerce.periods import license_period
from apps.events.dispatcher import emit
from apps.licenses.models import License
from integrations.yookassa import ProviderUnavailable, VerificationError, YooKassa, payment_id

from .models import Payment

ORDER_PREFIX = "CHIPLAB order "
PENDING = {"pending", "waiting_for_capture"}


def audit(order, action, *, outcome="recorded", duration_ms=None, **details):
    AgentAction.objects.create(
        goal=order.offer.goal, task=order.offer.goal.agenttask, agent="finance", phase="finance",
        action=action, outcome=outcome, duration_ms=duration_ms, details=details,
    )


def tool_call(order, name, call, *args):
    started = monotonic()
    try:
        result = call(*args)
    except (ProviderUnavailable, VerificationError):
        audit(order, "mcp_tool", outcome="error", duration_ms=int((monotonic() - started) * 1000), tool=name)
        raise
    audit(order, "mcp_tool", outcome="success", duration_ms=int((monotonic() - started) * 1000), tool=name)
    return result


def apply_observation(payment, data, independently_verified):
    order = payment.order
    identifier = payment_id(data.get("id"))
    status = data.get("status")
    try:
        for observed in (data, independently_verified):
            amount = observed["amount"]
            if (
                observed.get("id") != identifier or observed.get("description") != payment.description
                or Decimal(amount["value"]) != order.amount or amount["currency"] != order.currency
            ):
                raise VerificationError("payment binding mismatch")
    except (KeyError, InvalidOperation, TypeError) as exc:
        raise VerificationError("invalid payment amount") from exc
    if independently_verified.get("test") is not True:
        raise VerificationError("test payment required")
    if not isinstance(status, str) or status not in PENDING | {"succeeded", "canceled"}:
        raise VerificationError("unknown payment status")
    if independently_verified.get("status") != status:
        return "pending"
    if status == "succeeded" and independently_verified.get("paid") is not True:
        raise VerificationError("successful payment is not settled")
    confirmation = independently_verified.get("confirmation") or {}
    url = confirmation.get("confirmation_url") or data.get("confirmation_url") or ""
    if url:
        try:
            parsed = urlsplit(url)
        except ValueError as exc:
            raise VerificationError("invalid checkout URL") from exc
        if (
            len(url) > 2048 or parsed.scheme != "https" or parsed.username or parsed.password
            or not parsed.hostname or not (
                parsed.hostname == "yookassa.ru" or parsed.hostname.endswith(".yookassa.ru")
                or parsed.hostname == "yoomoney.ru" or parsed.hostname.endswith(".yoomoney.ru")
            )
        ):
            raise VerificationError("unexpected checkout URL")

    with transaction.atomic():
        # Always lock the order before the payment.
        order = Order.objects.select_for_update().get(pk=order.pk)
        current = Payment.objects.select_for_update().get(pk=payment.pk)
        if current.provider_id and current.provider_id != identifier:
            raise VerificationError("provider ID changed")
        if Payment.objects.filter(provider_id=identifier).exclude(pk=payment.pk).exists():
            raise VerificationError("provider payment already assigned")
        if current.status in {"succeeded", "canceled", "review"}:
            return current.status
        previous = current.status
        current.provider_id = identifier
        current.status = status
        current.checkout_url = (url or current.checkout_url) if status in PENDING else ""
        current.checked_at = timezone.now()
        current.save()
        order.status = "paid" if status == "succeeded" else ("canceled" if status == "canceled" else "pending")
        order.save(update_fields=["status"])
        if status == "succeeded":
            starts_at, expires_at = license_period(order.offer, current.checked_at)
            if expires_at and expires_at <= starts_at:
                raise VerificationError("Payment confirmed after course access ended")
            _, issued = License.objects.get_or_create(order=order, defaults={"starts_at": starts_at, "expires_at": expires_at})
            if issued:
                event = "license.scheduled" if starts_at > current.checked_at else "license.activated"
                emit(order.offer.goal.event.user, event, str(order.pk), {"order_id": str(order.pk)})
        if status in PENDING and url:
            emit(order.offer.goal.event.user, "checkout.created", str(order.pk), {"order_id": str(order.pk)})
        if previous != status:
            if status in {"succeeded", "canceled"}:
                emit(order.offer.goal.event.user, f"payment.{status}", str(order.pk), {"order_id": str(order.pk)})
            emit(order.offer.goal.event.user, "payment.status_changed", f"{order.pk}-{status}",
                 {"order_id": str(order.pk), "status": status})
            audit(order, f"payment_{status}")
    return status


def confirm_snapshot(payment, data, provider):
    return apply_observation(payment, data, provider.read_test_payment(payment_id(data.get("id"))))


def dispatch(order_id, provider):
    with transaction.atomic():
        order = Order.objects.select_for_update().select_related("offer").get(pk=order_id)
        payment, _ = Payment.objects.get_or_create(
            order=order, defaults={"description": f"{ORDER_PREFIX}{order.pk}"},
        )
        if payment.dispatched_at or order.status != "consented":
            return
        policy = BusinessPolicy.objects.select_for_update().get(pk="default")
        tariff = Tariff.objects.select_for_update().get(pk=order.offer.tariff_id)
        try:
            validate_checkout(policy, tariff, order.offer, order.amount, order.currency)
            if tariff.course_id and not course_can_be_sold(tariff.course_id):
                raise ValueError("Course is unavailable")
            if order.consent_at >= order.offer.expires_at:
                raise ValueError("Offer expired before consent")
        except ValueError as exc:
            raise VerificationError("checkout policy rejected") from exc
        payment.dispatched_at = timezone.now()
        payment.status = "uncertain"
        payment.save(update_fields=["dispatched_at", "status"])
        order.status = "confirming"
        order.save(update_fields=["status"])
        audit(order, "create_payment_dispatched")

    # The committed marker prevents a second send even after a crash or timeout.
    data = tool_call(order, "create_payment", provider.create, order.amount, order.currency, payment.description)
    if data.get("status") == "succeeded":
        require_finance_tool("get_payment")
        data = tool_call(order, "get_payment", provider.get, payment_id(data.get("id")))
    return confirm_snapshot(payment, data, provider)


def refresh(order_id, *, recover=False, provider=None):
    provider = provider or YooKassa()
    payment = Payment.objects.select_related("order__offer").get(order_id=order_id)
    if payment.status in {"succeeded", "canceled", "review"}:
        return payment.status
    if payment.provider_id:
        require_finance_tool("get_payment")
        data = tool_call(payment.order, "get_payment", provider.get, payment.provider_id)
        return confirm_snapshot(payment, data, provider)
    if not recover or not payment.dispatched_at:
        return "uncertain"
    # Allow a request in flight to finish before inspecting the settlement window.
    if timezone.now() - payment.dispatched_at < timedelta(seconds=90):
        return "uncertain"
    require_finance_tool("get_payments_list")
    require_finance_tool("get_payment")
    rows = tool_call(payment.order, "get_payments_list", lambda: list(
        provider.list(payment.dispatched_at - timedelta(minutes=5), timezone.now()),
    ))
    matching_ids = {payment_id(row.get("id")) for row in rows if row.get("description") == payment.description}
    if len(matching_ids) > 1:
        raise VerificationError("multiple provider payments match the order")
    if matching_ids:
        data = tool_call(payment.order, "get_payment", provider.get, matching_ids.pop())
        status = confirm_snapshot(payment, data, provider)
        if Payment.objects.filter(pk=payment.pk, provider_id__isnull=False).exists():
            audit(payment.order, "payment_recovered")
        return status
    return "uncertain"


@transaction.atomic
def review(order_id):
    order = Order.objects.select_for_update().get(pk=order_id)
    if order.status in {"paid", "canceled", "review"}:
        return
    order.status = "review"
    order.save(update_fields=["status"])
    Payment.objects.filter(order=order).update(status="review", checkout_url="")
    audit(order, "manual_review")
