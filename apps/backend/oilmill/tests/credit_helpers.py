"""Helpers of the WP-PAG+ADM-5 tests (test_payments, test_credits, test_fiscal_documents,
test_reconciliation, test_credit_serializers; docs/specs/amministrazione-sian-pacchetti.md §5.6).

A collected partita of two weighings, 1 000,000 kg and 523,457 kg at 0,15 €/kg, owes
150,00 + 78,52 = 228,52 € (payments AC-21): its credit is born, provisional, at the pickup.
Every payment of these tests carries a fiscal document unless the test is about its absence.
"""

import itertools
import json
from decimal import Decimal

from django.utils import timezone

from oilmill.models import MillingBatch, PartitaCredit, QueueTicket, UserProfile
from oilmill.services import queue as queue_service
from oilmill.services import sian_hooks
from oilmill.tests.factories import (
    CustomerFactory,
    MillingBatchFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)

D = Decimal
R = UserProfile
ROLES = (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER)
STAFF_ROLES = (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE)
ADMIN_ROLES = (R.ROLE_SUPERUSER, R.ROLE_ADMIN)
DEFAULT_NETS = ("1000.000", "523.457")
_numbers = itertools.count(1)


def login(client, role):
    user = UserFactory(role=role)
    client.force_login(user)
    client.user = user
    return client


def _send(method, client, url, body=None, **headers):
    data = json.dumps(body if body is not None else {})
    return getattr(client, method)(url, data, content_type="application/json", **headers)


def post(client, url, body=None, **headers):
    return _send("post", client, url, body, **headers)


def patch(client, url, body=None, **headers):
    return _send("patch", client, url, body, **headers)


def put(client, url, body=None, **headers):
    return _send("put", client, url, body, **headers)


def completed_partita(customer=None, *, nets=DEFAULT_NETS, price="0.1500", oil_kg="150.00", completed_at=None):
    """A completed partita of weighings ``nets`` at ``price`` €/kg, with its oil."""
    customer = customer or CustomerFactory()
    weighings = [WeighingFactory(customer=customer, net_kg=D(net), applied_price_per_kg=D(price)) for net in nets]
    olives = sum((D(net) for net in nets), D("0")).quantize(D("0.01"))
    ticket = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_COMPLETED, olives_kg=olives, weighings=weighings)
    batch = MillingBatchFactory(
        ticket=ticket, completed_at=completed_at or timezone.now(), oil_kg=D(oil_kg),
        oil_liters=(D(oil_kg) / D("0.9160")).quantize(D("0.01")), oil_density_kg_per_l=D("0.9160"),
        oil_measured_unit=MillingBatch.UNIT_KG,
    )
    # as the queue's completion does (wave F, ADM-4): the milling's SIAN draft, so the
    # reconciliation of these partite has no MILLING_WITHOUT_SIAN of its own
    sian_hooks.on_milling_completed(batch, actor=None)
    return ticket


def collected_partita(customer=None, *, actor=None, **kwargs):
    """A partita picked up without a delivery: ``(ticket, its provisional credit)``."""
    ticket = completed_partita(customer, **kwargs)
    queue_service.transition(ticket.id, QueueTicket.STATUS_COLLECTED, actor=actor)
    ticket.refresh_from_db()
    return ticket, PartitaCredit.objects.get(ticket=ticket)


def commercial(number=None, issued_on=None, **extra):
    """A commercial document of the cash register (a new number every call)."""
    number = number or f"H012-{next(_numbers):04d}"  # never one of FiscalDocumentFactory (F012-) nor 0012- by hand
    return {"kind": "commercial", "number": number, "issued_on": (issued_on or timezone.localdate()).isoformat(), **extra}


def pay(client, customer, amount, method="cash", **extra):
    """POST /payments/ for ``customer``; a new commercial document unless the body says
    otherwise (``fiscal_document``, ``fiscal_document_id``, ``document_pending_reason``, or
    ``no_document=True`` for none at all)."""
    body = {"customer_id": customer.id, "amount": str(amount), "method": method}
    no_document = extra.pop("no_document", False)
    body.update(extra)
    if not no_document and not {"fiscal_document", "fiscal_document_id", "document_pending_reason"} & set(extra):
        body["fiscal_document"] = commercial()
    return post(client, "/api/v1/payments/", body)


def allocation(credit, amount):
    return [{"credit_id": credit.id, "amount": str(amount)}]


def residual(credit) -> str:
    credit = PartitaCredit.objects.with_residual().get(pk=credit.pk)
    return str(credit.residual)
