from django.db import models


class RecoveryStrategy(models.Model):
    class Mode(models.TextChoices):
        REMINDER = "reminder_policy"
        HOLDOUT = "holdout"

    name = models.CharField(max_length=16, primary_key=True, default="default")
    mode = models.CharField(max_length=24, choices=Mode.choices, default=Mode.REMINDER)
    evidence = models.JSONField(default=dict)
    updated_at = models.DateTimeField(auto_now=True)
