"""Brute-force protection for the password login (API and Django admin) and the public unlock.

DRF's ``AnonRateThrottle`` skips authenticated requests, so any open session (e.g. the
shared tablet) could brute-force other accounts. These throttles key on the client IP for
*every* request, and the login also counts failures per username.

The client IP is ``REMOTE_ADDR`` unless ``OILMILL_NUM_PROXIES`` (DRF ``NUM_PROXIES``) says
how many trusted proxies append to ``X-Forwarded-For``: the header alone is never trusted,
otherwise rotating it would give a fresh budget at every request.
"""

import hashlib

from django.conf import settings
from django.core.cache import cache
from rest_framework.throttling import SimpleRateThrottle

LOGIN_FAILURE_WINDOW_SECONDS = 15 * 60


class ClientIPRateThrottle(SimpleRateThrottle):
    """Rate limit per client IP, authenticated or not."""

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class LoginRateThrottle(ClientIPRateThrottle):
    scope = "login"


class PublicUnlockRateThrottle(ClientIPRateThrottle):
    scope = "public_unlock"


def _failures_key(username: str) -> str:
    digest = hashlib.sha256(username.strip().lower().encode("utf-8")).hexdigest()
    return f"login-failures:{digest}"


def max_login_failures() -> int:
    return int(getattr(settings, "LOGIN_MAX_FAILURES", 10))


def login_blocked(username: str) -> bool:
    """Too many wrong passwords for this username in the last 15 minutes (from any IP)."""
    return bool(username) and (cache.get(_failures_key(username)) or 0) >= max_login_failures()


def record_login_failure(username: str) -> None:
    if not username:
        return
    key = _failures_key(username)
    cache.add(key, 0, LOGIN_FAILURE_WINDOW_SECONDS)  # the window starts at the first failure
    try:
        cache.incr(key)
    except ValueError:  # expired between add() and incr()
        cache.set(key, 1, LOGIN_FAILURE_WINDOW_SECONDS)


def clear_login_failures(username: str) -> None:
    if username:
        cache.delete(_failures_key(username))
