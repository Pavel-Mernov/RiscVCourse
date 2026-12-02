from datetime import timedelta
from decimal import Decimal
from io import StringIO

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from apps.agents.models import BusinessPolicy
from apps.commerce.models import Tariff
from apps.commerce.pricing import PricingRejected, calculate, expected_profit
from apps.events.models import BusinessEvent


def test_commission_rounding_and_feasible_floor():
    arguments = {
        "base_amount": Decimal("490"), "unit_cost": Decimal("120"), "discount_percent": Decimal("10"),
        "max_discount_percent": Decimal("15"), "min_margin_percent": Decimal("50"), "commission_rate": Decimal("3.5"),
    }
    quote = calculate(**arguments)
    assert quote.amount == Decimal("441.00")
    assert quote.commission == Decimal("15.44")
    assert quote.margin_amount == Decimal("305.56")
    assert quote.minimum_price == Decimal("258.07")
    assert expected_profit(quote, Decimal("0.5"), Decimal("0.01")) == Decimal("152.77")
    with pytest.raises(PricingRejected):
        calculate(**{**arguments, "min_margin_percent": Decimal("72")})
    with pytest.raises(PricingRejected):
        calculate(**{**arguments, "min_margin_percent": Decimal("98")})
    with pytest.raises(PricingRejected):
        calculate(**{**arguments, "unit_cost": None})


@pytest.mark.django_db
def test_catalog_seed_preserves_existing_products_and_policy(monkeypatch):
    old = Tariff.objects.create(code="student-pro", name="Existing", amount=Decimal("410"), days=30)
    monkeypatch.setattr("integrations.riscvcourse.client.RiscVCourseClient.contests", lambda self: [
        {"id": "asm-paid", "title": "Assembly", "is_active": True, "paid_access": True},
        {"id": "asm-free", "title": "Free", "is_active": True},
    ])
    for _ in range(2):
        call_command("seed_product_catalog", "--initialize-policy", "10000", stdout=StringIO())
    assert Tariff.objects.count() == 2
    old.refresh_from_db()
    assert old.amount == Decimal("410") and old.active
    draft = Tariff.objects.get(course_id="asm-paid")
    assert not draft.active and draft.amount == 0 and draft.days == 0
    assert BusinessPolicy.objects.get(pk="default").min_margin_percent == Decimal("50")


@pytest.mark.django_db
def test_free_usage_consumes_once_without_an_order_and_resets_by_month(settings):
    from apps.commerce.models import Order
    from apps.licenses.models import UsageDebit

    settings.KEYCLOAK_ISSUER = "https://keycloak.example.test/realms/course"
    settings.INTERNAL_SERVICE_TOKEN = "w" * 32
    settings.PRICING_ENABLED_FEATURES = ("ai_hints",)
    Tariff.objects.create(code="free", name="Free", amount=0, days=0, segment=Tariff.Segment.FREE,
                          product_type=Tariff.ProductType.FREE, usage_limits={"ai_hints": 1})
    client = APIClient()
    auth = {"HTTP_AUTHORIZATION": f"Service {settings.INTERNAL_SERVICE_TOKEN}"}
    buyer = {"subject": "demo-learner", "feature": "ai_hints"}
    check, use = "/api/internal/licenses/features/", "/api/internal/licenses/usage/"
    assert client.post(check, buyer, format="json").status_code == 401
    assert client.post(check, buyer, format="json", **auth).data == {"allowed": True, "remaining": 1}
    first = {**buyer, "request_key": "hint-1"}
    assert client.post(use, first, format="json", **auth).data == {"allowed": True, "remaining": 0}
    assert client.post(use, first, format="json", **auth).status_code == 200
    assert client.post(use, {**first, "contest_id": "another"}, format="json", **auth).status_code == 409
    assert client.post(use, {**buyer, "request_key": "hint-2"}, format="json", **auth).status_code == 409
    past = timezone.localdate().replace(day=1) - timedelta(days=1)
    UsageDebit.objects.update(free_period=past.replace(day=1))
    assert client.post(use, {**buyer, "request_key": "hint-3"}, format="json", **auth).status_code == 200
    assert not Order.objects.exists()


@pytest.mark.django_db
def test_activation_requires_enabled_features_and_impressions_are_idempotent(settings):
    from config.authentication import issue_token

    operator = get_user_model().objects.create_user(username="operator", is_staff=True)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {issue_token(operator)}")
    BusinessPolicy.objects.create(name="default", max_amount=500)
    tariff = {"name": "Practice", "amount": "99.00", "days": 1, "features": ["extended_tasks"], "active": True}
    endpoint = "/api/agents/pricing/catalog/lab-pass/"
    assert client.put(endpoint, tariff, format="json").status_code == 400
    settings.PRICING_ENABLED_FEATURES = ("extended_tasks",)
    assert client.put(endpoint, tariff, format="json").status_code == 200
    quote = client.post("/api/tariffs/lab-pass/select/").data
    other = get_user_model().objects.create_user(username="not-the-owner")
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {issue_token(other)}")
    impression = "/api/commerce/impressions/"
    assert client.post(impression, {"kind": "offer.displayed", "target": quote["id"]}, format="json").status_code == 404
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {issue_token(operator)}")
    for _ in range(2):
        assert client.post(impression, {"kind": "offer.displayed", "target": quote["id"]}, format="json").status_code == 204
    assert BusinessEvent.objects.filter(kind="offer.displayed").count() == 1
