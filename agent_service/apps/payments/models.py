from django.db import models


class Payment(models.Model):
    order = models.OneToOneField("commerce.Order", on_delete=models.PROTECT, related_name="payment")
    provider_id = models.CharField(max_length=64, unique=True, null=True)
    description = models.CharField(max_length=128, unique=True)
    status = models.CharField(max_length=24, default="new")
    checkout_url = models.URLField(max_length=2048, blank=True)
    dispatched_at = models.DateTimeField(null=True, db_index=True)
    checked_at = models.DateTimeField(null=True)


class ReconciliationIssue(models.Model):
    key = models.CharField(max_length=100, unique=True)
    kind = models.CharField(max_length=32)
    order = models.ForeignKey("commerce.Order", null=True, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(auto_now=True)
