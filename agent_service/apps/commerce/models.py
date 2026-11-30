import uuid

from django.db import models


class Tariff(models.Model):
    class Segment(models.TextChoices):
        FREE = "free"
        STUDENT = "student"
        TEACHER = "teacher"
        UNIVERSITY = "university"

    code = models.SlugField(max_length=40, unique=True)
    name = models.CharField(max_length=100)
    description = models.CharField(max_length=240, blank=True)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="RUB")
    segment = models.CharField(max_length=16, choices=Segment.choices, default=Segment.STUDENT)
    seat_capacity = models.PositiveSmallIntegerField(default=1)
    max_discount_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    unit_cost = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    days = models.PositiveIntegerField()
    active = models.BooleanField(default=True)


class Offer(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    goal = models.OneToOneField("agents.AgentGoal", on_delete=models.PROTECT, related_name="offer")
    tariff = models.ForeignKey(Tariff, on_delete=models.PROTECT)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3)
    days = models.PositiveIntegerField()
    base_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True)
    discount_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    segment = models.CharField(max_length=16, choices=Tariff.Segment.choices, default=Tariff.Segment.STUDENT)
    seat_capacity = models.PositiveSmallIntegerField(default=1)
    contest_id = models.CharField(max_length=96, blank=True)
    rationale = models.CharField(max_length=240)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)


class Order(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    offer = models.OneToOneField(Offer, on_delete=models.PROTECT, related_name="order")
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3)
    consent_at = models.DateTimeField(auto_now_add=True)
    status = models.CharField(max_length=24, default="consented")
