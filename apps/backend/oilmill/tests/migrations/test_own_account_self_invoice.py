"""Migrations: moved from test_own_account_self_invoice.py."""

import importlib

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import AdminPolicy
from oilmill.tests.own_account_helpers import setup

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    setup(monkeypatch)


RESEED = "0133_hfd_reseed_codes_references"


@pytest.mark.django_db(transaction=True)
def test_the_hfd_migrations_go_back_and_forward():
    reseed = importlib.import_module(f"oilmill.migrations.{RESEED}")
    executor = MigrationExecutor(connection)
    leaf = executor.loader.graph.leaf_nodes("oilmill")
    try:
        # back to before the fix, a policy with "confirm" and the codes of 0111
        executor.migrate([("oilmill", "0130_whp_fix_payment_allocation_bulk_sale")])
        apps = executor.loader.project_state([("oilmill", "0130_whp_fix_payment_allocation_bulk_sale")]).apps
        apps.get_model("oilmill", "AdminPolicy").objects.update_or_create(pk=1, defaults={"bulk_sale_unclassified": "confirm"})
        own = importlib.import_module("oilmill.migrations.0111_h0_seed_own_account_codes")
        own.seed_codes(apps, None)
        code = apps.get_model("oilmill", "SianOperationCode")
        assert code.objects.get(code="S1", valid_from="2014-01-01").unit == "kg"
        # forward: the policy blocks, the codes take the units and the words of the guide
        executor = MigrationExecutor(connection)
        executor.migrate([("oilmill", RESEED)])
        apps = executor.loader.project_state([("oilmill", RESEED)]).apps
        assert apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1).bulk_sale_unclassified == "block"
        code = apps.get_model("oilmill", "SianOperationCode")
        s1 = code.objects.get(code="S1", valid_from="2014-01-01")
        assert (s1.unit, s1.description) == ("kg_or_l", reseed.CODES["S1"][0])
        assert code.objects.get(code="A16", valid_from="2014-01-01").description == "Cambio origine/qualifica olive"
        # a code a superuser verified is left alone
        code.objects.filter(code="S2", valid_from="2014-01-01").update(verified=True, unit="kg", description="Verificato")
        reseed.reseed(apps, None)
        assert code.objects.get(code="S2", valid_from="2014-01-01").description == "Verificato"
        code.objects.filter(code="S2", valid_from="2014-01-01").update(verified=False)
        reseed.reseed(apps, None)
        # back: the units and the words of 0111 come back, the 4 characters of the unit fit again
        executor = MigrationExecutor(connection)
        executor.migrate([("oilmill", "0130_whp_fix_payment_allocation_bulk_sale")])
        apps = executor.loader.project_state([("oilmill", "0130_whp_fix_payment_allocation_bulk_sale")]).apps
        code = apps.get_model("oilmill", "SianOperationCode")
        s1 = code.objects.get(code="S1", valid_from="2014-01-01")
        assert (s1.unit, s1.description) == ("kg", "Vendita di olio sfuso a ditta italiana")
        reference = apps.get_model("oilmill", "TaxLegalReference").objects.filter(concept="agri_exemption", valid_from="2027-01-01").first()
        assert reference is None or (reference.verified, reference.source_url) == (False, "")
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(leaf)
    assert [value for value, _label in AdminPolicy._meta.get_field("bulk_sale_unclassified").choices] == ["block"]
