from datetime import timedelta
from decimal import Decimal, InvalidOperation
from urllib.parse import urlsplit

from django.db import transaction
from django.utils import timezone

from apps.agents.models import AgentAction, BusinessPolicy
from apps.commerce.models import Order, Tariff
from apps.licenses.models import License
from integrations.yookassa import VerificationError, YooKassa, payment_id

from .models import Payment

ORDER_PREFIX = "CHIPLAB order "
PENDING = {"pending", "waiting_for_capture"}


def audit(order, action):
    AgentAction.objects.create(goal=order.offer.goal, phase="finance", action=action)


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
            License.objects.get_or_create(order=order, defaults={
                "expires_at": timezone.now() + timedelta(days=order.offer.days),
            })
        if previous != status:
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
        if (
            not policy.checkout_enabled or not tariff.active or order.currency != "RUB"
            or not 0 < order.amount <= policy.max_amount
            or (order.amount, order.currency) != (order.offer.amount, order.offer.currency)
            or (tariff.amount, tariff.currency, tariff.days) != (order.amount, order.currency, order.offer.days)
            or order.consent_at >= order.offer.expires_at
        ):
            raise VerificationError("checkout policy rejected")
        payment.dispatched_at = timezone.now()
        payment.status = "uncertain"
        payment.save(update_fields=["dispatched_at", "status"])
        order.status = "confirming"
        order.save(update_fields=["status"])
        audit(order, "create_payment_dispatched")

    # The committed marker prevents a second send even after a crash or timeout.
    data = provider.create(order.amount, order.currency, payment.description)
    return confirm_snapshot(payment, data, provider)


def refresh(order_id, *, recover=False, provider=None):
    provider = provider or YooKassa()
    payment = Payment.objects.select_related("order__offer").get(order_id=order_id)
    if payment.status in {"succeeded", "canceled", "review"}:
        return payment.status
    if payment.provider_id:
        return confirm_snapshot(payment, provider.get(payment.provider_id), provider)
    if not recover or not payment.dispatched_at:
        return "uncertain"
    # Allow a request in flight to finish before inspecting the settlement window.
    if timezone.now() - payment.dispatched_at < timedelta(seconds=90):
        return "uncertain"
    rows = list(provider.list(payment.dispatched_at - timedelta(minutes=5), timezone.now()))
    matching_ids = {payment_id(row.get("id")) for row in rows if row.get("description") == payment.description}
    if len(matching_ids) > 1:
        raise VerificationError("multiple provider payments match the order")
    if matching_ids:
        return confirm_snapshot(payment, provider.get(matching_ids.pop()), provider)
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
