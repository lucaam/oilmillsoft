"""Shared helpers of the WH-P tests (the own account, docs/specs/parere-ondata-h.md §1): the time and the
seeds of sian_helpers plus the own account's codes (0111) and thresholds (0112), the suppliers, the own
weighings validated through services.weighings (so the hooks run as in production), the own partite
milled through the queue and the shortcuts of the API."""

import importlib
from datetime import datetime, timedelta
from decimal import Decimal

from django.apps import apps as django_apps

from oilmill.models import AdminPolicy, AppConfiguration, MillingBatch, OliveIntake, QueueTicket, RegulatoryThreshold
from oilmill.services import purchases, weighings
from oilmill.services import queue as queue_service
from oilmill.tests import sian_helpers
from oilmill.tests.factories import CustomerFactory, OwnWeighingFactory, StorageTankFactory, UserFactory

D = Decimal
NOW = sian_helpers.NOW
TODAY = sian_helpers.TODAY
ROME = sian_helpers.ROME
OWN_CODES = importlib.import_module("oilmill.migrations.0111_h0_seed_own_account_codes")
H0_THRESHOLDS = importlib.import_module("oilmill.migrations.0112_h0_seed_thresholds_references")
# the domain fix of wave H (B-1, B-2): the units "kg or litres" and the guide's descriptions
HFD_CODES = importlib.import_module("oilmill.migrations.0133_hfd_reseed_codes_references")
REASON = "Confermato con il fornitore al telefono"
_counter = {"n": 0}


def setup(monkeypatch):
    sian_helpers.setup_time(monkeypatch)
    OWN_CODES.seed_codes(django_apps, None)
    HFD_CODES.reseed(django_apps, None)
    H0_THRESHOLDS.seed(django_apps, None)
    config = AppConfiguration.get_current()
    AppConfiguration.objects.filter(pk=config.pk).update(legal_name="Frantoio Prova srl", registered_office="Via Roma 1, Bari",
                                                       vat_number="01234567890")


def policy(**fields):
    AdminPolicy.get_current()
    AdminPolicy.objects.filter(pk=1).update(**fields)


def supplier(country="IT", *, fascicolo=True, regime="agri_exempt", **fields):
    """A supplier with its SIAN subject code, a CUAA (Italian) and the fascicolo of the campaign."""
    _counter["n"] += 1
    fields = {"customer_number": f"WHP{_counter['n']:04d}", "country_code": country, "vat_regime": regime,
              "sian_subject_code": f"SOG{_counter['n']:04d}", **fields}
    cuaa = fields.pop("tax_code", "RSSMRA80A01H501U")
    if fascicolo:
        return sian_helpers.producer(cuaa=cuaa, **fields)
    return CustomerFactory(tax_code=cuaa, **fields)


def buyer(country="IT", **fields):
    """A company buying bulk oil: ordinary VAT regime, a VAT number and its SIAN subject code."""
    fields.setdefault("vat_number", f"0{_counter['n'] + 1:010d}")
    return supplier(country, regime="ordinary", **fields)


def office():
    return UserFactory(role="office")


def own_weighing(customer, kg="1250.000", *, when=None, validate=True, actor=None, **fields):
    """A delivery of account own (of ``customer``, None the own harvest), validated by default."""
    kg = D(kg)
    weighing = OwnWeighingFactory(customer=customer, net_kg=kg, gross_kg=kg + D("50.000"), tare_kg=D("50.000"),
                                  occurred_at=when or NOW - timedelta(hours=1), is_validated=False, validated_at=None, **fields)
    if validate:
        weighings.validate(weighing.pk, actor=actor or office())
    weighing.refresh_from_db()
    return weighing


def intake_of(weighing):
    return OliveIntake.objects.get(weighing=weighing)


def tank(code=None, **fields):
    _counter["n"] += 1
    return StorageTankFactory(**{"code": code or f"P{_counter['n']}", "sian_code": f"SIL{_counter['n']:04d}",
                                 "capacity_liters": D("20000.00"), "capacity_kg": D("18320.00"), **fields})


def own_partita(weighings_list, *, actor=None):
    ticket, _event = purchases.create_own_partita({"weighing_ids": [w.id for w in weighings_list]}, actor=actor or office())
    return ticket


def mill(ticket, storage, *, oil_kg="300.00", actor=None):
    """The own partita milled and completed into ``storage`` through the queue: the batch."""
    actor = actor or office()
    queue_service.transition(ticket.id, QueueTicket.STATUS_MILLING, actor=actor)
    queue_service.transition(ticket.id, QueueTicket.STATUS_COMPLETED, actor=actor, destination="own", tank_id=storage.id,
                             oil_kg=D(oil_kg))
    return MillingBatch.objects.get(ticket_id=ticket.id)


def compensation(code, value="6.40"):
    return RegulatoryThreshold.objects.create(code=code, value=D(value), unit="PERCENT", period="operation", valid_from=datetime(2026, 1, 1).date(),
                                              source_title="Decreto di prova (da verificare)")
