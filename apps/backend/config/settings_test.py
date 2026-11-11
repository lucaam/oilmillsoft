"""Settings for the automated test suite.

Same as production settings (PostgreSQL is required: locking, Decimal and
partial-constraint behaviour must match production), but without external
services: in-memory channel layer, eager Celery, fast password hashing.
"""

from .settings import *  # noqa: F401,F403

SECRET_KEY = "test-secret-key"
DEBUG = False

CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

CELERY_TASK_ALWAYS_EAGER = True
CELERY_TASK_EAGER_PROPAGATES = True
CELERY_BROKER_URL = "memory://"
CELERY_RESULT_BACKEND = "cache+memory://"
CELERY_BEAT_SCHEDULE = {}

PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

# Tests must never reach the network (SMTP). Web push stays disabled because the
# test environment does not set OILMILL_VAPID_* variables.
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
