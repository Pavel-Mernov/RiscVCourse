from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class LicenseQuerySet(models.QuerySet):
    def unexpired(self):
        return self.filter(order__status="paid").filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now()))

    def active(self):
        return self.unexpired().exclude(starts_at__gt=timezone.now())


class License(models.Model):
    order = models.OneToOneField("commerce.Order", on_delete=models.PROTECT, related_name="license")
    issued_at = models.DateTimeField(auto_now_add=True)
    starts_at = models.DateTimeField(null=True)
    expires_at = models.DateTimeField(null=True)

    objects = LicenseQuerySet.as_manager()


class LicenseSeat(models.Model):
    class Role(models.TextChoices):
        STUDENT = "student"
        TEACHER = "teacher"

    role = models.CharField(max_length=10, choices=Role.choices, default=Role.STUDENT)
    license = models.ForeignKey(License, on_delete=models.PROTECT, related_name="seats")
    member = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="team_seats")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["license", "member"], name="team_license_member_once"),
        ]



class UsageDebit(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    license = models.ForeignKey(License, on_delete=models.PROTECT, null=True)
    feature = models.SlugField(max_length=40)
    request_key = models.SlugField(max_length=96)
    contest_id = models.SlugField(max_length=96, blank=True)
    free_period = models.DateField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "request_key"], name="license_usage_request_once")]
        indexes = [models.Index(fields=["user", "feature", "license", "free_period"], name="license_usage_lookup")]
