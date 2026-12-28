"""Life cycle of a weighing: edit, validate, invalidate, delete (Phase 1, step D19).

- Every write locks the row and saves only the fields it changes: the row also holds the
  partita link, written by concurrent enqueues (a full save from a stale instance put
  ``queue_ticket`` back to NULL).
- A validated weighing is billed: only administrators edit it; every edit is audited with
  the values before and after.
- Validating is idempotent. Invalidating needs the office (forklift: never), and after
  ``VALIDATION_UNDO_WINDOW`` an administrator: the office can undo a mistake, not quietly
  remove an old billed weighing.
- Invalidating, deleting or re-weighing a weighing that is in a partita: allowed while the
  partita is still queued (it leaves the partita, and a partita left empty is removed),
  refused with 409 once milling started. A partita left empty is never removed with its
  charge lines, closed charges or notices (CASCADE): 409 ``partita_has_charges`` or
  ``partita_has_notices``, as the removal from the queue (services.queue.remove).
- Closed charges (F3) are a snapshot of the partita's kilos and prices: while
  ``charges_closed_at`` is set, the weights, the applied price and the customer of its
  weighings do not change (409 ``charges_closed``); an administrator reopens them first.
- Lock order: weighings, then their ticket (as in services.partita), to avoid deadlocks.
- Wave H (WH-P): a validated own weighing's intake copies its kg and date, and its A1 and valuation
  read its provenance. An edit of those (here and in services.provenance) locks the intake after the
  weighing and its supplier, before the partita (``lock_own_intake``); 409 ``weighing_has_intake``
  while the intake is approved, paid or invoiced, else the intake follows (kg, ``received_at``, the
  daily A1's key, its warnings), its valuation goes back to ``open`` and its A1 drafts are synced
  (``purchases.on_weighing_edited``). The empty partita a weighing leaves gives its booking back to
  checked in (``booking.on_partita_removed``, WH-B) before it is deleted.
- ``expected_version`` (edit, assign_customer, validate): the client's If-Match, compared on
  the locked row (preconditions.check_version: 412, nothing written). The domain refusals
  come first, so the client learns why (409 ``weighing_validated``, ``weighing_in_partita``);
  validating a validated weighing is "already applied", whatever the version.
"""

import copy
from datetime import timedelta
from decimal import Decimal

from django.db import models, transaction
from django.utils import timezone

from .. import realtime
from ..errors import DomainError
from ..models import DeliveryReceipt, QueueTicket, Weighing
from ..permissions import ADMINS, STAFF, user_role
from ..preconditions import check_version
from .audit import record as audit
from .partita import total_kg

VALIDATION_UNDO_WINDOW = timedelta(minutes=15)
WEIGHT_FIELDS = frozenset({"gross_kg", "tare_kg", "net_kg"})
# what the charges of the weighing's partita are computed on, besides the weights (F3)
CHARGED_FIELDS = frozenset({"applied_price_per_kg"})


class LifecycleError(DomainError):
    """A refused weighing operation: HTTP ``status`` and a stable ``code`` (with ``extra``
    ids and states for the response)."""

    def __init__(self, message, status=400, code="invalid", **extra):
        super().__init__(status, code, message, **extra)


class ValidationResult(tuple):
    """``(weighing, ticket or None)`` of validate(), with ``already_applied``: the weighing
    was validated before this call (nothing written)."""

    def __new__(cls, weighing, ticket, already_applied=False):
        result = super().__new__(cls, (weighing, ticket))
        result.already_applied = already_applied
        return result


def _locked(pk):
    # of=self: customer is a nullable join (Postgres refuses FOR UPDATE on it)
    return Weighing.objects.select_for_update(of=("self",)).select_related("customer").get(pk=pk)


def _plain(value):
    if isinstance(value, Decimal):
        return str(value)
    if hasattr(value, "isoformat"):
        return value.isoformat()
    if isinstance(value, models.Model):
        return value.pk
    return value


def _snapshot(weighing, fields):
    return {field: _plain(getattr(weighing, field)) for field in sorted(fields)}


def _partita_of(weighing):
    """The weighing's partita, locked (after the weighing: the lock order), or None."""
    if weighing.queue_ticket_id is None:
        return None
    return QueueTicket.objects.select_for_update().get(pk=weighing.queue_ticket_id)


def _charges_open(ticket):
    """409 ``charges_closed`` while the partita's charges are closed: they priced its kilos."""
    if ticket is not None and ticket.charges_closed_at is not None:
        raise LifecycleError("Gli addebiti della partita sono chiusi: un amministratore deve riaprirli prima.", 409,
                             code="charges_closed", queue_ticket_id=ticket.id)


def _open_ticket(weighing):
    """The weighing's partita, locked, if it can still change: 409 ``not_editable`` once
    milling started, ``charges_closed`` with closed charges."""
    ticket = _partita_of(weighing)
    if ticket is None:
        return None
    if ticket.status != QueueTicket.STATUS_QUEUED:
        raise LifecycleError("La pesata è in una partita già in molitura: non si può più modificare.", 409,
                             code="not_editable", queue_ticket_id=ticket.id, current_status=ticket.status)
    _charges_open(ticket)
    return ticket


def _leave_partita(weighing, *, actor, reason):
    from .queue import publish_ticket_removed

    ticket = _open_ticket(weighing)
    if ticket is None:
        return
    last = not ticket.weighings.exclude(pk=weighing.pk).exists()
    if last and ticket.charges.exists():
        # the empty partita would be deleted, and its charge lines with it (CASCADE)
        raise LifecycleError("La partita ha addebiti registrati: eliminali prima di togliere la sua ultima pesata.", 409,
                             code="partita_has_charges", queue_ticket_id=ticket.id)
    if last and ticket.notifications.exists():
        raise LifecycleError("Il cliente ha già ricevuto avvisi per questa partita: non si può togliere la sua ultima pesata.",
                             409, code="partita_has_notices", queue_ticket_id=ticket.id)
    weighing.queue_ticket = None
    weighing.save(update_fields=["queue_ticket"])
    if not last:
        ticket.olives_kg = total_kg(ticket)
        ticket.save(update_fields=["olives_kg", "updated_at"])
        return
    # wave H (WH-B): the booking of the partita goes back to checked in (it holds the slot's kilos and
    # names a partita no more), as on the removal from the queue (services.queue.remove)
    from . import booking as booking_service

    booking_id = booking_service.on_partita_removed(ticket, actor=actor)
    audit(
        "queue.removed",
        {"ticket_id": ticket.id, "queue_number": ticket.queue_number, "campaign": ticket.campaign.label,
         "position": ticket.position, "weighing_ids": [weighing.id], "reason": reason,
         **({"booking_id": booking_id} if booking_id is not None else {})},
        actor=actor,
        target=ticket,
    )
    ticket_id, queue_number = ticket.id, ticket.queue_number
    ticket.delete()  # a partita without deliveries makes no sense in the queue
    publish_ticket_removed(ticket_id, queue_number, [weighing.id], actor=actor)


def default_price(customer, day=None):
    """Milling price per kg of a delivery of ``customer`` on ``day`` (local date, default today)."""
    from .pricing import default_milling_price

    day = day or timezone.localdate()
    return default_milling_price(_priced_as(customer, day), day)


def _priced_as(customer, day):
    """``customer`` as the price list sees it on ``day``: with the cooperative on, a member is who the
    members' book says is active that day, not ``Customer.is_member``."""
    from . import cooperative

    if customer is None or not cooperative.is_on():
        return customer
    member = cooperative.member_of(customer.id)
    priced = copy.copy(customer)  # never saved: only the price reads it
    priced.is_member = member is not None and member.active_on(day)
    return priced


def _follow_the_list(weighing):
    """An ``auto`` price set again from the customer and the day of ``weighing`` (unsaved): the changed
    fields, and ``manual_price_kept`` when a price typed by hand differs from the list."""
    if weighing.account == Weighing.ACCOUNT_OWN:  # the mill charges no milling of its own olives
        return [], []
    listed = default_price(weighing.customer, price_day(weighing))
    if weighing.price_source == Weighing.PRICE_MANUAL and weighing.applied_price_per_kg is not None:
        if weighing.applied_price_per_kg == listed:
            return [], []
        return [], [{"code": "manual_price_kept", "manual": str(weighing.applied_price_per_kg), "list": str(listed)}]
    if weighing.applied_price_per_kg == listed:
        return [], []
    weighing.applied_price_per_kg = listed
    return ["applied_price_per_kg"], []


def price_day(weighing):
    """The local date that prices a delivery: the day it was weighed."""
    return timezone.localtime(weighing.occurred_at).date() if weighing.occurred_at else timezone.localdate()


def provenance_snapshot(weighing):
    """Provenance of a delivery as plain data, parcels included (audit snapshots: never on a
    public endpoint, the portal or a socket)."""
    return {
        "cultivar": weighing.cultivar.name if weighing.cultivar_id else None,
        "harvest_date": weighing.harvest_date.isoformat() if weighing.harvest_date else None,
        "harvest_method": weighing.harvest_method,
        "is_organic": weighing.is_organic,
        "certification": weighing.certification,
        "certification_name": weighing.certification_name,
        "parcels": [
            {"comune_code": p.comune_code, "sezione": p.sezione, "foglio": p.foglio, "particella": p.particella}
            for p in weighing.parcels.all()
        ],
    }


def edit(pk, changes, *, actor, expected_version=None):
    """Apply already-validated field ``changes`` (serializer data) to weighing ``pk``;
    ``expected_version``: the If-Match of the request (412 when the weighing changed)."""
    with transaction.atomic():
        weighing = _locked(pk)
        check_version(weighing, expected_version)
        typed_price = "applied_price_per_kg" in changes and changes["applied_price_per_kg"] is not None
        changes = {field: value for field, value in changes.items() if getattr(weighing, field) != value}
        if typed_price and weighing.price_source != Weighing.PRICE_MANUAL:
            changes["price_source"] = Weighing.PRICE_MANUAL
        elif "applied_price_per_kg" in changes and changes["applied_price_per_kg"] is None:
            changes["price_source"] = Weighing.PRICE_AUTO  # cleared: the list applies again
        if not changes:
            return weighing
        if weighing.is_validated and user_role(actor) not in ADMINS:
            raise LifecycleError("Pesata validata: solo un amministratore può modificarla.", 403, code="weighing_validated")
        if "customer" in changes:
            if weighing.is_validated:
                raise LifecycleError("Non puoi cambiare il cliente di una pesata già validata.", code="weighing_validated")
            if weighing.queue_ticket_id is not None:
                _charges_open(_partita_of(weighing))
                raise LifecycleError("La pesata è in coda in una partita: toglila dalla coda prima di cambiare cliente.",
                                     code="weighing_in_partita", queue_ticket_id=weighing.queue_ticket_id)
        intake = _own_intake(weighing, changes)
        if WEIGHT_FIELDS & set(changes):
            ticket = _open_ticket(weighing)
        else:
            ticket = None
            if CHARGED_FIELDS & set(changes):
                # the price of a weighing in a milled partita may change while the charges are
                # open (its milling line is computed), never once they are closed
                _charges_open(_partita_of(weighing))

        follows = "customer" in changes and "price_source" not in changes
        before = _snapshot(weighing, {*changes, *(["applied_price_per_kg"] if follows else [])})
        for field, value in changes.items():
            setattr(weighing, field, value)
        fields = set(changes)
        if follows:
            fields.update(_follow_the_list(weighing)[0])
        if {"net_kg", "tare_kg"} & fields:
            # gross - tare = net stays true; the gross is what was weighed, so it changes only
            # for legacy rows without one
            if weighing.gross_kg is None:
                weighing.gross_kg = weighing.net_kg + (weighing.tare_kg or Decimal("0"))
                fields.add("gross_kg")
            elif "tare_kg" in fields:
                if weighing.tare_kg is None or weighing.tare_kg > weighing.gross_kg:
                    raise LifecycleError("La tara deve essere tra 0 e il peso lordo.", code="invalid_weights")
                weighing.net_kg = weighing.gross_kg - weighing.tare_kg
                fields.add("net_kg")
            else:
                if weighing.net_kg > weighing.gross_kg:
                    raise LifecycleError("Il netto non può superare il peso lordo.", code="invalid_weights")
                weighing.tare_kg = weighing.gross_kg - weighing.net_kg
                fields.add("tare_kg")
        weighing.save(update_fields=sorted(fields))
        if ticket is not None:
            ticket.olives_kg = total_kg(ticket)
            ticket.save(update_fields=["olives_kg", "updated_at"])
        audit(
            "weighing.edited",
            {"weighing_id": weighing.id, "fields": sorted(fields), "validated": weighing.is_validated},
            actor=actor,
            target=weighing,
            before=before,
            after=_snapshot(weighing, fields),
        )
        own_intake_edited(intake, weighing, fields, actor=actor)
        return weighing


def lock_own_intake(weighing):
    """Wave H (WH-P): the live intake of a validated own weighing (locked by the caller), locked after
    its supplier and before the partita (§1.4), or None."""
    from . import purchases

    if not weighing.is_validated or weighing.account != Weighing.ACCOUNT_OWN:
        return None
    return purchases.lock_intake_of(weighing)


def check_own_intake(intake, fields):
    """409 ``weighing_has_intake`` when ``fields`` touch what the intake copies (kg, date) or its A1 and
    valuation read (provenance) and the intake is approved, paid or invoiced."""
    from . import purchases

    if intake is None or not purchases.INTAKE_WEIGHING_FIELDS & set(fields):
        return
    try:
        purchases.check_intake_editable(intake)
    except purchases.PurchaseError as exc:
        raise LifecycleError(str(exc), exc.status, code=exc.code, **exc.extra) from None


def _own_intake(weighing, changes):
    """The intake an edit of ``changes`` follows (``lock_own_intake``, ``check_own_intake``), or None."""
    from . import purchases

    if not purchases.INTAKE_WEIGHING_FIELDS & set(changes):
        return None
    intake = lock_own_intake(weighing)
    check_own_intake(intake, changes)
    return intake


def own_intake_edited(intake, weighing, fields, *, actor):
    """``purchases.on_weighing_edited`` after the save of the weighing (``_own_intake``'s intake)."""
    if intake is None:
        return
    from . import purchases

    try:
        purchases.on_weighing_edited(intake, weighing, fields, actor=actor)
    except purchases.PurchaseError as exc:  # e.g. 409 contract_missing with the policy "block"
        raise LifecycleError(str(exc), exc.status, code=exc.code, **exc.extra) from None


def assign_customer(pk, customer, *, actor, expected_version=None):
    """Give weighing ``pk`` its customer, with the price of its list when the price is automatic:
    ``(weighing, warnings)``. 409 once validated or in a partita, then the If-Match (412)."""
    with transaction.atomic():
        weighing = _locked(pk)
        if weighing.is_validated:
            raise LifecycleError("Non puoi modificare il cliente di una pesata validata.", 409, code="weighing_validated")
        if weighing.queue_ticket_id is not None:
            _charges_open(_partita_of(weighing))
            raise LifecycleError("La pesata è in coda in una partita: toglila dalla coda prima di cambiare cliente.", 409,
                                 code="weighing_in_partita", queue_ticket_id=weighing.queue_ticket_id)
        check_version(weighing, expected_version)
        snapshot = ["applied_price_per_kg", "customer"]
        before = _snapshot(weighing, snapshot)
        weighing.customer = customer
        fields, warnings = _follow_the_list(weighing)
        weighing.save(update_fields=["customer", *fields])
        audit(
            "weighing.customer_assigned",
            {"weighing_id": weighing.id, "customer_number": customer.customer_number},
            actor=actor,
            target=weighing,
            before=before,
            after=_snapshot(weighing, snapshot),
        )
        return weighing, warnings


def validate(pk, *, actor, auto_enqueue=False, expected_version=None):
    """Validate (idempotent); optionally enqueue the weighing as a new partita. Returns a
    ValidationResult (weighing, ticket or None) whose ``already_applied`` tells a weighing
    validated before this call: that is checked before ``expected_version`` (If-Match)."""
    from . import queue
    from .partita import PartitaError

    with transaction.atomic():
        if auto_enqueue:
            # the queue's lock order (capacity, deliveries, partita): two validations never both open a partita
            queue.lock_capacity()
        weighing = _locked(pk)
        if weighing.is_validated:
            return ValidationResult(weighing, None, already_applied=True)
        check_version(weighing, expected_version)
        # wave H, WH-C: a cooperative member's delivery (a contribution chosen is checked; without a choice
        # the member's default of the campaign may make it own)
        from . import cooperative

        try:
            cooperative.on_weighing_validating(weighing, actor=actor)
        except cooperative.CooperativeError as exc:
            raise LifecycleError(str(exc), exc.status, code=exc.code, **exc.extra) from None
        own = weighing.account == Weighing.ACCOUNT_OWN
        if weighing.customer is None and not own:  # WH-P: an own delivery without a supplier is the own harvest (AP)
            raise LifecycleError("Impossibile validare: la pesata non ha un cliente associato.", code="customer_required")
        weighing.is_validated = True
        weighing.validated_at = timezone.now()
        weighing.validated_by = actor if getattr(actor, "is_authenticated", False) else None
        # the price is fixed from here on: an automatic one takes the list in force on the day weighed
        fields = ["is_validated", "validated_at", "validated_by", *_follow_the_list(weighing)[0]]
        weighing.save(update_fields=fields)
        audit(
            "weighing.validated",
            {"weighing_id": weighing.id, "customer_number": weighing.customer.customer_number if weighing.customer else None,
             "net_kg": str(weighing.net_kg)},
            actor=actor,
            target=weighing,
            undoable=True,
        )
        ticket = None
        if own:
            # wave H (H0-3): the olives become the mill's (the OliveIntake and its A1/AP, WH-P); WH-P
            # builds their own partita, never the third-party auto-enqueue below
            from . import purchases

            try:
                purchases.on_weighing_validated(weighing, actor=actor)
            except purchases.PurchaseError as exc:  # e.g. 409 contract_missing with the policy "block"
                raise LifecycleError(str(exc), exc.status, code=exc.code, **exc.extra) from None
        elif auto_enqueue and weighing.queue_ticket_id is None:
            try:
                ticket, _event = queue.enqueue_automatic(weighing.customer, [weighing], actor=actor)
            except PartitaError:
                ticket = None  # enqueued meanwhile by someone else: nothing to do
        weighing.refresh_from_db()
        return ValidationResult(weighing, ticket)


def invalidate(pk, *, actor):
    with transaction.atomic():
        weighing = _locked(pk)
        if not weighing.is_validated:
            return weighing
        role = user_role(actor)
        if role not in STAFF:
            raise LifecycleError("Solo l'ufficio può annullare una validazione.", 403, code="forbidden")
        if role not in ADMINS and (weighing.validated_at is None or timezone.now() - weighing.validated_at > VALIDATION_UNDO_WINDOW):
            raise LifecycleError("Annullare una validazione dopo 15 minuti spetta a un amministratore.", 403, code="validation_window_expired")
        fields = ["is_validated", "validated_at", "validated_by", "queue_ticket"]
        before = _snapshot(weighing, fields)
        _leave_partita(weighing, actor=actor, reason="weighing.invalidated")
        if weighing.account == Weighing.ACCOUNT_OWN:  # wave H (H0-3): its OliveIntake (WH-P)
            from . import purchases

            try:
                purchases.on_weighing_invalidated(weighing, actor=actor)
            except purchases.PurchaseError as exc:  # its intake paid or invoiced (WH-P)
                raise LifecycleError(str(exc), exc.status, code=exc.code, **exc.extra) from None
        weighing.is_validated = False
        weighing.validated_at = None
        weighing.validated_by = None
        weighing.save(update_fields=["is_validated", "validated_at", "validated_by"])
        audit(
            "weighing.invalidated",
            {"weighing_id": weighing.id, "customer_number": weighing.customer.customer_number if weighing.customer else None},
            actor=actor,
            target=weighing,
            before=before,
            after=_snapshot(weighing, fields),
        )
        return weighing


def delete(pk, *, actor):
    with transaction.atomic():
        weighing = _locked(pk)
        role = user_role(actor)
        if role not in STAFF:
            raise LifecycleError("Solo l'ufficio può eliminare una pesata.", 403, code="forbidden")
        if weighing.is_validated and role not in ADMINS:
            raise LifecycleError("Solo gli amministratori possono eliminare una pesata validata.", 403, code="weighing_validated")
        if weighing.account == Weighing.ACCOUNT_OWN and hasattr(weighing, "olive_intake"):
            # WH-P: the intake (PROTECT) is the olives' history and its A1: invalidate the weighing instead
            raise LifecycleError("La pesata ha un'assunzione di olive del frantoio: si invalida, non si elimina.", 409,
                                 code="weighing_has_intake", intake_id=weighing.olive_intake.id)
        snapshot = _snapshot(
            weighing,
            ["source", "source_ref", "occurred_at", "gross_kg", "tare_kg", "net_kg", "is_validated", "queue_ticket", "applied_price_per_kg",
             # the customer's transport document (R12, ADM-1) goes with the row too
             "customer_document_number", "customer_document_date"],
        )
        snapshot["customer_number"] = weighing.customer.customer_number if weighing.customer else None
        # what goes with the row: its provenance (parcels included, F2) and the number of its
        # delivery receipt (F4: numbers may have gaps, the audit tells why)
        snapshot["provenance"] = provenance_snapshot(weighing)
        receipt = DeliveryReceipt.objects.select_related("campaign").filter(weighing=weighing).first()
        snapshot["receipt_number"] = receipt.number if receipt else None
        snapshot["receipt_campaign"] = receipt.campaign.label if receipt else None
        _leave_partita(weighing, actor=actor, reason="weighing.deleted")
        audit("weighing.deleted", {"weighing_id": weighing.id, **snapshot}, actor=actor, target=weighing, before=snapshot)
        weighing_id = weighing.id
        weighing.delete()
        # the clients drop the row (the id only: the details are gone with it)
        realtime.publish_after_commit("operations", {"event": "weighing.deleted", "id": weighing_id})
