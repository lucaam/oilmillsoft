"""Shared helpers of the WG-S tests (test_pomace.py, test_vegetation_water.py, test_spreading.py):
the time of the SIAN tests (25/11/2026 10:00 Europe/Rome) with the codes of 0082/0085 and the pomace
codes and spreading rule sets of 0091 (a transactional test empties the seeded rows), the policy's
pomace percentage, a three-phase line as the only active one, a company with VAT number and SIAN
subject code, a milling completed through the queue (the hooks run as in production)."""

import importlib
import json
from datetime import datetime
from decimal import Decimal

from django.apps import apps as django_apps
from django.utils import timezone

from oilmill import realtime
from oilmill.models import AdminPolicy, ProcessingLine
from oilmill.tests import sian_helpers
from oilmill.tests.factories import CustomerFactory, ProcessingLineFactory, UserFactory, VegetationWaterContainerFactory

D = Decimal
ROME = sian_helpers.ROME
NOW = sian_helpers.NOW
TODAY = sian_helpers.TODAY
ROLES = sian_helpers.ROLES
REASON = "Errore di registrazione verificato"
SEED_0091 = importlib.import_module("oilmill.migrations.0091_g0_seed_pomace_codes_spreading")


def setup(monkeypatch, *, percent="40.00", now=None):
    sian_helpers.setup_time(monkeypatch)
    SEED_0091.seed(django_apps, None)
    if now is not None:
        monkeypatch.setattr(timezone, "now", lambda: now)
    AdminPolicy.objects.filter(pk=1).update(sian_pomace_percent=D(percent) if percent else None)


def at(year, month, day, hour=10, minute=0):
    return datetime(year, month, day, hour, minute, tzinfo=ROME)


def three_phase_line(**fields):
    """A three-phase centrifuge line, the only active one (the seeded L1 has no system)."""
    ProcessingLine.objects.exclude(code__startswith="LT").update(is_active=False)
    return ProcessingLineFactory(**fields)


def default_container(**fields):
    return VegetationWaterContainerFactory(**{"is_default": True, "volume_m3": D("500.000"), **fields})


def company(*, subject_code="SIAN0001", **fields):
    """A company with VAT number, a CUAA and its SIAN subject code."""
    values = {"first_name": "", "last_name": "", "full_name": "Sansificio Pugliese s.r.l.", "vat_number": "01234567897",
              "tax_code": "01234567897", "sian_subject_code": subject_code, **fields}
    return CustomerFactory(**values)


def complete(olives="1000.00", **options):
    """A partita of ``olives`` kg milled and completed (sian_helpers.complete): (ticket, batch)."""
    return sian_helpers.complete(olives=olives, **options)


def login(client, role):
    return sian_helpers.login(client, role)


def user(role):
    return UserFactory(role=role)


def post(client, url, body=None, **headers):
    return sian_helpers.post(client, url, body, **headers)


def patch(client, url, body=None):
    return sian_helpers.patch(client, url, body)


def sent_events(monkeypatch):
    """The realtime events sent after the commits: ``[(group, payload)]``."""
    events = []
    monkeypatch.setattr(realtime, "async_to_sync", lambda send: lambda group, message: events.append((group, message["payload"])))
    return events


def no_names(payload, *names) -> bool:
    text = json.dumps(payload, default=str)
    return not any(name and name in text for name in names)
