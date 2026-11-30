from django.conf import settings
from django.db import models


class License(models.Model):
    order = models.OneToOneField("commerce.Order", on_delete=models.PROTECT, related_name="license")
    issued_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()


class LicenseSeat(models.Model):
    license = models.ForeignKey(License, on_delete=models.PROTECT, related_name="seats")
    member = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="team_seats")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["license", "member"], name="team_license_member_once"),
        ]
