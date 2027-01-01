"""WG-F, migrations 0100 (schema) and 0101 (code tables and legal references): reversible, the seed
idempotent and kept apart from the schema. Plus the conformance of the generated file with the
official FatturaPA XSD, when the operator provides it (not bundled: see services.einvoicing.schema)."""

import os
from pathlib import Path

import pytest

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
