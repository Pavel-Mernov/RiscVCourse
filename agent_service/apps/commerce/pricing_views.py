from decimal import Decimal

from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from apps.agents.models import BusinessPolicy

from .catalog import course_can_be_sold, supported_for_sale
from .models import Tariff
from .pricing import PricingRejected, expected_profit, quote_tariff


class PreviewRequest(serializers.Serializer):
    tariff = serializers.SlugField(max_length=40)
    discount_percent = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=0, max_value=Decimal("99.99"))
    purchase_probability = serializers.DecimalField(max_digits=7, decimal_places=6, min_value=0, max_value=1, required=False)
    operation_cost = serializers.DecimalField(max_digits=12, decimal_places=6, min_value=0, default=Decimal(0))


@api_view(["POST"])
@permission_classes([IsAdminUser])
def preview(request):
    serializer = PreviewRequest(data=request.data)
    serializer.is_valid(raise_exception=True)
    values = serializer.validated_data
    tariff = Tariff.objects.filter(code=values["tariff"]).first()
    policy = BusinessPolicy.objects.filter(pk="default").first()
    if tariff is None or policy is None:
        raise NotFound
    try:
        quote = quote_tariff(policy, tariff, values["discount_percent"], preview=True)
        probability = values.get("purchase_probability")
        expected = expected_profit(quote, probability, values["operation_cost"]) if probability is not None else None
    except PricingRejected as exc:
        return Response({"allowed": False, "reason": str(exc)}, status=422)
    return Response({
        "allowed": True, "active": tariff.active, "entitlements_enabled": supported_for_sale(tariff),
        "commission": str(quote.commission), "commission_rate": str(tariff.commission_rate),
        "unit_cost": str(tariff.unit_cost) if tariff.unit_cost is not None else None,
        "minimum_price": str(quote.minimum_price) if quote.minimum_price is not None else None,
        "expected_profit_simulation": str(expected) if expected is not None else None,
        "currency": tariff.currency, "base_amount": str(quote.base_amount),
        "amount": str(quote.amount), "discount_percent": str(quote.discount_percent),
        "margin_amount": str(quote.margin_amount) if quote.margin_amount is not None else None,
        "margin_percent": str(quote.margin_percent) if quote.margin_percent is not None else None,
    })


class BusinessPricingPolicy(serializers.ModelSerializer):
    allowed_segments = serializers.ListField(
        child=serializers.ChoiceField(choices=Tariff.Segment.choices), max_length=4, required=False,
    )

    class Meta:
        model = BusinessPolicy
        fields = (
            "max_amount", "min_margin_percent", "max_discount_percent", "refusal_cooldown_hours",
            "allow_recovery_discount", "offer_minutes", "reminder_cooldown_hours",
            "max_offers_per_buyer_24h", "max_discount_budget_24h", "allowed_segments", "reminder_limit",
        )
        extra_kwargs = {
            "max_amount": {"min_value": 0},
            "offer_minutes": {"min_value": 1, "max_value": 10080},
            "reminder_limit": {"min_value": 0, "max_value": 1},
            "reminder_cooldown_hours": {"min_value": 24, "max_value": 168},
            "max_discount_budget_24h": {"min_value": 0},
            "min_margin_percent": {"min_value": 0, "max_value": 100},
            "max_discount_percent": {"min_value": 0, "max_value": Decimal("99.99")},
        }


class CatalogTariff(serializers.ModelSerializer):
    course_id = serializers.SlugField(max_length=96, allow_blank=True, required=False)
    prerequisite_course_id = serializers.SlugField(max_length=96, allow_blank=True, required=False)
    features = serializers.ListField(child=serializers.SlugField(max_length=40), max_length=30, required=False)
    usage_limits = serializers.DictField(child=serializers.IntegerField(min_value=1, max_value=100000), required=False)

    class Meta:
        model = Tariff
        fields = (
            "code", "name", "description", "amount", "currency", "days", "segment", "seat_capacity", "course_id",
            "prerequisite_course_id",
            "unit_cost", "max_discount_percent", "active", "product_type", "commission_rate", "minimum_margin",
            "duration_hours", "teacher_capacity", "features", "usage_limits", "revision",
            "access_months", "access_from", "access_until", "sale_until",
        )
        read_only_fields = ("code", "revision", "access_months", "access_from", "access_until", "sale_until")
        extra_kwargs = {
            "amount": {"min_value": 0}, "unit_cost": {"min_value": 0},
            "max_discount_percent": {"min_value": 0, "max_value": Decimal("99.99")},
            "days": {"min_value": 0},
            "duration_hours": {"min_value": 1, "max_value": 87600},
            "commission_rate": {"min_value": 0, "max_value": Decimal("99.99")},
            "minimum_margin": {"min_value": 0, "max_value": 100},
            "teacher_capacity": {"min_value": 0, "max_value": 500}, "seat_capacity": {"min_value": 1, "max_value": 500},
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
        kind = value("product_type")
        course_id = value("course_id")
        if self.instance and self.instance.course_id != course_id:
            raise serializers.ValidationError({"course_id": "Create a new item instead of changing the associated course"})
        prerequisite = value("prerequisite_course_id")
        if prerequisite and (not course_id or course_id == prerequisite):
            raise serializers.ValidationError({"prerequisite_course_id": "Link a different platform course"})
        if course_id:
            if (value("access_months") or value("access_until")) and (value("days") or value("duration_hours")):
                raise serializers.ValidationError("Измените срок подписки в настройках продаж курса.")
            if segment != Tariff.Segment.STUDENT or kind != Tariff.ProductType.ACCESS:
                raise serializers.ValidationError({"course_id": "A course uses individual access"})
            if Tariff.objects.filter(course_id=course_id).exclude(pk=self.instance.pk if self.instance else None).exists():
                raise serializers.ValidationError({"course_id": "This course already has a catalog item"})
            if value("active") and not course_can_be_sold(course_id):
                raise serializers.ValidationError({"course_id": "Publish a platform course with paid access first"})
        if not course_id and segment != Tariff.Segment.FREE and kind != Tariff.ProductType.CONSUMABLE and not (
            value("days") or value("duration_hours")
        ):
            raise serializers.ValidationError("Paid access requires a positive duration")
        if kind == Tariff.ProductType.CONSUMABLE and (
            segment != Tariff.Segment.STUDENT or not value("usage_limits")
            or value("days") or value("duration_hours")
        ):
            raise serializers.ValidationError("A consumable product needs a student usage allowance without expiry")
        if (segment == Tariff.Segment.UNIVERSITY and seats < 2) or (segment in {"free", "student"} and seats != 1):
            raise serializers.ValidationError("Seat capacity does not match the product segment")
        for key in value("usage_limits"):
            serializers.SlugField(max_length=40).run_validation(key)
        draft = Tariff(features=value("features"), usage_limits=value("usage_limits"))
        if value("active") and not supported_for_sale(draft):
            raise serializers.ValidationError("Enable and verify platform support before activating this product")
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
        changed = tariff and any(getattr(tariff, field) != value for field, value in serializer.validated_data.items())
        tariff = serializer.save(code=code, **({"revision": tariff.revision + 1} if changed else {}))
        return Response(CatalogTariff(tariff).data)


@api_view(["GET"])
@permission_classes([IsAdminUser])
def catalog(request):
    tariffs = Tariff.objects.all()
    if request.query_params.get("courses") == "1":
        tariffs = tariffs.exclude(course_id="")
    return Response(CatalogTariff(tariffs.order_by("segment", "amount", "code")[:100], many=True).data)
