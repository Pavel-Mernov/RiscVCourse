from datetime import UTC, timedelta

from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from . import cohorts, recovery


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
