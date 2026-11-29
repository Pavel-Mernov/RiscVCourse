from django.db import models
from django.utils import timezone


class AgentGoal(models.Model):
    event = models.OneToOneField("events.BusinessEvent", on_delete=models.PROTECT)
    mode = models.CharField(max_length=20, default="sales")
    status = models.CharField(max_length=20, default="open")


class AgentTask(models.Model):
    goal = models.OneToOneField(AgentGoal, on_delete=models.PROTECT)
    phase = models.CharField(max_length=20, default="observe")
    status = models.CharField(max_length=20, default="ready")
    context = models.JSONField(default=dict)
    failures = models.PositiveSmallIntegerField(default=0)
    due_at = models.DateTimeField(default=timezone.now, db_index=True)
    lease = models.UUIDField(null=True)
    leased_until = models.DateTimeField(null=True)


class AgentAction(models.Model):
    goal = models.ForeignKey(AgentGoal, on_delete=models.PROTECT, related_name="actions")
    phase = models.CharField(max_length=20)
    action = models.CharField(max_length=50)
    details = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)


class BusinessPolicy(models.Model):
    name = models.CharField(max_length=32, primary_key=True)
    checkout_enabled = models.BooleanField(default=False)
    max_amount = models.DecimalField(max_digits=10, decimal_places=2)
    offer_minutes = models.PositiveIntegerField(default=120)
    recovery_minutes = models.PositiveIntegerField(default=30)
