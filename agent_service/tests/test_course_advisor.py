from contextlib import nullcontext
from types import SimpleNamespace

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.commerce import course_advisor
from apps.commerce.models import Tariff


@pytest.mark.django_db
def test_advisor_only_quotes_active_platform_courses_with_a_published_price(monkeypatch, django_user_model):
    cache.clear()
    user = django_user_model.objects.create_user(username="advice-reader")
    paid = Tariff.objects.create(code="stack", name="Стек", course_id="stack", amount="490.00", days=0)
    Tariff.objects.create(code="draft", name="Черновик", course_id="draft", amount="30.00", days=0, active=False)
    courses = [
        {"id": "intro", "title": "Основы", "is_active": True},
        {"id": "stack", "title": "Стек", "is_active": True, "paid_access": True},
        {"id": "draft", "title": "Черновик", "is_active": True, "paid_access": True},
        {"id": "hidden", "title": "Скрытый", "is_active": False},
    ]
    monkeypatch.setattr(course_advisor, "RiscVCourseClient", lambda: nullcontext(SimpleNamespace(contests=lambda: courses)))

    def select(context, tools):
        assert all("Черновик" not in value and "Скрытый" not in value for value in tools.values())
        title = "Стек" if context["budget_rub"] == "500.00" else "Основы"
        return next(key for key, value in tools.items() if value.startswith(title))

    monkeypatch.setattr(course_advisor, "choose", select)
    client = APIClient()
    assert client.post("/api/course-advisor/", {"question": "Хочу изучить стек"}, format="json").status_code == 401
    client.force_authenticate(user)
    for budget, course_id, amount in [("500.00", "stack", str(paid.amount)), ("100.00", "intro", "0")]:
        result = client.post("/api/course-advisor/", {"question": "Хочу изучить стек", "budget_rub": budget}, format="json")
        assert result.status_code == 200
        assert result.data["course"]["course_id"] == course_id
        assert result.data["course"]["amount"] == amount
