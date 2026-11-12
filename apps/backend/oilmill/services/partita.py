"""Partita: the N weighings of one customer milled together (a QueueTicket and its
``weighings``).

Invariants, enforced here for every enqueue path:
- every weighing of a partita belongs to the ticket's customer;
- a weighing is in at most one partita;
- ``olives_kg`` of an open partita is the total net weight of its weighings.
"""

from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import Sum

from ..models import QueueTicket, Weighing

KG = Decimal("0.01")  # QueueTicket.olives_kg has 2 decimals, Weighing.net_kg 3


class PartitaError(ValueError):
    """The weighings cannot form (or join) this partita; the message is user-facing."""


def _locked(weighings):
    # of=self: Weighing.customer is nullable (LEFT JOIN), Postgres refuses FOR UPDATE on it
    ids = [w.pk for w in weighings]
    return list(Weighing.objects.select_for_update(of=("self",)).filter(pk__in=ids).order_by("id"))


def _check(customer_id, weighings, ticket=None, require_eligible=False):
    if not weighings:
        raise PartitaError("Nessuna pesata da accodare.")
    for weighing in weighings:
        if require_eligible and not weighing.is_validated and weighing.source != "manual":
            raise PartitaError("Solo pesate validate o inserite manualmente possono essere inserite in coda.")
        if weighing.customer_id != customer_id:
            raise PartitaError(f"La pesata {weighing.pk} è di un altro cliente: una partita raccoglie le pesate di un solo cliente.")
        if weighing.queue_ticket_id is not None and (ticket is None or weighing.queue_ticket_id != ticket.pk):
            raise PartitaError(f"La pesata {weighing.pk} è già in un'altra partita.")


def total_kg(ticket) -> Decimal:
    total = ticket.weighings.aggregate(total=Sum("net_kg"))["total"] or Decimal("0")
    return Decimal(total).quantize(KG, rounding=ROUND_HALF_UP)


def create_partita(customer, weighings, require_eligible=False, **ticket_fields) -> QueueTicket:
    """New queue ticket for ``weighings`` (all of ``customer``, none already queued; with
    ``require_eligible`` also validated or manual, checked under the lock)."""
    with transaction.atomic():
        locked = _locked(weighings)
        if len(locked) != len(weighings):
            raise PartitaError("Pesata non trovata.")
        _check(customer.pk, locked, require_eligible=require_eligible)
        ticket = QueueTicket.objects.create(
            customer=customer,
            olives_kg=sum((w.net_kg for w in locked), Decimal("0")).quantize(KG, rounding=ROUND_HALF_UP),
            **ticket_fields,
        )
        for weighing in locked:
            weighing.queue_ticket = ticket
            weighing.save(update_fields=["queue_ticket"])
        return ticket


def attach_weighings(ticket, weighings) -> QueueTicket:
    """Add more deliveries of the same customer to an open (queued) partita."""
    with transaction.atomic():
        locked = _locked(weighings)  # lock order: weighings, then the ticket
        ticket = QueueTicket.objects.select_for_update().get(pk=ticket.pk)
        if ticket.status != QueueTicket.STATUS_QUEUED:
            raise PartitaError("Si possono aggiungere pesate solo a una partita ancora in coda.")
        _check(ticket.customer_id, locked, ticket=ticket)
        for weighing in locked:
            if weighing.queue_ticket_id != ticket.pk:
                weighing.queue_ticket = ticket
                weighing.save(update_fields=["queue_ticket"])
        ticket.olives_kg = total_kg(ticket)
        ticket.save(update_fields=["olives_kg", "updated_at"])
        return ticket


def first_weighing(ticket):
    """The first delivery of the partita (public link, timings), using prefetched data."""
    weighings = list(ticket.weighings.all())
    return min(weighings, key=lambda w: (w.occurred_at, w.pk)) if weighings else None
