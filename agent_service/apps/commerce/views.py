from hashlib import sha256
from uuid import UUID

from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.agents.models import BusinessPolicy
from apps.agents.orchestrator import intake
from apps.agents.policies import agent_enabled
from apps.events.dispatcher import emit
from apps.events.models import BusinessEvent
from apps.payments.models import Payment

from .catalog import terms
from .models import Offer, Order, Tariff
from .pricing import PricingRejected
from .services import StudentPurchaseUnavailable, decline, select_tariff


def price_rows(queryset):
    result = []
    for row in queryset[:100]:
        if "base_amount" in row:
            row["base_amount"] = str(row["base_amount"] if row["base_amount"] is not None else row["amount"])
            row["discount_percent"] = str(row["discount_percent"])
        row["amount"] = str(row["amount"])
        result.append(row)
    return result


@api_view(["GET"])
def tariffs(request):
    if not settings.LEGACY_PRODUCT_SALES_ENABLED:
        return Response([])
    result = Tariff.objects.filter(active=True).order_by("amount", "id").values(
        "code", "name", "description", "amount", "currency", "days", "segment", "seat_capacity",
        "product_type", "duration_hours", "teacher_capacity", "features", "usage_limits",
    )
    return Response(price_rows(result))


@api_view(["GET"])
@permission_classes([AllowAny])
def courses(request):
    products = Tariff.objects.filter(active=True, segment=Tariff.Segment.STUDENT).exclude(course_id="").order_by("name")
    return Response([
        {"course_id": product.course_id, "code": product.code, "name": product.name, "amount": str(product.amount),
         "currency": product.currency, **terms(product)}
        for product in products[:100]
    ])


@api_view(["GET"])
def offers(request):
    result = Offer.objects.filter(goal__event__user=request.user).order_by("-created_at").values(
        "id", "goal_id", "goal__status", "tariff__code", "amount", "currency", "days", "rationale", "expires_at",
                "segment", "base_amount", "discount_percent", "seat_capacity", "contest_id",
                "goal__agenttask__paused", "goal__event__kind", "catalog_snapshot",
    )
    return Response(price_rows(result))


@api_view(["POST"])
def choose_tariff(request, code):
    return choose(request, code, course=False)


@api_view(["POST"])
def choose_course(request, course_id):
    return choose(request, course_id, course=True)


@api_view(["POST"])
def recommend_course(request, course_id):
    if not Tariff.objects.filter(course_id=course_id, active=True, segment=Tariff.Segment.STUDENT).exists():
        raise NotFound
    if not agent_enabled() or not BusinessPolicy.objects.filter(pk="default").exists():
        return Response({"detail": "Персональные предложения пока недоступны."}, status=503)
    key = sha256(f"{course_id}:{timezone.localdate()}".encode()).hexdigest()
    goal = intake(request.user, key, {"contest_id": course_id, "course_interest": True}, kind="course.interest")
    return Response({"goal_id": goal.pk, "status": goal.status}, status=202)


def choose(request, code, *, course):
    try:
        offer, created = select_tariff(code, request.user, course=course)
    except Tariff.DoesNotExist:
        raise NotFound from None
    except PricingRejected:
        return Response({"detail": "Покупка пока недоступна."}, status=409)
    except ObjectDoesNotExist:
        return Response({"detail": "Каталог ещё не настроен."}, status=409)
    except StudentPurchaseUnavailable as exc:
        return Response({"detail": str(exc)}, status=409)
    return Response({
        "id": str(offer.pk), "tariff": offer.tariff.code, "amount": str(offer.amount),
        "currency": offer.currency, "days": offer.days, "expires_at": offer.expires_at,
        "product": offer.catalog_snapshot, "course_id": offer.catalog_snapshot.get("course_id"),
    }, status=201 if created else 200)


@api_view(["POST"])
def decline_offer(request, pk):
    try:
        decline(pk, request.user)
    except ObjectDoesNotExist:
        raise NotFound from None
    except ValueError:
        return Response({"detail": "Offer is unavailable"}, status=409)
    return Response({"status": "declined"})


@api_view(["GET"])
def orders(request):
    result = Order.objects.filter(offer__goal__event__user=request.user).order_by("-consent_at").values(
        "id", "offer_id", "amount", "currency", "status", "consent_at",
        "offer__contest_id", "offer__catalog_snapshot",
    )
    return Response(price_rows(result))


@api_view(["GET"])
def payments(request):
    result = Payment.objects.filter(order__offer__goal__event__user=request.user).order_by("-pk").values(
        "order_id", "provider_id", "status", "checked_at",
    )
    return Response(list(result[:100]))



class Impression(serializers.Serializer):
    kind = serializers.ChoiceField(choices=["course.viewed", "tariff.viewed", "offer.displayed", "checkout.opened", "recovery.reminder_displayed"])
    target = serializers.SlugField(max_length=96)


@api_view(["POST"])
def record_impression(request):
    serializer = Impression(data=request.data)
    serializer.is_valid(raise_exception=True)
    kind, target = serializer.validated_data["kind"], serializer.validated_data["target"]
    if kind in {"course.viewed", "tariff.viewed"}:
        product_key = {"course_id": target} if kind == "course.viewed" else {"code": target}
        tariff = Tariff.objects.filter(active=True, **product_key).first()
        if tariff is None:
            raise NotFound
        key = f"{tariff.code}-{timezone.localdate().isoformat()}"
        data = {"tariff": tariff.code, **({"course_id": tariff.course_id} if tariff.course_id else {})}
    elif kind == "offer.displayed":
        try:
            offer = Offer.objects.select_related("tariff").filter(pk=UUID(target), goal__event__user=request.user).first()
        except ValueError:
            raise NotFound from None
        if offer is None:
            raise NotFound
        key, data = str(offer.pk), {"tariff": offer.tariff.code}
    elif kind == "checkout.opened":
        try:
            order = Order.objects.filter(
                pk=UUID(target), offer__goal__event__user=request.user, status="pending",
            ).first()
        except ValueError:
            raise NotFound from None
        if order is None or not BusinessEvent.objects.filter(
            user=request.user, kind="checkout.created", key=str(order.pk),
        ).exists():
            raise NotFound
        key, data = str(order.pk), {"offer_id": str(order.offer_id)}
    else:
        reminder = BusinessEvent.objects.filter(user=request.user, kind="checkout_reminder", key=target).first()
        if reminder is None:
            raise NotFound
        key, data = reminder.key, {"order_id": reminder.data.get("order_id")}
    emit(request.user, kind, key, data)
    return Response(status=204)
