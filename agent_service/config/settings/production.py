from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403
from .base import DEMO_AUTH_ENABLED, SECRET_KEY

if DEMO_AUTH_ENABLED or len(SECRET_KEY) < 32:
    raise ImproperlyConfigured("Production requires a strong signing key and demo authentication disabled")

SECURE_SSL_REDIRECT = True
