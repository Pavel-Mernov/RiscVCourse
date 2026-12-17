"""Service-authenticated sales controls used by the course authoring UI."""

from decimal import Decimal
from hashlib import sha256

from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from integrations.riscvcourse.auth import ServiceAuthentication

from .catalog import course_can_be_sold
from .models import Tariff


class SalesChange(serializers.Serializer):
    active = serializers.BooleanField()
    name = serializers.CharField(max_length=100, required=False)
    description = serializers.CharField(max_length=240, allow_blank=True, required=False)
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"), required=False)
    days = serializers.IntegerField(min_value=1, max_value=3650, required=False)

    def validate(self, values):
        if values["active"] and ("amount" not in values or "days" not in values):
            raise serializers.ValidationError("Для открытия продаж укажите цену и срок доступа.")
        return values


def sales_data(product):
    if product is None:
        return {"configured": False, "active": False, "amount": None, "currency": "RUB", "days": 30}
    return {
        "configured": True, "active": product.active, "amount": str(product.amount),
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
    serializer.is_valid(raise_exception=True)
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
        product.days = values["days"]
        product.segment = Tariff.Segment.STUDENT
        product.product_type = Tariff.ProductType.ACCESS
        product.seat_capacity = 1
        product.currency = "RUB"
        product.active = True
        if product.pk:
            product.revision += 1
        product.save()
    return Response(sales_data(product))
