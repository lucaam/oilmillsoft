"""WG-F, migrations 0100 (schema) and 0101 (code tables and legal references): reversible, the seed
idempotent and kept apart from the schema. Plus the conformance of the generated file with the
official FatturaPA XSD, when the operator provides it (not bundled: see services.einvoicing.schema)."""

import os
from importlib import import_module
from pathlib import Path

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

SEED = import_module("oilmill.migrations.0101_wgf_seed_einvoicing_codes")
BEFORE = "0095_g0_seed_haccp_registers"


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


def _leaf():
    return MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]


def _columns(table):
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, table)}


@pytest.mark.django_db(transaction=True)
def test_the_wgf_migrations_go_back_and_forward_with_their_seed():
    leaf = _leaf()
    try:
        apps = _migrate(BEFORE)
        assert "oilmill_einvoicetransmission" not in connection.introspection.table_names()
        assert not {"seat_address", "seat_postal_code"} & _columns("oilmill_appconfiguration")
        assert not {"source", "discarded_at", "replaces_id"} & _columns("oilmill_einvoice")
        assert not apps.get_model("oilmill", "FiscalRegimeCode").objects.exists()

        apps = _migrate("0100_wgf_einvoicing_flow")  # schema only
        assert "oilmill_einvoicetransmission" in connection.introspection.table_names()
        assert {"kind", "amount_gross"} <= _columns("oilmill_einvoiceline")
        assert not apps.get_model("oilmill", "TaxLegalReference").objects.exists()
        config = apps.get_model("oilmill", "AppConfiguration").objects.create()
        assert (config.seat_address, config.seat_country_code) == ("", "IT")

        apps = _migrate("0101_wgf_seed_einvoicing_codes")
        regimes = apps.get_model("oilmill", "FiscalRegimeCode").objects
        assert regimes.count() == 20 and not regimes.filter(code="RF03").exists()
        assert regimes.get(code="RF21").schema_from == "1.2.4" and regimes.get(code="RF20").schema_from == "1.2.3"
        natures = apps.get_model("oilmill", "VatNatureCode").objects
        assert natures.count() == 21 and not natures.filter(code__in=["N2", "N3", "N6"]).exists()
        assert set(natures.filter(stamp_duty=True).values_list("code", flat=True)) == {"N1", "N2.1", "N2.2", "N4"}
        references = apps.get_model("oilmill", "TaxLegalReference").objects
        assert references.filter(concept="agri_exemption").count() == 2
        assert references.get(concept="credit_note").valid_to.isoformat() == "2026-12-31"
        SEED.seed(apps, None)  # idempotent
        assert regimes.count() == 20 and references.count() == len(SEED.REFERENCES)
        references.filter(concept="agri_exemption", valid_from__year=2027).update(text="testo cambiato")

        apps = _migrate("0100_wgf_einvoicing_flow")  # the reverse of the seed
        assert not apps.get_model("oilmill", "FiscalRegimeCode").objects.exists()
        assert not apps.get_model("oilmill", "TaxLegalReference").objects.exists()
        _migrate(BEFORE)
        assert "oilmill_einvoicetransmission" not in connection.introspection.table_names()
    finally:
        _migrate(leaf)  # the rest of the suite runs on the latest schema


XSD_DIR = os.environ.get("OILMILL_FATTURAPA_XSD_DIR", "")


@pytest.mark.skipif(not XSD_DIR, reason="OILMILL_FATTURAPA_XSD_DIR not set: the official XSD is not bundled")
@pytest.mark.django_db
@pytest.mark.parametrize(("day", "schema"), [((2027, 1, 10), "1.2.3"), ((2027, 1, 11), "1.2.4")], ids=["1.2.3", "1.2.4"])
def test_the_generated_file_passes_the_official_xsd(monkeypatch, day, schema):
    """With ``OILMILL_FATTURAPA_XSD_DIR`` naming a folder with Schema_VFPR12_v1.2.3.xsd and
    Schema_VFPR12_v1.2.4.xsd (and the W3C xmldsig-core-schema.xsd they import, with their schemaLocation
    pointing to the local copy) and the ``xmlschema`` package installed: the file of a draft made on
    ``day`` takes the schema of that day (tables.schema_for) and passes it."""
    xmlschema = pytest.importorskip("xmlschema")
    from django.utils import timezone

    from oilmill.tests import einvoice_helpers as h

    moment = h.aware(*day, 10, 0)
    monkeypatch.setattr(timezone, "now", lambda: moment)
    h.configure_mill()
    einvoice = h.generated(h.free_draft(h.company_customer(), [
        {"description": "Molitura", "quantity": "520", "unit_price": "0.2000", "vat_rate": "4.00"},
        {"description": "Operazione esente", "unit_price": "100.00", "vat_rate": "0", "vat_nature": "N4"},
    ], payment_method="MP05"))
    assert einvoice.schema_version == schema
    validator = xmlschema.XMLSchema(str(Path(XSD_DIR) / f"Schema_VFPR12_v{schema}.xsd"))
    validator.validate(bytes(einvoice.xml_file.content))


@pytest.mark.django_db(transaction=True)
def test_the_unique_live_replacement_is_added_only_without_duplicates():
    from oilmill.models import EInvoice
    from oilmill.tests import einvoice_helpers as h

    h.reseed()
    h.configure_mill()
    customer = h.company_customer()
    lines = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]
    first = h.generated(h.free_draft(customer, lines))
    copies = [h.free_draft(customer, lines), h.free_draft(customer, lines)]
    leaf = _leaf()
    try:
        _migrate("0148_audit_queue_oil_regulatory")
        EInvoice.objects.filter(pk__in=[copy.pk for copy in copies]).update(replaces=first)
        with pytest.raises(RuntimeError, match=f"id \\[{first.id}\\]"):
            _migrate(leaf)
        EInvoice.objects.filter(pk=copies[1].pk).delete()
    finally:
        _migrate(leaf)
    with connection.cursor() as cursor:
        assert "uq_einvoice_live_replacement" in connection.introspection.get_constraints(cursor, "oilmill_einvoice")
