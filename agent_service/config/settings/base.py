import os
from decimal import Decimal
from pathlib import Path
from re import fullmatch
from urllib.parse import unquote, urlsplit

BASE_DIR = Path(__file__).resolve().parents[2]
def enabled(name):
    return os.getenv(name, "false").lower() == "true"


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
ASGI_APPLICATION = "config.asgi.application"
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
    "PASSWORD": os.getenv("POSTGRES_PASSWORD", ""),
}}
if database_url := os.getenv("DATABASE_URL"):
    url = urlsplit(database_url)
    if url.scheme not in {"postgres", "postgresql"} or not url.hostname or not url.path.strip("/") or url.query:
        raise ValueError("DATABASE_URL must be a PostgreSQL URL without query parameters")
    DATABASES["default"].update(
        HOST=url.hostname, PORT=url.port or 5432, NAME=unquote(url.path[1:]),
        USER=unquote(url.username or ""), PASSWORD=unquote(url.password or ""),
    )

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "integrations.riscvcourse.auth.CourseAuthentication",
        "config.authentication.SignedTokenAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
}
CELERY_BROKER_URL = os.getenv("CELERY_BROKER_URL") or os.getenv("REDIS_URL", "redis://redis:6379/1")
CELERY_TASK_IGNORE_RESULT = True
AGENT_ENABLED = enabled("AGENT_ENABLED")
AGENT_INTERVAL_SECONDS = max(1, int(os.getenv("AGENT_INTERVAL_SECONDS", "30")))
AGENT_MAX_STEPS = max(1, int(os.getenv("AGENT_MAX_STEPS", "12")))
AGENT_MAX_PLANNING_SECONDS = max(1, int(os.getenv("AGENT_MAX_PLANNING_SECONDS", "3600")))
AGENT_MAX_RETRIES = max(1, int(os.getenv("AGENT_MAX_RETRIES", "3")))
DEMO_AUTH_ENABLED = enabled("DEMO_AUTH_ENABLED")
PAYMENTS_ENABLED = enabled("PAYMENTS_ENABLED")
PAYMENTS_MODE = os.getenv("PAYMENTS_MODE", "test")
if PAYMENTS_MODE != "test":
    raise ValueError("Only the YooKassa test environment is supported")
CELERY_BEAT_SCHEDULE = {
    "agent-tick": {"task": "chiplab.tick", "schedule": AGENT_INTERVAL_SECONDS},
    "agent-reconcile": {"task": "chiplab.reconcile", "schedule": 300.0},
}
DEEPSEEK_API_KEY = os.getenv("DEEPSEEK_API_KEY", "")
DEEPSEEK_MODEL = os.getenv("DEEPSEEK_MODEL", "deepseek-flash")
DEEPSEEK_BASE_URL = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com")
DEEPSEEK_THINKING = enabled("DEEPSEEK_THINKING")
DEEPSEEK_BUDGET_USD = Decimal(os.getenv("DEEPSEEK_BUDGET_USD", "0.03"))
DEEPSEEK_INPUT_USD = Decimal(os.getenv("DEEPSEEK_INPUT_USD_PER_MILLION", "0.30"))
DEEPSEEK_CACHED_USD = Decimal(os.getenv("DEEPSEEK_CACHED_USD_PER_MILLION", "0.006"))
DEEPSEEK_OUTPUT_USD = Decimal(os.getenv("DEEPSEEK_OUTPUT_USD_PER_MILLION", "1.20"))
if any(not value.is_finite() or value <= 0 for value in (
    DEEPSEEK_BUDGET_USD, DEEPSEEK_INPUT_USD, DEEPSEEK_CACHED_USD, DEEPSEEK_OUTPUT_USD,
)):
    raise ValueError("DeepSeek budget and prices must be finite positive USD values")
if DEEPSEEK_MODEL != "deepseek-flash" and any(not os.getenv(name) for name in (
    "DEEPSEEK_INPUT_USD_PER_MILLION", "DEEPSEEK_CACHED_USD_PER_MILLION", "DEEPSEEK_OUTPUT_USD_PER_MILLION",
)):
    raise ValueError("Configure prices for the selected DeepSeek model")
YOOKASSA_MCP_URL = os.getenv("YOOKASSA_MCP_URL", "https://mcp.yookassa.ru").rstrip("/")
if YOOKASSA_MCP_URL != "https://mcp.yookassa.ru":
    raise ValueError("Only the official YooKassa MCP endpoint is supported")
YOOKASSA_MCP_TEST_TOKEN = os.getenv("YOOKASSA_MCP_TOKEN") or os.getenv("YOOKASSA_MCP_TEST_TOKEN", "")
YOOKASSA_TEST_SHOP_ID = os.getenv("YOOKASSA_TEST_SHOP_ID", "")
YOOKASSA_TEST_SECRET_KEY = os.getenv("YOOKASSA_TEST_SECRET_KEY", "")
YOOKASSA_TEST_PROBE_PAYMENT_ID = os.getenv("YOOKASSA_TEST_PROBE_PAYMENT_ID", "")

KEYCLOAK_ISSUER = os.getenv("KEYCLOAK_ISSUER", "")
KEYCLOAK_AUDIENCE = os.getenv("KEYCLOAK_AUDIENCE", "")
KEYCLOAK_JWKS_URL = os.getenv("KEYCLOAK_JWKS_URL", "")
KEYCLOAK_INTERNAL_HTTP = enabled("KEYCLOAK_INTERNAL_HTTP")
DELTA_SERVICE_TOKEN = os.getenv("DELTA_SERVICE_TOKEN", "")
DELTA_CONTINUATION_ONLY = enabled("DELTA_CONTINUATION_ONLY")
DELTA_WAIT_SECONDS = min(120, max(0, int(os.getenv("DELTA_WAIT_SECONDS", "45"))))
INTERNAL_SERVICE_TOKEN = os.getenv("INTERNAL_SERVICE_TOKEN", "")
if DELTA_SERVICE_TOKEN and DELTA_SERVICE_TOKEN == INTERNAL_SERVICE_TOKEN:
    raise ValueError("Delta and platform integrations require distinct tokens")
CONTEST_SERVICE_URL = os.getenv("CONTEST_SERVICE_URL", "http://contest-service:3002").rstrip("/")
SUBMISSION_SERVICE_URL = os.getenv("SUBMISSION_SERVICE_URL", "http://submission-service:3004").rstrip("/")

RECOVERY_EXPERIMENT = os.getenv("RECOVERY_EXPERIMENT", "").strip()
if RECOVERY_EXPERIMENT and not fullmatch(r"[A-Za-z0-9_-]{1,48}", RECOVERY_EXPERIMENT):
    raise ValueError("RECOVERY_EXPERIMENT must be a slug of at most 48 characters")

# Legacy product sales can be enabled in the compatibility test environment.
LEGACY_PRODUCT_SALES_ENABLED = enabled("LEGACY_PRODUCT_SALES_ENABLED")

# Enable only entitlements enforced by the deployed platform.
PRICING_ENABLED_FEATURES = tuple(
    feature.strip() for feature in os.getenv("PRICING_ENABLED_FEATURES", "").split(",") if feature.strip()
)
