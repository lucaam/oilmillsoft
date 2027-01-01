"""The queue of partite: the moves (``TRANSITIONS``, the only definition the UI reads), advance, enqueue and
join, removal and undo, the oil of a milling.

Every operation holds the capacity lock (the AppConfiguration row), then the deliveries, then the partita and
its batch (docs/specs/amministrazione-sian-pacchetti.md §1.4), and audits the state before and after; an undo
applies only while the partita is as its event left it (otherwise 409). Websocket events carry ids and states."""

from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.db import models, transaction
from django.db.models import Exists, F, OuterRef, Prefetch
from django.utils import timezone

from .. import realtime
from ..errors import DomainError
from ..models import (
    AppConfiguration,
    AuditEvent,
    Campaign,
    Customer,
    MillingBatch,
    OilSettlement,
    ProcessingLine,
    QueueTicket,
    SianOperation,
    Weighing,
)
from ..preconditions import check_version
from . import booking as booking_service
from . import compliance, credits, milling_hooks, sian_hooks, stock
from . import oil as oil_service
from .audit import record as audit
from .common import iso, local_day
from .numbering import next_position
from .partita import (
    attach_weighings,
    create_partita,
    customer_number_of,
    group_identity,
    group_of,
    is_third_party,
    matches_group,
    partita_ref,
    total_kg,
)

Q = QueueTicket
TRANSITIONS = {
    Q.STATUS_REGISTERED: (Q.STATUS_ACCEPTED, Q.STATUS_QUEUED),
    Q.STATUS_ACCEPTED: (Q.STATUS_REGISTERED, Q.STATUS_QUEUED),
    Q.STATUS_QUEUED: (Q.STATUS_MILLING,),
    Q.STATUS_MILLING: (Q.STATUS_QUEUED, Q.STATUS_COMPLETED),
    Q.STATUS_COMPLETED: (Q.STATUS_MILLING, Q.STATUS_COLLECTED),
    Q.STATUS_COLLECTED: (Q.STATUS_COMPLETED,),
}
UNDOABLE_EVENTS = ("queue.enqueued", "queue.status_changed", "queue.removed", "queue.weighings_attached")
# A partita leaves the queue only before milling: afterwards its deliveries are milled (and
# the batch is the oil's history); put it back in the queue first.
REMOVABLE = (Q.STATUS_REGISTERED, Q.STATUS_ACCEPTED, Q.STATUS_QUEUED)
# The time of the fact a client may send with a move (``occurred_at``, offline replays): as
# old as the outbox keeps an operation (OFFLINE_MAX_AGE_HOURS, 48 h: a retry after a long
# outage is still accepted), at most 2 minutes ahead (clock skew of a tablet).
OCCURRED_AT_MAX_AHEAD = timedelta(minutes=2)


def occurred_at_max_age():
    from django.conf import settings

    return timedelta(hours=settings.OFFLINE_MAX_AGE_HOURS)


class QueueError(DomainError):
    """A refused queue operation: HTTP ``status``, a stable ``code`` and ``extra`` ids, numbers and states."""

    def __init__(self, message, status=409, code="conflict", **extra):
        super().__init__(status, code, message, **extra)


def transitions_map():
    """The moves of the queue: the offline client computes its buttons from here, never from a copy."""
    return {
        "transitions": {status: list(moves) for status, moves in TRANSITIONS.items()},
        "removable": list(REMOVABLE),
    }


def _has_settlement(ticket):
    try:
        return ticket.settlement is not None  # select_related by the queue viewset: no query per row
    except OilSettlement.DoesNotExist:
        return False


def allowed_transitions(ticket):
    moves = list(TRANSITIONS.get(ticket.status, ()))
    if ticket.status == Q.STATUS_COLLECTED and _has_settlement(ticket):
        # transition refuses it (409): the delivery is undone by its own action
        moves.remove(Q.STATUS_COMPLETED)
    return moves


def lock_capacity() -> int:
    """The milling-capacity lock: every path that starts millings holds it, or two could see the same free slot."""
    config = AppConfiguration.get_current()
    config = AppConfiguration.objects.select_for_update().get(pk=config.pk)
    return max(1, int(config.milling_capacity or 1))


def _has_oil(batch):
    """Oil recorded on the batch or moved to a tank: either way the batch is the oil's history, never deleted."""
    if batch is None:
        return False
    recorded = (batch.oil_liters or Decimal("0")) > 0 or (batch.oil_kg or Decimal("0")) > 0
    return recorded or batch.tank_movements.exists()


def _ticket_for_update(ticket_id):
    # the partita's row only (``of``), as molenda, pricing and stock lock it: the join would lock its
    # customer FOR UPDATE at the partita's place in the order of §1.4, where the customer comes first
    ticket = Q.objects.select_for_update(of=("self",)).select_related("customer").filter(pk=ticket_id).first()
    if ticket is None:
        raise QueueError("Ticket non trovato.", 404, code="not_found")
    return ticket


def _snapshot(ticket):
    return {"status": ticket.status, "position": ticket.position, "olives_kg": str(ticket.olives_kg)}


def _customer_name(ticket):
    """The customer's name for the operator's toast (staff only); None for an own partita."""
    return ticket.customer.full_name if ticket.customer_id is not None else None


def due_date_after(moment, days=None):
    """The milling deadline ``days`` (default: the configured ones) after ``moment``; None without one."""
    if days is None:
        days = AppConfiguration.get_current().milling_due_days
    return moment + timedelta(days=days) if days and moment else None


def milling_due_date(weighings):
    """Deadline of a partita: the configured days after its first validated delivery."""
    moments = [w.validated_at or w.occurred_at for w in weighings]
    return due_date_after(min(moments)) if moments else None


# --- transitions --------------------------------------------------------------------------


def _oil_payload(oil_kg, oil_liters):
    """The oil a request gave, for the audit payload (None when not given)."""
    return {
        "oil_liters": str(oil_liters) if oil_liters is not None else None,
        "oil_kg": str(oil_kg) if oil_kg is not None else None,
    }


def _record_on(batch, ticket, *, oil_kg=None, oil_liters=None, oil_yield=None):
    """The oil of a request on ``batch`` (unsaved), with the density configured now: the fields to save."""
    return oil_service.record(batch, olives_kg=ticket.olives_kg, oil_kg=oil_kg, oil_liters=oil_liters, oil_yield=oil_yield)


def _stale(ticket, message, code="stale_status", batch=None):
    """The refusal of a partita no longer as the client saw it, with its state and the batch to correct the oil on."""
    extra = {"current_status": ticket.status, "updated_at": iso(ticket.updated_at)}
    if batch is not None:
        extra.update(batch_id=batch.id, batch_version=batch.version)
    return QueueError(message, code=code, **extra)


def _same_oil(batch, *, oil_kg, oil_liters, oil_yield):
    """Whether ``batch`` already holds the oil a request asks for (no oil asked: always)."""
    if oil_kg is None and oil_liters is None and oil_yield is None:
        return True
    if batch is None:
        return False
    if oil_kg is not None:
        return (batch.oil_kg or Decimal("0")) == oil_kg
    if oil_liters is not None:
        return (batch.oil_liters or Decimal("0")) == oil_liters
    return batch.oil_yield_l_per_kg == oil_yield


def _already_applied(ticket, *, oil_kg, oil_liters, oil_yield):
    """A move replayed on a partita already there: applied, unless a completion asks for another oil."""
    if ticket.status != Q.STATUS_COMPLETED:
        return
    batch = MillingBatch.objects.filter(ticket=ticket).first()
    if _same_oil(batch, oil_kg=oil_kg, oil_liters=oil_liters, oil_yield=oil_yield):
        return
    if _has_oil(batch):
        raise _stale(ticket, "La partita è già pronta con un altro olio registrato: correggi l'olio della molitura.", "has_oil", batch)
    raise _stale(ticket, "La partita è già pronta, senza olio registrato: registra l'olio della molitura.", batch=batch)


def _oil_locked(batch, current):
    """An edit of the oil of ``batch`` that ``compliance.oil_edit_allowed`` refuses, refused with its code."""
    if batch is None:
        return
    allowed, code = compliance.oil_edit_allowed(batch)
    if not allowed:
        raise QueueError("L'olio di questa molitura non si modifica più: usa la correzione dell'olio.",
                         code=code or "oil_locked", current_status=current, batch_id=batch.id)


def _completion_warnings(result):
    """The warnings of ``stock.on_milling_completed`` (it returns ``(movements, warnings)``)."""
    if isinstance(result, tuple) and len(result) == 2:
        return [dict(warning) for warning in (result[1] or [])]
    return []


def _line(ticket, line_id=None):
    """The line a milling names: the one given, else its booking slot's, else the mill's only active line (stored,
    so that a second line activated later does not leave the milling without one); None with more active lines."""
    if line_id is not None:
        line = ProcessingLine.objects.filter(pk=line_id, is_active=True).first()
        if line is None:
            raise QueueError("La linea indicata non esiste o non è attiva.", 400, code="invalid_processing_line", field="line_id")
        return line
    if ticket.booking_id is not None and ticket.booking.slot.line.is_active:
        return ticket.booking.slot.line  # a line switched off since the booking does not mill: as without a booking
    return ProcessingLine.for_batch(None)


def transition(ticket_id, next_status, *, actor, oil_liters=None, oil_yield=None, oil_kg=None, position=None,
               event_type="queue.status_changed", expect_status=None, occurred_at=None, allow_already_applied=False,
               override_reason=None, destination=None, tank_id=None, line_id=None):
    """Move a partita to ``next_status``: (ticket, audit event), or (ticket, None) when already applied."""
    undoing = event_type == "queue.undo.status_changed"
    with transaction.atomic():
        capacity = lock_capacity()
        ticket = _ticket_for_update(ticket_id)
        ticket.warnings = []
        current = ticket.status
        if expect_status is not None and current != expect_status:
            if allow_already_applied and current == next_status:
                _already_applied(ticket, oil_kg=oil_kg, oil_liters=oil_liters, oil_yield=oil_yield)
                ticket.already_applied = True  # the event is None: nothing was written
                return ticket, None
            if undoing:
                raise _stale(ticket, "Il ticket è cambiato dopo questa operazione: annullamento non applicabile.")
            raise _stale(ticket, f"La partita è cambiata nel frattempo: ora è «{current}».")
        if next_status not in TRANSITIONS.get(current, ()):
            raise QueueError(f"Transizione non consentita: {current} → {next_status}.", code="transition_not_allowed",
                             current_status=current)
        if next_status == Q.STATUS_MILLING and Q.objects.filter(status=Q.STATUS_MILLING).exclude(pk=ticket.pk).count() >= capacity:
            raise QueueError(f"Capacità di molitura raggiunta ({capacity}).", code="capacity_full", milling_capacity=capacity)
        if current == Q.STATUS_COLLECTED and next_status == Q.STATUS_COMPLETED and OilSettlement.objects.filter(ticket=ticket).exists():
            # the delivery closed the charges (and may have loaded the molenda into a tank)
            raise QueueError("La partita ha una consegna registrata: annulla la consegna per riportarla a pronta.",
                             code="transition_not_allowed", current_status=current)
        if next_status == Q.STATUS_MILLING and current == Q.STATUS_QUEUED:
            # the only point that may stop a start: a refusal rolls everything back
            ticket.warnings = list(compliance.guard_milling_start(ticket, actor=actor, reason=override_reason) or [])

        before = _snapshot(ticket)
        now = timezone.now()
        when = occurred_at or now
        batch = MillingBatch.objects.select_for_update().filter(ticket=ticket).first()
        reopened = completed_batch = None
        fields = ["status", "updated_at"]
        if next_status == Q.STATUS_QUEUED and current == Q.STATUS_MILLING:
            if ticket.charges_closed_at is not None:
                # back in the queue the partita takes more deliveries and weight edits: its
                # closed charges (a snapshot of kilos and prices) would go stale
                raise QueueError("Gli addebiti della partita sono chiusi: un amministratore deve riaprirli prima di rimetterla in coda.",
                                 code="charges_closed", current_status=current)
            if _has_oil(batch):
                raise QueueError("La molitura ha già olio registrato: completala invece di rimetterla in coda.", code="has_oil",
                                 current_status=current)
            if batch is not None:
                batch.delete()
            ticket.position = position if position is not None else next_position()
            fields.append("position")
        elif next_status == Q.STATUS_MILLING:
            if batch is None:
                MillingBatch.objects.create(ticket=ticket, started_at=when, line=_line(ticket, line_id))
            elif current == Q.STATUS_COMPLETED:
                _oil_locked(batch, current)  # a delivered (or locked) oil is not reopened
                batch.completed_at = None  # reopened: the oil recorded so far stays
                batch.save(update_fields=["completed_at"])
                reopened = batch
            elif batch.started_at is None:
                batch.started_at = when
                batch.save(update_fields=["started_at"])
        elif next_status == Q.STATUS_COMPLETED and current == Q.STATUS_MILLING:
            batch = batch or MillingBatch(ticket=ticket, started_at=None)  # start unknown: not invented
            if batch.started_at is not None and when < batch.started_at:
                if occurred_at is not None:
                    raise QueueError("La fine della molitura non può precedere il suo inizio.", 400, code="occurred_at_before_start",
                                     started_at=iso(batch.started_at))
                when = batch.started_at  # a start sent a little ahead (clock skew of the tablet)
            batch.completed_at = when
            if line_id is not None or batch.line_id is None:  # before the hooks: the "a freddo" reads the line
                batch.line = _line(ticket, line_id)
            _record_on(batch, ticket, oil_kg=oil_kg, oil_liters=oil_liters, oil_yield=oil_yield)
            batch.save()
            completed_batch = batch
        if position is not None and "position" not in fields:  # undo: back to the old place
            ticket.position = position
            fields.append("position")

        ticket.status = next_status
        ticket.save(update_fields=fields)
        if completed_batch is not None:
            completion = stock.on_milling_completed(completed_batch, destination=destination, tank_id=tank_id, actor=actor)
            ticket.warnings.extend(_completion_warnings(completion))
            ticket.warnings.extend(oil_service.yield_warnings(completed_batch.oil_kg, ticket.olives_kg))
            milling_hooks.on_milling_completed(completed_batch, actor=actor)
            sian_hooks.on_milling_completed(completed_batch, actor=actor)
        if reopened is not None:
            stock.on_milling_reopened(reopened, actor=actor)
            milling_hooks.on_milling_reopened(reopened, actor=actor)
            sian_hooks.on_milling_reopened(reopened, actor=actor)
        if next_status == Q.STATUS_COLLECTED:
            credits.on_collected(ticket, actor=actor)
        elif current == Q.STATUS_COLLECTED:
            # a pickup undone (set-status, the queue's undo, the delivery's undo): its provisional
            # credit is cancelled, or 409 credit_has_payments rolls the whole move back
            credits.on_pickup_undone(ticket, actor=actor)
        event = audit(
            event_type,
            {
                "ticket_id": ticket.id,
                "customer_number": customer_number_of(ticket),
                "queue_number": ticket.queue_number,
                "previous_status": current,
                "current_status": next_status,
                "previous_position": before["position"],
                **_oil_payload(oil_kg, oil_liters),
                "occurred_at": iso(occurred_at),  # the time of the fact sent by the client (offline)
            },
            actor=actor,
            target=ticket,
            before=before,
            after=_snapshot(ticket),
            # undoable only if the reverse move exists (registered/accepted -> queued has none) and
            # would be accepted: a completion whose oil the policy locks is corrected, never undone
            undoable=(event_type == "queue.status_changed" and current in TRANSITIONS.get(next_status, ())
                      and (completed_batch is None or compliance.oil_edit_allowed(completed_batch)[0])),
        )
        return ticket, event


def _actor_id(actor):
    return actor.id if getattr(actor, "is_authenticated", False) else None


def publish_ticket_updated(ticket, *, actor, **ids):
    """``queue.updated`` for a change the ticket row does not see (its batch's oil): ids and states only."""
    realtime.publish_after_commit("operations", {
        "event": "queue.updated", "id": ticket.id, "queue_number": ticket.queue_number, "status": ticket.status,
        "updated_at": iso(ticket.updated_at), "actor_id": _actor_id(actor), **ids,
    })


def publish_ticket_removed(ticket_id, queue_number, weighing_ids, *, actor):
    """``queue.removed``: a delete has no post_save signal, so nobody else refreshes."""
    realtime.publish_after_commit("operations", {
        "event": "queue.removed", "id": ticket_id, "queue_number": queue_number,
        "weighing_ids": sorted(weighing_ids), "actor_id": _actor_id(actor),
    })


def record_oil(batch_id, *, actor, oil_liters=None, oil_yield=None, oil_kg=None, notes=None, expected_version=None):
    """The oil of a milling under lock, audited before and after; a completed T0B milling moves its tank too."""
    with transaction.atomic():
        ticket_id = MillingBatch.objects.filter(pk=batch_id).values_list("ticket_id", flat=True).first()
        if ticket_id is None:
            raise QueueError("Molitura non trovata.", 404, code="not_found")
        # lock order of the queue: the ticket, then its batch (a transition takes them so)
        ticket = Q.objects.select_for_update().get(pk=ticket_id)
        batch = MillingBatch.objects.select_for_update().filter(pk=batch_id).first()
        if batch is None:  # dropped by a move back to the queue while this waited for the ticket
            raise QueueError("Molitura non trovata.", 404, code="not_found")
        batch.ticket = ticket
        if batch.ticket.status not in (Q.STATUS_MILLING, Q.STATUS_COMPLETED, Q.STATUS_COLLECTED):
            raise QueueError("L'olio si registra solo per una partita in molitura o completata.", code="not_editable",
                             current_status=batch.ticket.status)
        oil_given = oil_service.has_input({"oil_kg": oil_kg, "oil_liters": oil_liters, "oil_yield": oil_yield})
        if oil_given:
            _oil_locked(batch, ticket.status)  # after the lock the oil changes only by a correction
        check_version(batch, expected_version)
        before = {**oil_service.snapshot(batch), "notes": batch.notes}
        fields = _record_on(batch, batch.ticket, oil_kg=oil_kg, oil_liters=oil_liters, oil_yield=oil_yield)
        if notes is not None:
            batch.notes = notes
            fields.append("notes")
        if fields:
            batch.save(update_fields=fields)
            publish_ticket_updated(ticket, actor=actor, batch_id=batch.id)
        movements = []
        # a reopened milling's load was reversed: its completion loads the tank again
        if oil_given and ticket.status in (Q.STATUS_COMPLETED, Q.STATUS_COLLECTED):
            movements = list(stock.on_oil_recorded(batch, actor=actor) or [])
        if oil_given and batch.completed_at is not None:  # completed or collected: its SIAN draft follows
            sian_hooks.on_oil_recorded(batch, actor=actor)
        after = {**oil_service.snapshot(batch), "notes": batch.notes}
        batch.warnings = oil_service.yield_warnings(batch.oil_kg, ticket.olives_kg) if oil_given else []
        audit(
            "milling.oil_recorded",
            {"batch_id": batch.id, "ticket_id": batch.ticket_id, "unit": batch.oil_measured_unit,
             "movement_ids": [movement.id for movement in movements]},
            actor=actor,
            target=batch.ticket,
            before=before,
            after=after,
        )
        return batch


ADVANCE_UNCHECKED = object()  # the client sent no ``expected_completed_id`` at all


def _start_queued(free_slots, *, actor, now, line=None, freed=None):
    """Start up to ``free_slots`` queued partite in order, skipping those the compliance guard refuses."""
    started, skipped, warnings = [], [], []
    tried = []
    given = freed is None
    while len(started) < free_slots:
        candidates = list(
            Q.objects.select_for_update(of=("self",)).filter(status=Q.STATUS_QUEUED).exclude(pk__in=tried)
            .select_related("customer", "booking__slot__line").order_by("position")[: free_slots - len(started)]
        )
        if not candidates:
            break
        for ticket in candidates:
            tried.append(ticket.id)
            try:
                with transaction.atomic():  # a refusal leaves nothing of the guard behind
                    ticket_warnings = list(compliance.guard_milling_start(ticket, actor=actor, reason=None) or [])
            except compliance.ComplianceError as exc:
                skipped.append({"ticket_id": ticket.id, "code": exc.code})
                continue
            warnings.extend({"ticket_id": ticket.id, **warning} for warning in ticket_warnings)
            before_started = _snapshot(ticket)
            ticket.status = Q.STATUS_MILLING
            ticket.save(update_fields=["status", "updated_at"])
            # a booked partita mills on its booking's line; the line the completed one frees goes to the
            # first without a booking line (or booked on that line), the others to the tablet's
            chosen = _line(ticket)
            if chosen is not None:
                given = given or chosen == freed
            elif not given:
                chosen, given = freed, True
            else:
                chosen = line
            batch, created = MillingBatch.objects.get_or_create(ticket=ticket, defaults={"started_at": now, "line": chosen})
            if not created and batch.started_at is None:
                batch.started_at = now
                batch.save(update_fields=["started_at"])
            started.append(ticket)
            audit("queue.advanced", {"ticket_id": ticket.id, **partita_ref(ticket), "previous_status": Q.STATUS_QUEUED,
                                     "current_status": Q.STATUS_MILLING},
                  actor=actor, target=ticket, before=before_started, after=_snapshot(ticket))
    return started, skipped, warnings


def advance(*, actor, oil_liters=None, oil_yield=None, oil_kg=None, expected_completed_id=ADVANCE_UNCHECKED,
            destination=None, tank_id=None, line_id=None):
    """Complete the longest milling and start the queued partite the free capacity allows: (result, event).
    ``line_id``: the tablet's line, on the completed milling without a line. A partita booked on a line mills on
    it; the line the completed milling frees goes to the first started without a booking line (or booked on that
    line); the others take the tablet's."""
    with transaction.atomic():
        capacity = lock_capacity()
        line = _line(None, line_id) if line_id is not None else None
        freed = None
        now = timezone.now()
        milling = list(
            Q.objects.select_for_update(of=("self",))
            .filter(status=Q.STATUS_MILLING)
            .select_related("customer", "batch")
            .order_by(F("batch__started_at").asc(nulls_last=True), "position")
        )
        completed = milling[0] if milling else None
        if expected_completed_id is None and completed is not None:
            # the client saw no milling: completing this one (and its oil) would be a guess
            raise QueueError("Una partita è entrata in molitura nel frattempo: ricarica la pagina.", code="stale_status",
                             completed_id=completed.id)
        if expected_completed_id not in (None, ADVANCE_UNCHECKED) and (completed is None or completed.id != int(expected_completed_id)):
            # a second tablet (or a retry) already advanced: never complete another partita
            # and record this request's oil on it
            raise QueueError("La coda è già stata avanzata: ricarica la pagina.", code="already_advanced")
        if completed is not None:
            before_completed = _snapshot(completed)
            completed.status = Q.STATUS_COMPLETED
            completed.save(update_fields=["status", "updated_at"])
            # the batch locked after its ticket, as transition and record_oil take them: the
            # row joined above is the statement's snapshot, older than an oil recording that
            # committed while this waited for the ticket (saving it would write that oil back)
            batch = MillingBatch.objects.select_for_update().filter(ticket=completed).first()
            batch = batch or MillingBatch(ticket=completed, started_at=None)
            batch.completed_at = now
            if line is not None and batch.line_id is None:  # before the hooks: the "a freddo" reads the line
                batch.line = line
            freed = batch.line if batch.line_id else None
            _record_on(batch, completed, oil_kg=oil_kg, oil_liters=oil_liters, oil_yield=oil_yield)
            batch.save()
            completion = stock.on_milling_completed(batch, destination=destination, tank_id=tank_id, actor=actor)
            completion_warnings = [{"ticket_id": completed.id, **warning}
                                   for warning in [*_completion_warnings(completion),
                                                   *oil_service.yield_warnings(batch.oil_kg, completed.olives_kg)]]
            milling_hooks.on_milling_completed(batch, actor=actor)
            sian_hooks.on_milling_completed(batch, actor=actor)
            audit("queue.advanced", {"ticket_id": completed.id, **partita_ref(completed), "previous_status": Q.STATUS_MILLING,
                                     "current_status": Q.STATUS_COMPLETED, **_oil_payload(oil_kg, oil_liters)},
                  actor=actor, target=completed, before=before_completed, after=_snapshot(completed))

        running = len(milling) - (1 if completed is not None else 0)
        free_slots = max(capacity - running, 0)
        started, skipped, warnings = (_start_queued(free_slots, actor=actor, now=now, line=line, freed=freed)
                                      if free_slots else ([], [], []))
        if completed is not None:
            warnings = completion_warnings + warnings  # the completed milling's first

        result = {  # staff-only endpoint: names for the operator's toast
            "completed_id": completed.id if completed else None,
            "completed_queue_number": completed.queue_number if completed else None,
            "completed_customer": _customer_name(completed) if completed else None,
            "started_ids": [t.id for t in started],
            "started_queue_numbers": [t.queue_number for t in started],
            "started_customers": [_customer_name(t) for t in started],
            "milling_capacity": capacity,
            "active_milling": running + len(started),
        }
        if skipped:
            result["skipped"] = skipped
        if warnings:
            result["warnings"] = warnings
        if completed is None and not started:
            return {**result, "detail": "Nessun ticket in coda da avanzare."}, None
        event = audit(
            "queue.advance",
            {"completed_id": result["completed_id"], "completed_queue_number": result["completed_queue_number"],
             "started_ids": result["started_ids"], "started_queue_numbers": result["started_queue_numbers"],
             **_oil_payload(oil_kg, oil_liters)},
            actor=actor,
        )
        return result, event


# --- enqueue / remove -----------------------------------------------------------------------


def make_room(position, *, exclude):
    """The waiting partite from ``position`` on, one place later: ``[[id, position before], ...]`` by id."""
    # under the queue's capacity lock, which every writer of the positions holds: the booked partita takes the place
    # of the first one, never the same position as the one before it (the advance orders by position)
    rows = list(Q.objects.select_for_update(of=("self",)).filter(status__in=REMOVABLE, position__gte=position)
                .exclude(pk=exclude).order_by("id").values_list("id", "position"))
    Q.objects.filter(pk__in=[pk for pk, _before in rows]).update(position=F("position") + 1)
    return [[pk, before] for pk, before in rows]


def restore_positions(shifted):
    """The undo of ``make_room``: each partita still waiting one place later goes back to its position."""
    for pk, before in shifted or []:
        Q.objects.filter(pk=pk, status__in=REMOVABLE, position=before + 1).update(position=before)


def _shifted(shifts):
    """The partite a booking moved one place later (``make_room``): their positions, for the undo."""
    return {"shifted_positions": shifts} if shifts else {}


def enqueue_weighings(customer, weighings, *, actor, auto=False):
    """One partita with ``weighings`` (all of ``customer``, validated or manual, free)."""
    with transaction.atomic():
        ticket = create_partita(customer, weighings, require_eligible=True, status=Q.STATUS_QUEUED, milling_due_date=milling_due_date(weighings))
        _booking, shifts = booking_service.on_partita_created(ticket, actor=actor)  # the customer's checked-in booking
        event = audit(
            "queue.enqueued",
            {"ticket_id": ticket.id, "customer_number": customer.customer_number, "queue_number": ticket.queue_number,
             "weighing_ids": [w.id for w in weighings], "auto_enqueue": auto,
             **({"booking_id": ticket.booking_id} if ticket.booking_id else {}), **_shifted(shifts)},
            actor=actor,
            target=ticket,
            after=_snapshot(ticket),
            undoable=True,
        )
        return ticket, event


# --- a partita takes the later deliveries of its customer ---------------------------------------


def _join_mode():
    """``partita_join_mode``, read without creating the configuration (a list stays one query whatever its rows)."""
    return AppConfiguration.objects.values_list("partita_join_mode", flat=True).first() or AppConfiguration.JOIN_SAME_DAY


def _queueable(weighing):
    return (weighing.queue_ticket_id is None and weighing.customer_id is not None
            and weighing.account == Weighing.ACCOUNT_THIRD_PARTY and _eligible(weighing))


def _open_partite(customer_ids):
    """The partite of ``customer_ids`` that may take more deliveries, in queue order, with their deliveries."""
    return list(
        Q.objects.filter(customer_id__in=customer_ids, account=Q.ACCOUNT_THIRD_PARTY, status__in=REMOVABLE,
                         charges_closed_at__isnull=True)
        .filter(Exists(Weighing.objects.filter(queue_ticket=OuterRef("pk"))))
        .exclude(Exists(SianOperation.objects.filter(ticket=OuterRef("pk"))))
        .select_related("campaign")
        .prefetch_related(Prefetch("weighings", queryset=Weighing.objects.only(
            "id", "queue_ticket_id", "occurred_at", "is_organic", "certification", "certification_name")))
        .order_by("position")
    )


def _same_day(ticket, weighing):
    """None when ``weighing`` cannot join ``ticket``, else whether the partita has a delivery of the same local day."""
    deliveries = list(ticket.weighings.all())
    day = local_day(weighing.occurred_at)
    if not deliveries or ticket.campaign.label != Campaign.bounds_for(day)[0]:
        return None
    if group_identity(deliveries[0]) != group_identity(weighing):
        return None
    return any(local_day(delivery.occurred_at) == day for delivery in deliveries)


def joinable_partite(weighings):
    """``{weighing id: [{id, queue_number, status, same_day}] or None}``, same day first, for a whole page."""
    result = {weighing.id: None for weighing in weighings}
    queueable = [weighing for weighing in weighings if _queueable(weighing)]
    result.update({weighing.id: [] for weighing in queueable})
    if not queueable or _join_mode() == AppConfiguration.JOIN_NEVER:
        return result
    by_customer = defaultdict(list)
    for ticket in _open_partite({weighing.customer_id for weighing in queueable}):
        by_customer[ticket.customer_id].append(ticket)
    for weighing in queueable:
        rows = []
        for ticket in by_customer[weighing.customer_id]:
            same_day = _same_day(ticket, weighing)
            if same_day is not None:
                rows.append({"id": ticket.id, "queue_number": ticket.queue_number, "status": ticket.status, "same_day": same_day})
        result[weighing.id] = sorted(rows, key=lambda row: not row["same_day"])
    return result


def group_joinable(rows):
    """The partite every delivery of a group may join (``joinable_partite``'s rows of each), same day only when for
    all; None when one of them cannot join any."""
    if any(row is None for row in rows) or not rows:
        return None
    common = None
    for row in rows:
        ids = {item["id"]: item for item in row}
        common = ids if common is None else {pk: {**item, "same_day": item["same_day"] and ids[pk]["same_day"]}
                                             for pk, item in common.items() if pk in ids}
    return sorted(common.values(), key=lambda item: (not item["same_day"], item["queue_number"]))


def _automatic_partita(customer, weighings, *, unbooked_only=False):
    """With ``same_day``, the first queued partita with a delivery of the same day as each of ``weighings``."""
    if _join_mode() != AppConfiguration.JOIN_SAME_DAY:
        return None
    for ticket in _open_partite([customer.pk]):
        if unbooked_only and ticket.booking_id is not None:
            continue
        if all(_same_day(ticket, weighing) for weighing in weighings):
            return ticket
    return None


def _check_joinable(ticket, weighings):
    """The refusals of a partita that cannot take ``weighings`` (locked, of its customer)."""
    if ticket.status not in REMOVABLE:
        raise _stale(ticket, f"La partita #{ticket.queue_number} è già in molitura: accoda le pesate in una partita nuova.")
    if ticket.charges_closed_at is not None:
        raise QueueError("Gli addebiti della partita sono chiusi: un amministratore deve riaprirli prima.", code="charges_closed",
                         queue_ticket_id=ticket.id)
    if ticket.sian_operations.exists():
        raise QueueError("La partita ha righe nel registro SIAN: accoda le pesate in una partita nuova.", code="sian_line_sent",
                         queue_ticket_id=ticket.id)
    if not ticket.weighings.exists():
        raise QueueError("Una partita inserita a mano non riceve pesate: accodale in una partita nuova.",
                         code="partita_without_weighings", queue_ticket_id=ticket.id)
    campaigns = {Campaign.bounds_for(local_day(weighing.occurred_at))[0] for weighing in weighings}
    if campaigns != {ticket.campaign.label}:
        # the SIAN campaign runs from 1 July to 30 June: a partita never spans two
        raise QueueError("Le pesate sono di un'altra campagna: accodale in una partita nuova.", code="partita_other_campaign",
                         queue_ticket_id=ticket.id)


def _join(ticket_id, weighings, *, actor, auto=False):
    """``weighings`` (locked) into partita ``ticket_id``, which keeps its number and place."""
    ticket = _ticket_for_update(ticket_id)
    if ticket.customer_id is not None and any(weighing.customer_id != ticket.customer_id for weighing in weighings):
        raise QueueError("Le pesate indicate sono di un altro cliente.", 400, code="invalid_weighing_ids",
                         weighing_ids=sorted(w.id for w in weighings if w.customer_id != ticket.customer_id))
    _check_joinable(ticket, weighings)
    before = _snapshot(ticket)
    attach_weighings(ticket, weighings, require_eligible=True)
    ticket.refresh_from_db()
    ticket.milling_due_date = milling_due_date(list(ticket.weighings.all()))
    ticket.save(update_fields=["milling_due_date", "updated_at"])
    # as at an enqueue: the customer's checked-in booking takes the partita, unless it has one
    booking, _shifts = booking_service.on_partita_created(ticket, actor=actor)
    event = audit(
        "queue.weighings_attached",
        {"ticket_id": ticket.id, "customer_number": customer_number_of(ticket), "queue_number": ticket.queue_number,
         "weighing_ids": sorted(weighing.id for weighing in weighings), "auto_enqueue": auto,
         **({"booking_id": booking.id} if booking is not None else {})},
        actor=actor, target=ticket, before=before, after=_snapshot(ticket), undoable=True,
    )
    return ticket, event


def attach(ticket_id, weighing_ids, *, actor):
    """POST /queue-tickets/{id}/attach-weighings/: free deliveries into a partita before milling."""
    with transaction.atomic():
        lock_capacity()  # the lock order of the queue: capacity, deliveries, partita
        # no join: after waiting for a concurrent enqueue Postgres re-reads the locked rows only
        weighings = list(Weighing.objects.select_for_update().filter(pk__in=weighing_ids).order_by("id"))
        if len(weighings) != len(set(weighing_ids)):
            raise QueueError("Pesata non trovata.", 400, code="invalid_weighing_ids",
                             weighing_ids=sorted(set(weighing_ids) - {w.id for w in weighings}))
        free = [weighing for weighing in weighings if weighing.queue_ticket_id != int(ticket_id)]
        if not free:
            raise already_enqueued(_ticket_for_update(ticket_id))
        holders = {weighing.queue_ticket_id for weighing in free} - {None}
        if holders:
            raise already_enqueued(Q.objects.get(pk=min(holders)))
        return _join(ticket_id, free, actor=actor)


def enqueue_automatic(customer, weighings, *, actor):
    """The automatic enqueue of a validation: the partita of the same day, else a new one."""
    ticket = _automatic_partita(customer, weighings)
    if ticket is not None:
        return _join(ticket.id, weighings, actor=actor, auto=True)
    return enqueue_weighings(customer, weighings, actor=actor, auto=True)


def _detach(payload, *, actor):
    """The undo of ``queue.weighings_attached``, while the partita is before milling with open charges."""
    ticket_id = payload.get("ticket_id")
    attached = list(Weighing.objects.select_for_update().filter(pk__in=payload.get("weighing_ids") or [], queue_ticket_id=ticket_id)
                    .order_by("id"))
    ticket = _ticket_for_update(ticket_id)
    if ticket.status not in REMOVABLE:
        raise _stale(ticket, "La partita è già in molitura: le pesate aggiunte restano.")
    if ticket.charges_closed_at is not None:
        raise QueueError("Gli addebiti della partita sono chiusi: un amministratore deve riaprirli prima.", code="charges_closed",
                         queue_ticket_id=ticket.id)
    if not attached:
        raise QueueError("Le pesate aggiunte non sono più nella partita: non c'è niente da annullare.", code="not_undoable")
    if not ticket.weighings.exclude(pk__in=[weighing.id for weighing in attached]).exists():
        raise QueueError("La partita resterebbe senza pesate: toglila dalla coda invece di annullare l'aggiunta.",
                         code="partita_would_be_empty", queue_ticket_id=ticket.id)
    before = _snapshot(ticket)
    Weighing.objects.filter(pk__in=[weighing.id for weighing in attached]).update(queue_ticket=None, version=F("version") + 1)
    ticket.olives_kg = total_kg(ticket)
    ticket.milling_due_date = milling_due_date(list(ticket.weighings.all()))
    ticket.save(update_fields=["olives_kg", "milling_due_date", "updated_at"])
    audit("queue.undo.weighings_attached", {"ticket_id": ticket.id, **partita_ref(ticket),
                                            "weighing_ids": [weighing.id for weighing in attached]},
          actor=actor, target=ticket, before=before, after=_snapshot(ticket))


def free_weighings(customer, group=None):
    """The third-party deliveries of ``customer`` validated and in no partita (of ``group`` when given)."""
    weighings = Weighing.objects.filter(customer=customer, is_validated=True, queue_ticket__isnull=True,
                                        account=Weighing.ACCOUNT_THIRD_PARTY).order_by("occurred_at", "id")
    return [weighing for weighing in weighings if not group or matches_group(weighing, group)]


def enqueued_partita(customer, group=None):
    """The latest partita before milling that holds validated deliveries of ``customer`` (of ``group``), or None."""
    weighings = (
        Weighing.objects.filter(customer=customer, is_validated=True, queue_ticket__status__in=REMOVABLE)
        .select_related("queue_ticket")
        .order_by("-queue_ticket__created_at", "-queue_ticket_id")
    )
    for weighing in weighings:
        if not group or matches_group(weighing, group):
            return weighing.queue_ticket
    return None


def already_enqueued(ticket):
    """The refusal with the partita that holds the deliveries."""
    return QueueError(f"Le pesate sono già in coda nella partita #{ticket.queue_number}.", code="already_enqueued",
                      queue_ticket_id=ticket.id, queue_number=ticket.queue_number, current_status=ticket.status)


def _eligible(weighing):
    return weighing.is_validated or weighing.source == "manual"


def _nothing_to_enqueue(detail="Il cliente non ha pesate validate da accodare."):
    return QueueError(detail, 400, code="nothing_to_enqueue")


def enqueue_request(customer, *, actor, weighing_ids=None, group=None, target=None, unbooked_only=False):
    """POST enqueue-weighings: the free deliveries asked for into a partita, decided under their locks
    (``unbooked_only``: never joined to a partita with a booking)."""
    with transaction.atomic():
        lock_capacity()  # one choice of the partita at a time: two requests never both create one
        if weighing_ids is not None:
            # no join: after waiting for a concurrent enqueue, Postgres re-reads the locked rows
            # but not the rows joined to them (its new partita would not be there)
            requested = list(Weighing.objects.select_for_update().filter(pk__in=weighing_ids).order_by("id"))
            foreign = sorted(w.id for w in requested if w.customer_id != customer.pk)
            if foreign:
                raise QueueError("Le pesate indicate sono di un altro cliente.", 400, code="invalid_weighing_ids",
                                 weighing_ids=foreign)
            free = [w for w in requested if w.queue_ticket_id is None and _eligible(w)]
            if not free:
                holders = {w.queue_ticket_id for w in requested}
                if len(requested) == len(set(weighing_ids)) and len(holders) == 1 and None not in holders:
                    raise already_enqueued(Q.objects.get(pk=holders.pop()))
                raise _nothing_to_enqueue(
                    "Nessuna delle pesate indicate è libera e validata: sono state invalidate, eliminate o accodate in partite diverse."
                )
        else:
            candidates = (
                Weighing.objects.select_for_update(of=("self",))
                .filter(customer=customer, is_validated=True, queue_ticket__isnull=True, account=Weighing.ACCOUNT_THIRD_PARTY)
                .order_by("occurred_at", "id")
            )
            free = [w for w in candidates if not group or matches_group(w, group)]
            if not free:
                holder = enqueued_partita(customer, group)
                if holder is not None:
                    raise already_enqueued(holder)
                raise _nothing_to_enqueue()
        groups = {}
        for weighing in free:
            groups.setdefault(group_identity(weighing), group_of(weighing))
        if len(groups) > 1:
            raise QueueError(
                "Le pesate del cliente hanno provenienze diverse (biologico, DOP/IGP): indica il gruppo da accodare.", 400,
                code="mixed_groups", groups=[groups[key] for key in sorted(groups)],
            )
        if target == "new":
            return enqueue_weighings(customer, free, actor=actor)
        if target is not None:
            return _join(target, free, actor=actor)
        ticket = _automatic_partita(customer, free, unbooked_only=unbooked_only)
        if ticket is not None:
            return _join(ticket.id, free, actor=actor)
        return enqueue_weighings(customer, free, actor=actor)


def enqueue_manual(customer, olives_kg, *, actor):
    """A partita typed by hand (no weighings recorded, e.g. olives weighed elsewhere)."""
    with transaction.atomic():
        lock_capacity()  # the booking it takes may move the waiting partite (make_room)
        ticket = Q.objects.create(
            customer=customer, status=Q.STATUS_QUEUED, olives_kg=olives_kg,
            milling_due_date=milling_due_date(free_weighings(customer)),
        )
        _booking, shifts = booking_service.on_partita_created(ticket, actor=actor)  # the customer's checked-in booking
        event = audit(
            "queue.enqueued",
            {"ticket_id": ticket.id, "customer_number": customer.customer_number, "queue_number": ticket.queue_number,
             "weighing_ids": [], "auto_enqueue": False, **({"booking_id": ticket.booking_id} if ticket.booking_id else {}),
             **_shifted(shifts)},
            actor=actor,
            target=ticket,
            after=_snapshot(ticket),
            undoable=True,
        )
        return ticket, event


def remove(ticket_id, *, actor, event_type="queue.removed", expect_status=None):
    """Take a partita out of the queue; its deliveries are free again (a new version each)."""
    with transaction.atomic():
        lock_capacity()  # same lock order as every queue operation: capacity, deliveries, ticket
        list(Weighing.objects.select_for_update(of=("self",)).filter(queue_ticket_id=ticket_id).order_by("id"))
        ticket = Q.objects.select_for_update(of=("self",)).select_related("customer", "campaign").filter(pk=ticket_id).first()
        if ticket is None:
            raise QueueError("Ticket non trovato.", 404, code="not_found")
        if expect_status is not None and ticket.status != expect_status:
            raise _stale(ticket, "La partita non è più in coda: non si può annullare l'inserimento.")
        if ticket.status not in REMOVABLE:
            raise QueueError("Si possono togliere solo partite non ancora in molitura: rimettila in coda prima.",
                             code="not_removable", current_status=ticket.status)
        batch = MillingBatch.objects.select_for_update().filter(ticket=ticket).first()
        if _has_oil(batch):
            raise QueueError("La partita ha olio registrato: non si può togliere dalla coda.", code="has_oil", current_status=ticket.status)
        # Charge lines and notices are CASCADE: a removal would drop billable lines (added from
        # milling on; the milling may come back to the queue without oil) or the log of what
        # the customer was told. They are dealt with first (lines are deleted while the charges
        # are open), so the removal and its undo never lose or bring back half of them.
        if ticket.charges_closed_at is not None or ticket.charges.exists():
            raise QueueError("La partita ha addebiti registrati: eliminali (con gli addebiti aperti) prima di toglierla dalla coda.",
                             code="not_removable", current_status=ticket.status)
        if ticket.notifications.exists():
            raise QueueError("Il cliente ha già ricevuto avvisi per questa partita: non si può togliere dalla coda.",
                             code="not_removable", current_status=ticket.status)
        if ticket.sian_operations.exists():  # a line sent to the SIAN stays (ticket PROTECT): a 409, never a 500
            raise QueueError("La partita ha righe già inviate al registro SIAN: non si può togliere dalla coda.", code="sian_line_sent",
                             current_status=ticket.status)
        payload = {
            "ticket_id": ticket.id,
            "customer_number": customer_number_of(ticket),
            "queue_number": ticket.queue_number,
            "campaign": ticket.campaign.label,
            "position": ticket.position,
            "weighing_ids": list(ticket.weighings.values_list("id", flat=True)),
            "status": ticket.status,
            "olives_kg": str(ticket.olives_kg),
            "milling_due_date": ticket.milling_due_date.isoformat() if ticket.milling_due_date else None,
            # an own partita says so, so that its undo restores it without a customer
            **({"account": ticket.account} if not is_third_party(ticket) else {}),
        }
        # the partita's booking goes back to checked in; the undo links it again
        booking_id = booking_service.on_partita_removed(ticket, actor=actor)
        if booking_id is not None:
            payload["booking_id"] = booking_id
        event = audit(event_type, payload, actor=actor, target=ticket, before=_snapshot(ticket), undoable=event_type == "queue.removed")
        if batch is not None:
            batch.delete()
        # the deliveries change (no partita any more): a new version, which the SET_NULL of
        # the delete would not give them
        Weighing.objects.filter(queue_ticket=ticket).update(queue_ticket=None, version=F("version") + 1)
        ticket.delete()
        publish_ticket_removed(payload["ticket_id"], payload["queue_number"], payload["weighing_ids"], actor=actor)
        return event


def _own_restorable(weighings):
    """The own weighings that may come back into the mill's partita: a live intake, one supplier by the policy."""
    from ..models import AdminPolicy, OliveIntake
    from . import purchases

    intakes = {row.weighing_id: row for row in OliveIntake.objects.filter(weighing__in=weighings, voided_at__isnull=True)}
    kept = [weighing for weighing in weighings if weighing.id in intakes]
    try:
        purchases.pooling_check([intakes[weighing.id] for weighing in kept], AdminPolicy.get_current())
    except purchases.PurchaseError as exc:
        raise QueueError(str(exc), exc.status, code=exc.code, **exc.extra) from None
    return kept


def _restore_removed(payload, event, *, actor):
    ticket_id = payload.get("ticket_id")
    if ticket_id is None or Q.objects.filter(pk=ticket_id).exists():
        raise QueueError("Il ticket esiste già.", code="not_undoable")
    account = payload.get("account", Q.ACCOUNT_THIRD_PARTY)
    if account == Q.ACCOUNT_OWN:  # the mill's partita, its own weighings
        customer, owned = None, models.Q(account=Weighing.ACCOUNT_OWN)
    else:
        customer = Customer.objects.filter(customer_number=payload.get("customer_number")).first()
        if customer is None:
            raise QueueError("Cliente originale non trovato.", code="not_undoable")
        owned = models.Q(customer=customer, account=Weighing.ACCOUNT_THIRD_PARTY)
    campaign = (
        Campaign.objects.filter(label=payload.get("campaign")).first()
        # removal events recorded before per-campaign numbering: campaign of the event date
        or Campaign.for_date(timezone.localtime(event.created_at).date())
    )
    queue_number = payload.get("queue_number")
    if not queue_number or Q.objects.filter(campaign=campaign, queue_number=queue_number).exists():
        queue_number = None  # restored only while free in that campaign
    removed_ids = payload.get("weighing_ids") or []
    free = list(
        Weighing.objects.select_for_update(of=("self",))
        .filter(owned, pk__in=removed_ids, queue_ticket__isnull=True)
        # still eligible: invalidated in the meantime it must not come back to be milled
        .filter(models.Q(is_validated=True) | models.Q(source="manual"))
        .order_by("id")
    )
    if account == Q.ACCOUNT_OWN and free:
        free = _own_restorable(free)
    if removed_ids and not free:
        raise QueueError("Le pesate di questa partita sono già in un'altra partita: non c'è niente da ripristinare.", code="not_undoable")
    if len({group_identity(weighing) for weighing in free}) > 1:
        # provenance edited while the partita was out of the queue: a partita never mixes
        # organic with conventional olives, nor DOP/IGP with others (services.partita)
        raise QueueError("Le pesate di questa partita ora hanno provenienze diverse: accodale di nuovo separatamente.", code="not_undoable")
    status = payload.get("status", Q.STATUS_QUEUED)
    ticket = Q.objects.create(
        id=ticket_id, customer=customer, account=account, campaign=campaign, queue_number=queue_number,
        position=payload.get("position"), status=status,
        olives_kg=Decimal(str(payload.get("olives_kg", 0))), milling_due_date=payload.get("milling_due_date"),
    )
    for weighing in free:
        weighing.queue_ticket = ticket
        weighing.save(update_fields=["queue_ticket"])
    if free:  # the kilos of what actually came back
        ticket.olives_kg = total_kg(ticket)
        ticket.save(update_fields=["olives_kg", "updated_at"])
    # the booking of the removed partita, while it is still checked in without one
    booking_service.on_partita_restored(ticket, payload.get("booking_id"), actor=actor)
    return ticket, [w.id for w in free]


def undo(event_id, *, actor):
    """Undo an undoable queue event, only while the ticket is still as the event left it."""
    with transaction.atomic():
        lock_capacity()  # same lock order as every other queue operation
        event = AuditEvent.objects.select_for_update().filter(pk=event_id).first()
        if event is None:
            raise QueueError("Evento non trovato.", 404, code="not_found")
        if event.event_type not in UNDOABLE_EVENTS or not event.undoable:
            raise QueueError("Questo evento non è annullabile.", code="not_undoable")
        if event.undone_at is not None:
            raise QueueError("Operazione già annullata.", code="already_undone")
        payload = event.payload or {}
        ticket_id = payload.get("ticket_id")
        # the state checks happen under the locks taken by remove()/transition()
        exists = ticket_id is not None and Q.objects.filter(pk=ticket_id).exists()

        if event.event_type == "queue.enqueued":
            if not exists:
                raise QueueError("La partita non è più in coda: non si può annullare l'inserimento.", code="stale_status")
            remove(ticket_id, actor=actor, event_type="queue.undo.enqueued", expect_status=Q.STATUS_QUEUED)
            restore_positions(payload.get("shifted_positions"))
            detail = "Inserimento in coda annullato."
        elif event.event_type == "queue.status_changed":
            if not exists:
                raise QueueError("Ticket non trovato.", 404, code="not_found")
            transition(ticket_id, payload.get("previous_status"), actor=actor, position=payload.get("previous_position"),
                       event_type="queue.undo.status_changed", expect_status=payload.get("current_status"))
            detail = "Stato ticket ripristinato."
        elif event.event_type == "queue.weighings_attached":
            if not exists:
                raise QueueError("Ticket non trovato.", 404, code="not_found")
            _detach(payload, actor=actor)
            detail = "Pesate tolte dalla partita."
        else:  # queue.removed
            restored, weighing_ids = _restore_removed(payload, event, actor=actor)
            audit("queue.undo.removed", {"ticket_id": restored.id, **partita_ref(restored), "weighing_ids": weighing_ids},
                  actor=actor, target=restored, after=_snapshot(restored))
            detail = "Ticket rimosso ripristinato."

        event.undone_at = timezone.now()
        event.save(update_fields=["undone_at"])
        return detail


def latest_undoable_event(ticket_id):
    """The last queue event of a ticket that can still be undone (legacy "undo by ticket")."""
    return (
        AuditEvent.objects.filter(event_type__in=UNDOABLE_EVENTS, undoable=True, undone_at__isnull=True, payload__ticket_id=ticket_id)
        .order_by("-created_at", "-id")
        .first()
    )
