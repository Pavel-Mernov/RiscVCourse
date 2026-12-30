from datetime import date, datetime

import pytest
from rest_framework.test import APIRequestFactory

from apps.commerce import authoring
from apps.commerce.models import Offer, Tariff
from apps.commerce.periods import MOSCOW, license_period


@pytest.mark.django_db
def test_teacher_service_opens_and_closes_course_sales(settings, monkeypatch):
    settings.INTERNAL_SERVICE_TOKEN = "x" * 40
    monkeypatch.setattr(authoring, "course_can_be_sold", lambda course_id: course_id == "memory")
    factory = APIRequestFactory()
    auth = {"HTTP_AUTHORIZATION": f"Service {settings.INTERNAL_SERVICE_TOKEN}"}

    opened = authoring.course_sales(factory.put(
        "/api/internal/authoring/courses/memory/sales/",
        {"active": True, "name": "Память", "description": "Массивы", "amount": "990.00", "days": 30},
        format="json", **auth,
    ), "memory")
    assert opened.status_code == 200
    assert opened.data["active"] is True
    assert opened.data["amount"] == "990.00"
    product = Tariff.objects.get(course_id="memory")
    assert product.segment == Tariff.Segment.STUDENT

    closed = authoring.course_sales(factory.put(
        "/api/internal/authoring/courses/memory/sales/", {"active": False}, format="json", **auth,
    ), "memory")
    assert closed.status_code == 200
    assert closed.data["active"] is False
    product.refresh_from_db()
    assert product.active is False


@pytest.mark.django_db
def test_sales_require_service_auth_and_published_paid_course(settings, monkeypatch):
    settings.INTERNAL_SERVICE_TOKEN = "x" * 40
    factory = APIRequestFactory()
    body = {"active": True, "name": "Память", "amount": "990.00", "days": 30}
    assert authoring.course_sales(factory.put("/sales/", body, format="json"), "memory").status_code == 401

    monkeypatch.setattr(authoring, "course_can_be_sold", lambda _course_id: False)
    response = authoring.course_sales(factory.put(
        "/sales/", body, format="json", HTTP_AUTHORIZATION=f"Service {settings.INTERNAL_SERVICE_TOKEN}",
    ), "memory")
    assert response.status_code == 409


@pytest.mark.parametrize("terms", [
    {"access_months": 0}, {"access_months": 121}, {"access_months": 2, "days": 30},
    {"days": 1, "access_from": "2099-02-01"}, {"access_until": "2000-01-01"},
    {"access_from": "2099-03-01", "access_until": "2099-02-28"},
    {"sale_until": "2099-04-01", "access_until": "2099-03-31"},
    {"sale_until": "2000-01-01", "days": 30},
])
def test_invalid_access_terms(terms):
    serializer = authoring.SalesChange(data={"active": True, "amount": "99.00", **terms})
    assert not serializer.is_valid()


@pytest.mark.django_db
def test_editing_period_replaces_old_terms(settings, monkeypatch):
    settings.INTERNAL_SERVICE_TOKEN = "x" * 40
    monkeypatch.setattr(authoring, "course_can_be_sold", lambda _: True)
    product = Tariff.objects.create(course_id="memory", code="memory", name="Память", amount=99, days=30, duration_hours=72)
    for terms in (
        {"access_months": 6, "sale_until": "2098-08-31"},
        {"access_from": "2099-02-01", "access_until": "2099-02-28"},
        {"access_until": "2099-03-31"}, {"days": 14},
    ):
        result = authoring.course_sales(APIRequestFactory().put(
            "/sales/", {"active": True, "amount": "99", **terms}, format="json",
            HTTP_AUTHORIZATION=f"Service {settings.INTERNAL_SERVICE_TOKEN}",
        ), "memory")
        assert result.status_code == 200
        product.refresh_from_db()
        assert product.duration_hours is None
        assert result.data == {**terms, "active": True, "configured": True, "amount": "99.00",
                               "currency": "RUB", "days": terms.get("days", 0)}


@pytest.mark.parametrize(("year", "last_day"), [(2028, 29), (2029, 28)])
def test_calendar_month_uses_last_available_day_in_moscow(year, last_day):
    paid = datetime(year, 1, 31, 1, 30, tzinfo=MOSCOW)
    offer = Offer(catalog_snapshot={"access_months": 1}, days=0)
    assert license_period(offer, paid) == (paid, paid.replace(month=2, day=last_day))
    fixed = Offer(catalog_snapshot={"access_until": date(year, 2, last_day).isoformat()}, days=0)
    assert license_period(fixed, paid) == (paid, datetime(year, 3, 1, tzinfo=MOSCOW))
