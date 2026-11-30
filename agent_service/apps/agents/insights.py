from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.commerce.models import Tariff
from apps.memory.models import AgentMemory
from integrations.riscvcourse.auth import ServiceAuthentication

from .models import AgentGoal
from .tool_registry import SEGMENTS


class DeltaAuthentication(ServiceAuthentication):
    scheme = "Delta"
    setting = "DELTA_SERVICE_TOKEN"
    source = "delta"


class InsightSerializer(serializers.Serializer):
    cohort = serializers.ChoiceField(choices=["new", "active", "returning", "educator", "institution"])
    conversion_band = serializers.ChoiceField(choices=["low", "medium", "high", "unknown"], required=False)
    recommended_tariff = serializers.SlugField(max_length=40, required=False)
    ttl_hours = serializers.IntegerField(min_value=1, max_value=168, default=24)

    def validate(self, attrs):
        if set(self.initial_data) - set(self.fields):
            raise serializers.ValidationError("Unknown insight field")
        return attrs


def insight_for(goal):
    insight = AgentMemory.objects.filter(
        user_id=goal.event.user_id, key=f"delta:{goal.pk}", source_goal_id=goal.pk,
        expires_at__gt=timezone.now(),
    ).first()
    if insight is None:
        return {}
    return {field: insight.data[field] for field in ("cohort", "conversion_band", "recommended_tariff")
            if field in insight.data}


@api_view(["GET", "PUT"])
@authentication_classes([DeltaAuthentication])
@permission_classes([AllowAny])
def goal_insight(request, pk):
    if not settings.DELTA_SERVICE_TOKEN:
        raise NotFound
    goal = AgentGoal.objects.filter(pk=pk).select_related("event").first()
    if goal is None:
        raise NotFound
    if request.method == "GET":
        fields = ("assigned", "completed", "attempts", "requested_seats")
        features = {name: goal.event.data[name] for name in fields if type(goal.event.data.get(name)) is int}
        return Response({"goal_id": goal.pk, "mode": goal.mode, "features": features})
    serializer = InsightSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    payload = dict(serializer.validated_data)
    if recommended := payload.get("recommended_tariff"):
        if not Tariff.objects.filter(code=recommended, segment=SEGMENTS.get(goal.mode), active=True).exists():
            raise serializers.ValidationError({"recommended_tariff": "Active tariff in the goal segment required"})
    expires_at = timezone.now() + timedelta(hours=payload.pop("ttl_hours"))
    AgentMemory.objects.update_or_create(user_id=goal.event.user_id, key=f"delta:{goal.pk}", defaults={
        "kind": "semantic", "scope": "user", "data": payload, "source_goal": goal, "expires_at": expires_at,
    })
    return Response({"goal_id": goal.pk, "expires_at": expires_at})
