from django.conf import settings
from django.db import OperationalError, connection
from django.http import JsonResponse
from django.urls import path
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.response import Response

from apps.agents import goals as goal_views
from apps.agents import views as agent_views
from apps.agents.authoring import authoring_draft
from apps.agents.insights import goal_insight, pending_insights
from apps.agents.models import AgentAction, AgentGoal, BusinessPolicy
from apps.agents.orchestrator import intake
from apps.agents.policies import CheckoutPolicyRejected
from apps.agents.tutor.views import task_tutor
from apps.analytics import views as analytics_views
from apps.analytics.services import metrics
from apps.commerce import authoring as commerce_authoring
from apps.commerce import views as commerce_views
from apps.commerce.course_advisor import course_advisor
from apps.commerce.models import Offer, Order
from apps.commerce.pricing_views import catalog, catalog_item, preview, pricing_policy
from apps.commerce.services import StudentPurchaseUnavailable, consent
from apps.events.models import BusinessEvent
from apps.events.views import LearningCounts, platform_event
from apps.licenses import views as license_views
from apps.licenses.models import License
from apps.payments.models import ReconciliationIssue
from apps.payments.views import order_evidence


class LearningSignal(LearningCounts):
    key = serializers.SlugField(max_length=96)


class Consent(serializers.Serializer):
    accepted = serializers.BooleanField()
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    currency = serializers.ChoiceField(choices=["RUB"])

    def validate_accepted(self, accepted):
        if accepted is not True or self.initial_data.get("accepted") is not True:
            raise serializers.ValidationError("Explicit buyer consent is required")
        return accepted


def health(request):
    return JsonResponse({"status": "ok"})


@api_view(["GET"])
@permission_classes([AllowAny])
def ready(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except OperationalError:
        return Response({"status": "database_unavailable"}, status=503)
    return Response({"status": "ready"})


@api_view(["POST"])
def signals(request):
    if not request.user.is_staff and not settings.DEMO_AUTH_ENABLED:
        return Response({"detail": "Use the authenticated course event channel"}, status=403)
    return create_goal(request)


def create_goal(request):
    serializer = LearningSignal(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = dict(serializer.validated_data)
    key = data.pop("key")
    if not BusinessPolicy.objects.filter(pk="default").exists():
        return Response({"detail": "Business policy is unavailable"}, status=503)
    try:
        goal = intake(request.user, key, data)
    except ValueError:
        return Response({"detail": "Signal key already used"}, status=status.HTTP_409_CONFLICT)
    return Response({"goal_id": goal.pk, "status": goal.status}, status=status.HTTP_202_ACCEPTED)


@api_view(["GET"])
def goal_detail(request, pk):
    goal = AgentGoal.objects.filter(pk=pk, event__user=request.user).first()
    if not goal:
        raise NotFound
    offer = Offer.objects.filter(goal=goal).select_related("tariff").first()
    return Response({
        "id": goal.pk, "status": goal.status, "mode": goal.mode, "paused": goal.agenttask.paused,
        "offer": {
            "id": offer.pk, "tariff": offer.tariff.code, "amount": str(offer.amount),
            "currency": offer.currency, "days": offer.days, "base_amount": str(offer.base_amount or offer.amount),
            "discount_percent": str(offer.discount_percent), "seat_capacity": offer.seat_capacity,
            "segment": offer.segment,
            "rationale": offer.rationale, "expires_at": offer.expires_at, "product": offer.catalog_snapshot,
        } if offer else None,
        "actions": list(goal.actions.order_by("-id").values("phase", "action", "details", "created_at")[:100]),
    })


@api_view(["POST"])
def accept_offer(request, pk):
    serializer = Consent(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    try:
        order, created = consent(pk, request.user, data["amount"], data["currency"])
    except Offer.DoesNotExist:
        raise NotFound from None
    except CheckoutPolicyRejected:
        offer = Offer.objects.select_related("goal__agenttask").filter(pk=pk, goal__event__user=request.user).first()
        if offer:
            AgentAction.objects.create(goal=offer.goal, task=offer.goal.agenttask, agent="finance", phase="checkout",
                                       action="policy_violation_attempt", outcome="blocked")
        return Response({"detail": "Offer or consent terms are unavailable"}, status=409)
    except StudentPurchaseUnavailable as exc:
        return Response({"detail": str(exc)}, status=409)
    except (ValueError, BusinessPolicy.DoesNotExist):
        return Response({"detail": "Offer or consent terms are unavailable"}, status=409)
    return Response({"order_id": order.pk, "status": order.status}, status=202 if created else 200)


@api_view(["GET"])
def order_detail(request, pk):
    order = Order.objects.filter(pk=pk, offer__goal__event__user=request.user).select_related(
        "payment", "license",
    ).first()
    if not order:
        raise NotFound
    payment = getattr(order, "payment", None)
    license_ = getattr(order, "license", None)
    return Response({
        "id": order.pk, "status": order.status, "amount": str(order.amount), "currency": order.currency,
        "checkout_url": payment.checkout_url if payment and order.status == "pending" else "",
        "license_expires_at": license_.expires_at if license_ else None,
    })


@api_view(["GET"])
def licenses(request):
    records = License.objects.unexpired().filter(order__offer__goal__event__user=request.user).values("order_id", "issued_at", "starts_at", "expires_at", "order__offer__seat_capacity",
             "order__offer__contest_id", "order__offer__segment", "order__offer__catalog_snapshot")
    return Response(list(records[:100]))


@api_view(["GET"])
def reminders(request):
    events = BusinessEvent.objects.filter(user=request.user, kind="checkout_reminder").order_by("-id")
    return Response(list(events.values("key", "data", "created_at")[:100]))


@api_view(["GET"])
@permission_classes([IsAdminUser])
def analytics(request):
    return Response(metrics())


@api_view(["GET"])
@permission_classes([IsAdminUser])
def reconciliation_issues(request):
    issues = ReconciliationIssue.objects.order_by("-last_seen_at").values(
        "key", "kind", "order_id", "created_at", "last_seen_at",
    )
    return Response(list(issues[:100]))


@api_view(["GET", "POST"])
@permission_classes([IsAdminUser])
def operator_goal(request):
    return goal_views.list_goals(request) if request.method == "GET" else create_goal(request)


urlpatterns = [
    path("healthz", health),
    path("api/health/", ready),
    path("api/agents/status/", agent_views.agent_status),
    path("api/agents/goals/", operator_goal),
    path("api/agents/goals/<int:pk>/", goal_views.configure_goal),
    path("api/agents/start/", agent_views.agent_start),
    path("api/agents/stop/", agent_views.agent_stop),
    path("api/agents/tasks/", agent_views.tasks),
    path("api/agents/actions/", agent_views.actions),
    path("api/agents/orders/<uuid:pk>/evidence/", order_evidence),
    path("api/agents/metrics/", analytics),
    path("api/agents/pricing/preview/", preview),
    path("api/agents/pricing/policy/", pricing_policy),
    path("api/agents/pricing/catalog/", catalog),
    path("api/agents/pricing/catalog/<slug:code>/", catalog_item),
    path("api/goals/<int:pk>/", goal_detail),
    path("api/goals/<int:pk>/explanation/", goal_views.explain_goal),
    path("api/courses/", commerce_views.courses),
    path("api/course-advisor/", course_advisor),
    path("api/courses/<slug:course_id>/select/", commerce_views.choose_course),
    path("api/courses/<slug:course_id>/recommend/", commerce_views.recommend_course),
    path("api/courses/<slug:course_id>/access/", license_views.course_access),
    path("api/tariffs/", commerce_views.tariffs),
    path("api/commerce/impressions/", commerce_views.record_impression),
    path("api/tariffs/<slug:code>/select/", commerce_views.choose_tariff),
    path("api/offers/", commerce_views.offers),
    path("api/offers/<uuid:pk>/accept/", accept_offer),
    path("api/offers/<uuid:pk>/decline/", commerce_views.decline_offer),
    path("api/orders/", commerce_views.orders),
    path("api/orders/<uuid:pk>/", order_detail),
    path("api/payments/", commerce_views.payments),
    path("api/licenses/", licenses),
    path("api/analytics/overview/", analytics),
    path("api/analytics/cohorts/", analytics_views.cohort_report),
    path("api/analytics/recovery/", analytics_views.recovery_report),
    path("api/agents/strategy/recovery/", analytics_views.recovery_strategy),
    path("api/internal/events/", platform_event),
    path("api/internal/authoring/draft/", authoring_draft),
    path("api/internal/authoring/courses/<slug:course_id>/sales/", commerce_authoring.course_sales),
    path("api/internal/task-tutor/", task_tutor),
    path("api/internal/analytics/goals/", pending_insights),
    path("api/internal/analytics/experiments/recovery/", analytics_views.delta_recovery_report),
    path("api/internal/analytics/goals/<int:pk>/", goal_insight),
    path("api/internal/licenses/entitlements/", license_views.entitlements),
    path("api/internal/licenses/features/", license_views.check_feature),
    path("api/internal/licenses/usage/", license_views.use_feature),
    path("api/internal/licenses/<uuid:order_id>/seats/", license_views.change_seat),
    path("readyz", ready),
    path("api/v1/signals/", signals),
    path("api/v1/goals/<int:pk>/", goal_detail),
    path("api/v1/offers/<uuid:pk>/consent/", accept_offer),
    path("api/v1/orders/<uuid:pk>/", order_detail),
    path("api/v1/licenses/", licenses),
    path("api/v1/reminders/", reminders),
    path("api/v1/analytics/", analytics),
    path("api/v1/reconciliation/", reconciliation_issues),
]
