from decimal import Decimal

from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from apps.agents.models import BusinessPolicy

from .models import Tariff
from .pricing import PricingRejected, quote_tariff


class PreviewRequest(serializers.Serializer):
    tariff = serializers.SlugField(max_length=40)
    discount_percent = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=0, max_value=Decimal("99.99"))


@api_view(["POST"])
@permission_classes([IsAdminUser])
def preview(request):
    serializer = PreviewRequest(data=request.data)
    serializer.is_valid(raise_exception=True)
    values = serializer.validated_data
    tariff = Tariff.objects.filter(code=values["tariff"], active=True).first()
    policy = BusinessPolicy.objects.filter(pk="default").first()
    if tariff is None or policy is None:
        raise NotFound
    try:
        quote = quote_tariff(policy, tariff, values["discount_percent"])
    except PricingRejected as exc:
        return Response({"allowed": False, "reason": str(exc)}, status=422)
    return Response({
        "allowed": True, "currency": tariff.currency, "base_amount": str(quote.base_amount),
        "amount": str(quote.amount), "discount_percent": str(quote.discount_percent),
        "margin_amount": str(quote.margin_amount) if quote.margin_amount is not None else None,
        "margin_percent": str(quote.margin_percent) if quote.margin_percent is not None else None,
    })


class BusinessPricingPolicy(serializers.ModelSerializer):
    class Meta:
        model = BusinessPolicy
        fields = (
            "max_amount", "min_margin_percent", "max_discount_percent", "refusal_cooldown_hours",
            "allow_recovery_discount",
        )
        extra_kwargs = {
            "max_amount": {"min_value": 0},
            "min_margin_percent": {"min_value": 0, "max_value": 100},
            "max_discount_percent": {"min_value": 0, "max_value": Decimal("99.99")},
        }


class CatalogTariff(serializers.ModelSerializer):
    class Meta:
        model = Tariff
        fields = (
            "code", "name", "description", "amount", "currency", "days", "segment", "seat_capacity",
            "unit_cost", "max_discount_percent", "active",
        )
        read_only_fields = ("code",)
        extra_kwargs = {
            "amount": {"min_value": 0}, "unit_cost": {"min_value": 0},
            "max_discount_percent": {"min_value": 0, "max_value": Decimal("99.99")},
            "days": {"min_value": 1}, "seat_capacity": {"min_value": 1, "max_value": 500},
        }

    def validate(self, attrs):
        def value(name):
            default = getattr(self.instance, name) if self.instance else Tariff._meta.get_field(name).get_default()
            return attrs.get(name, default)

        segment, amount, seats = value("segment"), value("amount"), value("seat_capacity")
        if value("currency") != "RUB":
            raise serializers.ValidationError("Only the RUB catalog is supported")
        if (segment == Tariff.Segment.FREE and amount != 0) or (segment != Tariff.Segment.FREE and amount <= 0):
            raise serializers.ValidationError("Free entries cost zero and paid entries require a positive amount")
        if (segment == Tariff.Segment.UNIVERSITY) != (seats > 1):
            raise serializers.ValidationError("Only University entries are multi-seat")
        return attrs


@api_view(["GET", "PATCH"])
@permission_classes([IsAdminUser])
def pricing_policy(request):
    with transaction.atomic():
        policy = BusinessPolicy.objects.select_for_update().filter(pk="default").first()
        if policy is None:
            raise NotFound
        if request.method == "PATCH":
            serializer = BusinessPricingPolicy(policy, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            policy = serializer.save()
        return Response(BusinessPricingPolicy(policy).data)


@api_view(["GET", "PUT"])
@permission_classes([IsAdminUser])
def catalog_item(request, code):
    code = serializers.SlugField(max_length=40).run_validation(code)
    with transaction.atomic():
        # Serialize writes even for new codes, where the tariff row cannot yet be locked.
        if not BusinessPolicy.objects.select_for_update().filter(pk="default").first():
            raise NotFound
        tariff = Tariff.objects.select_for_update().filter(code=code).first()
        if request.method == "GET":
            if tariff is None:
                raise NotFound
            return Response(CatalogTariff(tariff).data)
        serializer = CatalogTariff(tariff, data=request.data)
        serializer.is_valid(raise_exception=True)
        tariff = serializer.save(code=code)
        return Response(CatalogTariff(tariff).data)


@api_view(["GET"])
@permission_classes([IsAdminUser])
def catalog(request):
    tariffs = Tariff.objects.order_by("segment", "amount", "code")[:100]
    return Response(CatalogTariff(tariffs, many=True).data)
