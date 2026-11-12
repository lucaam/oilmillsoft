"""User accounts: who counts as a person, and the first-run setup of a fresh installation."""

import hashlib
import hmac

from django.conf import settings
from django.contrib.auth import get_user_model


def people():
    """Accounts of people. The devices' service users (scale, forklift: they own a
    DeviceToken and are created at every start by ``ensure_device_tokens``) do not count, or
    a fresh installation would never offer to create its first account."""
    return get_user_model().objects.filter(device_token__isnull=True)


def first_run_setup_code():
    """Code that authorizes creating the first account while no person has one.

    Derived from SECRET_KEY, so nothing is stored and it is stable across restarts; it is
    known only to whoever can read the backend's settings or startup log
    (``manage.py first_run_setup``). Without it, anyone reaching the UI of a fresh
    installation first could make themselves superuser.
    """
    digest = hmac.new(settings.SECRET_KEY.encode(), b"oilmill:first-run-setup", hashlib.sha256).hexdigest().upper()
    return "-".join(digest[index:index + 4] for index in range(0, 12, 4))  # e.g. 3F9A-1C0B-7E2D


def setup_code_matches(value):
    """Case, spaces and dashes do not matter (the code is read from a log and typed).
    Compared as ASCII bytes: compare_digest raises on non-ASCII text (it was a 500)."""
    def normalize(code):
        return "".join(ch for ch in str(code or "").upper() if ch.isascii() and ch.isalnum()).encode()

    return hmac.compare_digest(normalize(value), normalize(first_run_setup_code()))
