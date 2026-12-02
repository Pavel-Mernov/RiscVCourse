from django.conf import settings
from django.db import models


class BusinessEvent(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    kind = models.CharField(max_length=40)
    key = models.CharField(max_length=96)
    source = models.CharField(max_length=24, default="chiplab")
    status = models.CharField(max_length=16, default="processed")
    data = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["kind", "created_at"], name="event_kind_created_at")]
        constraints = [
            models.UniqueConstraint(fields=["source", "key"], condition=models.Q(source="riscvcourse"),
                                    name="event_platform_key"),
            models.UniqueConstraint(fields=["user", "kind", "key"], name="event_user_kind_key")
        ]
