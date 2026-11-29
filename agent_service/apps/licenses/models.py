from django.db import models


class License(models.Model):
    order = models.OneToOneField("commerce.Order", on_delete=models.PROTECT, related_name="license")
    issued_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
