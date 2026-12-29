"""Shared helpers of the WH-C tests (the cooperative, docs/specs/parere-ondata-h.md §2): WH-P's time and seeds,
the series and the thresholds of 0122 and 0124, the cooperative mode on, the members admitted through the service,
the contributions validated through services.weighings (so the hooks run as in production), the plans."""

import importlib
from datetime import timedelta
from decimal import Decimal

from django.apps import apps as django_apps

from oilmill.models import OliveIntake
from oilmill.services import cooperative, cooperative_settlement, weighings
from oilmill.tests import own_account_helpers
from oilmill.tests.factories import UserFactory, WeighingFactory
from oilmill.tests.own_account_helpers import NOW, TODAY, own_weighing, policy, supplier

D = Decimal
SEED = importlib.import_module("oilmill.migrations.0122_whc_seed_member_series_withholding")
FIX_SEED = importlib.import_module("oilmill.migrations.0124_whc_fix_seed_withholding")
RESOLUTION = "Delibera del CdA n. 7"
REASON = "Deliberato dal consiglio di amministrazione"
ADMITTED = TODAY - timedelta(days=200)


def setup(monkeypatch, *, mode="on"):
    own_account_helpers.setup(monkeypatch)
    SEED.seed(django_apps, None)
    FIX_SEED.seed(django_apps, None)
    policy(cooperative_mode=mode)


def admin():
    return UserFactory(role="admin")


def office():
    return UserFactory(role="office")


def member(customer=None, *, number=None, admitted=ADMITTED, actor=None, **fields):
    """A customer (an exempt Italian producer with its fascicolo by default) admitted in the book."""
    customer = customer or supplier(**fields)
    data = {"customer_id": customer.id, "admission_resolution": RESOLUTION, "admission_date": admitted.isoformat()}
    if number is not None:
        data["number"] = number
    admitted_member, _warnings = cooperative.admit_member(data, actor=actor or admin())
    return admitted_member


def contribution(member_row, kg="2000.000", *, when=None, **fields):
    """A delivery of the member validated through services.weighings: its intake (a contribution by the
    policy's default)."""
    weighing = own_weighing(member_row.customer, kg, when=when, **fields)
    return OliveIntake.objects.get(weighing=weighing)


def third_party_weighing(customer, kg="2000.000", *, when=None):
    """A delivery of ``customer`` not yet validated, of account third_party."""
    kg = D(kg)
    return WeighingFactory(customer=customer, net_kg=kg, gross_kg=kg + D("50.000"), tare_kg=D("50.000"),
                           occurred_at=when or NOW - timedelta(hours=1), is_validated=False, validated_at=None)


def validate(weighing, actor=None):
    return weighings.validate(weighing.pk, actor=actor or office())


def plan(pools=None, *, campaign_id=None, actor=None):
    body = {"pools": pools or [{"method": "per_kg_olives", "unit_price": "1.4000"}]}
    if campaign_id is not None:
        body["campaign_id"] = campaign_id
    return cooperative_settlement.create_plan(body, actor=actor or admin())


def advance(member_row, amount, *, actor=None, **extra):
    settlement, _warnings = cooperative_settlement.create_advance(
        {"member_id": member_row.id, "basis": "flat", "amount": amount, **extra}, actor=actor or admin())
    return settlement
