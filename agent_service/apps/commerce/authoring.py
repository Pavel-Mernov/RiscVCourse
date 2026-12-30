"""Service-authenticated sales controls used by the course authoring UI."""

from datetime import date
from decimal import Decimal
from hashlib import sha256

from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from integrations.riscvcourse.auth import ServiceAuthentication

from .catalog import calendar_terms, course_can_be_sold
from .models import Tariff
from .periods import today


class SalesChange(serializers.Serializer):
    active = serializers.BooleanField()
    name = serializers.CharField(max_length=100, required=False)
    description = serializers.CharField(max_length=240, allow_blank=True, required=False)
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"), required=False)
    days = serializers.IntegerField(min_value=1, max_value=3650, required=False)
    access_months = serializers.IntegerField(min_value=1, max_value=120, required=False)
    access_from = serializers.DateField(required=False)
    access_until = serializers.DateField(required=False)
    sale_until = serializers.DateField(required=False)

    def validate(self, values):
        if not values["active"]:
            return values
        if "amount" not in values or sum(key in values for key in ("days", "access_months", "access_until")) != 1:
            raise serializers.ValidationError("Укажите цену и один вариант срока доступа.")
        start, end, cutoff = (values.get(key) for key in ("access_from", "access_until", "sale_until"))
        if start and (not end or start > end):
            raise serializers.ValidationError("Дата начала доступа не может быть позже даты окончания.")
        if any(day and (day < today() or day == date.max) for day in (end, cutoff)):
            raise serializers.ValidationError("Проверьте даты окончания продаж и доступа. Укажите сегодня или будущую дату.")
        if cutoff and end and cutoff > end:
            raise serializers.ValidationError("Продажи должны завершиться не позже окончания доступа.")
        return values


def sales_data(product):
    if product is None:
        return {"configured": False, "active": False, "amount": None, "currency": "RUB", "days": 30}
    return {
        "configured": True, "active": product.active and (product.sale_until or product.access_until or date.max) >= today(),
        "amount": str(product.amount), **calendar_terms(product),
        **({"duration_hours": product.duration_hours} if product.duration_hours else {}),
        "currency": product.currency, "days": product.days,
    }


@api_view(["GET", "PUT"])
@authentication_classes([ServiceAuthentication])
@permission_classes([AllowAny])
def course_sales(request, course_id):
    if request.auth != "riscvcourse":
        return Response({"detail": "Требуется сервисная авторизация."}, status=401)
    product = Tariff.objects.filter(course_id=course_id).first()
    if request.method == "GET":
        return Response(sales_data(product))

    serializer = SalesChange(data=request.data)
    if not serializer.is_valid():
        errors = serializer.errors
        detail = errors.get("non_field_errors", ["Проверьте цену, срок доступа и формат дат."])[0]
        return Response({"detail": detail}, status=400)
    values = serializer.validated_data
    if not values["active"]:
        if product is not None and product.active:
            product.active = False
            product.revision += 1
            product.save(update_fields=["active", "revision"])
        return Response(sales_data(product))

    if not course_can_be_sold(course_id):
        return Response({"detail": "Сначала сделайте курс активным и включите доступ после покупки."}, status=409)
    name = values.get("name") or (product.name if product else "")
    if not name.strip():
        return Response({"detail": "Название курса обязательно."}, status=400)
    code = "course-" + sha256(course_id.encode()).hexdigest()[:26]
    with transaction.atomic():
        product = Tariff.objects.select_for_update().filter(course_id=course_id).first()
        if product is None:
            product = Tariff(course_id=course_id, code=code, name=name.strip()[:100])
        product.name = name.strip()[:100]
        product.description = values.get("description", product.description)[:240]
        product.amount = values["amount"]
        product.days = values.get("days", 0)
        product.duration_hours = None
        product.access_months = values.get("access_months")
        product.access_from = values.get("access_from")
        product.access_until = values.get("access_until")
        product.sale_until = values.get("sale_until")
        product.segment = Tariff.Segment.STUDENT
        product.product_type = Tariff.ProductType.ACCESS
        product.seat_capacity = 1
        product.currency = "RUB"
        product.active = True
        if product.pk:
            product.revision += 1
        product.save()
    return Response(sales_data(product))
