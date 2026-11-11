import json
import os
from pathlib import Path

import dj_database_url
from celery.schedules import crontab

BASE_DIR = Path(__file__).resolve().parent.parent

SECRET_KEY = os.getenv("OILMILL_SECRET_KEY", "unsafe-dev-key")
DEBUG = os.getenv("OILMILL_DEBUG", "false").lower() == "true"
ALLOWED_HOSTS = os.getenv("OILMILL_ALLOWED_HOSTS", "*").split(",")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "django_filters",
    "channels",
    "oilmill",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "config.current_user.CurrentUserMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    }
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

DATABASES = {
    "default": dj_database_url.parse(
        os.getenv("OILMILL_DATABASE_URL", "postgresql://oilmill:oilmill@localhost:5432/oilmill")
    )
}

# Session persistence: sessions stored in DB survive Docker restarts.
# Cookies are long-lived so users stay logged in across browser closes.
SESSION_COOKIE_AGE = 60 * 60 * 24 * int(os.getenv('OILMILL_SESSION_DAYS', '30'))
SESSION_EXPIRE_AT_BROWSER_CLOSE = False
SESSION_SAVE_EVERY_REQUEST = True

LANGUAGE_CODE = "it-it"
TIME_ZONE = "Europe/Rome"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

AUTHENTICATION_BACKENDS = [
    "django.contrib.auth.backends.ModelBackend",
]

OIDC_ENABLED = os.getenv("OILMILL_OIDC_ENABLED", "false").lower() == "true"
OIDC_RP_CLIENT_ID = os.getenv("OILMILL_OIDC_CLIENT_ID", "")
OIDC_RP_CLIENT_SECRET = os.getenv("OILMILL_OIDC_CLIENT_SECRET", "")
OIDC_OP_DISCOVERY_ENDPOINT = os.getenv("OILMILL_OIDC_PROVIDER_URL", "")
OIDC_RP_SIGN_ALGO = os.getenv("OILMILL_OIDC_SIGN_ALGO", "RS256")
OIDC_RP_CALLBACK_URL = os.getenv("OILMILL_OIDC_CALLBACK_URL", "")
OIDC_RP_LOGIN_REDIRECT_URL = os.getenv("OILMILL_OIDC_LOGIN_REDIRECT_URL", "/")
OIDC_GROUP_ATTRIBUTE = os.getenv("OILMILL_OIDC_GROUP_ATTRIBUTE", "groups")
OIDC_ROLE_MAP = {}

try:
    raw_oidc_map = os.getenv("OILMILL_OIDC_ROLE_MAP", "")
    if raw_oidc_map:
        parsed = json.loads(raw_oidc_map)
        if isinstance(parsed, dict):
            OIDC_ROLE_MAP = parsed
except json.JSONDecodeError:
    OIDC_ROLE_MAP = {}

if not OIDC_ROLE_MAP:
    OIDC_ROLE_MAP = {
        "admin": ["admin", "administrator", "admins"],
        "office": ["office", "office_staff", "staff"],
        "tablet": ["tablet", "tablet_operator", "operator"],
        "viewer": ["viewer", "read_only", "readonly"],
    }

LOGIN_REDIRECT_URL = OIDC_RP_LOGIN_REDIRECT_URL
LOGOUT_REDIRECT_URL = os.getenv("OILMILL_LOGOUT_REDIRECT_URL", "/")

CORS_ALLOW_ALL_ORIGINS = True
CSRF_TRUSTED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "OILMILL_CSRF_TRUSTED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,http://localhost:5175,http://127.0.0.1:5175,http://localhost:5176,http://127.0.0.1:5176",
    ).split(",")
    if origin.strip()
]

REDIS_URL = os.getenv("OILMILL_REDIS_URL", "redis://localhost:6379/0")

# Destructive debug endpoints (wipe/seed data) answer 404 unless explicitly enabled.
# Enabled only in the development and E2E compose stacks, never in production.
ENABLE_DEBUG_ENDPOINTS = os.getenv("OILMILL_ENABLE_DEBUG_ENDPOINTS", "false").lower() == "true"

CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "config.channel_layers.CustomRedisChannelLayer",
        "CONFIG": {
            "hosts": [
                {
                    "address": REDIS_URL,
                    "socket_timeout": 65,
                    "socket_connect_timeout": 10,
                    "retry_on_timeout": True,
                    "health_check_interval": 30,
                    "socket_keepalive": True,
                }
            ],
            "brpop_timeout": 55,
            "capacity": 1500,  # Increase message capacity
            "expiry": 10,  # Message expiry time
        },
    }
}

CELERY_BROKER_URL = REDIS_URL
CELERY_RESULT_BACKEND = REDIS_URL

# Periodic OIDC sync interval (seconds). Set to 0 to disable.
OIDC_SYNC_INTERVAL_SECONDS = int(os.getenv('OILMILL_OIDC_SYNC_INTERVAL_SECONDS', '3600'))

CELERY_TIMEZONE = TIME_ZONE
CELERY_BEAT_SCHEDULE = {
    # Audit retention (AppConfiguration.audit_history_days, 0 = keep everything).
    "purge-audit-events": {
        "task": "oilmill.tasks.purge_audit_events",
        "schedule": crontab(hour=3, minute=15),
    },
}

if OIDC_SYNC_INTERVAL_SECONDS and OIDC_SYNC_INTERVAL_SECONDS > 0:
    CELERY_BEAT_SCHEDULE["sync-oidc-groups"] = {
        "task": "oilmill.tasks.sync_oidc_groups",
        "schedule": OIDC_SYNC_INTERVAL_SECONDS,
    }

REST_FRAMEWORK = {
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
    "DEFAULT_PAGINATION_CLASS": "oilmill.pagination.StandardPagination",
    "PAGE_SIZE": 25,
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
}
