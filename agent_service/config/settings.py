import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]
DEBUG = False
ALLOWED_HOSTS = os.getenv("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")
INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "rest_framework",
    "apps.agents",
    "apps.commerce",
    "apps.payments",
    "apps.licenses",
    "apps.memory",
    "apps.analytics",
    "apps.events",
]
MIDDLEWARE = ["django.middleware.security.SecurityMiddleware", "django.middleware.common.CommonMiddleware"]
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
USE_TZ = True
TIME_ZONE = "UTC"
DATA_UPLOAD_MAX_MEMORY_SIZE = 65536
API_TOKEN_TTL_SECONDS = 3600

DATABASES = {"default": {
    "ENGINE": "django.db.backends.postgresql",
    "HOST": os.getenv("POSTGRES_HOST", "db"),
    "PORT": os.getenv("POSTGRES_PORT", "5432"),
    "NAME": os.getenv("POSTGRES_DB", "chiplab"),
    "USER": os.getenv("POSTGRES_USER", "chiplab"),
    "PASSWORD": os.environ["POSTGRES_PASSWORD"],
}}
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["config.authentication.SignedTokenAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
}
CELERY_BROKER_URL = os.getenv("CELERY_BROKER_URL", "redis://redis:6379/0")
CELERY_TASK_IGNORE_RESULT = True
CELERY_BEAT_SCHEDULE = {
    "agent-tick": {"task": "chiplab.tick", "schedule": 10.0},
    "agent-reconcile": {"task": "chiplab.reconcile", "schedule": 300.0},
}
DEEPSEEK_API_KEY = os.getenv("DEEPSEEK_API_KEY", "")
DEEPSEEK_MODEL = os.getenv("DEEPSEEK_MODEL", "deepseek-flash")
YOOKASSA_MCP_TEST_TOKEN = os.getenv("YOOKASSA_MCP_TEST_TOKEN", "")
YOOKASSA_TEST_SHOP_ID = os.getenv("YOOKASSA_TEST_SHOP_ID", "")
YOOKASSA_TEST_SECRET_KEY = os.getenv("YOOKASSA_TEST_SECRET_KEY", "")
YOOKASSA_TEST_PROBE_PAYMENT_ID = os.getenv("YOOKASSA_TEST_PROBE_PAYMENT_ID", "")
