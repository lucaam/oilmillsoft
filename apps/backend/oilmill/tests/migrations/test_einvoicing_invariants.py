"""Migrations: moved from test_einvoicing_invariants.py."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.tests import einvoice_helpers as h

pytestmark = pytest.mark.django_db


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


@pytest.mark.django_db(transaction=True)
def test_the_fix_round_migrations_go_back_and_forward():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    seed_0108, seed_0109 = h.SEED_0108, h.SEED_0109
    try:
        apps = _migrate("0107_wgs_fix_national_wet_pomace_note")
        h.SEED_0093.seed(apps, None)
        h.SEED_0101.seed(apps, None)
        natures = apps.get_model("oilmill", "VatNatureCode").objects
        assert not apps.get_model("oilmill", "EInvoiceSeries").objects.filter(code="D").exists()
        assert natures.get(code="N3.5").stamp_duty is False and not natures.filter(valid_from__year=2027).exists()
        apps = _migrate("0109_wgf_fix_nature_references")
        natures = apps.get_model("oilmill", "VatNatureCode").objects
        series = apps.get_model("oilmill", "EInvoiceSeries").objects
        assert series.get(code="D").document_types == ["TD24"]
        assert natures.get(code="N3.5", valid_from__year=2021).stamp_duty is True
        assert natures.filter(valid_from__year=2027).count() == len(seed_0109.NATURES_2027) == 21
        seed_0108.seed(apps, None)  # idempotent
        seed_0109.seed(apps, None)
        assert series.filter(code="D").count() == 1 and natures.filter(valid_from__year=2027).count() == 21
        apps = _migrate("0107_wgs_fix_national_wet_pomace_note")
        natures = apps.get_model("oilmill", "VatNatureCode").objects
        assert not apps.get_model("oilmill", "EInvoiceSeries").objects.filter(code="D").exists()
        assert natures.get(code="N3.5").stamp_duty is False and not natures.filter(valid_from__year=2027).exists()
    finally:
        _migrate(leaf)
