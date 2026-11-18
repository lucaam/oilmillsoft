"""Partita: the N weighings of one customer milled together (a QueueTicket and its
``weighings``).

Invariants, enforced here for every enqueue path:
- every weighing of a partita belongs to the ticket's customer;
- a weighing is in at most one partita;
- the weighings of a partita share organic farming and certification (F2: organic olives
  are never milled with conventional ones, nor DOP/IGP with others): ``partita_group_key``;
- ``olives_kg`` of an open partita is the total net weight of its weighings.
"""

from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import Sum

from ..models import QueueTicket, Weighing

KG = Decimal("0.01")  # QueueTicket.olives_kg has 2 decimals, Weighing.net_kg 3
GROUP_FIELDS = ("is_organic", "certification", "certification_name")


class PartitaError(ValueError):
    """The weighings cannot form (or join) this partita; the message is user-facing.
    ``queue_ticket_id``: the partita that already holds one of them (the queue answers 409
    ``already_enqueued`` with it), None for the other refusals. ``status`` and ``code``: 400
    ``invalid_partita``, or a conflict (409 ``charges_closed``)."""

    def __init__(self, message, queue_ticket_id=None, *, status=400, code="invalid_partita"):
        super().__init__(message)
        self.queue_ticket_id = queue_ticket_id
        self.status = status
        self.code = code


def partita_group_key(weighing) -> tuple:
    """(is_organic, certification, certification_name) of a delivery: weighings with
    different keys never share a partita, and the queue suggests one partita per (customer,
    key). The name counts only with a certification, and blanks around it do not."""
    certification = (weighing.certification or "").strip().lower()
    name = (weighing.certification_name or "").strip() if certification else ""
    return (bool(weighing.is_organic), certification, name)


def group_of(weighing) -> dict:
    """The group of a delivery as the API shows it (``suggestion.group``)."""
    return dict(zip(GROUP_FIELDS, partita_group_key(weighing), strict=True))


def matches_group(weighing, group) -> bool:
    """``group``: a dict with any of GROUP_FIELDS (the keys given must all match)."""
    key = group_of(weighing)
    for field in GROUP_FIELDS:
        if field not in group:
            continue
        wanted = group[field]
        if field == "is_organic":
            wanted = bool(wanted)
        elif field == "certification":
            wanted = (wanted or "").strip().lower()
        else:
            wanted = (wanted or "").strip() if key["certification"] else ""
        if key[field] != wanted:
            return False
    return True


def _locked(weighings):
    # of=self: Weighing.customer is nullable (LEFT JOIN), Postgres refuses FOR UPDATE on it
    ids = [w.pk for w in weighings]
    return list(Weighing.objects.select_for_update(of=("self",)).filter(pk__in=ids).order_by("id"))


def _check_group(weighings):
    keys = {partita_group_key(weighing) for weighing in weighings}
    if len(keys) > 1:
        raise PartitaError(
            "Una partita non mescola olive biologiche e convenzionali, né olive DOP/IGP con altre: "
            "accoda separatamente le pesate di provenienza diversa."
        )


def _check(customer_id, weighings, ticket=None, require_eligible=False):
    if not weighings:
        raise PartitaError("Nessuna pesata da accodare.")
    for weighing in weighings:
        if require_eligible and not weighing.is_validated and weighing.source != "manual":
            raise PartitaError("Solo pesate validate o inserite manualmente possono essere inserite in coda.")
        if weighing.customer_id != customer_id:
            raise PartitaError(f"La pesata {weighing.pk} è di un altro cliente: una partita raccoglie le pesate di un solo cliente.")
        if weighing.queue_ticket_id is not None and (ticket is None or weighing.queue_ticket_id != ticket.pk):
            raise PartitaError(f"La pesata {weighing.pk} è già in un'altra partita.", queue_ticket_id=weighing.queue_ticket_id)
    # the deliveries already in the partita count too (they are fixed under the ticket lock)
    current = list(Weighing.objects.filter(queue_ticket=ticket).exclude(pk__in=[w.pk for w in weighings])) if ticket else []
    _check_group([*weighings, *current])


def total_kg(ticket) -> Decimal:
    total = ticket.weighings.aggregate(total=Sum("net_kg"))["total"] or Decimal("0")
    return Decimal(total).quantize(KG, rounding=ROUND_HALF_UP)


def create_partita(customer, weighings, require_eligible=False, **ticket_fields) -> QueueTicket:
    """New queue ticket for ``weighings`` (all of ``customer``, of one provenance group, none
    already queued; with ``require_eligible`` also validated or manual, checked under the
    lock)."""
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
    """Add more deliveries of the same customer (and provenance group) to an open (queued)
    partita. Never with closed charges (F3: a snapshot of its kilos): 409 ``charges_closed``."""
    with transaction.atomic():
        locked = _locked(weighings)  # lock order: weighings, then the ticket
        ticket = QueueTicket.objects.select_for_update().get(pk=ticket.pk)
        if ticket.status != QueueTicket.STATUS_QUEUED:
            raise PartitaError("Si possono aggiungere pesate solo a una partita ancora in coda.")
        if ticket.charges_closed_at is not None:
            raise PartitaError("Gli addebiti della partita sono chiusi: un amministratore deve riaprirli prima.",
                               queue_ticket_id=ticket.pk, status=409, code="charges_closed")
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


def provenance_of(ticket) -> dict:
    """The provenance of a partita, from its (prefetched) deliveries: the group they share
    and the names of their cultivars. A partita typed by hand has none."""
    weighings = list(ticket.weighings.all())
    group = group_of(weighings[0]) if weighings else {"is_organic": False, "certification": "", "certification_name": ""}
    cultivars = sorted({w.cultivar.name for w in weighings if w.cultivar_id is not None})
    return {**group, "cultivars": cultivars}
