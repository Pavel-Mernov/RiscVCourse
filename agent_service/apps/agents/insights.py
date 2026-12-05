from datetime import timedelta
from math import isfinite

from django.db import transaction
from django.db.models import Exists, OuterRef, Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.commerce.catalog import buyer_budget
from apps.commerce.models import Tariff
from apps.memory.models import AgentMemory
from integrations.riscvcourse.auth import ServiceAuthentication

from .models import RUNNABLE, AgentTask, BusinessPolicy
from .tool_registry import SEGMENTS, offer_tools, path_course_ids


class DeltaAuthentication(ServiceAuthentication):
    scheme = "Delta"
    setting = "DELTA_SERVICE_TOKEN"
    source = "delta"


class Probability(serializers.FloatField):
    def to_internal_value(self, data):
        if type(data) is bool:
            raise serializers.ValidationError("Probability must be numeric")
        value = super().to_internal_value(data)
        if not isfinite(value):
            raise serializers.ValidationError("Probability must be finite")
        return value


class InsightSerializer(serializers.Serializer):
    cohort = serializers.ChoiceField(choices=["new", "active", "returning", "educator", "institution"])
    conversion_band = serializers.ChoiceField(choices=["low", "medium", "high", "unknown"], required=False)
    purchase_probability = Probability(min_value=0, max_value=1, required=False)
    churn_probability = Probability(min_value=0, max_value=1, required=False)
    recommended_tariff = serializers.SlugField(max_length=40, required=False)
    recommended_course = serializers.SlugField(max_length=96, required=False)
    ranked_courses = serializers.ListField(child=serializers.SlugField(max_length=96), max_length=10, required=False)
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
    fields = ("cohort", "conversion_band", "purchase_probability", "churn_probability",
              "recommended_tariff", "recommended_course", "ranked_courses")
    return {field: insight.data[field] for field in fields if field in insight.data}


def accepting_insight(task, now):
    return (
        task.goal.status == "open" and not task.paused and task.status in RUNNABLE
        and (task.phase == "observe" or (
            task.phase == "plan" and (task.leased_until is None or task.leased_until <= now)
        ))
    )


def candidate_quotes(goal):
    data = goal.event.data
    policy = BusinessPolicy.objects.filter(pk="default").first()
    if policy is None:
        return []
    candidates = path_course_ids(goal.event.user_id, data["contest_id"], data)
    tools = offer_tools(policy, mode="sales", requested_seats=1, course_candidates=candidates,
                        buyer_max=buyer_budget(data))
    quotes = {}
    for tool in tools.values():
        code = tool.tariff.course_id
        amount = min(tool.quote.amount, quotes[code][1]) if code in quotes else tool.quote.amount
        quotes[code] = (tool.tariff.name, amount)
    return [{"course_id": code, "name": name, "minimum_quote_rub": str(amount)}
            for code, (name, amount) in quotes.items()]


def goal_features(task, now):
    goal = task.goal
    fields = ("assigned", "completed", "attempts", "requested_seats")
    features = {name: goal.event.data[name] for name in fields if type(goal.event.data.get(name)) is int}
    scoped_path = buyer_budget(goal.event.data) is not None
    return {
        "goal_id": goal.pk, "mode": goal.mode, "features": features,
        **({"prerequisite_course_id": goal.event.data["contest_id"], "budget_rub": goal.event.data["budget_rub"],
            "course_candidates": candidate_quotes(goal)}
           if scoped_path else {}),
        **({"preferred_topic": goal.event.data["preferred_topic"]}
           if scoped_path and "preferred_topic" in goal.event.data else {}),
        **({"course_id": goal.event.data["contest_id"]}
           if not scoped_path and goal.mode == "sales" and goal.event.data.get("contest_id") else {}),
        "accepting_insight": accepting_insight(task, now),
        "planning_due_at": task.due_at if task.phase == "plan" else None,
    }


class QueueQuery(serializers.Serializer):
    limit = serializers.IntegerField(min_value=1, max_value=100, default=25)
    scope = serializers.ChoiceField(choices=["continuation"], required=False)


@api_view(["GET"])
@authentication_classes([DeltaAuthentication])
@permission_classes([AllowAny])
def pending_insights(request):
    query = QueueQuery(data=request.query_params)
    query.is_valid(raise_exception=True)
    now = timezone.now()
    fresh = AgentMemory.objects.filter(
        source_goal_id=OuterRef("goal_id"), user_id=OuterRef("goal__event__user_id"),
        key__startswith="delta:", expires_at__gt=now,
    )
    tasks = AgentTask.objects.filter(goal__status="open", status__in=RUNNABLE, paused=False).filter(
        Q(phase="observe") | Q(phase="plan", leased_until__isnull=True) | Q(phase="plan", leased_until__lte=now),
        ~Exists(fresh),
    ).select_related("goal__event").order_by("due_at", "goal_id")
    if query.validated_data.get("scope") == "continuation":
        tasks = tasks.filter(goal__event__kind="student.course_path_requested",
                             goal__event__data__has_key="preferred_topic")
    return Response({"items": [goal_features(task, now) for task in tasks[:query.validated_data["limit"]]]})


@api_view(["GET", "PUT"])
@authentication_classes([DeltaAuthentication])
@permission_classes([AllowAny])
@transaction.atomic
def goal_insight(request, pk):
    tasks = AgentTask.objects.select_related("goal__event")
    if request.method == "PUT":
        tasks = tasks.select_for_update(of=("self",))
    task = tasks.filter(goal_id=pk).first()
    if task is None:
        raise NotFound
    now = timezone.now()
    if request.method == "GET":
        return Response(goal_features(task, now))
    if not accepting_insight(task, now):
        return Response({"detail": "The goal is no longer accepting insights for this planning step"}, status=409)
    goal = task.goal
    serializer = InsightSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    payload = dict(serializer.validated_data)
    if "ranked_courses" in payload:
        if buyer_budget(goal.event.data) is None or {"recommended_tariff", "recommended_course"} & payload.keys():
            raise serializers.ValidationError({"ranked_courses": "Use rankings only for a course path request"})
        ranked = payload["ranked_courses"]
        candidates = {item["course_id"] for item in candidate_quotes(goal)}
        if len(set(ranked)) != len(ranked) or set(ranked) - candidates:
            raise serializers.ValidationError({"ranked_courses": "Use distinct eligible course IDs"})
    if recommended_course := payload.get("recommended_course"):
        course_id = goal.event.data.get("contest_id")
        if goal.mode != "sales" or recommended_course != course_id:
            raise serializers.ValidationError({"recommended_course": "Use the course ID associated with this goal"})
        course = Tariff.objects.filter(course_id=course_id, active=True, segment=Tariff.Segment.STUDENT).first()
        if course is None:
            raise serializers.ValidationError({"recommended_course": "An active paid course is required"})
        if payload.get("recommended_tariff", course.code) != course.code:
            raise serializers.ValidationError({"recommended_tariff": "The catalog item does not match the course"})
        payload["recommended_tariff"] = course.code
    if recommended := payload.get("recommended_tariff"):
        eligible = Tariff.objects.filter(code=recommended, segment=SEGMENTS.get(goal.mode), active=True)
        if goal.mode == "sales":
            eligible = eligible.filter(course_id=goal.event.data.get("contest_id", ""))
        if not eligible.exists():
            raise serializers.ValidationError({"recommended_tariff": "Active tariff in the goal segment required"})
    expires_at = now + timedelta(hours=payload.pop("ttl_hours"))
    AgentMemory.objects.update_or_create(user_id=goal.event.user_id, key=f"delta:{goal.pk}", defaults={
        "kind": "semantic", "scope": "user", "data": payload, "source_goal": goal, "expires_at": expires_at,
    })
    if task.context.pop("awaiting_delta", None):
        task.due_at = now
        task.save(update_fields=["context", "due_at"])
    return Response({"goal_id": goal.pk, "expires_at": expires_at})
