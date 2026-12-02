from django.conf import settings
from django.db.models import Count
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from .models import AgentAction, AgentControl, AgentTask
from .policies import agent_enabled


@api_view(["GET"])
@permission_classes([IsAdminUser])
def agent_status(request):
    return Response({
        "enabled": agent_enabled(),
        "enabled_in_environment": settings.AGENT_ENABLED,
        "tasks_by_status": dict(AgentTask.objects.values("status").annotate(n=Count("pk")).values_list("status", "n")),
    })


def set_paused(paused):
    AgentControl.objects.update_or_create(pk="default", defaults={"paused": paused})
    return Response({"enabled": agent_enabled()})


@api_view(["POST"])
@permission_classes([IsAdminUser])
def agent_start(request):
    if not settings.AGENT_ENABLED:
        return Response({"detail": "Agent disabled in deployment configuration"}, status=409)
    return set_paused(False)


@api_view(["POST"])
@permission_classes([IsAdminUser])
def agent_stop(request):
    return set_paused(True)


@api_view(["GET"])
@permission_classes([IsAdminUser])
def tasks(request):
    result = AgentTask.objects.order_by("-pk").values(
        "id", "goal_id", "phase", "status", "failures", "due_at", "steps", "llm_cost_usd",
    )
    return Response([{**row, "llm_cost_usd": str(row["llm_cost_usd"])} for row in result[:100]])


@api_view(["GET"])
@permission_classes([IsAdminUser])
def actions(request):
    result = AgentAction.objects.order_by("-id").values("goal_id", "task_id", "agent", "phase", "action", "outcome", "duration_ms", "cost_usd", "created_at", "details")
    return Response([{**row, "cost_usd": str(row["cost_usd"])} for row in result[:100]])
