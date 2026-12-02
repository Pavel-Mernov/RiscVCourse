import os

os.environ.setdefault("DJANGO_SECRET_KEY", "pytest-only")
os.environ.setdefault("POSTGRES_PASSWORD", "pytest-only")

from .settings.base import *  # noqa: E402,F403

if os.getenv("TEST_POSTGRES") != "1":
    DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}

AGENT_ENABLED = True
LEGACY_PRODUCT_SALES_ENABLED = True
PAYMENTS_ENABLED = True
DEMO_AUTH_ENABLED = True
AGENT_INTERVAL_SECONDS = 10
