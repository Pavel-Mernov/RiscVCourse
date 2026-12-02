from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from apps.commerce.models import Order

from .models import RUNNABLE, AgentAction, AgentGoal, AgentTask, TaskStatus
from .tool_registry import SEGMENTS

REASONS = {
    "course_path_choice": "Курс продолжает пройденную программу и укладывается в бюджет.",
    "no_eligible_course": "Нет продолжения, подходящего по учебной истории и бюджету.",
    "no_learning_activity": "У пользователя ещё нет учебной активности.",
    "active_entitlement": "Подходящая лицензия уже активна.",
    "existing_offer_or_checkout": "У пользователя уже есть действующее предложение или заказ.",
    "refusal_cooldown": "Действует пауза после отказа покупателя.",
    "no_eligible_tariff": "Серверный каталог не содержит тарифа, удовлетворяющего ограничениям.",
    "model_abstained": "Модель выбрала воздержаться от предложения среди допустимых действий.",
    "model_deferred": "Модель выбрала повторить оценку позже.",
    "catalog_choice": "Модель выбрала тариф и скидку из вариантов, утверждённых серверной политикой.",
    "not_planned": "Выбор ещё не записан.",
}


class GoalQuery(serializers.Serializer):
    mode = serializers.ChoiceField(choices=tuple(SEGMENTS), required=False)
    state = serializers.ChoiceField(choices=TaskStatus.choices, required=False)
    limit = serializers.IntegerField(default=30, min_value=1, max_value=100)


class GoalPatch(serializers.Serializer):
    priority = serializers.IntegerField(min_value=0, max_value=100, required=False)
    action = serializers.ChoiceField(choices=("pause", "resume", "cancel"), required=False)

    def validate(self, data):
        if not data:
            raise serializers.ValidationError("Supply a priority or an action")
        return data


def summarize(task):
    return {
        "goal_id": task.goal_id, "mode": task.goal.mode, "status": task.goal.status,
        "task_status": task.status, "phase": task.phase, "priority": task.priority,
        "paused": task.paused, "due_at": task.due_at,
    }


def list_goals(request):
    serializer = GoalQuery(data=request.query_params)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    tasks = AgentTask.objects.select_related("goal").order_by("-priority", "due_at", "pk")
    if "mode" in data:
        tasks = tasks.filter(goal__mode=data["mode"])
    if "state" in data:
        tasks = tasks.filter(status=data["state"])
    return Response({"items": [summarize(task) for task in tasks[:data["limit"]]]})


@api_view(["PATCH"])
@permission_classes([IsAdminUser])
@transaction.atomic
def configure_goal(request, pk):
    serializer = GoalPatch(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    task = AgentTask.objects.select_for_update(of=("self",)).select_related("goal").filter(goal_id=pk).first()
    if task is None:
        raise NotFound
    action = data.get("action")
    goal = task.goal
    if action:
        if goal.status == "operator_canceled" and action == "cancel":
            return Response(summarize(task))
        if task.status not in (*RUNNABLE, TaskStatus.WAITING_APPROVAL):
            return Response({"detail": "This goal has already finished"}, status=409)
        if Order.objects.filter(offer__goal_id=pk).exists():
            return Response({"detail": "An accepted order must remain in its finance workflow"}, status=409)
        if task.leased_until and task.leased_until > timezone.now():
            return Response({"detail": "The goal is executing a step. Retry after it completes"}, status=409)
        task.paused = action == "pause"
        if action == "cancel":
            task.status = TaskStatus.CANCELLED
            goal.status = "operator_canceled"
            goal.save(update_fields=["status"])
    task.priority = data.get("priority", task.priority)
    task.save(update_fields=["paused", "status", "priority"])
    AgentAction.objects.create(goal=goal, task=task, phase=task.phase, agent="supervisor",
                               action="operator_goal_configured", details=dict(data))
    return Response(summarize(task))


@api_view(["GET"])
def explain_goal(request, pk):
    goals = AgentGoal.objects.filter(pk=pk)
    if not request.user.is_staff:
        goals = goals.filter(event__user=request.user)
    goal = goals.select_related("agenttask").first()
    if goal is None:
        raise NotFound
    plan = goal.agenttask.context.get("plan", {})
    tool = plan.get("tool")
    reason = plan.get("reason")
    if plan.get("ranked_course_ids") and plan.get("tariff"):
        reason = "course_path_choice"
    if reason not in REASONS:
        if tool == "defer_offer":
            reason = "model_deferred"
        elif plan.get("tariff"):
            reason = "catalog_choice"
        elif tool == "no_offer":
            reason = "model_abstained" if plan.get("model_called") else "no_eligible_tariff"
        else:
            reason = "not_planned"
    evidence = list(goal.actions.filter(action__in=[
        "learning_signal_observed", "tool_selected", "offer_deferred", "plan_validated", "offer_created",
        "offer_verified", "replan", "payment_checked", "recovery_evaluated", "outcome_recorded",
    ]).order_by("-pk").values("phase", "action", "outcome", "created_at")[:12])
    return Response({
        "goal_id": goal.pk, "status": goal.status, "reason_code": reason, "reason": REASONS[reason],
        "tool": tool, "tariff": plan.get("tariff"), "discount_percent": plan.get("discount_percent"),
        "delta_hint_used": bool(plan.get("delta_hint_used")), "evidence": evidence,
        **({"ranked_course_ids": plan["ranked_course_ids"]} if "ranked_course_ids" in plan else {}),
    })
