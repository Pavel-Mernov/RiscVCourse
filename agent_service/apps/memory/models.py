from django.conf import settings
from django.db import models


class AgentMemory(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    key = models.CharField(max_length=80)
    kind = models.CharField(max_length=16, default="episodic")
    scope = models.CharField(max_length=16, default="user")
    source_goal = models.ForeignKey("agents.AgentGoal", null=True, on_delete=models.PROTECT)
    expires_at = models.DateTimeField(null=True)
    data = models.JSONField(default=dict)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "key"], name="memory_user_key")]
