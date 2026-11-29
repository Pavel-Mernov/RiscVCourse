from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.agents.models import AgentGoal, AgentTask, BusinessPolicy
from apps.agents.orchestrator import claim, run_one
from apps.commerce.models import Offer, Order, Tariff
from apps.events.models import BusinessEvent
from apps.licenses.models import License
from apps.memory.models import AgentMemory
from apps.payments.models import Payment, ReconciliationIssue
from apps.payments.reconciliation import reconcile
from config.authentication import issue_token
from integrations.yookassa import ProviderUnavailable

pytestmark = pytest.mark.django_db(transaction=True)


class PaymentResponses:
    """Test double for provider boundaries used only by pytest."""

    def __init__(self):
        self.identifier = str(uuid4())
        self.status = "pending"
        self.amount = Decimal("99.00")
        self.currency = "RUB"
        self.description = ""
        self.sent = 0
        self.unreachable = False
        self.test_mode = True

    def verify_test_shop(self):
        if not self.test_mode:
            from integrations.yookassa import VerificationError
            raise VerificationError("test proof failed")

    def create(self, amount, currency, description):
        self.sent += 1
        self.amount, self.currency, self.description = amount, currency, description
        if self.unreachable:
            raise ProviderUnavailable("response lost")
        return self.get(self.identifier)

    def get(self, identifier):
        assert identifier == self.identifier
        result = {
            "id": identifier, "status": self.status, "description": self.description,
            "amount": {"value": str(self.amount), "currency": self.currency},
        }
        if self.status == "pending":
            result["confirmation_url"] = "https://yoomoney.ru/checkout/test"
        return result

    def read_test_payment(self, identifier):
        return {**self.get(identifier), "test": self.test_mode, "paid": self.status == "succeeded"}

    def list(self, start, end):
        yield self.get(self.identifier)


@pytest.fixture
def lifecycle(monkeypatch):
    policy = BusinessPolicy.objects.create(
        name="default", max_amount=Decimal("200"), checkout_enabled=True, recovery_minutes=1,
    )
    Tariff.objects.create(code="week", name="RISC-V week", amount=Decimal("99"), days=7)
    user = get_user_model().objects.create_user(username="student")
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {issue_token(user)}")
    provider = PaymentResponses()
    monkeypatch.setattr("apps.agents.orchestrator.YooKassa", lambda: provider)
    monkeypatch.setattr("apps.payments.services.YooKassa", lambda: provider)
    monkeypatch.setattr("apps.agents.orchestrator.choose", lambda context, tools: next(reversed(tools))
                        if "offer_0" in tools else "remind")
    return client, provider, user, policy


def advance(task, steps=1):
    for _ in range(steps):
        AgentTask.objects.filter(pk=task.pk).update(due_at=timezone.now())
        leased = claim(task.pk)
        assert leased is not None
        run_one(leased)
    task.refresh_from_db()


def get_offer(client):
    signal = {"key": "unit-42", "completed": 2, "assigned": 5, "attempts": 5}
    goal_id = client.post("/api/v1/signals/", signal, format="json").data["goal_id"]
    assert client.post("/api/v1/signals/", signal, format="json").data["goal_id"] == goal_id
    assert client.post("/api/v1/signals/", {**signal, "attempts": 6}, format="json").status_code == 409
    task = AgentTask.objects.get(goal_id=goal_id)
    advance(task, 6)
    offer = Offer.objects.get(goal_id=goal_id)
    assert client.get(f"/api/v1/goals/{goal_id}/").data["status"] == "awaiting_consent"
    return task, offer


def accept(client, offer):
    return client.post(f"/api/v1/offers/{offer.pk}/consent/", {
        "accepted": True, "amount": "99.00", "currency": "RUB",
    }, format="json")


def test_sales_recovery_and_repeat_delivery(lifecycle):
    client, provider, user, _ = lifecycle
    task, offer = get_offer(client)
    assert provider.sent == 0
    assert client.post(f"/api/v1/offers/{offer.pk}/consent/", {
        "accepted": False, "amount": "99.00", "currency": "RUB",
    }, format="json").status_code == 400
    assert client.post(f"/api/v1/offers/{offer.pk}/consent/", {
        "accepted": True, "amount": "0.10", "currency": "RUB",
    }, format="json").status_code == 409
    response = accept(client, offer)
    assert response.status_code == 202
    order_id = response.data["order_id"]
    Order.objects.filter(pk=order_id).update(consent_at=timezone.now() - timedelta(minutes=2))
    assert accept(client, offer).data["order_id"] == order_id
    advance(task)
    assert client.get(f"/api/v1/orders/{order_id}/").data["checkout_url"]
    advance(task)
    assert BusinessEvent.objects.filter(user=user, kind="checkout_reminder").count() == 1
    advance(task, 2)
    assert BusinessEvent.objects.filter(user=user, kind="checkout_reminder").count() == 1
    provider.status = "succeeded"
    advance(task, 3)
    reconcile(provider)
    reconcile(provider)
    assert provider.sent == 1
    assert License.objects.filter(order_id=order_id).count() == 1
    assert client.get("/api/v1/licenses/").data[0]["order_id"] == order_id
    assert AgentMemory.objects.get(user=user).data["outcome"] == "succeeded"


def test_ambiguous_create_is_reconciled_without_resend(lifecycle):
    client, provider, _, _ = lifecycle
    task, offer = get_offer(client)
    order_id = accept(client, offer).data["order_id"]
    provider.unreachable = True
    advance(task)
    assert Payment.objects.get(order_id=order_id).status == "uncertain"
    assert task.failures == 1
    assert provider.sent == 1
    reconcile(provider)
    assert Payment.objects.get(order_id=order_id).provider_id == provider.identifier
    provider.status = "succeeded"
    advance(task, 3)
    assert provider.sent == 1
    assert Order.objects.get(pk=order_id).status == "paid"


@pytest.mark.parametrize("field, invalid", [("currency", "USD"), ("amount", Decimal("98")), ("description", "wrong")])
def test_reconciliation_cannot_activate_mismatched_payment(lifecycle, field, invalid):
    client, provider, _, _ = lifecycle
    task, offer = get_offer(client)
    order_id = accept(client, offer).data["order_id"]
    advance(task, 2)
    provider.status = "succeeded"
    setattr(provider, field, invalid)
    advance(task)
    assert Order.objects.get(pk=order_id).status == "review"
    assert not License.objects.exists()


def test_test_shop_proof_blocks_dispatch(lifecycle):
    client, provider, _, _ = lifecycle
    task, offer = get_offer(client)
    order_id = accept(client, offer).data["order_id"]
    provider.test_mode = False
    advance(task)
    assert provider.sent == 0
    assert Order.objects.get(pk=order_id).status == "review"


def test_ownership_guards(lifecycle):
    client, _, _, _ = lifecycle
    _, offer = get_offer(client)
    order_id = accept(client, offer).data["order_id"]
    stranger = get_user_model().objects.create_user(username="other")
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {issue_token(stranger)}")
    assert accept(client, offer).status_code == 404
    assert client.get(f"/api/v1/orders/{order_id}/").status_code == 404
    assert client.get(f"/api/v1/goals/{offer.goal_id}/").status_code == 404
    assert client.get("/api/v1/analytics/").status_code == 403
    assert APIClient().post("/api/v1/signals/", {}).status_code == 401


def test_stale_lease_can_be_recovered_without_committing_old_work(lifecycle):
    client, _, _, _ = lifecycle
    _, offer = get_offer(client)
    accept(client, offer)
    task = AgentTask.objects.get(goal=offer.goal)
    old_claim = claim(task.pk)
    assert claim(task.pk) is None
    AgentTask.objects.filter(pk=task.pk).update(leased_until=timezone.now() - timedelta(seconds=1))
    new_claim = claim(task.pk)
    assert new_claim.lease != old_claim.lease
    from apps.agents.orchestrator import commit_step
    commit_step(old_claim, "canceled")
    assert AgentTask.objects.get(pk=task.pk).lease == new_claim.lease
    run_one(new_claim)
    assert AgentGoal.objects.get(pk=offer.goal_id).status == "checkout"


def test_reconcile_reports_orphans_and_mismatches(lifecycle):
    client, provider, user, _ = lifecycle
    task, offer = get_offer(client)
    order_id = accept(client, offer).data["order_id"]
    advance(task)
    provider.status = "succeeded"
    provider.currency = "USD"
    reconcile(provider)
    assert Order.objects.get(pk=order_id).status == "review"
    assert ReconciliationIssue.objects.filter(order_id=order_id, kind="mismatch").count() == 1
    provider.description = f"CHIPLAB order {uuid4()}"
    reconcile(provider)
    reconcile(provider)
    assert ReconciliationIssue.objects.filter(kind="orphan").count() == 1
    assert not License.objects.exists()
    user.is_staff = True
    user.save(update_fields=["is_staff"])
    assert client.get("/api/v1/analytics/").data["reconciliation_issues"] == 2
    assert len(client.get("/api/v1/reconciliation/").data) == 2


def test_concurrent_checkout_dispatches_once(lifecycle):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import connection, connections

    from apps.payments.services import dispatch

    if connection.vendor != "postgresql":
        pytest.skip("Requires PostgreSQL row locks")
    client, provider, _, _ = lifecycle
    _, offer = get_offer(client)
    order_id = accept(client, offer).data["order_id"]
    barrier = Barrier(2, timeout=10)

    def send():
        try:
            barrier.wait()
            return dispatch(order_id, provider)
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = [executor.submit(send) for _ in range(2)]
        assert {result.result(timeout=15) for result in results} == {None, "pending"}
    assert provider.sent == 1
