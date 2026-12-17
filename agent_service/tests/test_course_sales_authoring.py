import pytest
from rest_framework.test import APIRequestFactory

from apps.commerce import authoring
from apps.commerce.models import Tariff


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
