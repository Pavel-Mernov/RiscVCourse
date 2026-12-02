from django.core.exceptions import ObjectDoesNotExist
from rest_framework.decorators import api_view
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from apps.payments.models import Payment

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
    result = Tariff.objects.filter(active=True).order_by("amount", "id").values(
        "code", "name", "description", "amount", "currency", "days", "segment", "seat_capacity",
    )
    return Response(price_rows(result))


@api_view(["GET"])
def offers(request):
    result = Offer.objects.filter(goal__event__user=request.user).order_by("-created_at").values(
        "id", "goal_id", "goal__status", "tariff__code", "amount", "currency", "days", "rationale", "expires_at",
                "segment", "base_amount", "discount_percent", "seat_capacity", "contest_id",
                "goal__agenttask__paused", "goal__event__kind",
    )
    return Response(price_rows(result))


@api_view(["POST"])
def choose_tariff(request, code):
    try:
        offer, created = select_tariff(code, request.user)
    except Tariff.DoesNotExist:
        raise NotFound from None
    except PricingRejected:
        return Response({"detail": "Тариф пока недоступен для покупки."}, status=409)
    except ObjectDoesNotExist:
        return Response({"detail": "Каталог ещё не настроен."}, status=409)
    except StudentPurchaseUnavailable as exc:
        return Response({"detail": str(exc)}, status=409)
    return Response({
        "id": str(offer.pk), "tariff": offer.tariff.code, "amount": str(offer.amount),
        "currency": offer.currency, "days": offer.days, "expires_at": offer.expires_at,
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
    )
    return Response(price_rows(result))


@api_view(["GET"])
def payments(request):
    result = Payment.objects.filter(order__offer__goal__event__user=request.user).order_by("-pk").values(
        "order_id", "provider_id", "status", "checked_at",
    )
    return Response(list(result[:100]))
