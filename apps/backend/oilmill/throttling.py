"""Brute-force protection for the password login (API and Django admin) and the public unlock.

DRF's ``AnonRateThrottle`` skips authenticated requests, so any open session (e.g. the
shared tablet) could brute-force other accounts. ``ClientIPRateThrottle`` keys on the client
IP for *every* request.

On top of it the login counts wrong passwords per username, in two windows of 15 minutes:

- per (username, client IP): ``LOGIN_MAX_FAILURES`` (default 10). An attacker locks only
  their own IP out of that account, never the real user on another device;
- per username from any IP: ``LOGIN_MAX_FAILURES_TOTAL`` (default 50), against distributed
  guessing. ``manage.py unlock_login <username>`` clears it.

A window starts at its first failure and is never extended: attempts refused because a
limit is reached are not counted (otherwise one request every few minutes would keep an
account locked for ever, the real user's retries included).

Usernames are compared NFKC-normalised and case-folded, like Django's login form does
(otherwise "𝐛𝐨𝐬𝐬" would have its own budget and still log in as "boss"). Each attempt is
reserved *before* checking the password (SET NX EX + INCR in one MULTI), so parallel guesses
cannot all pass a check-then-act test, and a key never lives without its TTL.

The client IP is ``REMOTE_ADDR`` unless ``OILMILL_NUM_PROXIES`` (DRF ``NUM_PROXIES``) says
how many trusted proxies append to ``X-Forwarded-For``: the header alone is never trusted.
"""

import hashlib
import logging
import unicodedata

from django.conf import settings
from django.core.cache import cache
from rest_framework.permissions import SAFE_METHODS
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


class PublicBookingRateThrottle(ClientIPRateThrottle):
    """Wave H (WH-B, §3.2 point 7): the public booking requests and code resends per client IP
    (``OILMILL_THROTTLE_PUBLIC_BOOKING``, 10 an hour); the contact has its own limit (3 active
    bookings, services.booking)."""

    scope = "public_booking"


class PublicBookingReadRateThrottle(ClientIPRateThrottle):
    """Wave H (WH-B): the public reads of the booking (information, availability, a booking's state)
    per client IP (``OILMILL_THROTTLE_PUBLIC_BOOKING_READ``, 120 a minute)."""

    scope = "public_booking_read"


class PublicReadRateThrottle(ClientIPRateThrottle):
    """The default throttle (``DEFAULT_THROTTLE_CLASSES``): the anonymous reads of the endpoints without a
    throttle of their own (public queue, receipts' links, branding, ISTAT) per client IP
    (``OILMILL_THROTTLE_PUBLIC_READ``). Sessions and devices are not counted."""

    scope = "public_read"

    def get_cache_key(self, request, view):
        if request.method not in SAFE_METHODS or request.user.is_authenticated:
            return None
        return super().get_cache_key(request, view)


class SSORateThrottle(ClientIPRateThrottle):
    """The SSO redirects (start and callback): a callback asks the provider for tokens and
    writes the audit, so it must not be callable in a loop."""

    scope = "sso"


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


def count_attempt(key: str, window_seconds: int) -> int:
    """Atomically count one more attempt in a window that starts with the first one (also
    for the SSO link, services.sso); 0 when the cache is unavailable (fail-open)."""
    redis_cache = getattr(cache, "_cache", None)
    get_client = getattr(redis_cache, "get_client", None)
    try:
        if get_client is not None:  # Redis: the TTL is set only when the window starts
            full_key = cache.make_and_validate_key(key)
            with get_client(full_key, write=True).pipeline() as pipe:
                pipe.set(full_key, 0, ex=window_seconds, nx=True)
                pipe.incr(full_key)
                _, count = pipe.execute()
            return int(count)
        cache.add(key, 0, window_seconds)  # in-process caches (tests)
        return int(cache.incr(key))
    except Exception:  # fail-open, like oilmill.cache: never a 500 because of Redis
        logger.warning("Attempt counter unavailable", exc_info=True)
        return 0


def _bump(key: str) -> int:
    """Count one more login failure in the window."""
    return count_attempt(key, LOGIN_FAILURE_WINDOW_SECONDS)


def failures(username: str, ip: str):
    """(any-IP failures, this-IP failures) in the current windows."""
    total_key, ip_key = _keys(username, ip)
    try:
        current = cache.get_many([total_key, ip_key])
    except Exception:
        logger.warning("Login failure counter unavailable", exc_info=True)
        current = {}
    return int(current.get(total_key) or 0), int(current.get(ip_key) or 0)


def reserve_login_attempt(username: str, ip: str) -> bool:
    """Count this attempt as a failure until it succeeds; False when over a limit (and then
    nothing is counted: the window is not extended by refused attempts)."""
    if not username:
        return True
    max_total, max_ip = _limits()
    total, per_ip = failures(username, ip)
    if total >= max_total or per_ip >= max_ip:
        return False
    total_key, ip_key = _keys(username, ip)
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
