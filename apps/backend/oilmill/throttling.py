"""Brute-force protection for the password login (API and Django admin) and the public unlock.

DRF's ``AnonRateThrottle`` skips authenticated requests, so any open session (e.g. the
shared tablet) could brute-force other accounts. ``ClientIPRateThrottle`` keys on the client
IP for *every* request.

On top of it the login counts wrong passwords per username, in two windows of 15 minutes:

- per (username, client IP): ``LOGIN_MAX_FAILURES`` (default 10). An attacker locks only
  their own IP out of that account, never the real user on another device;
- per username from any IP: ``LOGIN_MAX_FAILURES_TOTAL`` (default 50), against distributed
  guessing. ``manage.py unlock_login <username>`` clears it.

Usernames are compared NFKC-normalised and case-folded, like Django's login form does
(otherwise "𝐛𝐨𝐬𝐬" would have its own budget and still log in as "boss"). Each attempt is
reserved *before* checking the password (atomic INCR + EXPIRE), so parallel guesses cannot
all pass a check-then-act test.

The client IP is ``REMOTE_ADDR`` unless ``OILMILL_NUM_PROXIES`` (DRF ``NUM_PROXIES``) says
how many trusted proxies append to ``X-Forwarded-For``: the header alone is never trusted.
"""

import hashlib
import logging
import unicodedata

from django.conf import settings
from django.core.cache import cache
from rest_framework.throttling import SimpleRateThrottle

logger = logging.getLogger(__name__)
LOGIN_FAILURE_WINDOW_SECONDS = 15 * 60


class ClientIPRateThrottle(SimpleRateThrottle):
    """Rate limit per client IP, authenticated or not."""

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class LoginRateThrottle(ClientIPRateThrottle):
    scope = "login"


class PublicUnlockRateThrottle(ClientIPRateThrottle):
    scope = "public_unlock"


def normalize_username(username: str) -> str:
    return unicodedata.normalize("NFKC", (username or "").strip()).casefold()


def client_ip(request) -> str:
    return LoginRateThrottle().get_ident(request) or ""


def _digest(*parts: str) -> str:
    return hashlib.sha256("\x00".join(parts).encode("utf-8")).hexdigest()


def _keys(username: str, ip: str):
    user = normalize_username(username)
    return f"login-failures:{_digest(user)}", f"login-failures:{_digest(user, ip)}"


def _limits():
    return int(getattr(settings, "LOGIN_MAX_FAILURES_TOTAL", 50)), int(getattr(settings, "LOGIN_MAX_FAILURES", 10))


def _bump(key: str) -> int:
    """Atomically count one more failure in the window; 0 when the cache is unavailable."""
    redis_cache = getattr(cache, "_cache", None)
    get_client = getattr(redis_cache, "get_client", None)
    try:
        if get_client is not None:  # Redis: INCR + EXPIRE in one MULTI (no key left without TTL)
            full_key = cache.make_and_validate_key(key)
            with get_client(full_key, write=True).pipeline() as pipe:
                pipe.incr(full_key)
                pipe.expire(full_key, LOGIN_FAILURE_WINDOW_SECONDS)
                count, _ = pipe.execute()
            return int(count)
        cache.add(key, 0, LOGIN_FAILURE_WINDOW_SECONDS)  # in-process caches (tests)
        return int(cache.incr(key))
    except Exception:  # fail-open, like oilmill.cache: never a 500 because of Redis
        logger.warning("Login failure counter unavailable", exc_info=True)
        return 0


def reserve_login_attempt(username: str, ip: str) -> bool:
    """Count this attempt as a failure until it succeeds; False when over a limit."""
    if not username:
        return True
    total_key, ip_key = _keys(username, ip)
    max_total, max_ip = _limits()
    total, per_ip = _bump(total_key), _bump(ip_key)
    return total <= max_total and per_ip <= max_ip


def clear_login_failures(username: str, ip: str) -> None:
    """A successful login: the right password proves the earlier failures were typos."""
    if username:
        try:
            cache.delete_many(list(_keys(username, ip)))
        except Exception:
            logger.warning("Login failure counter unavailable", exc_info=True)


def unlock_username(username: str) -> None:
    """Clear the any-IP counter (per-IP counters expire on their own and only lock that IP)."""
    total_key, _ = _keys(username, "")
    cache.delete(total_key)
