"""User accounts: who counts as a person, the first-run setup of a fresh installation, and the
accounts created by commands (``manage.py ensure_superuser``, the E2E seed, the simulators' account)."""

import hashlib
import hmac

from django.conf import settings
from django.contrib.auth import get_user_model

from ..models import UserProfile
from ..notification_prefs import default_preferences_for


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


def ensure_user(username, role, password, *, email=None, staff=False, reset_password=True, first_name="", last_name=""):
    """Create or update the account ``username``: active, with ``role`` (``staff``: Django admin
    and superuser flags too). An existing account keeps its password unless ``reset_password``,
    and its names and email."""
    user, created = get_user_model().objects.get_or_create(
        username=username,
        defaults={"email": email or f"{username}@example.com", "first_name": first_name, "last_name": last_name},
    )
    if created or reset_password:
        user.set_password(password)
    user.is_active = True
    if staff:
        user.is_staff = True
        user.is_superuser = True
    user.save()
    profile, _ = UserProfile.objects.get_or_create(user=user, defaults={"role": role})
    fields = ["role", "is_active", "updated_at"]
    # the role's notifications for a new account or a new role; an existing choice (even "all
    # off") is kept, so ensure_superuser does not switch them back on at every run
    if created or profile.role != role:
        profile.notification_preferences = default_preferences_for(role)
        fields.append("notification_preferences")
    profile.role = role
    profile.is_active = True
    profile.save(update_fields=fields)
    return user
