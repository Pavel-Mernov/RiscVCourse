"""Read-only course recommendations backed by the published platform catalog."""

from decimal import Decimal
from re import findall, fullmatch

import httpx
from rest_framework import serializers
from rest_framework.decorators import api_view, throttle_classes
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

from integrations.deepseek.client import PlannerUnavailable, choose
from integrations.riscvcourse.client import RiscVCourseClient

from .catalog import supported_for_sale
from .models import Tariff


class AdvisorRate(UserRateThrottle):
    rate = "8/hour"


class AdvisorQuestion(serializers.Serializer):
    question = serializers.CharField(max_length=320)
    budget_rub = serializers.DecimalField(max_digits=9, decimal_places=2, min_value=0, required=False)


def published_candidates(platform_courses, budget):
    paid = {
        product.course_id: product
        for product in Tariff.objects.filter(
            active=True, segment=Tariff.Segment.STUDENT,
            product_type=Tariff.ProductType.ACCESS, currency="RUB", amount__gt=0,
        ).exclude(course_id="")
        if supported_for_sale(product)
    }
    candidates = []
    for course in platform_courses:
        if not isinstance(course, dict) or course.get("is_active") is not True:
            continue
        course_id, title = course.get("id"), course.get("title")
        if not isinstance(course_id, str) or not fullmatch(r"[a-zA-Z0-9_-]{1,96}", course_id):
            continue
        if not isinstance(title, str) or not title.strip():
            continue
        is_paid = course.get("paid_access") is True
        product = paid.get(course_id) if is_paid else None
        if is_paid and product is None:
            continue
        amount = product.amount if product else Decimal("0")
        if budget is not None and amount > budget:
            continue
        candidates.append({
            "course_id": course_id, "title": title,
            "description": str(course.get("description") or (product.description if product else "")),
            "amount": str(amount), "currency": "RUB",
        })
    return candidates


@api_view(["POST"])
@throttle_classes([AdvisorRate])
def course_advisor(request):
    form = AdvisorQuestion(data=request.data)
    form.is_valid(raise_exception=True)
    question = form.validated_data["question"]
    budget = form.validated_data.get("budget_rub")
    try:
        with RiscVCourseClient() as platform:
            candidates = published_candidates(platform.contests(), budget)
    except (httpx.HTTPError, ValueError):
        return Response({"detail": "Каталог курсов временно недоступен."}, status=503)

    if not candidates:
        return Response({"message": "В каталоге пока нет доступных курсов в рамках запроса.", "course": None})

    words = set(findall(r"\w{3,}", question.casefold()))
    candidates.sort(key=lambda item: (
        -len(words.intersection(findall(r"\w{3,}", (item["title"] + " " + item["description"]).casefold()))),
        Decimal(item["amount"]), item["title"].casefold(),
    ))
    shortlist = {f"course_{index}": item for index, item in enumerate(candidates[:5], 1)}
    tools = {
        key: f'{item["title"][:60]} — {item["description"][:75]}. {item["amount"]} RUB.'
        for key, item in shortlist.items()
    }
    tools["no_offer"] = "No listed course fits the learning goal or a clarification is needed."
    context = {
        "learning_goal": question,
        "budget_rub": str(budget) if budget is not None else None,
    }
    try:
        selected = shortlist.get(choose(context, tools))
    except PlannerUnavailable:
        return Response({"detail": "ИИ-помощник временно недоступен. Курсы можно выбрать в каталоге."}, status=503)

    if selected is None:
        return Response({"message": "Уточните тему или опыт. Например, какие задания вы уже умеете решать?", "course": None})
    return Response({"message": "Вот курс, который подходит под ваш запрос.", "course": selected})
