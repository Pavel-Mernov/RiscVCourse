import uuid

from django.db import models

from .periods import today


class TariffQuerySet(models.QuerySet):
    def on_sale(self):
        day = today()
        return self.filter(active=True).exclude(sale_until__lt=day).exclude(access_until__lt=day)


class Tariff(models.Model):
    class Segment(models.TextChoices):
        FREE = "free"
        STUDENT = "student"
        TEACHER = "teacher"
        UNIVERSITY = "university"

    class ProductType(models.TextChoices):
        ACCESS = "access"
        GROUP = "group"
        CONSUMABLE = "consumable"
        FREE = "free"

    prerequisite_course_id = models.SlugField(max_length=96, blank=True)
    course_id = models.SlugField(max_length=96, blank=True)
    code = models.SlugField(max_length=40, unique=True)
    name = models.CharField(max_length=100)
    description = models.CharField(max_length=240, blank=True)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="RUB")
    segment = models.CharField(max_length=16, choices=Segment.choices, default=Segment.STUDENT)
    seat_capacity = models.PositiveSmallIntegerField(default=1)
    max_discount_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    unit_cost = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    product_type = models.CharField(max_length=12, choices=ProductType.choices, default=ProductType.ACCESS)
    commission_rate = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    minimum_margin = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    duration_hours = models.PositiveIntegerField(null=True, blank=True)
    access_months = models.PositiveSmallIntegerField(null=True, blank=True)
    access_from = models.DateField(null=True, blank=True)
    access_until = models.DateField(null=True, blank=True)
    sale_until = models.DateField(null=True, blank=True)
    teacher_capacity = models.PositiveSmallIntegerField(default=0)
    features = models.JSONField(default=list)
    usage_limits = models.JSONField(default=dict)
    revision = models.PositiveIntegerField(default=1)
    days = models.PositiveIntegerField()
    active = models.BooleanField(default=True)
    objects = TariffQuerySet.as_manager()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["course_id"], condition=~models.Q(course_id=""),
                                    name="commerce_one_product_per_course"),
        ]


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
    catalog_snapshot = models.JSONField(default=dict)
    pricing_snapshot = models.JSONField(default=dict)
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
