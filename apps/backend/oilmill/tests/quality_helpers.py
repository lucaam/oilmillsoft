"""Shared helpers of the WG-Q tests (test_quality_*.py; docs/specs/parere-ondata-g.md §1): the seeds of
migration 0089 (the line L1, the "a freddo" threshold, table A), the values of acceptance criterion
Q-01 (extra vergine at every limit), a tank holding a customer's T0B oil through the queue service
(so the stock, quality and SIAN hooks run as in production), and a sample with its analysis through
services.quality. Time fixed by sian_helpers.setup_time (25/11/2026 10:00 Europe/Rome)."""

import importlib
from datetime import timedelta
from decimal import Decimal

from django.apps import apps as django_apps

from oilmill.models import AdminPolicy, ProcessingLine
from oilmill.services import quality
from oilmill.tests import sian_helpers as sh
from oilmill.tests.factories import LaboratoryFactory, TastingPanelFactory

D = Decimal
SEED_LINE = importlib.import_module("oilmill.migrations.0089_g0_seed_line_cold_quality_limits")
# Q-01: an extra vergine at every limit of table A (inclusive)
EVO_AT_LIMIT = {
    "free_acidity": "0.80", "peroxide_value": "20.0", "k232": "2.50", "k_ext": "0.22", "k_ext_wavelength": "270",
    "delta_k": "0.010", "median_defect": "0.0", "median_fruity": "1.5", "ethyl_esters": "35",
}


def seed():
    """The line L1, COLD_EXTRACTION_MAX_C and table A (a transactional test elsewhere may flush them)."""
    SEED_LINE.seed(django_apps, None)


def values(**changes) -> dict:
    """The Q-01 values with ``changes`` (None removes a parameter)."""
    body = {**EVO_AT_LIMIT, **changes}
    return {key: value for key, value in body.items() if value is not None}


def decimals(body) -> dict:
    """``values`` as the parsed Decimals services.quality.evaluate takes."""
    return quality.parse_values(body)


def stocked_tank(*, customer=None, kg="480.00", when=None, storage=None):
    """``(customer, tank, ticket, batch)``: a customer's partita milled T0B into a tank."""
    customer = customer or sh.producer()
    storage = storage or sh.tank()
    ticket, batch = sh.complete(customer=customer, kg=kg, destination="t0b", storage=storage, when=when)
    return customer, storage, ticket, batch


def sample_and_analysis(tank, owner, *, actor=None, sampled_at=None, body=None, laboratory=None, panel=None, **sample_fields):
    """``(sample, analysis)`` of the oil of ``owner`` in ``tank`` sampled at ``sampled_at`` (default
    now: after the T0B load of ``stocked_tank``, dated now) by an accredited laboratory, with a
    recognised panel (``panel=False``: none), at the Q-01 values."""
    laboratory = laboratory or LaboratoryFactory()
    panel = TastingPanelFactory() if panel is None else panel
    moment = sampled_at or sh.NOW
    sample = quality.create_sample({
        "tank_id": tank.id, "customer_id": owner.id if owner is not None else None, "purpose": "classification",
        "sampled_at": moment.isoformat(), "laboratory_id": laboratory.id, "sent_to_lab_on": moment.date().isoformat(),
        **sample_fields,
    }, actor=actor)
    analysis, _warnings = quality.create_analysis({
        "sample_id": sample.id, "report_number": f"RdP-{sample.code}", "report_date": sh.TODAY.isoformat(),
        "panel_id": panel.id if panel else None, **(body if body is not None else EVO_AT_LIMIT),
    }, actor=actor)
    return sample, analysis


def cold_line(system=ProcessingLine.SYSTEM_CENTRIFUGE_2PH):
    """The seeded L1 with ``system`` (the only active line, so the millings use it)."""
    seed()
    ProcessingLine.objects.exclude(code=SEED_LINE.LINE_CODE).update(is_active=False)
    ProcessingLine.objects.filter(code=SEED_LINE.LINE_CODE).update(extraction_system=system, is_active=True)
    return ProcessingLine.objects.get(code=SEED_LINE.LINE_CODE)


def declare(on=None, *, withdrawn=None):
    """The mill's "Dichiarazione a freddo" presented on ``on`` (default a month ago)."""
    AdminPolicy.get_current()
    AdminPolicy.objects.filter(pk=1).update(cold_declaration_submitted_on=on or sh.TODAY - timedelta(days=30),
                                            cold_declaration_ref="DICH-2026-01", cold_declaration_withdrawn_on=withdrawn)


def policy(**fields):
    AdminPolicy.get_current()
    AdminPolicy.objects.filter(pk=1).update(**fields)
