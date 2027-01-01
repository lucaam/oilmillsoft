import os
from pathlib import Path

import dj_database_url
from celery.schedules import crontab
from corsheaders.defaults import default_headers

BASE_DIR = Path(__file__).resolve().parent.parent

from django.core.exceptions import ImproperlyConfigured


def env_bool(name, default=False):
    return os.getenv(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


def env_list(name, default=""):
    return [item.strip() for item in os.getenv(name, default).split(",") if item.strip()]


DEBUG = env_bool("OILMILL_DEBUG", False)

# The release the image was built for (apps/backend/Dockerfile, build-args of release.yml): the
# signed-in people read it in /auth/state/, never the anonymous answers or the headers.
OILMILL_VERSION = os.getenv("OILMILL_VERSION", "").strip() or "sviluppo"
OILMILL_COMMIT = os.getenv("OILMILL_COMMIT", "").strip()

# Never run production with a well-known key: refuse to start instead.
SECRET_KEY = os.getenv("OILMILL_SECRET_KEY", "")
if not SECRET_KEY or SECRET_KEY in {"unsafe-dev-key", "dev-secret-key"}:
    if DEBUG:
        SECRET_KEY = SECRET_KEY or "unsafe-dev-key"
    else:
        raise ImproperlyConfigured("OILMILL_SECRET_KEY must be set to a strong value when OILMILL_DEBUG is off.")
# Old keys still accepted for sessions/signatures during a key rotation.
SECRET_KEY_FALLBACKS = env_list("OILMILL_SECRET_KEY_FALLBACKS")

# Always accepted besides OILMILL_ALLOWED_HOSTS: the loopback names of the container healthcheck
# (http://127.0.0.1:8010/healthz in docker-compose.prod.yml) and "backend", the compose service name
# the scale reader and the forklift daemon call. Django refuses an unknown Host with a 400 before any
# view (CommonMiddleware), so a list with only the public names kept the backend "unhealthy" and
# nothing that waits for it started. None of them is reachable from the LAN as an address.
INTERNAL_HOSTS = ["localhost", "127.0.0.1", "[::1]", "backend"]
ALLOWED_HOSTS = env_list("OILMILL_ALLOWED_HOSTS", "*" if DEBUG else ",".join(INTERNAL_HOSTS))
if "*" not in ALLOWED_HOSTS:
    ALLOWED_HOSTS += [host for host in INTERNAL_HOSTS if host not in ALLOWED_HOSTS]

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
# the largest file of the protected archive (certificates, e-invoice XML and receipts,
# FIR, technical reports), kept in the database and never under MEDIA_ROOT (services.archive)
PROTECTED_FILE_MAX_BYTES = int(os.getenv("OILMILL_PROTECTED_FILE_MAX_BYTES", str(10 * 1024 * 1024)))
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

AUTHENTICATION_BACKENDS = [
    "django.contrib.auth.backends.ModelBackend",
]

OIDC_ENABLED = os.getenv("OILMILL_OIDC_ENABLED", "false").lower() == "true"
# SSO is configured in the admin settings (AppConfiguration), or from the OILMILL_OIDC_*
# variables by `manage.py configure_sso` at start; OILMILL_OIDC_ENABLED is only the
# installation kill switch (off: every OIDC endpoint answers 404).
# Development only (unset in production, ignored with debug off): the base URL the backend
# uses instead of the issuer's for its own calls (discovery, token, JWKS, userinfo), when the
# browser and the backend reach the provider at different addresses (dev/sso/README.md). The
# tokens' "iss" is still checked against the public issuer.
OIDC_BACKCHANNEL_URL = os.getenv("OILMILL_OIDC_BACKCHANNEL_URL", "").strip().rstrip("/")
OIDC_HTTP_TIMEOUT_SECONDS = float(os.getenv("OILMILL_OIDC_HTTP_TIMEOUT_SECONDS", "10"))
# With debug off the provider must be https (loopback excepted): over plain http anyone on the
# network can swap the keys or the tokens and log in as anybody. An explicit opt-in for a
# provider on a trusted LAN without TLS (dev/sso/README.md).
OIDC_ALLOW_INSECURE_ISSUER = env_bool("OILMILL_OIDC_ALLOW_INSECURE_ISSUER", False)
# An SSO session ends this many hours after the login, activity or not (the provider is asked
# again: a person disabled there cannot keep a session for weeks).
SSO_SESSION_HOURS = float(os.getenv("OILMILL_SSO_SESSION_HOURS", "12"))
LOGIN_REDIRECT_URL = "/"
LOGOUT_REDIRECT_URL = os.getenv("OILMILL_LOGOUT_REDIRECT_URL", "/")

# The UI is served from the same origin (Vite proxy in dev, nginx in production), so
# cross-origin access is off unless explicitly allowed.
CORS_ALLOWED_ORIGINS = env_list("OILMILL_CORS_ALLOWED_ORIGINS")
CORS_ALLOW_ALL_ORIGINS = DEBUG and not CORS_ALLOWED_ORIGINS
# Offline outbox (docs/architecture.md, "Contratto offline"): the client sends these headers
# and reads these back when an origin is allowed cross-site. The delivery receipt's PDF (F4,
# views/receipts.py) carries its number, campaign, public token and, once, the PIN. The customer
# portal (F5, views/portal.py) sends its key in X-Portal-Key.
CORS_ALLOW_HEADERS = (
    *default_headers, "idempotency-key", "if-match", "x-client-queued-at", "x-outbox-user", "x-portal-key",
)
CORS_EXPOSE_HEADERS = [
    "ETag", "Idempotent-Replayed", "Date",
    "X-Receipt-Number", "X-Receipt-Campaign", "X-Public-Token", "X-Receipt-Pin",
]
# How long the client outbox keeps an operation: the oldest ``occurred_at`` a queue move may
# carry (services.queue.occurred_at_max_age). Idempotency keys are kept longer, so a late
# retry still finds its outcome (oilmill.idempotency, tasks.purge_idempotency_keys).
OFFLINE_MAX_AGE_HOURS = int(os.getenv("OILMILL_OFFLINE_MAX_AGE_HOURS", "48"))
IDEMPOTENCY_TTL_HOURS = int(os.getenv("OILMILL_IDEMPOTENCY_TTL_HOURS", "72"))
if IDEMPOTENCY_TTL_HOURS <= OFFLINE_MAX_AGE_HOURS:
    raise ImproperlyConfigured("OILMILL_IDEMPOTENCY_TTL_HOURS must be longer than OILMILL_OFFLINE_MAX_AGE_HOURS.")
CSRF_TRUSTED_ORIGINS = env_list(
    "OILMILL_CSRF_TRUSTED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5176,http://127.0.0.1:5176",
)

# Behind the Vite proxy / nginx: honour the original Host (QR codes and public links
# were built with the internal "backend:8010" host otherwise). Django still validates
# the forwarded host against ALLOWED_HOSTS.
USE_X_FORWARDED_HOST = env_bool("OILMILL_USE_X_FORWARDED_HOST", False)
if env_bool("OILMILL_SECURE_PROXY_SSL_HEADER", False):
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
# Absolute base for links printed or shown to the public (QR codes, unlock links).
# Empty = derive it from the request.
PUBLIC_BASE_URL = os.getenv("OILMILL_PUBLIC_BASE_URL", "").rstrip("/")

# Web push: the push services the server may contact (oilmill.push_notifications.check_subscription).
# An entry is a host, or "*.domain" for its subdomains.
PUSH_ALLOWED_HOSTS = env_list(
    "OILMILL_PUSH_ALLOWED_HOSTS",
    "fcm.googleapis.com,updates.push.services.mozilla.com,*.push.services.mozilla.com,"
    "web.push.apple.com,*.push.apple.com,*.notify.windows.com",
)

SESSION_COOKIE_SECURE = env_bool("OILMILL_SECURE_COOKIES", False)
CSRF_COOKIE_SECURE = SESSION_COOKIE_SECURE
SECURE_HSTS_SECONDS = int(os.getenv("OILMILL_HSTS_SECONDS", "0"))
SECURE_CONTENT_TYPE_NOSNIFF = True

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

REDIS_URL = os.getenv("OILMILL_REDIS_URL", "redis://localhost:6379/0")

# Development tools (the oilmill_dev app): the debug endpoints that wipe and seed the data, and
# `manage.py seed_e2e`. Installed only on the development and E2E stacks, never in production:
# they need OILMILL_DEBUG as well, and the production image does not contain the app.
ENABLE_DEBUG_ENDPOINTS = env_bool("OILMILL_ENABLE_DEBUG_ENDPOINTS", False)
if ENABLE_DEBUG_ENDPOINTS:
    if not DEBUG:
        raise ImproperlyConfigured(
            "OILMILL_ENABLE_DEBUG_ENDPOINTS needs OILMILL_DEBUG: the development tools never run in production."
        )
    INSTALLED_APPS.append("oilmill_dev")

CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "config.channel_layers.CustomRedisChannelLayer",
        "CONFIG": {
            "hosts": [
                {
                    "address": REDIS_URL,
                    "socket_timeout": 65,
                    # the events are published from transaction.on_commit, inside the request: a
                    # Redis host that does not answer costs about a second per group, not 10
                    "socket_connect_timeout": 1,
                    "retry_on_timeout": True,
                    "health_check_interval": 30,
                    "socket_keepalive": True,
                }
            ],
            "brpop_timeout": 55,
            "capacity": 1500,  # Increase message capacity
            "expiry": 10,  # Message expiry time
        },
    },
    # What the requests publish from transaction.on_commit (oilmill.realtime): the same Redis and groups
    # with a short socket timeout and no retry, so a Redis that accepts and never answers holds an event
    # about 2 s instead of the 65 s, retried, that the websockets' blocking pop needs
    "publish": {
        "BACKEND": "config.channel_layers.CustomRedisChannelLayer",
        "CONFIG": {
            "hosts": [{"address": REDIS_URL, "socket_timeout": 2, "socket_connect_timeout": 1, "retry_on_timeout": False}],
            "capacity": 1500,
            "expiry": 10,
        },
    },
}

CELERY_BROKER_URL = REDIS_URL
CELERY_RESULT_BACKEND = REDIS_URL
# No code reads a task's result. Kept, each .delay() also subscribed to its result in Redis and,
# with Redis down, that subscription retried for about 20 seconds inside the request.
CELERY_TASK_IGNORE_RESULT = True
# A broker that does not answer (Redis stopped, its host down or unreachable) must not hold a
# request: a task queued in transaction.on_commit fails within a few seconds and is logged (a
# notice becomes failed/broker_unavailable) instead of waiting for the system's TCP timeout and
# kombu's retries (minutes with an unreachable host). The worker reconnects on its own.
CELERY_BROKER_CONNECTION_TIMEOUT = 1
CELERY_BROKER_TRANSPORT_OPTIONS = {
    "socket_connect_timeout": 1, "socket_timeout": 3,
    "max_retries": 1, "interval_start": 0, "interval_step": 0.5, "interval_max": 0.5,
}
CELERY_TASK_PUBLISH_RETRY_POLICY = {"max_retries": 1, "interval_start": 0, "interval_step": 0.5, "interval_max": 0.5}

CELERY_TIMEZONE = TIME_ZONE
CELERY_BEAT_SCHEDULE = {
    # Audit retention (AppConfiguration.audit_history_days, 0 = keep everything).
    "purge-audit-events": {
        "task": "oilmill.tasks.purge_audit_events",
        "schedule": crontab(hour=3, minute=15),
    },
    "clear-expired-sessions": {
        "task": "oilmill.tasks.clear_expired_sessions",
        "schedule": crontab(hour=3, minute=45),
    },
    "purge-idempotency-keys": {
        "task": "oilmill.tasks.purge_idempotency_keys",
        "schedule": crontab(hour=4, minute=0),
    },
    # Europe/Rome (CELERY_TIMEZONE): the SIAN deadlines, the reconciliation scan before the office
    # opens, then the staff digest (docs/specs/amministrazione-sian-pacchetti.md §5.3, §7.3, §9.3)
    "sian-deadline-refresh": {
        "task": "oilmill.services.sian_hooks.deadline_refresh",
        "schedule": crontab(hour=6, minute=30),
    },
    "reconciliation-nightly-scan": {
        "task": "oilmill.services.reconciliation.nightly_scan",
        "schedule": crontab(hour=6, minute=45),
    },
    "staff-daily-digest": {
        "task": "oilmill.services.staff_alerts.daily_digest",
        "schedule": crontab(hour=7, minute=30),
    },
    # the no-shows two hours after a slot, the reminders of tomorrow's bookings, the retention of
    # the bookings never converted
    "booking-no-shows": {
        "task": "oilmill.services.booking.mark_no_shows",
        "schedule": crontab(minute="*/30"),
    },
    "booking-reminders": {
        "task": "oilmill.services.booking.send_reminders",
        "schedule": crontab(hour=17, minute=0),
    },
    "booking-retention": {
        "task": "oilmill.services.booking.purge_retention",
        "schedule": crontab(hour=3, minute=30),
    },
}

# Logs on stdout (docker collects them), one line per record; OILMILL_LOG_LEVEL for ours.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "line": {"format": "%(asctime)s %(levelname)s %(name)s %(message)s"},
    },
    # the paths of the public pages carry their tokens: masked before any record is written
    "filters": {
        "redact_tokens": {"()": "oilmill.log_redaction.RedactPublicTokens"},
    },
    "handlers": {
        "console": {"class": "logging.StreamHandler", "formatter": "line", "filters": ["redact_tokens"]},
    },
    "root": {"handlers": ["console"], "level": "WARNING"},
    "loggers": {
        "oilmill": {"handlers": ["console"], "level": os.getenv("OILMILL_LOG_LEVEL", "INFO"), "propagate": False},
        "django.request": {"handlers": ["console"], "level": "WARNING", "propagate": False},
        "django.server": {"handlers": ["console"], "level": "INFO", "propagate": False},
        "django.security": {"handlers": ["console"], "level": "WARNING", "propagate": False},
        "celery": {"handlers": ["console"], "level": "INFO", "propagate": False},
    },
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
    # Session only: HTTP Basic would accept passwords on every API call (and bypass SSO-only).
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    # a raised oilmill.errors.DomainError is answered {"detail", "code", **extra} with its status
    "EXCEPTION_HANDLER": "oilmill.errors.exception_handler",
    # the anonymous reads of the public endpoints without a throttle of their own, per client IP
    "DEFAULT_THROTTLE_CLASSES": ["oilmill.throttling.PublicReadRateThrottle"],
    "DEFAULT_THROTTLE_RATES": {
        "public_read": os.getenv("OILMILL_THROTTLE_PUBLIC_READ", "120/min"),
        "login": os.getenv("OILMILL_THROTTLE_LOGIN", "10/min"),
        "public_unlock": os.getenv("OILMILL_THROTTLE_PUBLIC_UNLOCK", "10/min"),
        # SSO start and callback per client IP (oilmill.throttling.SSORateThrottle)
        "sso": os.getenv("OILMILL_THROTTLE_SSO", "30/min"),
        # the public booking per client IP, requests and resends, and reads
        "public_booking": os.getenv("OILMILL_THROTTLE_PUBLIC_BOOKING", "10/hour"),
        "public_booking_read": os.getenv("OILMILL_THROTTLE_PUBLIC_BOOKING_READ", "120/min"),
        # the push subscriptions and the test push per user (oilmill.throttling)
        "push_subscribe": os.getenv("OILMILL_THROTTLE_PUSH_SUBSCRIBE", "30/hour"),
        "push_test": os.getenv("OILMILL_THROTTLE_PUSH_TEST", "6/min"),
    },
    # Trusted reverse proxies in front of Django (nginx, Vite) that append to X-Forwarded-For.
    # 0 = use REMOTE_ADDR only: a client-supplied X-Forwarded-For must never pick its own
    # throttling bucket, or rotating the header would reset the login limit.
    "NUM_PROXIES": int(os.getenv("OILMILL_NUM_PROXIES", "0")),
}
if not DEBUG:
    # the browsable API is an HTML page with forms and the serializers' metadata on the app's origin
    REST_FRAMEWORK["DEFAULT_RENDERER_CLASSES"] = ["rest_framework.renderers.JSONRenderer"]

# the verification codes the public booking may send in a local day,
# by SMS or e-mail (a cost and an abuse of the channels): every contact together, and one contact (its
# HMAC). Above either, the booking waits for the office and the office gets ``booking.requested``
# (services.booking.verification_cap).
BOOKING_VERIFICATIONS_PER_DAY = int(os.getenv("OILMILL_BOOKING_VERIFICATIONS_PER_DAY", "300"))
BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY = int(os.getenv("OILMILL_BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY", "6"))

# The address suggestions of the customer form send what the office types to Nominatim
# (nominatim.openstreetmap.org, a third party). Off: views.reference.address_suggestions answers
# 404/address_lookup_disabled and nothing leaves the server (docs/go-live.md, data to third parties).
ADDRESS_LOOKUP_ENABLED = env_bool("OILMILL_ADDRESS_LOOKUP_ENABLED", True)

# Messages that leave the server: the notices' e-mails and SMS (services.notices.deliver, the
# bookings' too) and the web pushes. Off on a restored copy or a test stack: its database holds the
# real customers' contacts and the real SMTP and SMS settings (docs/go-live.md §3). A notice is then
# failed/channel_disabled, nothing is sent.
OUTBOUND_MESSAGES_ENABLED = env_bool("OILMILL_OUTBOUND_MESSAGES_ENABLED", True)
if not OUTBOUND_MESSAGES_ENABLED:
    # without its private key the web push sends nothing (push_notifications._vapid reads it from
    # the environment at every send, in the backend and in the worker)
    os.environ.pop("OILMILL_VAPID_PRIVATE_KEY", None)

# Wrong passwords in 15 minutes before the login refuses a username (oilmill.throttling):
# per (username, client IP), and per username from any IP (``manage.py unlock_login``).
LOGIN_MAX_FAILURES = int(os.getenv("OILMILL_LOGIN_MAX_FAILURES", "10"))
LOGIN_MAX_FAILURES_TOTAL = int(os.getenv("OILMILL_LOGIN_MAX_FAILURES_TOTAL", "50"))

# Shared cache (throttling state) on Redis; a Redis outage degrades to "no throttling
# state" with a warning, never to a 500 (oilmill.cache.FailOpenRedisCache).
CACHES = {
    "default": {
        "BACKEND": "oilmill.cache.FailOpenRedisCache",
        "LOCATION": REDIS_URL,
        "KEY_PREFIX": "oilmill",
        "OPTIONS": {"socket_connect_timeout": 1, "socket_timeout": 1},
    }
}
