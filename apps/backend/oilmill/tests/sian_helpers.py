"""Shared helpers of the ADM-4 tests (test_sian_*.py): time fixed on 25/11/2026 10:00 Europe/Rome,
the seeded thresholds and SIAN codes, a producer with a CUAA and the fascicolo, a milling completed
through the queue service (so the SIAN hooks run as in production), and the shortcuts of the
register's API. Customers ``F2ADM4*``; kg compared as strings."""

import importlib
import json
from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.apps import apps as django_apps
from django.utils import timezone

from oilmill.models import AdminPolicy, CustomerCampaignProfile, MillingBatch, QueueTicket, SianOperation, UserProfile
from oilmill.services import queue as queue_service
from oilmill.services import stock
from oilmill.services.sian import register
from oilmill.tests.factories import (
    CustomerCampaignProfileFactory,
    CustomerFactory,
    QueueTicketFactory,
    StorageTankFactory,
    UserFactory,
    WeighingFactory,
)

D = Decimal
R = UserProfile
Q = QueueTicket
ROME = ZoneInfo("Europe/Rome")
NOW = datetime(2026, 11, 25, 10, 0, tzinfo=ROME)
TODAY = NOW.date()
ROLES = (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER)
REASON = "Verificato sul documento del cliente"
THRESHOLDS = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")
NO_BROADBAND = importlib.import_module("oilmill.migrations.0072_seed_sian_reg_days_no_broadband")
CODES = importlib.import_module("oilmill.migrations.0082_adm4_seed_operation_codes")
CODE_O0 = importlib.import_module("oilmill.migrations.0085_sian_fix_seed_code_o0")
_counter = {"n": 0}


def setup_time(monkeypatch):
    """The time of the tests, the thresholds and the codes (a transactional test empties them)."""
    THRESHOLDS.seed_thresholds(django_apps, None)
    NO_BROADBAND.seed(django_apps, None)
    CODES.seed_codes(django_apps, None)
    CODE_O0.seed(django_apps, None)
    monkeypatch.setattr(timezone, "now", lambda: NOW)
    AdminPolicy.get_current()
    AdminPolicy.objects.filter(pk=1).update(sian_establishment_code="IT123")


def login(client, role):
    user = UserFactory(role=role)
    client.force_login(user)
    client.user = user
    return client


def post(client, url, body=None, **headers):
    return client.post(url, json.dumps(body if body is not None else {}), content_type="application/json", **headers)


def patch(client, url, body=None):
    return client.patch(url, json.dumps(body if body is not None else {}), content_type="application/json")


def put(client, url, body=None):
    return client.put(url, json.dumps(body if body is not None else {}), content_type="application/json")


def producer(*, cuaa="RSSMRA80A01H501U", **fields):
    """A customer ``F2ADM4<n>`` with a tax code (the CUAA) and the fascicolo of the campaign."""
    _counter["n"] += 1
    fields.setdefault("customer_number", f"F2ADM4{_counter['n']:03d}")
    customer = CustomerFactory(tax_code=cuaa, **fields)
    CustomerCampaignProfileFactory(customer=customer, fascicolo_status=CustomerCampaignProfile.FASCICOLO_PRESENT)
    return customer


def tank(**fields):
    return StorageTankFactory(**{"capacity_liters": D("5000.00"), "capacity_kg": D("4580.00"), **fields})


def complete(*, customer=None, olives="333.50", kg="48.00", liters=None, destination="t0a", storage=None, actor=None,
             weighing_fields=None, ack=None, when=None):
    """A partita milled and completed through ``queue.transition`` (the hooks run): (ticket, batch)."""
    customer = customer or producer()
    weighing = WeighingFactory(customer=customer, net_kg=D(olives), occurred_at=(when or NOW) - timedelta(hours=3),
                               **(weighing_fields or {}))
    ticket = QueueTicketFactory(customer=customer, status=Q.STATUS_MILLING, olives_kg=D(olives), weighings=[weighing])
    MillingBatch.objects.create(ticket=ticket, started_at=(when or NOW) - timedelta(hours=2))
    if liters is not None:
        oil = {"oil_liters": D(liters)}
    elif kg is not None:
        oil = {"oil_kg": D(kg)}
    else:
        oil = {}
    queue_service.transition(ticket.id, Q.STATUS_COMPLETED, actor=actor, destination=destination,
                             tank_id=storage.id if storage is not None else None, occurred_at=when, **oil)
    ticket.refresh_from_db()
    return ticket, MillingBatch.objects.get(ticket=ticket)


def line(source_key, revision=None):
    """The head of ``source_key`` (or its ``revision``)."""
    rows = SianOperation.objects.filter(source_key=source_key).order_by("-revision")
    if revision is not None:
        rows = rows.filter(revision=revision)
    return rows.first()


def batch_line(batch, mode="T0A"):
    return line(f"batch:{batch.id}:{mode}")


def mark_sent(operation, *, status="accepted", number="2026/000001"):
    """A line as if exported in a file and accepted (the outcome tests do it for real)."""
    from oilmill.tests.factories import SianSubmissionFactory

    operation.refresh_from_db()
    operation.status = status
    operation.submission = SianSubmissionFactory(status="outcome_imported")
    operation.sian_operation_number = number if status != "exported" else ""
    if operation.registration_seq is None:
        register.allocate_seq(operation)
    operation.content_snapshot = register.content(operation)
    operation.save()
    return operation


def confirm_all(operations, actor, *, acknowledge=("code_unverified",)):
    from oilmill.services.sian import review

    return review.confirm([operation.id for operation in operations], actor=actor, acknowledge=list(acknowledge))


def deposit(storage, customer=None, kg="100.00", **options):
    """A T0B partita whose oil is in ``storage`` (its draft through the hooks)."""
    return complete(customer=customer, kg=kg, destination="t0b", storage=storage, **options)


def balance(storage, owner=stock.ANY_OWNER):
    return str(stock.balance(storage, owner=owner))
