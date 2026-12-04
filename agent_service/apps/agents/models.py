from django.core.validators import MaxValueValidator
from django.db import models
from django.utils import timezone


class AgentGoal(models.Model):
    event = models.OneToOneField("events.BusinessEvent", on_delete=models.PROTECT)
    constraints = models.JSONField(default=dict)
    mode = models.CharField(max_length=20, default="sales")
    status = models.CharField(max_length=20, default="open")


class TaskStatus(models.TextChoices):
    PENDING = "PENDING"
    PLANNING = "PLANNING"
    EXECUTING = "EXECUTING"
    WAITING_APPROVAL = "WAITING_APPROVAL"
    WAITING_EXTERNAL_EVENT = "WAITING_EXTERNAL_EVENT"
    RETRYING = "RETRYING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"
    NEEDS_REVIEW = "NEEDS_REVIEW"


RUNNABLE = (TaskStatus.PENDING, TaskStatus.PLANNING, TaskStatus.EXECUTING, TaskStatus.WAITING_EXTERNAL_EVENT,
            TaskStatus.RETRYING)


class AgentTask(models.Model):
    goal = models.OneToOneField(AgentGoal, on_delete=models.PROTECT)
    phase = models.CharField(max_length=20, default="observe")
    status = models.CharField(max_length=24, choices=TaskStatus.choices, default=TaskStatus.PENDING)
    created_at = models.DateTimeField(default=timezone.now)
    steps = models.PositiveIntegerField(default=0)
    priority = models.PositiveSmallIntegerField(default=50, validators=[MaxValueValidator(100)])
    paused = models.BooleanField(default=False)
    llm_committed_usd = models.DecimalField(max_digits=14, decimal_places=8, default=0)
    llm_cost_usd = models.DecimalField(max_digits=14, decimal_places=8, default=0)
    context = models.JSONField(default=dict)
    failures = models.PositiveSmallIntegerField(default=0)
    due_at = models.DateTimeField(default=timezone.now, db_index=True)
    lease = models.UUIDField(null=True)
    leased_until = models.DateTimeField(null=True)

    class Meta:
        indexes = [models.Index(fields=["status", "due_at"], name="agent_task_status_due")]


def allowed_operations():
    return ["create_payment", "get_payment", "get_payments_list", "remind"]


class AgentAction(models.Model):
    goal = models.ForeignKey(AgentGoal, on_delete=models.PROTECT, related_name="actions")
    task = models.ForeignKey(AgentTask, null=True, on_delete=models.PROTECT)
    agent = models.CharField(max_length=16, default="supervisor")
    outcome = models.CharField(max_length=16, default="recorded")
    duration_ms = models.PositiveIntegerField(null=True)
    cost_usd = models.DecimalField(max_digits=14, decimal_places=8, default=0)
    phase = models.CharField(max_length=20)
    action = models.CharField(max_length=50)
    details = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["goal", "action", "created_at"], name="agent_action_goal_kind_time")]


class BusinessPolicy(models.Model):
    name = models.CharField(max_length=32, primary_key=True)
    operations = models.JSONField(default=allowed_operations)
    max_discount_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    refusal_cooldown_hours = models.PositiveSmallIntegerField(default=168)
    min_margin_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    allow_recovery_discount = models.BooleanField(default=False)
    reminder_limit = models.PositiveSmallIntegerField(default=1)
    checkout_enabled = models.BooleanField(default=False)
    max_amount = models.DecimalField(max_digits=10, decimal_places=2)
    offer_minutes = models.PositiveIntegerField(default=120)
    recovery_minutes = models.PositiveIntegerField(default=30)
    reminder_cooldown_hours = models.PositiveSmallIntegerField(default=24)
    max_offers_per_buyer_24h = models.PositiveSmallIntegerField(default=0)
    max_discount_budget_24h = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    allowed_segments = models.JSONField(default=list, blank=True)


class AgentControl(models.Model):
    name = models.CharField(max_length=16, primary_key=True, default="default")
    paused = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)


class YooKassaTestProbe(models.Model):
    shop_id = models.CharField(max_length=32, primary_key=True)
    payment_id = models.UUIDField(null=True)
