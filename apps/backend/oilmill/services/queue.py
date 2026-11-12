"""The queue of partite: transitions, advance, enqueue, remove and undo (Phase 1, step E20).

``TRANSITIONS`` is the only definition of the allowed moves; the API exposes
``allowed_transitions(ticket)`` and the UI shows exactly those buttons. Every operation runs
in one transaction that holds the milling-capacity lock (AppConfiguration row) before the
ticket rows, writes an audit event with the state before and after and returns it: the UI
registers the undo with that event's id, and the undo applies only while the ticket is still
in the state the event left it in (otherwise 409).

Milling batches follow the state, and a batch with oil recorded is never deleted:
- entering milling opens the batch (start time now), or reopens it from completed (the oil
  recorded so far is kept);
- milling → queued (back in the queue, same number, last position) drops a batch without
  oil, and is refused once oil was recorded;
- milling → completed closes it, with the oil when given (kilos or litres, services.oil).

A delivered partita (F6: an OilSettlement exists) never goes back from collected to
completed through a transition or the generic undo: only the delivery's own undo does that.
"""

from datetime import timedelta
from decimal import Decimal

from django.db import models, transaction
from django.db.models import F
from django.utils import timezone

from ..models import (
    AppConfiguration,
    AuditEvent,
    Campaign,
    Customer,
    MillingBatch,
    OilSettlement,
    QueueTicket,
    Weighing,
)
from . import oil as oil_service
from .audit import record as audit
from .numbering import next_position
from .partita import create_partita, matches_group, partita_group_key, total_kg

Q = QueueTicket
TRANSITIONS = {
    Q.STATUS_REGISTERED: (Q.STATUS_ACCEPTED, Q.STATUS_QUEUED),
    Q.STATUS_ACCEPTED: (Q.STATUS_REGISTERED, Q.STATUS_QUEUED),
    Q.STATUS_QUEUED: (Q.STATUS_MILLING,),
    Q.STATUS_MILLING: (Q.STATUS_QUEUED, Q.STATUS_COMPLETED),
    Q.STATUS_COMPLETED: (Q.STATUS_MILLING, Q.STATUS_COLLECTED),
    Q.STATUS_COLLECTED: (Q.STATUS_COMPLETED,),
}
UNDOABLE_EVENTS = ("queue.enqueued", "queue.status_changed", "queue.removed")
# A partita leaves the queue only before milling: afterwards its deliveries are milled (and
# the batch is the oil's history); put it back in the queue first.
REMOVABLE = (Q.STATUS_REGISTERED, Q.STATUS_ACCEPTED, Q.STATUS_QUEUED)


class QueueError(Exception):
    def __init__(self, message, status=409):
        super().__init__(message)
        self.status = status


def _has_settlement(ticket):
    try:
        return ticket.settlement is not None  # select_related by the queue viewset: no query per row
    except OilSettlement.DoesNotExist:
        return False


def allowed_transitions(ticket):
    moves = list(TRANSITIONS.get(ticket.status, ()))
    if ticket.status == Q.STATUS_COLLECTED and _has_settlement(ticket):
        # F6: transition refuses it (409); the delivery is undone by its own action
        moves.remove(Q.STATUS_COMPLETED)
    return moves


def lock_capacity() -> int:
    """Take the milling-capacity lock for the transaction: every path that moves tickets
    into milling holds it, or two concurrent operations could both see a free slot."""
    config = AppConfiguration.get_current()
    config = AppConfiguration.objects.select_for_update().get(pk=config.pk)
    return max(1, int(config.milling_capacity or 1))


def _has_oil(batch):
    """Oil recorded on the batch, or already moved to a tank (the tank movements keep only a
    nullable link): either way the batch is the oil's history and is never deleted."""
    if batch is None:
        return False
    recorded = (batch.oil_liters or Decimal("0")) > 0 or (batch.oil_kg or Decimal("0")) > 0
    return recorded or batch.tank_movements.exists()


def _ticket_for_update(ticket_id):
    ticket = Q.objects.select_for_update().select_related("customer").filter(pk=ticket_id).first()
    if ticket is None:
        raise QueueError("Ticket non trovato.", 404)
    return ticket


def _snapshot(ticket):
    return {"status": ticket.status, "position": ticket.position, "olives_kg": str(ticket.olives_kg)}


def due_date_after(moment, days=None):
    """Milling deadline: ``days`` (default: the configured milling_due_days) after ``moment``.
    None without a moment or when no deadline is configured (0 days)."""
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
    """The oil of a request on ``batch`` (unsaved), with the density configured now; returns
    the fields to save."""
    return oil_service.record(batch, olives_kg=ticket.olives_kg, oil_kg=oil_kg, oil_liters=oil_liters, oil_yield=oil_yield)


def transition(ticket_id, next_status, *, actor, oil_liters=None, oil_yield=None, oil_kg=None, position=None,
               event_type="queue.status_changed", expect_status=None):
    """Move a ticket to ``next_status``; returns (ticket, audit event). ``expect_status``:
    refuse (409) unless the ticket is still in that state (undo). The oil (``oil_kg`` or
    ``oil_liters``) is recorded on milling → completed."""
    with transaction.atomic():
        capacity = lock_capacity()
        ticket = _ticket_for_update(ticket_id)
        current = ticket.status
        if expect_status is not None and current != expect_status:
            raise QueueError("Il ticket è cambiato dopo questa operazione: annullamento non applicabile.")
        if next_status not in TRANSITIONS.get(current, ()):
            raise QueueError(f"Transizione non consentita: {current} → {next_status}.")
        if next_status == Q.STATUS_MILLING and Q.objects.filter(status=Q.STATUS_MILLING).exclude(pk=ticket.pk).count() >= capacity:
            raise QueueError(f"Capacità di molitura raggiunta ({capacity}).")
        if current == Q.STATUS_COLLECTED and next_status == Q.STATUS_COMPLETED and OilSettlement.objects.filter(ticket=ticket).exists():
            # F6: the delivery closed the charges (and may have loaded the molenda into a tank)
            raise QueueError("La partita ha una consegna registrata: annulla la consegna per riportarla a pronta.")

        before = _snapshot(ticket)
        now = timezone.now()
        batch = MillingBatch.objects.select_for_update().filter(ticket=ticket).first()
        fields = ["status", "updated_at"]
        if next_status == Q.STATUS_QUEUED and current == Q.STATUS_MILLING:
            if _has_oil(batch):
                raise QueueError("La molitura ha già olio registrato: completala invece di rimetterla in coda.")
            if batch is not None:
                batch.delete()
            ticket.position = position if position is not None else next_position()
            fields.append("position")
        elif next_status == Q.STATUS_MILLING:
            if batch is None:
                MillingBatch.objects.create(ticket=ticket, started_at=now)
            elif current == Q.STATUS_COMPLETED:
                batch.completed_at = None  # reopened: the oil recorded so far stays
                batch.save(update_fields=["completed_at"])
            elif batch.started_at is None:
                batch.started_at = now
                batch.save(update_fields=["started_at"])
        elif next_status == Q.STATUS_COMPLETED and current == Q.STATUS_MILLING:
            batch = batch or MillingBatch(ticket=ticket, started_at=None)  # start unknown: not invented
            batch.completed_at = now
            _record_on(batch, ticket, oil_kg=oil_kg, oil_liters=oil_liters, oil_yield=oil_yield)
            batch.save()
        if position is not None and "position" not in fields:  # undo: back to the old place
            ticket.position = position
            fields.append("position")

        ticket.status = next_status
        ticket.save(update_fields=fields)
        event = audit(
            event_type,
            {
                "ticket_id": ticket.id,
                "customer_number": ticket.customer.customer_number,
                "queue_number": ticket.queue_number,
                "previous_status": current,
                "current_status": next_status,
                "previous_position": before["position"],
                **_oil_payload(oil_kg, oil_liters),
            },
            actor=actor,
            target=ticket,
            before=before,
            after=_snapshot(ticket),
            # undoable only if the reverse move exists (registered/accepted -> queued has none)
            undoable=event_type == "queue.status_changed" and current in TRANSITIONS.get(next_status, ()),
        )
        return ticket, event


def record_oil(batch_id, *, actor, oil_liters=None, oil_yield=None, oil_kg=None, notes=None):
    """Oil produced by a milling (kilos or litres, or the legacy yield), under lock and
    audited with kilos, litres, density and unit before and after. The density is the one
    configured now and stays on the batch."""
    with transaction.atomic():
        ticket_id = MillingBatch.objects.filter(pk=batch_id).values_list("ticket_id", flat=True).first()
        if ticket_id is None:
            raise QueueError("Molitura non trovata.", 404)
        # lock order of the queue: the ticket, then its batch (a transition takes them so)
        ticket = Q.objects.select_for_update().get(pk=ticket_id)
        batch = MillingBatch.objects.select_for_update().get(pk=batch_id)
        batch.ticket = ticket
        if batch.ticket.status not in (Q.STATUS_MILLING, Q.STATUS_COMPLETED, Q.STATUS_COLLECTED):
            raise QueueError("L'olio si registra solo per una partita in molitura o completata.")
        before = {**oil_service.snapshot(batch), "notes": batch.notes}
        fields = _record_on(batch, batch.ticket, oil_kg=oil_kg, oil_liters=oil_liters, oil_yield=oil_yield)
        if notes is not None:
            batch.notes = notes
            fields.append("notes")
        if fields:
            batch.save(update_fields=fields)
        after = {**oil_service.snapshot(batch), "notes": batch.notes}
        audit(
            "milling.oil_recorded",
            {"batch_id": batch.id, "ticket_id": batch.ticket_id, "unit": batch.oil_measured_unit},
            actor=actor,
            target=batch.ticket,
            before=before,
            after=after,
        )
        return batch


def advance(*, actor, oil_liters=None, oil_yield=None, oil_kg=None, expected_completed_id=None):
    """Complete the longest-running milling (recording its oil when given: kilos or litres)
    and start as many queued partite as the free capacity allows. Returns (result dict, audit
    event or None)."""
    with transaction.atomic():
        capacity = lock_capacity()
        now = timezone.now()
        milling = list(
            Q.objects.select_for_update(of=("self",))
            .filter(status=Q.STATUS_MILLING)
            .select_related("customer", "batch")
            .order_by(F("batch__started_at").asc(nulls_last=True), "position")
        )
        completed = milling[0] if milling else None
        if expected_completed_id is not None and (completed is None or completed.id != int(expected_completed_id)):
            # a second tablet (or a retry) already advanced: never complete another partita
            # and record this request's oil on it
            raise QueueError("La coda è già stata avanzata: ricarica la pagina.")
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
            _record_on(batch, completed, oil_kg=oil_kg, oil_liters=oil_liters, oil_yield=oil_yield)
            batch.save()
            audit("queue.advanced", {"ticket_id": completed.id, "previous_status": Q.STATUS_MILLING, "current_status": Q.STATUS_COMPLETED,
                                     **_oil_payload(oil_kg, oil_liters)},
                  actor=actor, target=completed, before=before_completed, after=_snapshot(completed))

        running = len(milling) - (1 if completed is not None else 0)
        started = []
        free_slots = max(capacity - running, 0)
        if free_slots:
            for ticket in (
                Q.objects.select_for_update(of=("self",)).filter(status=Q.STATUS_QUEUED).select_related("customer").order_by("position")[:free_slots]
            ):
                before_started = _snapshot(ticket)
                ticket.status = Q.STATUS_MILLING
                ticket.save(update_fields=["status", "updated_at"])
                batch, created = MillingBatch.objects.get_or_create(ticket=ticket, defaults={"started_at": now})
                if not created and batch.started_at is None:
                    batch.started_at = now
                    batch.save(update_fields=["started_at"])
                started.append(ticket)
                audit("queue.advanced", {"ticket_id": ticket.id, "previous_status": Q.STATUS_QUEUED, "current_status": Q.STATUS_MILLING},
                      actor=actor, target=ticket, before=before_started, after=_snapshot(ticket))

        result = {  # staff-only endpoint: names for the operator's toast
            "completed_id": completed.id if completed else None,
            "completed_queue_number": completed.queue_number if completed else None,
            "completed_customer": completed.customer.full_name if completed else None,
            "started_ids": [t.id for t in started],
            "started_queue_numbers": [t.queue_number for t in started],
            "started_customers": [t.customer.full_name for t in started],
            "milling_capacity": capacity,
            "active_milling": running + len(started),
        }
        if completed is None and not started:
            return {**result, "detail": "Nessun ticket in coda da avanzare."}, None
        event = audit(
            "queue.advance",
            {"completed_id": result["completed_id"], "started_ids": result["started_ids"],
             "started_queue_numbers": result["started_queue_numbers"], **_oil_payload(oil_kg, oil_liters)},
            actor=actor,
        )
        return result, event


# --- enqueue / remove -----------------------------------------------------------------------


def enqueue_weighings(customer, weighings, *, actor, auto=False):
    """One partita with ``weighings`` (all of ``customer``, validated or manual, free)."""
    with transaction.atomic():
        ticket = create_partita(customer, weighings, require_eligible=True, status=Q.STATUS_QUEUED, milling_due_date=milling_due_date(weighings))
        event = audit(
            "queue.enqueued",
            {"ticket_id": ticket.id, "customer_number": customer.customer_number, "queue_number": ticket.queue_number,
             "weighing_ids": [w.id for w in weighings], "auto_enqueue": auto},
            actor=actor,
            target=ticket,
            after=_snapshot(ticket),
            undoable=True,
        )
        return ticket, event


def free_weighings(customer, group=None):
    """Deliveries of ``customer`` ready to be milled: validated and not in a partita yet.
    ``group``: only those of that provenance group (``{is_organic, certification,
    certification_name}``, every key optional; services.partita.partita_group_key)."""
    weighings = Weighing.objects.filter(customer=customer, is_validated=True, queue_ticket__isnull=True).order_by("occurred_at", "id")
    return [weighing for weighing in weighings if not group or matches_group(weighing, group)]


def enqueue_manual(customer, olives_kg, *, actor):
    """A partita typed by hand (no weighings recorded, e.g. olives weighed elsewhere)."""
    with transaction.atomic():
        ticket = Q.objects.create(
            customer=customer, status=Q.STATUS_QUEUED, olives_kg=olives_kg,
            milling_due_date=milling_due_date(free_weighings(customer)),
        )
        event = audit(
            "queue.enqueued",
            {"ticket_id": ticket.id, "customer_number": customer.customer_number, "queue_number": ticket.queue_number,
             "weighing_ids": [], "auto_enqueue": False},
            actor=actor,
            target=ticket,
            after=_snapshot(ticket),
            undoable=True,
        )
        return ticket, event


def remove(ticket_id, *, actor, event_type="queue.removed", expect_status=None):
    """Take a partita out of the queue (its deliveries go back to the suggestions)."""
    with transaction.atomic():
        lock_capacity()  # same lock order as every queue operation: capacity, deliveries, ticket
        list(Weighing.objects.select_for_update(of=("self",)).filter(queue_ticket_id=ticket_id).order_by("id"))
        ticket = Q.objects.select_for_update().select_related("customer", "campaign").filter(pk=ticket_id).first()
        if ticket is None:
            raise QueueError("Ticket non trovato.", 404)
        if expect_status is not None and ticket.status != expect_status:
            raise QueueError("La partita non è più in coda: non si può annullare l'inserimento.")
        if ticket.status not in REMOVABLE:
            raise QueueError("Si possono rimuovere solo partite non ancora in molitura: rimettila in coda prima.")
        batch = MillingBatch.objects.select_for_update().filter(ticket=ticket).first()
        if _has_oil(batch):
            raise QueueError("La partita ha olio registrato: non si può rimuovere.")
        # Charge lines and notices are CASCADE: a removal would drop billable lines (added from
        # milling on, F3; the milling may come back to the queue without oil) or the log of what
        # the customer was told. They are dealt with first (lines are deleted while the charges
        # are open), so the removal and its undo never lose or bring back half of them.
        if ticket.charges_closed_at is not None or ticket.charges.exists():
            raise QueueError("La partita ha addebiti registrati: eliminali (con gli addebiti aperti) prima di rimuoverla dalla coda.")
        if ticket.notifications.exists():
            raise QueueError("Il cliente ha già ricevuto avvisi per questa partita: non si può rimuovere dalla coda.")
        payload = {
            "ticket_id": ticket.id,
            "customer_number": ticket.customer.customer_number,
            "queue_number": ticket.queue_number,
            "campaign": ticket.campaign.label,
            "position": ticket.position,
            "weighing_ids": list(ticket.weighings.values_list("id", flat=True)),
            "status": ticket.status,
            "olives_kg": str(ticket.olives_kg),
            "milling_due_date": ticket.milling_due_date.isoformat() if ticket.milling_due_date else None,
        }
        event = audit(event_type, payload, actor=actor, target=ticket, before=_snapshot(ticket), undoable=event_type == "queue.removed")
        if batch is not None:
            batch.delete()
        ticket.delete()
        return event


def _restore_removed(payload, event, *, actor):
    ticket_id = payload.get("ticket_id")
    if ticket_id is None or Q.objects.filter(pk=ticket_id).exists():
        raise QueueError("Il ticket esiste già.", 400)
    customer = Customer.objects.filter(customer_number=payload.get("customer_number")).first()
    if customer is None:
        raise QueueError("Cliente originale non trovato.", 400)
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
        .filter(pk__in=removed_ids, queue_ticket__isnull=True, customer=customer)
        # still eligible: invalidated in the meantime it must not come back to be milled
        .filter(models.Q(is_validated=True) | models.Q(source="manual"))
        .order_by("id")
    )
    if removed_ids and not free:
        raise QueueError("Le pesate di questa partita sono già in un'altra partita: non c'è niente da ripristinare.")
    if len({partita_group_key(weighing) for weighing in free}) > 1:
        # provenance edited while the partita was out of the queue: a partita never mixes
        # organic with conventional olives, nor DOP/IGP with others (services.partita)
        raise QueueError("Le pesate di questa partita ora hanno provenienze diverse: accodale di nuovo separatamente.")
    status = payload.get("status", Q.STATUS_QUEUED)
    ticket = Q.objects.create(
        id=ticket_id, customer=customer, campaign=campaign, queue_number=queue_number,
        position=payload.get("position"), status=status,
        olives_kg=Decimal(str(payload.get("olives_kg", 0))), milling_due_date=payload.get("milling_due_date"),
    )
    for weighing in free:
        weighing.queue_ticket = ticket
        weighing.save(update_fields=["queue_ticket"])
    if free:  # the kilos of what actually came back
        ticket.olives_kg = total_kg(ticket)
        ticket.save(update_fields=["olives_kg", "updated_at"])
    return ticket, [w.id for w in free]


def undo(event_id, *, actor):
    """Undo an undoable queue event, only while the ticket is still as the event left it."""
    with transaction.atomic():
        lock_capacity()  # same lock order as every other queue operation
        event = AuditEvent.objects.select_for_update().filter(pk=event_id).first()
        if event is None:
            raise QueueError("Evento non trovato.", 404)
        if event.event_type not in UNDOABLE_EVENTS or not event.undoable:
            raise QueueError("Questo evento non è annullabile.", 400)
        if event.undone_at is not None:
            raise QueueError("Operazione già annullata.")
        payload = event.payload or {}
        ticket_id = payload.get("ticket_id")
        # the state checks happen under the locks taken by remove()/transition()
        exists = ticket_id is not None and Q.objects.filter(pk=ticket_id).exists()

        if event.event_type == "queue.enqueued":
            if not exists:
                raise QueueError("La partita non è più in coda: non si può annullare l'inserimento.")
            remove(ticket_id, actor=actor, event_type="queue.undo.enqueued", expect_status=Q.STATUS_QUEUED)
            detail = "Inserimento in coda annullato."
        elif event.event_type == "queue.status_changed":
            if not exists:
                raise QueueError("Ticket non trovato.", 404)
            transition(ticket_id, payload.get("previous_status"), actor=actor, position=payload.get("previous_position"),
                       event_type="queue.undo.status_changed", expect_status=payload.get("current_status"))
            detail = "Stato ticket ripristinato."
        else:  # queue.removed
            restored, weighing_ids = _restore_removed(payload, event, actor=actor)
            audit("queue.undo.removed", {"ticket_id": restored.id, "weighing_ids": weighing_ids}, actor=actor, target=restored, after=_snapshot(restored))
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
