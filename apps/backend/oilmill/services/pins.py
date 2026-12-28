"""PIN of the delivery receipt and key of the customer portal (F4, F5;
docs/specs/fase-2-funzioni-competitor.md).

- ``issue_pin(link)``: a new random 6-digit PIN for the weighing's public link. Only its hash
  is stored (``make_password``), the previous PIN stops working and the unlock attempt
  counters restart. The caller prints it on the customer copy; it is never logged, audited or
  stored in clear.
- ``check_pin(link, pin)``: the PIN against the stored hash (constant time). Counting the
  wrong attempts (``unlock_failures``, shared with the birth-date unlock) is the portal's job.
- ``portal_key(link)`` / ``verify_portal_key(link, key)``: what the portal gets after a
  correct PIN. A TimestampSigner value with its own salt over the link (id and token) and the
  PIN (issue time and hash), valid PORTAL_KEY_MAX_AGE: a new PIN (a reprint) or a reissued
  link (``PublicLink.reissue``) invalidates every key given before.
"""

import hashlib
import re
import secrets

from django.contrib.auth.hashers import check_password, make_password
from django.core import signing
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import constant_time_compare

from ..models import PublicLink

PIN_LENGTH = 6
PIN_RE = re.compile(rf"^\d{{{PIN_LENGTH}}}$")
PORTAL_KEY_SALT = "oilmill.portal-key"
PORTAL_KEY_MAX_AGE = 30 * 60  # seconds


def issue_pin(link) -> str:
    """New PIN for ``link`` (under the row lock); returns it in clear, once."""
    pin = f"{secrets.randbelow(10**PIN_LENGTH):0{PIN_LENGTH}d}"
    with transaction.atomic():
        locked = PublicLink.objects.select_for_update().get(pk=link.pk)
        locked.pin_hash = make_password(pin)
        locked.pin_issued_at = timezone.now()
        locked.unlock_failures = 0
        locked.unlock_locked_until = None
        locked.save(update_fields=["pin_hash", "pin_issued_at", "unlock_failures", "unlock_locked_until"])
    for field in ("pin_hash", "pin_issued_at", "unlock_failures", "unlock_locked_until", "token"):
        setattr(link, field, getattr(locked, field))
    return pin


def has_pin(link) -> bool:
    return bool(link.pin_hash) and link.pin_issued_at is not None


def check_pin(link, pin) -> bool:
    """True when ``pin`` is the link's current PIN (6 digits); False without a PIN."""
    if not has_pin(link):
        return False
    candidate = str(pin if pin is not None else "").strip()
    if not PIN_RE.fullmatch(candidate):
        return False
    return check_password(candidate, link.pin_hash)


def _fingerprint(link) -> str:
    # pin_hash has a random salt: two PINs issued in the same microsecond still differ
    material = f"{link.pk}|{link.token}|{link.pin_issued_at.isoformat()}|{link.pin_hash}"
    return hashlib.sha256(material.encode("utf-8")).hexdigest()[:32]


def portal_key(link) -> str:
    """The signed portal key for the link's current PIN (call it after ``check_pin``)."""
    if not has_pin(link):
        raise ValueError("Il link non ha un PIN: nessuna chiave del portale.")
    return signing.TimestampSigner(salt=PORTAL_KEY_SALT).sign(_fingerprint(link))


def verify_portal_key(link, key) -> bool:
    """True for a key given for this link and its current PIN, not older than
    PORTAL_KEY_MAX_AGE; False for a missing, altered, expired or superseded key."""
    if not key or not has_pin(link):
        return False
    try:
        value = signing.TimestampSigner(salt=PORTAL_KEY_SALT).unsign(str(key), max_age=PORTAL_KEY_MAX_AGE)
    except signing.BadSignature:  # SignatureExpired included
        return False
    return constant_time_compare(value, _fingerprint(link))


def customer_changed(weighing, previous_customer_id, *, actor):
    """The weighing passed from a customer to another: its link is reissued, so the QR and the PIN
    printed for the previous customer no longer open the new one's partita (caller holds the weighing)."""
    from . import audit

    if previous_customer_id is None or previous_customer_id == weighing.customer_id:
        return
    link = PublicLink.objects.select_for_update().filter(weighing=weighing).first()
    if link is None:
        return
    link.reissue()
    audit.record("public_link.reissued", {"weighing_id": weighing.pk, "cause": "customer_changed"}, actor=actor, target=link)
