from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.agents.models import AgentAction
from integrations.riscvcourse.auth import ServiceAuthentication, course_user, existing_course_user

from .models import License, LicenseSeat
from .usage import consume_feature, feature_access


class VerifiedSubject(serializers.Serializer):
    subject = serializers.RegexField(r"^[\x21-\x7e]+$", max_length=128)
    contest_id = serializers.SlugField(max_length=96, required=False)


class SeatChange(VerifiedSubject):
    actor = serializers.RegexField(r"^[\x21-\x7e]+$", max_length=128)
    action = serializers.ChoiceField(choices=["grant", "revoke"])
    seat_role = serializers.ChoiceField(choices=LicenseSeat.Role.choices, default=LicenseSeat.Role.STUDENT)

    def validate(self, data):
        if not data.get("contest_id"):
            raise serializers.ValidationError("contest_id is required")
        return data


@api_view(["GET"])
def course_access(request, course_id):
    purchased = License.objects.filter(
        order__offer__goal__event__user=request.user, order__offer__contest_id=course_id,
        order__offer__catalog_snapshot__course_id=course_id,
    )
    data = {"course_id": course_id, "allowed": purchased.active().exists()}
    if not data["allowed"]:
        scheduled = purchased.unexpired().filter(starts_at__gt=timezone.now()).order_by("starts_at")
        terms = scheduled.values_list("order__offer__catalog_snapshot", flat=True).first()
        if terms and terms.get("access_from") and terms.get("access_until"):
            data["scheduled"] = {"access_from": terms["access_from"], "access_until": terms["access_until"]}
    return Response(data, headers={"Cache-Control": "private, no-store"})


@api_view(["POST"])
@authentication_classes([ServiceAuthentication])
@permission_classes([AllowAny])
def entitlements(request):
    serializer = VerifiedSubject(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    member = existing_course_user(data["subject"])
    if member is None:
        return Response({"active": False, "segments": []})
    eligible = Q(order__offer__goal__event__user=member, order__offer__contest_id="") & ~Q(order__offer__segment="university")
    if contest := data.get("contest_id"):
        eligible |= Q(seats__member=member, order__offer__contest_id=contest)
    active = License.objects.active().filter(eligible, expires_at__isnull=False).values_list(
        "order__offer__segment", flat=True,
    ).distinct()
    segments = sorted(active)
    return Response({"active": bool(segments), "segments": segments})


@api_view(["POST"])
@authentication_classes([ServiceAuthentication])
@permission_classes([AllowAny])
def change_seat(request, order_id):
    serializer = SeatChange(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    actor = existing_course_user(data["actor"])
    if actor is None:
        raise NotFound
    with transaction.atomic():
        license_ = License.objects.select_for_update().filter(
            order_id=order_id, order__status="paid", expires_at__gt=timezone.now(),
            order__offer__goal__event__user=actor,
            order__offer__seat_capacity__gt=1, order__offer__contest_id=data["contest_id"],
        ).select_related("order__offer__goal").first()
        if license_ is None:
            raise NotFound
        role = data["seat_role"]
        offer = license_.order.offer
        capacity = offer.catalog_snapshot.get("teacher_capacity", 0) if role == LicenseSeat.Role.TEACHER else offer.seat_capacity
        member = existing_course_user(data["subject"])
        existing = LicenseSeat.objects.filter(license=license_, member=member).first() if member else None
        if existing and existing.role != role:
            return Response({"detail": "Member already has a seat with a different role"}, status=409)
        used = license_.seats.filter(role=role).count()
        if data["action"] == "grant" and existing is None:
            if used >= capacity:
                return Response({"detail": "No seats available"}, status=409)
            member = member or course_user(data["subject"])
            LicenseSeat.objects.create(license=license_, member=member, role=role)
            audit_seat(license_, "team_seat_granted")
            used += 1
        elif data["action"] == "revoke" and existing:
            existing.delete()
            audit_seat(license_, "team_seat_revoked")
            used -= 1
        return Response({"capacity": capacity, "used": used})


def audit_seat(license_, action):
    goal = license_.order.offer.goal
    AgentAction.objects.create(goal=goal, task=goal.agenttask, action=action, agent="commerce", phase="license")



class FeatureCheck(VerifiedSubject):
    feature = serializers.SlugField(max_length=40)


class UsageRequest(FeatureCheck):
    request_key = serializers.SlugField(max_length=96)


@api_view(["POST"])
@authentication_classes([ServiceAuthentication])
@permission_classes([AllowAny])
def check_feature(request):
    serializer = FeatureCheck(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    member = existing_course_user(data["subject"])
    wallets = feature_access(member, data["feature"], data.get("contest_id"))
    if wallets is None:
        return Response({"allowed": True, "remaining": None})
    return Response({"allowed": bool(wallets), "remaining": sum(balance for _, balance in wallets)})


@api_view(["POST"])
@authentication_classes([ServiceAuthentication])
@permission_classes([AllowAny])
def use_feature(request):
    serializer = UsageRequest(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    user = course_user(data["subject"])
    try:
        allowed, remaining = consume_feature(user, data["feature"], data["request_key"], data.get("contest_id"))
    except ValueError as exc:
        return Response({"detail": str(exc)}, status=409)
    return Response({"allowed": allowed, "remaining": remaining}, status=200 if allowed else 409)
