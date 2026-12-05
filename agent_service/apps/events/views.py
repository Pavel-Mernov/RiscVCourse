from django.db import IntegrityError, transaction
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.agents.models import BusinessPolicy
from apps.agents.orchestrator import intake
from apps.agents.policies import agent_enabled
from integrations.riscvcourse.auth import ServiceAuthentication, course_user

from .models import BusinessEvent

COURSE_PATH_REQUEST = "student.course_path_requested"
COURSE_TOPICS = ("memory", "stack")
LEARNING_KINDS = {"student.progress_updated", "submission.completed", COURSE_PATH_REQUEST}
TEACHER_KINDS = {"teacher.contest_created", "teacher.limit_reached"}


class LearningCounts(serializers.Serializer):
    contest_id = serializers.SlugField(max_length=96, required=False)
    assigned = serializers.IntegerField(min_value=1, max_value=10000)
    completed = serializers.IntegerField(min_value=0, max_value=10000)
    attempts = serializers.IntegerField(min_value=0, max_value=100000)

    def validate(self, data):
        if data["completed"] > data["assigned"] or data["attempts"] < data["completed"]:
            raise serializers.ValidationError("Inconsistent learning counts")
        return data


class CoursePathContext(LearningCounts):
    contest_id = serializers.SlugField(max_length=96)
    budget_rub = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    preferred_topic = serializers.ChoiceField(choices=COURSE_TOPICS, required=False)


class TeacherContext(serializers.Serializer):
    contest_id = serializers.SlugField(max_length=96)
    requested_seats = serializers.IntegerField(min_value=1, max_value=500, required=False)


class PlatformEvent(serializers.Serializer):
    key = serializers.SlugField(max_length=96)
    kind = serializers.ChoiceField(choices=sorted(LEARNING_KINDS | TEACHER_KINDS))
    subject = serializers.RegexField(r"^[\x21-\x7e]+$", max_length=128)
    payload = serializers.DictField()

    def validate(self, data):
        kind = data["kind"]
        parser_class = CoursePathContext if kind == COURSE_PATH_REQUEST else (
            LearningCounts if kind in LEARNING_KINDS else TeacherContext
        )
        parser = parser_class(data=data["payload"])
        parser.is_valid(raise_exception=True)
        if set(parser.validated_data) != set(data["payload"]):
            raise serializers.ValidationError("Unexpected payload fields")
        data["payload"] = dict(parser.validated_data)
        if kind == COURSE_PATH_REQUEST:
            data["payload"]["budget_rub"] = str(data["payload"]["budget_rub"])
        return data


@api_view(["POST"])
@authentication_classes([ServiceAuthentication])
@permission_classes([AllowAny])
def platform_event(request):
    parser = PlatformEvent(data=request.data)
    parser.is_valid(raise_exception=True)
    data = parser.validated_data
    mode = "sales" if data["kind"] in LEARNING_KINDS else None
    if data["kind"] == "teacher.limit_reached":
        mode = "team_sales" if data["payload"].get("requested_seats", 1) > 1 else "teacher_sales"
    if data["kind"] == COURSE_PATH_REQUEST and not agent_enabled():
        return Response({"detail": "Подбор курса сейчас недоступен."}, status=503)
    if mode and not BusinessPolicy.objects.filter(pk="default").exists():
        return Response({"detail": "Business policy unavailable"}, status=503)
    try:
        with transaction.atomic():
            buyer = course_user(data["subject"])
            if mode:
                goal = intake(buyer, data["key"], data["payload"], source="riscvcourse", kind=data["kind"], mode=mode)
                return Response({"event_id": goal.event_id, "goal_id": goal.pk}, status=202)
            event, _ = BusinessEvent.objects.get_or_create(
                source="riscvcourse", key=data["key"], defaults={
                    "user": buyer, "kind": data["kind"], "data": data["payload"], "status": "recorded",
                },
            )
            if (event.user_id, event.kind, event.data) != (buyer.pk, data["kind"], data["payload"]):
                raise ValueError("Conflict")
            return Response({"event_id": event.pk, "goal_id": None}, status=202)
    except (IntegrityError, ValueError):
        return Response({"detail": "Event key already used"}, status=409)
