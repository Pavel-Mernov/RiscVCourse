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
    monkeypatch.setattr("apps.agents.orchestrator.choose", lambda context, tools, **kwargs: next(reversed(tools))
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
    advance(task, 7)
    offer = Offer.objects.get(goal_id=goal_id)
    assert client.get(f"/api/v1/goals/{goal_id}/").data["status"] == "awaiting_consent"
    return task, offer


def accept(client, offer):
    return client.post(f"/api/v1/offers/{offer.pk}/consent/", {
        "accepted": True, "amount": "99.00", "currency": "RUB",
    }, format="json")


def test_catalog_selection_requires_consent_and_keeps_one_open_student_order(lifecycle, settings):
    client, provider, _, _ = lifecycle
    Tariff.objects.create(code="other", name="Longer practice", amount=149, days=30)
    Tariff.objects.create(code="teacher", name="Teacher", amount=99, days=30, segment=Tariff.Segment.TEACHER)
    url = "/api/tariffs/week/select/"
    assert APIClient().post(url).status_code == 401
    assert client.post("/api/tariffs/teacher/select/").status_code == 404

    chosen = client.post(url, {"amount": "0.01"}, format="json")
    assert chosen.status_code == 201
    assert chosen.data["amount"] == "99.00"
    assert client.post(url).data["id"] == chosen.data["id"]
    assert not Order.objects.exists() and provider.sent == 0

    offer = Offer.objects.get(pk=chosen.data["id"])
    assert offer.goal.agenttask.status == "WAITING_APPROVAL"
    other = client.post("/api/tariffs/other/select/")
    other_offer = Offer.objects.get(pk=other.data["id"])
    unrelated = APIClient()
    unrelated.credentials(HTTP_AUTHORIZATION=f"Bearer {issue_token(get_user_model().objects.create_user(username='other'))}")
    assert accept(unrelated, offer).status_code == 404

    settings.PAYMENTS_ENABLED = False
    assert accept(client, offer).status_code == 409
    settings.PAYMENTS_ENABLED = True
    order = accept(client, offer)
    assert order.status_code == 202
    assert accept(client, offer).data["order_id"] == order.data["order_id"]
    assert client.post(f"/api/offers/{other_offer.pk}/accept/", {
        "accepted": True, "amount": "149.00", "currency": "RUB",
    }, format="json").status_code == 409

    task = AgentTask.objects.get(goal=offer.goal)
    advance(task)
    assert provider.sent == 1
    provider.status = "succeeded"
    reconcile(provider)
    assert License.objects.filter(order_id=order.data["order_id"]).count() == 1
    assert client.post("/api/tariffs/week/select/").status_code == 409
    assert client.post(f"/api/offers/{other_offer.pk}/accept/", {
        "accepted": True, "amount": "149.00", "currency": "RUB",
    }, format="json").status_code == 409

    # Expiry emits one event and releases the buyer to confirm a separate renewal.
    from workers.tasks import record_expired_licenses
    now = timezone.now()
    License.objects.filter(order_id=order.data["order_id"]).update(expires_at=now)
    record_expired_licenses(now)
    record_expired_licenses(now)
    assert BusinessEvent.objects.filter(kind="license.expired").count() == 1
    assert client.post(url).status_code == 201


def test_catalog_quote_is_refreshed_after_price_change(lifecycle):
    client, _, _, _ = lifecycle
    path = "/api/tariffs/week/select/"
    old_offer = client.post(path).data
    Tariff.objects.filter(code="week").update(amount=Decimal("105.00"))
    new_offer = client.post(path).data
    assert new_offer["amount"] == "105.00"
    assert old_offer["id"] != new_offer["id"]
    assert accept(client, Offer.objects.get(pk=old_offer["id"])).status_code == 409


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
    assert AgentMemory.objects.get(user=user, key="sales_summary").data["outcome"] == "succeeded"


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


def test_explicit_decline_never_dispatches(lifecycle):
    client, provider, _, _ = lifecycle
    task, offer = get_offer(client)
    endpoint = f"/api/offers/{offer.pk}/decline/"
    assert client.post(endpoint).status_code == 200
    assert client.post(endpoint).status_code == 200
    assert accept(client, offer).status_code == 409
    task.refresh_from_db()
    assert task.status == "CANCELLED"
    assert provider.sent == 0


@pytest.mark.parametrize("change", ["switch", "allowlist", "margin", "expiry"])
def test_server_checkout_policy(lifecycle, settings, change):
    client, provider, _, policy = lifecycle
    _, offer = get_offer(client)
    if change == "switch":
        settings.PAYMENTS_ENABLED = False
    elif change == "allowlist":
        policy.operations = ["get_payment"]
        policy.save()
    elif change == "margin":
        policy.min_margin_percent = 20
        policy.save()
    else:
        Offer.objects.filter(pk=offer.pk).update(expires_at=timezone.now())
    assert accept(client, offer).status_code == 409
    assert provider.sent == 0


def test_external_failure_persists_retry(lifecycle, monkeypatch):
    from integrations.deepseek import PlannerUnavailable

    client, _, _, _ = lifecycle

    def fail(*args, **kwargs):
        raise PlannerUnavailable("transport unavailable")

    monkeypatch.setattr("apps.agents.orchestrator.choose", fail)
    response = client.post("/api/v1/signals/", {
        "key": "llm-offline", "assigned": 4, "completed": 1, "attempts": 4,
    }, format="json")
    task = AgentTask.objects.get(goal_id=response.data["goal_id"])
    advance(task, 2)
    assert task.status == "RETRYING"
    assert task.failures == 1
    advance(task, 4)
    assert task.status == "FAILED"
    assert not Offer.objects.exists()


def test_unknown_creation_waits_for_finance(lifecycle):
    client, provider, _, _ = lifecycle
    task, offer = get_offer(client)
    provider.unreachable = True
    accept(client, offer)
    advance(task, 5)
    assert provider.sent == 1
    assert not License.objects.exists()


def test_agent_control_requires_owner(lifecycle):
    client, _, user, _ = lifecycle
    assert client.post("/api/agents/stop/").status_code == 403
    user.is_staff = True
    user.save(update_fields=["is_staff"])
    assert client.post("/api/agents/stop/").data == {"enabled": False}
    assert client.get("/api/agents/status/").data["enabled"] is False
    assert client.post("/api/agents/start/").data == {"enabled": True}


def test_budget_reservation_persists_and_blocks_overspend(lifecycle):
    from asgiref.sync import async_to_sync
    from django.conf import settings

    from apps.agents.usage import record_usage, reserve_usage
    from integrations.deepseek import BudgetExceeded

    client, _, _, _ = lifecycle
    _, offer = get_offer(client)
    accept(client, offer)
    task = claim(AgentTask.objects.get(goal=offer.goal).pk)
    reserve = async_to_sync(reserve_usage(task))
    amount = settings.DEEPSEEK_BUDGET_USD
    reserve(amount)
    with pytest.raises(BudgetExceeded):
        reserve(amount)
    async_to_sync(record_usage(task))(amount, 100, 20, 10)
    task.refresh_from_db()
    assert 0 < task.llm_cost_usd < amount
    assert task.llm_committed_usd == task.llm_cost_usd


def test_mcp_preflight_failure_never_dispatches(lifecycle, monkeypatch):
    client, provider, _, _ = lifecycle
    task, offer = get_offer(client)
    accept(client, offer)

    def offline():
        raise ProviderUnavailable("MCP unavailable")

    monkeypatch.setattr(provider, "verify_test_shop", offline)
    advance(task)
    assert task.status == "RETRYING"
    assert provider.sent == 0
    assert not Payment.objects.exists()


def test_no_offer_is_terminal(lifecycle, monkeypatch):
    client, provider, _, _ = lifecycle
    monkeypatch.setattr("apps.agents.orchestrator.choose", lambda *args, **kwargs: "no_offer")
    response = client.post("/api/v1/signals/", {
        "key": "finished-progress", "assigned": 4, "completed": 4, "attempts": 4,
    }, format="json")
    task = AgentTask.objects.get(goal_id=response.data["goal_id"])
    advance(task, 7)
    assert task.status == "COMPLETED"
    assert not Offer.objects.exists()
    assert provider.sent == 0


def test_pricing_preview_is_exact_and_respects_owner_policy(lifecycle):
    client, _, user, policy = lifecycle
    user.is_staff = True
    user.save(update_fields=["is_staff"])
    policy.max_amount = Decimal("490")
    policy.max_discount_percent = Decimal("10")
    policy.min_margin_percent = Decimal("50")
    policy.save()
    Tariff.objects.create(code="student-pro", name="Student Pro", amount=Decimal("490"), days=30,
                          unit_cost=Decimal("120"), max_discount_percent=Decimal("10"))

    endpoint = "/api/agents/pricing/preview/"
    approved = client.post(endpoint, {"tariff": "student-pro", "discount_percent": "10"}, format="json")
    assert approved.status_code == 200
    assert Decimal(approved.data["amount"]) == Decimal("441.00")
    assert Decimal(approved.data["margin_amount"]) == Decimal("321.00")
    assert Decimal(approved.data["margin_percent"]) == Decimal("72.79")
    assert client.post(endpoint, {"tariff": "student-pro", "discount_percent": "11"}, format="json").status_code == 422
    policy.min_margin_percent = Decimal("74")
    policy.save()
    assert client.post(endpoint, {"tariff": "student-pro", "discount_percent": "10"}, format="json").status_code == 422


def test_recovery_offer_waits_for_verified_cancellation_and_requires_new_consent(lifecycle, monkeypatch):
    client, provider, _, policy = lifecycle
    policy.allow_recovery_discount = True
    policy.max_discount_percent = Decimal("10")
    policy.save()
    Tariff.objects.filter(code="week").update(unit_cost=Decimal("50"), max_discount_percent=Decimal("10"))

    def model(context, tools, **kwargs):
        if "offer_0" in tools:
            return "offer_0"
        assert "discount_after_cancel" in tools
        return "discount_after_cancel"

    monkeypatch.setattr("apps.agents.orchestrator.choose", model)
    task, offer = get_offer(client)
    order_id = accept(client, offer).data["order_id"]
    Order.objects.filter(pk=order_id).update(consent_at=timezone.now() - timedelta(minutes=2))
    advance(task, 2)
    assert AgentGoal.objects.count() == 1
    assert Order.objects.get(pk=order_id).amount == Decimal("99.00")

    provider.status = "canceled"
    advance(task)
    replacement = AgentTask.objects.get(goal__event__kind="checkout.retry_discount")
    advance(replacement, 7)
    discounted = Offer.objects.get(goal=replacement.goal)
    assert discounted.amount == Decimal("94.05")
    assert discounted.discount_percent == Decimal("5")
    assert not Order.objects.filter(offer=discounted).exists()
    assert provider.sent == 1


def test_pricing_suppresses_offer_after_recent_refusal(lifecycle):
    client, _, _, _ = lifecycle
    _, offer = get_offer(client)
    assert client.post(f"/api/offers/{offer.pk}/decline/").status_code == 200
    signal = client.post("/api/v1/signals/", {
        "key": "second-lesson", "completed": 1, "assigned": 8, "attempts": 6,
    }, format="json")
    next_task = AgentTask.objects.get(goal_id=signal.data["goal_id"])
    advance(next_task, 7)
    assert not Offer.objects.filter(goal=next_task.goal).exists()
    assert next_task.context["plan"]["reason"] == "refusal_cooldown"


def test_second_goal_does_not_create_a_second_open_offer(lifecycle):
    client, _, _, _ = lifecycle
    _, offer = get_offer(client)
    signal = client.post("/api/v1/signals/", {
        "key": "further-progress", "completed": 2, "assigned": 10, "attempts": 8,
    }, format="json")
    task = AgentTask.objects.get(goal_id=signal.data["goal_id"])
    advance(task, 7)
    assert list(Offer.objects.values_list("pk", flat=True)) == [offer.pk]
    assert task.context["plan"]["reason"] == "existing_offer_or_checkout"


def test_offer_replans_when_server_price_changes_after_model_choice(lifecycle):
    client, _, _, _ = lifecycle
    signal = client.post("/api/v1/signals/", {
        "key": "new-pricing", "assigned": 8, "completed": 2, "attempts": 10,
    }, format="json")
    task = AgentTask.objects.get(goal_id=signal.data["goal_id"])
    advance(task, 3)
    Tariff.objects.filter(code="week").update(amount=Decimal("109.00"))
    advance(task)
    assert task.status == "RETRYING"
    assert task.phase == "plan"
    assert not Offer.objects.filter(goal=task.goal).exists()
    advance(task, 6)
    assert Offer.objects.get(goal=task.goal).amount == Decimal("109.00")


def test_operator_manages_concurrent_goals_without_pausing_checkout(lifecycle):
    client, _, user, _ = lifecycle
    user.is_staff = True
    user.save(update_fields=["is_staff"])
    _, accepted_offer = get_offer(client)
    assert accept(client, accepted_offer).status_code == 202
    assert client.patch(f"/api/agents/goals/{accepted_offer.goal_id}/", {"action": "pause"}, format="json").status_code == 409

    goal_ids = []
    for key in ("new-a", "new-b"):
        result = client.post("/api/v1/signals/", {"key": key, "assigned": 4, "completed": 1, "attempts": 3},
                             format="json")
        goal_ids.append(result.data["goal_id"])
    first, second = [AgentTask.objects.get(goal_id=goal_id) for goal_id in goal_ids]
    assert client.patch(f"/api/agents/goals/{first.goal_id}/", {"action": "pause", "priority": 80},
                        format="json").data["paused"]
    assert claim(first.pk) is None
    assert client.patch(f"/api/agents/goals/{second.goal_id}/", {"priority": 90}, format="json").status_code == 200
    goals = client.get("/api/agents/goals/?mode=sales&state=PENDING").data["items"]
    assert [goal["goal_id"] for goal in goals] == [second.goal_id, first.goal_id]
    assert client.patch(f"/api/agents/goals/{first.goal_id}/", {"action": "resume"}, format="json").status_code == 200
    assert client.patch(f"/api/agents/goals/{first.goal_id}/", {"action": "cancel"}, format="json").data["task_status"] == "CANCELLED"


def test_explanation_and_refusal_memory_use_recorded_facts(lifecycle):
    client, _, user, _ = lifecycle
    _, offer = get_offer(client)
    explanation = client.get(f"/api/goals/{offer.goal_id}/explanation/").data
    assert explanation["reason_code"] == "catalog_choice"
    assert explanation["tariff"] == "week"
    assert any(action["action"] == "plan_validated" for action in explanation["evidence"])
    assert client.post(f"/api/offers/{offer.pk}/decline/").status_code == 200
    assert AgentMemory.objects.get(user=user, key="sales_summary").data["outcome"] == "declined"


def test_operator_applies_and_restores_evidence_based_recovery_strategy(lifecycle, monkeypatch):
    from apps.analytics.strategy import active_mode

    client, _, user, _ = lifecycle
    endpoint = "/api/agents/strategy/recovery/"
    assert client.get(endpoint).status_code == 403
    user.is_staff = True
    user.save(update_fields=["is_staff"])
    end = timezone.now() - timedelta(days=3)
    payload = {"start": (end - timedelta(days=5)).isoformat(), "end": end.isoformat(), "experiment": "pilot"}
    monkeypatch.setattr("apps.analytics.views.recommendation", lambda **kwargs: {"recommended_mode": None})
    assert client.post(endpoint, {**payload, "apply": True}, format="json").status_code == 409
    assert active_mode() == "reminder_policy"

    recommendation = {"recommended_mode": "holdout", "experiment": "pilot"}
    monkeypatch.setattr("apps.analytics.views.recommendation", lambda **kwargs: recommendation)
    assert client.post(endpoint, payload, format="json").data["applied"] is False
    assert client.post(endpoint, {**payload, "apply": True}, format="json").data["applied"] is True
    assert active_mode() == "holdout"
    assert BusinessEvent.objects.filter(kind="recovery.strategy_changed").count() == 1
    assert client.delete(endpoint).data["mode"] == "reminder_policy"


def test_consumable_checkout_does_not_unlock_student_access(lifecycle, settings):
    from apps.analytics.services import tariff_performance
    from apps.licenses.usage import consume_feature
    from integrations.riscvcourse.auth import course_user

    client, provider, original_user, _ = lifecycle
    settings.KEYCLOAK_ISSUER = "https://keycloak.example.test/realms/course"
    settings.INTERNAL_SERVICE_TOKEN = "w" * 32
    settings.PRICING_ENABLED_FEATURES = ("ai_hints",)
    buyer = course_user("buyer-with-booster")
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {issue_token(buyer)}")
    Tariff.objects.create(
        code="booster", name="Hints", amount=99, unit_cost=45, days=0,
        product_type=Tariff.ProductType.CONSUMABLE, usage_limits={"ai_hints": 2},
    )
    quote = client.post("/api/tariffs/booster/select/").data
    offer = Offer.objects.get(pk=quote["id"])
    assert accept(client, offer).status_code == 202
    advance(offer.goal.agenttask)
    provider.status = "succeeded"
    reconcile(provider)
    assert License.objects.get(order__offer=offer).expires_at is None
    assert consume_feature(buyer, "ai_hints", "one") == (True, 1)
    assert consume_feature(original_user, "ai_hints", "one") == (False, 0)
    entitlements = APIClient().post("/api/internal/licenses/entitlements/", {"subject": "buyer-with-booster"},
                                    format="json", HTTP_AUTHORIZATION=f"Service {settings.INTERNAL_SERVICE_TOKEN}")
    assert entitlements.data == {"active": False, "segments": []}
    assert client.post("/api/tariffs/week/select/").status_code == 201
    metrics = next(row for row in tariff_performance() if row["tariff__code"] == "booster")
    assert (metrics["paid"], metrics["known_margin_count"]) == (1, 1)
    assert Decimal(metrics["contribution_profit"]) == Decimal("54.00")


def test_buying_a_course_grants_only_its_lessons_and_allows_other_purchases(lifecycle, monkeypatch):
    from apps.analytics.services import course_sales_funnel

    client, provider, _, _ = lifecycle
    monkeypatch.setattr("integrations.riscvcourse.client.RiscVCourseClient.contest", lambda self, identifier: {
        "id": identifier, "paid_access": True, "is_active": True,
    })
    for code in ("assembly", "memory"):
        Tariff.objects.create(code=code, course_id=code, name=code, amount=99, days=0,
                              unit_cost=30, commission_rate=Decimal("3.5"))
    catalog = APIClient().get("/api/courses/")
    assert catalog.status_code == 200
    assert {item["course_id"] for item in catalog.data} == {"assembly", "memory"}
    assert "unit_cost" not in catalog.data[0]
    assert client.post("/api/tariffs/assembly/select/").status_code == 404
    quote = client.post("/api/courses/assembly/select/")
    assert quote.status_code == 201 and quote.data["course_id"] == "assembly"
    offer = Offer.objects.get(pk=quote.data["id"])
    assert offer.contest_id == "assembly"
    impressions = "/api/commerce/impressions/"
    assert client.post(impressions, {"kind": "offer.displayed", "target": str(offer.pk)}, format="json").status_code == 204
    assert client.get("/api/courses/assembly/access/").data["allowed"] is False

    accepted = accept(client, offer)
    assert accepted.status_code == 202
    opened = {"kind": "checkout.opened", "target": str(accepted.data["order_id"])}
    assert client.post(impressions, opened, format="json").status_code == 404
    assert client.post("/api/courses/assembly/select/").status_code == 409
    assert client.post("/api/courses/memory/select/").status_code == 201
    assert client.get("/api/courses/assembly/access/").data["allowed"] is False
    advance(offer.goal.agenttask)
    for _ in range(2):
        assert client.post(impressions, opened, format="json").status_code == 204
    assert [step["count"] for step in course_sales_funnel()] == [1, 1, 1, 0]
    provider.status = "succeeded"
    reconcile(provider)
    assert License.objects.get(order__offer=offer).expires_at is None
    assert [step["count"] for step in course_sales_funnel()] == [1, 1, 1, 1]
    admin = APIClient()
    admin.credentials(HTTP_AUTHORIZATION=f"Bearer {issue_token(get_user_model().objects.create_user(username='ops', is_staff=True))}")
    trace = admin.get("/api/agents/actions/", {"order_id": accepted.data["order_id"]})
    assert trace.status_code == 200 and trace.data
    assert {row["goal_id"] for row in trace.data} == {offer.goal_id}
    assert any(row["action"] == "mcp_tool" for row in trace.data)
    assert client.get("/api/agents/actions/", {"order_id": accepted.data["order_id"]}).status_code == 403
    proof_url = f"/api/agents/orders/{accepted.data['order_id']}/evidence/"
    assert client.get(proof_url).status_code == 403
    proof = admin.get(proof_url)
    assert proof.status_code == 200
    assert proof.data["confirmed_test_amount"] == "99.00"
    assert proof.data["pricing"]["unit_cost"] == "30.00"
    assert proof.data["pricing"]["commission"] == "3.47"
    assert proof.data["pricing"]["margin_amount"] == "65.53"
    assert proof.data["license"]["active"] is True
    assert proof.data["payment"]["provider_id"] == provider.identifier
    assert "checkout_url" not in proof.data["payment"]
    Tariff.objects.filter(code="assembly").update(unit_cost=80)
    assert admin.get(proof_url).data["pricing"]["unit_cost"] == "30.00"
    assert client.get("/api/courses/assembly/access/").data == {"course_id": "assembly", "allowed": True}
    assert client.get("/api/courses/memory/access/").data["allowed"] is False
    alien = APIClient()
    alien.credentials(HTTP_AUTHORIZATION=f"Bearer {issue_token(get_user_model().objects.create_user(username='alien'))}")
    assert alien.get("/api/courses/assembly/access/").data["allowed"] is False
    assert client.post("/api/courses/assembly/select/").status_code == 409

    memory_quote = client.post("/api/courses/memory/select/")
    memory_offer = Offer.objects.get(pk=memory_quote.data["id"])
    monkeypatch.setattr("integrations.riscvcourse.client.RiscVCourseClient.contest", lambda self, identifier: {
        "id": identifier, "paid_access": True, "is_active": False,
    })
    assert accept(client, memory_offer).status_code == 409
    assert provider.sent == 1


def test_course_presale_grants_only_the_purchased_period(lifecycle, monkeypatch):
    from apps.commerce.periods import midnight, today

    client, provider, _, _ = lifecycle
    monkeypatch.setattr("integrations.riscvcourse.client.RiscVCourseClient.contest", lambda self, identifier: {
        "id": identifier, "paid_access": True, "is_active": True,
    })
    start = today() + timedelta(days=2)
    end = start + timedelta(days=5)
    tariff = Tariff.objects.create(code="term", course_id="term", name="Курс", amount=99, days=0,
                                  access_from=start, access_until=end)
    selected = client.post("/api/courses/term/select/")
    assert selected.data["product"]["access_from"] == start.isoformat()
    offer = Offer.objects.get(pk=selected.data["id"])
    assert accept(client, offer).status_code == 202
    advance(offer.goal.agenttask)
    tariff.access_until = end + timedelta(days=60)
    tariff.save()
    provider.status = "succeeded"
    reconcile(provider)
    license_ = License.objects.get(order__offer=offer)
    assert license_.starts_at == midnight(start)
    assert license_.expires_at == midnight(end + timedelta(days=1))
    upcoming = client.get("/api/courses/term/access/").data
    assert not upcoming["allowed"]
    assert upcoming["scheduled"] == {"access_from": start.isoformat(), "access_until": end.isoformat()}
    assert client.get("/api/v1/licenses/").data[0]["starts_at"] == midnight(start)
    assert client.post("/api/courses/term/select/").status_code == 409
    for instant, allowed in ((license_.starts_at, True), (license_.expires_at - timedelta(seconds=1), True),
                             (license_.expires_at, False)):
        monkeypatch.setattr(timezone, "now", lambda: instant)
        assert client.get("/api/courses/term/access/").data["allowed"] is allowed


def test_sales_cutoff_limits_offer_and_blocks_new_orders(lifecycle, monkeypatch):
    from apps.commerce.periods import midnight, today

    client, _, _, _ = lifecycle
    monkeypatch.setattr("integrations.riscvcourse.client.RiscVCourseClient.contest", lambda self, identifier: {
        "id": identifier, "paid_access": True, "is_active": True,
    })
    last = today()
    deadline = midnight(last + timedelta(days=1))
    Tariff.objects.create(code="term", course_id="term", name="Курс", amount=99, days=0,
                          access_months=3, sale_until=last)
    monkeypatch.setattr(timezone, "now", lambda: deadline - timedelta(seconds=1))
    offer = Offer.objects.get(pk=client.post("/api/courses/term/select/").data["id"])
    assert offer.expires_at == deadline
    assert client.get("/api/courses/").data[0]["access_months"] == 3
    monkeypatch.setattr(timezone, "now", lambda: deadline)
    assert client.get("/api/courses/").data == []
    assert client.post("/api/courses/term/select/").status_code == 409
    assert accept(client, offer).status_code == 409
    assert not Order.objects.exists()


def test_agent_recommends_only_the_requested_course(lifecycle, monkeypatch):
    client, _, _, _ = lifecycle
    monkeypatch.setattr("integrations.riscvcourse.client.RiscVCourseClient.contest", lambda self, identifier: {
        "id": identifier, "paid_access": True, "is_active": True,
    })
    Tariff.objects.create(code="assembly", course_id="assembly", name="Assembly", amount=99, days=0)
    Tariff.objects.create(code="memory", course_id="memory", name="Memory", amount=90, days=0)
    url = "/api/courses/assembly/recommend/"
    intent = client.post(url)
    assert intent.status_code == 202
    assert client.post(url).data["goal_id"] == intent.data["goal_id"]
    task = AgentTask.objects.get(goal_id=intent.data["goal_id"])
    advance(task, 7)
    assert Offer.objects.get(goal=task.goal).contest_id == "assembly"
    assert task.context["plan"]["eligible_tariffs"] == ["assembly"]


def test_roadmap_mvp_recommends_different_courses_with_the_same_budget(lifecycle, settings, monkeypatch):
    from integrations.riscvcourse.auth import course_user

    _, provider, _, _ = lifecycle
    settings.INTERNAL_SERVICE_TOKEN = "s" * 32
    settings.KEYCLOAK_ISSUER = "https://auth.example.test/realms/riscvcourse"
    settings.DELTA_SERVICE_TOKEN = ""
    monkeypatch.setattr("integrations.riscvcourse.client.RiscVCourseClient.contest", lambda self, identifier: {
        "id": identifier, "paid_access": True, "is_active": True,
    })
    for code, previous in [("memory", "intro"), ("stack", "memory")]:
        Tariff.objects.create(code=code, course_id=code, prerequisite_course_id=previous,
                              name=code, amount=99, days=0)
    service = {"HTTP_AUTHORIZATION": f"Service {settings.INTERNAL_SERVICE_TOKEN}"}
    ingress = "/api/internal/events/"

    def request_path(subject, finished_course, budget, key, *, completed=4):
        payload = {"contest_id": finished_course, "assigned": 4, "completed": completed, "attempts": 5,
                   "budget_rub": budget}
        event = {"kind": "student.course_path_requested", "subject": subject, "key": key, "payload": payload}
        response = APIClient().post(ingress, event, format="json", **service)
        assert response.status_code == 202
        task = AgentTask.objects.get(goal_id=response.data["goal_id"])
        advance(task, 7)
        return task

    beginner = request_path("beginner", "intro", "120.00", "beginner-request")
    experienced = request_path("experienced", "memory", "120.00", "experienced-request")
    assert Offer.objects.get(goal=beginner.goal).contest_id == "memory"
    assert Offer.objects.get(goal=experienced.goal).contest_id == "stack"
    insufficient = request_path("low-budget", "intro", "98.99", "budget-request")
    assert insufficient.goal.status == "no_offer"
    assert insufficient.context["plan"]["reason"] == "no_eligible_course"
    assert not Offer.objects.filter(goal=insufficient.goal).exists()
    unfinished = request_path("unfinished", "intro", "120.00", "unfinished-request", completed=2)
    assert not unfinished.context["plan"]["model_called"]
    assert not Offer.objects.filter(goal=unfinished.goal).exists()

    buyer = APIClient()
    user = course_user("beginner")
    buyer.credentials(HTTP_AUTHORIZATION=f"Bearer {issue_token(user)}")
    offer = Offer.objects.get(goal=beginner.goal)
    assert accept(buyer, offer).status_code == 202
    advance(beginner)
    assert provider.sent == 1
    provider.status = "succeeded"
    reconcile(provider)
    assert buyer.get("/api/courses/memory/access/").data["allowed"] is True
    assert buyer.get("/api/courses/stack/access/").data["allowed"] is False


def test_checkout_rechecks_the_buyer_budget(lifecycle):
    from apps.agents.policies import CheckoutPolicyRejected, validate_checkout

    client, _, _, policy = lifecycle
    offer_id = client.post("/api/tariffs/week/select/").data["id"]
    offer = Offer.objects.select_related("tariff", "goal__event").get(pk=offer_id)
    offer.goal.event.data = {**offer.goal.event.data, "budget_rub": "98.99"}
    with pytest.raises(CheckoutPolicyRejected):
        validate_checkout(policy, offer.tariff, offer, offer.amount, offer.currency)
