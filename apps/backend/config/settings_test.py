"""Settings for the automated test suite.

Same as production settings (PostgreSQL is required: locking, Decimal and
partial-constraint behaviour must match production), but without external
services: in-memory channel layer, eager Celery, fast password hashing.
"""

import os

# The base settings refuse to start without a strong key when DEBUG is off.
os.environ.setdefault("OILMILL_SECRET_KEY", "test-secret-key")

from .settings import *  # noqa: E402,F401,F403

SECRET_KEY = "test-secret-key"
DEBUG = False

# The development tools are tested too; their endpoints still answer 404 until a test turns
# ENABLE_DEBUG_ENDPOINTS on (oilmill_dev.views). Production never installs them (config.settings).
if "oilmill_dev" not in INSTALLED_APPS:  # noqa: F405
    INSTALLED_APPS = [*INSTALLED_APPS, "oilmill_dev"]  # noqa: F405

CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

CELERY_TASK_ALWAYS_EAGER = True
CELERY_TASK_EAGER_PROPAGATES = True
CELERY_BROKER_URL = "memory://"
CELERY_RESULT_BACKEND = "cache+memory://"
CELERY_BEAT_SCHEDULE = {}

CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}

PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

# Tests must never reach the network (SMTP). Web push stays disabled because the
# test environment does not set OILMILL_VAPID_* variables.
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"

# Generous limits for the suite; throttling tests lower the rate explicitly.
REST_FRAMEWORK = {
    **REST_FRAMEWORK,  # noqa: F405
    "DEFAULT_THROTTLE_RATES": {"login": "1000/min", "public_unlock": "1000/min", "sso": "1000/min",
                               "public_booking": "1000/min", "public_booking_read": "1000/min",
                               "public_read": "10000/min", "push_subscribe": "1000/min", "push_test": "1000/min"},
}
