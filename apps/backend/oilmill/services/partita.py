"""Partita: the N weighings of one customer milled together (a QueueTicket and its
``weighings``).

Invariants, enforced here for every enqueue path:
- every weighing of a partita belongs to the ticket's customer;
- a weighing is in at most one partita;
- the weighings of a partita share organic farming and certification (F2: organic olives
  are never milled with conventional ones, nor DOP/IGP with others): ``partita_group_key``;
- ``olives_kg`` of an open partita is the total net weight of its weighings.

Wave H (H0-1, docs/specs/parere-ondata-h.md §0): a partita is ``third_party`` (conto terzi: the
invariants above, its customer set) or ``own`` (conto proprio: the mill's, no customer, built by
WH-P's services). ``is_third_party(ticket)`` is the single guard of what exists for the third-party
partite only: the delivery and the molenda, the charges, the credits, the customer portal, the
receipt with its PIN, the notices and the customer's fascicolo. Their endpoints answer 409
``own_partita_not_supported`` on an own partita (``require_third_party``, ``OwnPartitaNotSupported``);
the hooks those packages run from the queue (the pickup's credit, the fascicolo at the milling start,
the T0A/T0B draft) do nothing for it. A weighing joins only a partita of its own ``account``
(``own_partita_account_mismatch``); the own partite are built and extended by WH-P
(``services.purchases.create_own_partita``, ``attach_to_own_partita``: one supplier with the policy
``own_milling_pooling=per_supplier``), never here (``own_partita_not_supported``).
"""

from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import Sum
from rest_framework import status as http_status
from rest_framework.exceptions import APIException, ErrorDetail

from ..models import QueueTicket, Weighing

KG = Decimal("0.01")  # QueueTicket.olives_kg has 2 decimals, Weighing.net_kg 3
GROUP_FIELDS = ("is_organic", "certification", "certification_name")
OWN_PARTITA_NOT_SUPPORTED = "own_partita_not_supported"
OWN_PARTITA_ACCOUNT_MISMATCH = "own_partita_account_mismatch"


def is_third_party(ticket) -> bool:
    """Whether ``ticket`` (a QueueTicket) is a third-party partita (conto terzi), the only kind with
    a customer, a delivery, charges, a credit, a portal, a receipt PIN, notices and a fascicolo."""
    return ticket.account != QueueTicket.ACCOUNT_OWN


class OwnPartitaNotSupported(APIException):
    """409 ``own_partita_not_supported {detail, code, ticket_id}``: the operation exists for the
    third-party partite only (H0-1). An API error, so that it answers the same from a view or from a
    service it calls, idempotent replays included; ``status``, ``code`` and ``as_dict`` as the
    packages' own refusals."""

    status_code = http_status.HTTP_409_CONFLICT
    default_code = OWN_PARTITA_NOT_SUPPORTED
    default_detail = ("Partita conto proprio: consegna e molenda, addebiti, crediti, portale, ricevuta con PIN, "
                      "avvisi e fascicolo del cliente esistono solo per le partite conto terzi.")

    def __init__(self, ticket_id=None):
        super().__init__()
        self.ticket_id = ticket_id
        self.status = self.status_code
        self.code = self.default_code
        self.detail = {"detail": ErrorDetail(self.default_detail, code=self.default_code), "code": self.default_code,
                       "ticket_id": ticket_id}

    def as_dict(self):
        return {"detail": self.default_detail, "code": self.code, "ticket_id": self.ticket_id}


def require_third_party(ticket):
    """``ticket`` when it is a third-party partita, else ``OwnPartitaNotSupported``."""
    if ticket is not None and not is_third_party(ticket):
        raise OwnPartitaNotSupported(ticket.pk)
    return ticket


def require_third_party_weighing(weighing):
    """``weighing`` when it is a third-party delivery in no partita or in a third-party one, else
    ``OwnPartitaNotSupported`` (with its partita's id, or None): the customer portal and the receipt
    with its PIN (H0-1) exist for the customers' deliveries only."""
    ticket = weighing.queue_ticket if weighing.queue_ticket_id is not None else None
    if weighing.account == Weighing.ACCOUNT_OWN or (ticket is not None and not is_third_party(ticket)):
        raise OwnPartitaNotSupported(weighing.queue_ticket_id)
    return weighing


def customer_number_of(ticket):
    """The customer number of a partita for the audit and the staff payloads; None for an own one."""
    return ticket.customer.customer_number if ticket.customer_id is not None else None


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


def _denomination(name) -> str:
    """A DOP/IGP name as typed, blanks collapsed ("Terra di Bari")."""
    return " ".join((name or "").split())


def partita_group_key(weighing) -> tuple:
    """(is_organic, certification, certification_name) of a delivery, the name as typed: the name
    counts only with a certification, and blanks around it do not."""
    certification = (weighing.certification or "").strip().lower()
    name = _denomination(weighing.certification_name) if certification else ""
    return (bool(weighing.is_organic), certification, name)


def group_identity(weighing) -> tuple:
    """``partita_group_key`` whatever the case of the name: weighings with different identities never
    share a partita, and the queue suggests one partita per (customer, identity)."""
    is_organic, certification, name = partita_group_key(weighing)
    return (is_organic, certification, name.casefold())


def group_of(weighing) -> dict:
    """The group of a delivery as the API shows it (``suggestion.group``)."""
    return dict(zip(GROUP_FIELDS, partita_group_key(weighing), strict=True))


def matches_group(weighing, group) -> bool:
    """``group``: a dict with any of GROUP_FIELDS (the keys given must all match)."""
    key = dict(zip(GROUP_FIELDS, group_identity(weighing), strict=True))
    for field in GROUP_FIELDS:
        if field not in group:
            continue
        wanted = group[field]
        if field == "is_organic":
            wanted = bool(wanted)
        elif field == "certification":
            wanted = (wanted or "").strip().lower()
        else:
            wanted = _denomination(wanted).casefold() if key["certification"] else ""
        if key[field] != wanted:
            return False
    return True


def _locked(weighings):
    # of=self: Weighing.customer is nullable (LEFT JOIN), Postgres refuses FOR UPDATE on it
    ids = [w.pk for w in weighings]
    return list(Weighing.objects.select_for_update(of=("self",)).filter(pk__in=ids).order_by("id"))


def _check_group(weighings):
    keys = {group_identity(weighing) for weighing in weighings}
    if len(keys) > 1:
        raise PartitaError(
            "Una partita non mescola olive biologiche e convenzionali, né olive DOP/IGP con altre: "
            "accoda separatamente le pesate di provenienza diversa."
        )


def _check(customer_id, weighings, ticket=None, require_eligible=False):
    if not weighings:
        raise PartitaError("Nessuna pesata da accodare.")
    if ticket is not None and not is_third_party(ticket):
        # WH-P builds the own partite (one supplier, or pooled, by its policy): until then a 409
        raise PartitaError("Le pesate di una partita conto proprio si aggiungono dal conto proprio.",
                           queue_ticket_id=ticket.pk, status=409, code=OWN_PARTITA_NOT_SUPPORTED)
    account = ticket.account if ticket is not None else QueueTicket.ACCOUNT_THIRD_PARTY
    for weighing in weighings:
        if weighing.account != account:
            raise PartitaError(f"La pesata {weighing.pk} è conto proprio: non entra in una partita conto terzi.",
                               status=409, code=OWN_PARTITA_ACCOUNT_MISMATCH)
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


def attach_weighings(ticket, weighings, require_eligible=False) -> QueueTicket:
    """Add more deliveries of the same customer (and provenance group) to a partita before milling.
    Never with closed charges (F3: a snapshot of its kilos): 409 ``charges_closed``."""
    from .queue import REMOVABLE

    with transaction.atomic():
        locked = _locked(weighings)  # lock order: weighings, then the ticket
        ticket = QueueTicket.objects.select_for_update().get(pk=ticket.pk)
        if ticket.status not in REMOVABLE:
            raise PartitaError("Si possono aggiungere pesate solo a una partita ancora in coda.")
        if ticket.charges_closed_at is not None:
            raise PartitaError("Gli addebiti della partita sono chiusi: un amministratore deve riaprirli prima.",
                               queue_ticket_id=ticket.pk, status=409, code="charges_closed")
        _check(ticket.customer_id, locked, ticket=ticket, require_eligible=require_eligible)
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
