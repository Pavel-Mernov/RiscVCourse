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


class VerifiedSubject(serializers.Serializer):
    subject = serializers.RegexField(r"^[\x21-\x7e]+$", max_length=128)
    contest_id = serializers.SlugField(max_length=96, required=False)


class SeatChange(VerifiedSubject):
    actor = serializers.RegexField(r"^[\x21-\x7e]+$", max_length=128)
    action = serializers.ChoiceField(choices=["grant", "revoke"])

    def validate(self, data):
        if not data.get("contest_id"):
            raise serializers.ValidationError("contest_id is required")
        return data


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
    eligible = Q(order__offer__goal__event__user=member, order__offer__seat_capacity=1)
    if contest := data.get("contest_id"):
        eligible |= Q(seats__member=member, order__offer__contest_id=contest)
    active = License.objects.filter(eligible, expires_at__gt=timezone.now(), order__status="paid").values_list(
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
        capacity = license_.order.offer.seat_capacity
        member = existing_course_user(data["subject"])
        existing = LicenseSeat.objects.filter(license=license_, member=member).first() if member else None
        used = license_.seats.count()
        if data["action"] == "grant" and existing is None:
            if used >= capacity:
                return Response({"detail": "No seats available"}, status=409)
            member = member or course_user(data["subject"])
            LicenseSeat.objects.create(license=license_, member=member)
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
