import os

os.environ.setdefault("DJANGO_SECRET_KEY", "pytest-only")
os.environ.setdefault("POSTGRES_PASSWORD", "pytest-only")

from .settings import *  # noqa: E402,F403

if os.getenv("TEST_POSTGRES") != "1":
    DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
