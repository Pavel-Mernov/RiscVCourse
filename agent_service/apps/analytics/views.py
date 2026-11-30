from datetime import UTC, timedelta

from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.response import Response

from apps.agents.insights import DeltaAuthentication

from . import cohorts, recovery
from .models import RecoveryStrategy
from .strategy import recommendation, set_strategy


class ReportParams(serializers.Serializer):
    start = serializers.DateTimeField(default_timezone=UTC)
    end = serializers.DateTimeField(default_timezone=UTC)
    followup_hours = serializers.IntegerField(min_value=1, max_value=168, default=48)

    def validate(self, data):
        if data["end"] <= data["start"] or data["end"] - data["start"] > timedelta(days=90):
            raise serializers.ValidationError("Choose a report period of up to 90 days")
        if data["end"] > timezone.now():
            raise serializers.ValidationError("The cohort end must not be in the future")
        return data


class CohortParams(ReportParams):
    source = serializers.ChoiceField(choices=["chiplab", "riscvcourse"], required=False)


class RecoveryParams(ReportParams):
    experiment = serializers.SlugField(max_length=48)


def generate(query, serializer, report):
    params = serializer(data=query)
    params.is_valid(raise_exception=True)
    try:
        return Response(report(**params.validated_data))
    except cohorts.CohortTooLarge as exc:
        raise ValidationError(str(exc)) from exc


@api_view(["GET"])
@permission_classes([IsAdminUser])
def cohort_report(request):
    return generate(request.query_params, CohortParams, cohorts.report)


@api_view(["GET"])
@permission_classes([IsAdminUser])
def recovery_report(request):
    return generate(request.query_params, RecoveryParams, recovery.report)


class StrategyParams(RecoveryParams):
    apply = serializers.BooleanField(default=False)

    def validate(self, data):
        if data["apply"] is True and self.initial_data.get("apply") is not True:
            raise serializers.ValidationError("Use explicit JSON true to apply a strategy")
        return super().validate(data)


@api_view(["GET", "POST", "DELETE"])
@permission_classes([IsAdminUser])
def recovery_strategy(request):
    if request.method == "GET":
        saved = RecoveryStrategy.objects.filter(pk="default").first()
        return Response({"mode": saved.mode if saved else RecoveryStrategy.Mode.REMINDER,
                         "evidence": saved.evidence if saved else {}})
    if request.method == "DELETE":
        saved = set_strategy(request.user, RecoveryStrategy.Mode.REMINDER, {})
        return Response({"mode": saved.mode, "evidence": saved.evidence})
    serializer = StrategyParams(data=request.data)
    serializer.is_valid(raise_exception=True)
    params = dict(serializer.validated_data)
    apply = params.pop("apply")
    try:
        evidence = recommendation(**params)
    except cohorts.CohortTooLarge as exc:
        raise ValidationError(str(exc)) from exc
    if apply and not evidence["recommended_mode"]:
        return Response({**evidence, "applied": False}, status=409)
    if apply:
        set_strategy(request.user, evidence["recommended_mode"], evidence)
    return Response({**evidence, "applied": apply})


@api_view(["GET"])
@authentication_classes([DeltaAuthentication])
@permission_classes([AllowAny])
def delta_recovery_report(request):
    return generate(request.query_params, RecoveryParams, recovery.report)
