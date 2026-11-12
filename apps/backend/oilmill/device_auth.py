"""Authentication of field devices (``Authorization: Device <key>``).

Keys are random (``secrets.token_urlsafe``); only their SHA-256 hash is stored.
The first 8 characters are kept in clear as ``key_prefix`` to find the row, then
the hash is compared in constant time.
"""

import hashlib
import hmac
import secrets
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from rest_framework import authentication, exceptions
from rest_framework.permissions import BasePermission

from .models import DeviceToken, UserProfile

KEYWORD = "Device"
# Weighing.source values written by the field devices (see ensure_device_tokens).
DEVICE_SOURCES = frozenset({"scale_device", "forklift.log"})
PREFIX_LENGTH = 8
HEARTBEAT_EVERY = timedelta(minutes=1)


def hash_key(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def generate_key() -> str:
    return secrets.token_urlsafe(32)


@transaction.atomic
def issue_device_token(name, key, *, allowed_sources=(), scopes=()):
    """Create or update the token ``name`` with ``key`` (idempotent; used at deploy time)."""
    if len(key) < 24:
        raise ValueError("Device keys must be at least 24 characters long.")
    User = get_user_model()
    user, created = User.objects.get_or_create(username=f"device-{name}", defaults={"first_name": "Dispositivo", "last_name": name})
    if created:
        user.set_unusable_password()
        user.save(update_fields=["password"])
    UserProfile.objects.update_or_create(user=user, defaults={"role": UserProfile.ROLE_FORKLIFT})
    # A token deactivated by an administrator stays deactivated across restarts: only a new
    # token starts active (re-enable it from the Django admin).
    token, _ = DeviceToken.objects.update_or_create(
        name=name,
        defaults={
            "user": user,
            "key_prefix": key[:PREFIX_LENGTH],
            "key_hash": hash_key(key),
            "allowed_sources": list(allowed_sources),
            "scopes": list(scopes),
        },
        create_defaults={
            "user": user,
            "key_prefix": key[:PREFIX_LENGTH],
            "key_hash": hash_key(key),
            "allowed_sources": list(allowed_sources),
            "scopes": list(scopes),
            "is_active": True,
        },
    )
    return token


def device_sources():
    """Sources reserved to devices: the built-in ones plus any token's allowed sources."""
    sources = set(DEVICE_SOURCES)
    for allowed in DeviceToken.objects.values_list("allowed_sources", flat=True):
        sources.update(allowed or [])
    return sources


class DeviceTokenAuthentication(authentication.BaseAuthentication):
    def authenticate(self, request):
        header = authentication.get_authorization_header(request).decode("latin-1")
        if not header:
            return None
        keyword, _, key = header.partition(" ")
        if keyword != KEYWORD:
            return None  # let other authenticators try
        key = key.strip()
        if len(key) < PREFIX_LENGTH:
            raise exceptions.AuthenticationFailed("Token dispositivo non valido.")
        expected = hash_key(key)
        for token in DeviceToken.objects.select_related("user").filter(key_prefix=key[:PREFIX_LENGTH], is_active=True):
            if hmac.compare_digest(token.key_hash, expected):
                if not token.user.is_active:
                    raise exceptions.AuthenticationFailed("Dispositivo disattivato.")
                now = timezone.now()
                if token.last_used_at is None or now - token.last_used_at > HEARTBEAT_EVERY:
                    DeviceToken.objects.filter(pk=token.pk).update(last_used_at=now)
                return (token.user, token)
        raise exceptions.AuthenticationFailed("Token dispositivo non valido.")

    def authenticate_header(self, request):
        return KEYWORD


def device_has_scope(request, scope) -> bool:
    token = getattr(request, "auth", None)
    return isinstance(token, DeviceToken) and scope in (token.scopes or [])


class DeviceScope(BasePermission):
    """Device tokens must carry ``scope``; session users fall through to the view's role checks."""

    scope = ""

    def has_permission(self, request, view):
        if isinstance(getattr(request, "auth", None), DeviceToken):
            return device_has_scope(request, self.scope)
        return True


def device_scope(scope):
    return type("DeviceScopeRequired", (DeviceScope,), {"scope": scope})
