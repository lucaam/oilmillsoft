"""Customer portal reached from the receipt's QR (F5: docs/specs/fase-2-funzioni-competitor.md
§4 F5, amministrazione-sian-pacchetti.md §6).

The QR of the receipt (and of the TV) opens ``/public/weighing?t=<token>``: anybody sees the
masked page of the weighing; the PIN printed on the customer copy opens the portal of its
partita (``views.portal``).

- ``unlock(link, pin, *, actor)``: the PIN against the link (``services.pins``). The attempts
  count on the counters of the birth-date unlock (``PublicLink.unlock_failures`` and
  ``unlock_locked_until``, as ``views.profile_public``): every 5th wrong answer locks the link
  for an hour; 15 disable it until the office reissues the link or prints a new customer copy
  (a new PIN restarts the counters; a correct PIN does not, see ``_attempt``). A correct PIN returns
  ``{portal_key, expires_in}`` (``pins.portal_key``, 30 minutes) and writes
  ``public.portal_unlocked`` with the anonymous actor; a lockout writes ``public.portal_locked``.
  Refusals raise ``PortalError``: 400 ``invalid_pin`` (not 6 digits, not counted), 403
  ``pin_invalid`` ``{attempts_left}``, 409 ``no_pin``, 429 ``pin_locked`` ``{retry_after}`` or
  ``{disabled: true}``.
- ``portal_data(link, *, request)``: the allow-listed payload (``public_payloads.portal_*``):
  branding, partita, customer (number and masked name), receipt, weighings, oil, charges,
  delivery. Only the partita of the link's customer: never another customer's data, never the
  credit, payments, fiscal documents, compliance, corrections or tanks.
- ``receipt_pdf(link, *, fmt, lang)``: the receipt's portal copy (masked name, never a PIN).

The PIN and the portal key are never logged, audited or stored in clear.

Wave H (H0-1): the portal is the customers': for a weighing of account ``own`` or in an own partita
(conto proprio) ``unlock`` (before counting the attempt), ``portal_data`` and ``receipt_pdf`` answer
409 ``own_partita_not_supported`` (``partita.require_third_party_weighing``).
"""

import math
from datetime import timedelta

from django.core import signing
from django.core.cache import cache
from django.core.exceptions import ObjectDoesNotExist
from django.db import transaction
from django.db.models import Prefetch, Q
from django.utils import timezone

from ..errors import DomainError
from ..models import AppConfiguration, DeliveryReceipt, PartitaCharge, PublicLink, QueueTicket, Weighing
from ..public_payloads import (
    PORTAL_ETA_FIELDS,
    portal_branding,
    portal_charges,
    portal_customer,
    portal_delivery,
    portal_oil,
    portal_partita,
    portal_receipt,
    portal_weighing,
)
from . import audit, pins, pricing, receipts, staff_alerts
from .partita import require_third_party_weighing

# The counters of the birth-date unlock (views.profile_public: UNLOCK_*), shared with the PIN;
# a test keeps the two in step.
UNLOCK_MAX_FAILURES = 5
UNLOCK_LOCKOUT = timedelta(hours=1)
UNLOCK_MAX_TOTAL_FAILURES = 15

# the partite whose public ETA the portal shows (as the TV)
WAITING_STATUSES = (
    QueueTicket.STATUS_REGISTERED,
    QueueTicket.STATUS_ACCEPTED,
    QueueTicket.STATUS_QUEUED,
    QueueTicket.STATUS_MILLING,
)
# the partite the TV shows, whose QR opens their page
DISPLAY_STATUSES = WAITING_STATUSES + (QueueTicket.STATUS_COMPLETED,)
DISPLAY_SALT = "oilmill.partita-display"
DEFAULT_RECEIPT_FORMAT = "a4"
ETA_CACHE_KEY = "portal:public-etas"
ETA_CACHE_SECONDS = 15


class PortalError(DomainError):
    """A refused portal request: ``{"detail", "code", **extra}`` with ``status`` (extra: only
    counters and seconds, never personal data)."""


def _pin_text(pin):
    """The PIN as 6 digits, or None (a malformed answer is refused before counting it)."""
    if isinstance(pin, bool) or not isinstance(pin, (str, int)):
        return None
    candidate = str(pin).strip()
    return candidate if pins.PIN_RE.fullmatch(candidate) else None


def unlock(link, pin, *, actor) -> dict:
    """``{portal_key, expires_in}`` for the link's current PIN; ``PortalError`` otherwise (see
    the module doc). The counters change under the link's row lock and are committed before
    a refusal is raised."""
    require_third_party_weighing(link.weighing)  # H0-1: never an attempt counted on the mill's own olives
    candidate = _pin_text(pin)
    if candidate is None:
        raise PortalError(400, "invalid_pin", "Il PIN è di 6 cifre: lo trovi sulla ricevuta.")
    now = timezone.now()
    with transaction.atomic():
        # of=self: the weighing's customer is a nullable join (no FOR UPDATE on an outer join)
        locked = PublicLink.objects.select_for_update(of=("self",)).select_related("weighing__customer").get(pk=link.pk)
        outcome = _attempt(locked, candidate, now=now, actor=actor)
    if isinstance(outcome, PortalError):
        raise outcome
    return outcome


def _attempt(link, candidate, *, now, actor):
    if link.unlock_failures >= UNLOCK_MAX_TOTAL_FAILURES:
        return PortalError(
            429, "pin_locked", "Accesso al portale bloccato per questa ricevuta: rivolgiti all'ufficio.", disabled=True
        )
    if link.unlock_locked_until is not None and link.unlock_locked_until > now:
        retry_after = max(1, math.ceil((link.unlock_locked_until - now).total_seconds()))
        return PortalError(429, "pin_locked", "Troppi tentativi: riprova più tardi.", retry_after=retry_after)
    if not pins.has_pin(link):
        return PortalError(409, "no_pin", "Questa pesata non ha un PIN: chiedi la ricevuta all'ufficio.")

    weighing = link.weighing
    customer_number = weighing.customer.customer_number if weighing.customer_id else None
    if pins.check_pin(link, candidate):
        # The counters are left alone: they are shared with the birth-date unlock, and the
        # PIN holder resetting them could guess the birth date for ever (4 wrong dates, the
        # PIN, again). Only a new PIN (a reprint) or a reissued link restarts them.
        audit.record(
            "public.portal_unlocked",
            {"weighing_id": weighing.pk, "customer_number": customer_number},
            actor=actor,
            target=weighing,
        )
        return {"portal_key": pins.portal_key(link), "expires_in": pins.PORTAL_KEY_MAX_AGE}

    link.unlock_failures += 1
    locks = link.unlock_failures % UNLOCK_MAX_FAILURES == 0
    if locks:
        link.unlock_locked_until = now + UNLOCK_LOCKOUT
    link.save(update_fields=["unlock_failures", "unlock_locked_until"])
    if locks:
        record_lockout(link, actor=actor, path="pin")
    attempts_left = 0 if locks else UNLOCK_MAX_FAILURES - link.unlock_failures % UNLOCK_MAX_FAILURES
    return PortalError(403, "pin_invalid", "PIN non corretto.", attempts_left=attempts_left)


def record_lockout(link, *, actor, path):
    """A link just locked (every 5th wrong answer) or disabled (the 15th), by the PIN or the
    birth date (``path``): someone may be burning the customer's attempts (the token is also on
    the TV). The audit ``public.portal_locked`` and the office event ``portal.locked
    {weighing_id, status: "locked"|"disabled"}`` (ids only), so the office reissues the link."""
    weighing = link.weighing
    disabled = link.unlock_failures >= UNLOCK_MAX_TOTAL_FAILURES
    audit.record(
        "public.portal_locked",
        {
            "weighing_id": weighing.pk,
            "customer_number": weighing.customer.customer_number if weighing.customer_id else None,
            "failures": link.unlock_failures,
            "disabled": disabled,
            "path": path,
        },
        actor=actor,
        target=weighing,
    )
    staff_alerts.publish("portal.locked", weighing_id=weighing.pk, status="disabled" if disabled else "locked")


def locked_links_count(now=None) -> int:
    """The links of the receipts whose portal and birth-date unlock are locked now (for an hour)
    or disabled (until the office reissues them): ``/staff-alerts/summary/``."""
    now = now or timezone.now()
    return PublicLink.objects.filter(revoked_at__isnull=True).filter(
        Q(unlock_locked_until__gt=now) | Q(unlock_failures__gte=UNLOCK_MAX_TOTAL_FAILURES)
    ).count()


def _related(instance, name):
    """A reverse one-to-one (``ticket.batch``, ``weighing.receipt``...) or None."""
    try:
        return getattr(instance, name)
    except ObjectDoesNotExist:
        return None


def _partita_of(weighing):
    """The partita of the weighing, with what the portal reads in a fixed number of queries;
    None without one. Never someone else's data: also None when the partita, or any delivery
    in it, belongs to another customer (data breaking the partita invariant of
    services.partita: its charges and oil would mix two customers)."""
    if weighing.queue_ticket_id is None or weighing.customer_id is None:
        return None
    ticket = (
        QueueTicket.objects.select_related("campaign", "customer", "charges_closed_by", "batch", "settlement")
        .prefetch_related(
            Prefetch("weighings", queryset=Weighing.objects.select_related("cultivar").order_by("occurred_at", "id")),
            Prefetch("charges", queryset=PartitaCharge.objects.select_related("item")),
        )
        .filter(pk=weighing.queue_ticket_id)
        .first()
    )
    if ticket is None or ticket.customer_id != weighing.customer_id:
        return None
    if any(item.customer_id != ticket.customer_id for item in ticket.weighings.all()):
        return None
    return ticket


def _public_etas() -> dict:
    """``{ticket_id: {estimated_wait_minutes, estimated_start_at, estimated_end_at}}`` of the
    queue, shared by every open portal for ETA_CACHE_SECONDS: each tab reloads every 60 s
    and the predictions read the whole queue. Only ids and times are cached (the predictions
    also carry names). A cache that fails is skipped (oilmill.cache fails open)."""
    etas = cache.get(ETA_CACHE_KEY)
    if etas is None:
        from .insights import build_operations_insights

        etas = {
            item["ticket_id"]: {key: item.get(key) for key in PORTAL_ETA_FIELDS}
            for item in build_operations_insights().get("predictions", [])
            if item.get("ticket_id") is not None
        }
        cache.set(ETA_CACHE_KEY, etas, ETA_CACHE_SECONDS)
    return etas


def _prediction(ticket):
    if ticket is None or ticket.status not in WAITING_STATUSES:
        return None
    return _public_etas().get(ticket.id)


def portal_data(link, *, request) -> dict:
    """The portal of the link's partita (see the module doc); for a delivery not yet in a
    partita, the delivery alone."""
    weighing = Weighing.objects.select_related("customer", "cultivar", "receipt__campaign", "queue_ticket").get(
        pk=link.weighing_id)
    require_third_party_weighing(weighing)
    ticket = _partita_of(weighing)
    batch = _related(ticket, "batch") if ticket is not None else None
    settlement = _related(ticket, "settlement") if ticket is not None else None
    weighings = list(ticket.weighings.all()) if ticket is not None else [weighing]
    charges = pricing.summary(ticket) if ticket is not None else None
    # review D2: the gross amounts (VAT included), as the credit and the reminders show them
    amounts = pricing.delivery_amounts(settlement, charges) if settlement is not None and charges is not None else None
    return {
        "branding": portal_branding(request, AppConfiguration.get_current()),
        "partita": portal_partita(ticket, _prediction(ticket)),
        "customer": portal_customer(weighing.customer),
        "receipt": portal_receipt(_related(weighing, "receipt")),
        "weighings": [portal_weighing(item) for item in weighings],
        "oil": portal_oil(batch, ticket.olives_kg) if ticket is not None else None,
        "charges": portal_charges(charges) if charges is not None else None,
        "delivery": portal_delivery(settlement, batch, amounts),
    }


def receipt_pdf(link, *, fmt=DEFAULT_RECEIPT_FORMAT, lang="it"):
    """``(pdf bytes, filename)`` of the receipt's portal copy: the customer's name masked, no
    PIN. 400 ``invalid_format`` / ``invalid_lang`` for unknown options."""
    try:
        receipts.check_options(fmt, "portal", lang, copies=receipts.RENDER_COPIES)
    except receipts.ReceiptError as error:
        raise PortalError(400, error.code, error.detail) from None
    weighing = Weighing.objects.select_related("customer", "cultivar", "queue_ticket").get(pk=link.weighing_id)
    require_third_party_weighing(weighing)
    pdf = receipts.render_pdf(weighing, fmt=fmt, copy="portal", lang=lang, masked=True)
    receipt = DeliveryReceipt.objects.select_related("campaign").filter(weighing=weighing).first()
    if receipt is not None:
        filename = f"ricevuta-{receipt.campaign.label.replace('/', '-')}-{receipt.number}.pdf"
    else:
        filename = "ricevuta.pdf"
    return pdf, filename


# --- the QR of the TV ---------------------------------------------------------------------------------
# Never a receipt's link: whoever reads the TV must not reach the PIN or the birth-date unlock of a
# customer, whose wrong answers would lock them. The token is the partita's id signed (not guessable).


def display_tokens(tickets) -> dict:
    """``{ticket_id: token}`` of the TV's QR of the third-party ``tickets``."""
    signer = signing.Signer(salt=DISPLAY_SALT)
    return {ticket.id: signer.sign(str(ticket.id)) for ticket in tickets}


def display_data(token, *, request) -> dict:
    """The page of the TV's QR: the partita as the TV shows it (number, state, kilos, ETA, customer
    number and masked name). 404 ``not_found`` for a token not made here, 410 ``link_gone`` once
    the partita left the TV."""
    try:
        ticket_id = int(signing.Signer(salt=DISPLAY_SALT).unsign(str(token)))
    except (signing.BadSignature, ValueError):
        raise PortalError(404, "not_found", "Link non trovato.") from None
    ticket = QueueTicket.objects.select_related("customer", "campaign").filter(
        pk=ticket_id, account=QueueTicket.ACCOUNT_THIRD_PARTY).first()
    if ticket is None:
        raise PortalError(404, "not_found", "Link non trovato.")
    if ticket.status not in DISPLAY_STATUSES:
        raise PortalError(410, "link_gone", "Link scaduto o revocato.")
    return {
        "branding": portal_branding(request, AppConfiguration.get_current()),
        "partita": portal_partita(ticket, _prediction(ticket)),
        "customer": portal_customer(ticket.customer),
    }
