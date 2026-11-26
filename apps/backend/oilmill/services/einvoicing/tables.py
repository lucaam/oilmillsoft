"""The versions and the code tables of the FatturaPA (WG-F, docs/specs/parere-ondata-g.md §3.1, §3.3,
§3.5): which schema a file of a day follows, the fiscal regimes (RFxx) and the VAT natures (Nx)
in force with that schema, the legal references printed in the documents.

- ``schema_for(day) -> (schema_version, spec_version)``: until 10/1/2027 the schema FatturaPA
  Ordinaria 1.2.3 (format specification 1.4) and the AdE technical specifications 1.9.1; from
  11/1/2027 the schema 1.2.4 (format 1.5) and the specifications 1.10 (fatturapa.gov.it, formato
  FatturaPA; AdE, motivi dell'aggiornamento of 24/11/2026). ``day`` is the day the file is made
  (its transmission), not the invoice's date: the SdI reads the file it receives.
- ``regime(code, day, schema_version)``: the ``FiscalRegimeCode`` row in force on ``day`` that the
  schema accepts (``schema_from``), or None: RF21 exists only from 1.2.4.
- ``nature(code, day, schema_version)``: the same for ``VatNatureCode``.
- ``legal_reference(concept, day)``: the text of ``TaxLegalReference`` in force on ``day`` (the
  VAT consolidated text, D.Lgs. 10/2026, renumbers the articles from 1/1/2027), or None.

The rows are seeded by migration 0101 with their sources, ``verified=False`` where the opinion
says so; migration 0109 adds the natures' versions from 1/1/2027 (the descriptions of the schema
1.2.4, with the articles of D.Lgs. 10/2026) and the stamp duty of N3.5 (review F-4, F-6). Only the
superuser changes them.
"""

from datetime import date

from django.db.models import Q

from ...models import FiscalRegimeCode, TaxLegalReference, VatNatureCode

SCHEMA_123 = "1.2.3"
SCHEMA_124 = "1.2.4"
SCHEMA_124_FROM = date(2027, 1, 11)
SPEC_VERSIONS = {SCHEMA_123: "1.9.1", SCHEMA_124: "1.10"}
SCHEMA_ORDER = (SCHEMA_123, SCHEMA_124)

# the concepts of TaxLegalReference used by the package
EXCHANGE = "exchange"  # the molenda: permuta
AGRI_EXEMPTION = "agri_exemption"  # the self-invoice of art. 34 c. 6
GOODS_PRODUCTION_RATE = "goods_production_rate"  # the rate of the milling: the oil's
DEFERRED_INVOICE = "deferred_invoice"
CREDIT_NOTE = "credit_note"
STAMP_DUTY_EXCLUSION = "stamp_duty_exclusion"  # the N1 line of the stamp duty's refund
STAMP_DUTY_VIRTUAL = "stamp_duty_virtual"
CONSERVATION = "conservation"
FEES = "fees"
# wave H (H0-13, docs/specs/parere-ondata-h.md §2.3; migration 0112): the concepts of the own account,
# the cooperative and the counter (WH-P, WH-C, WH-R print them)
AGRI_SPECIAL_REGIME = "agri_special_regime"  # art. 34 c. 1 / TU IVA art. 133 c. 1
COOP_AS_PRODUCER = "coop_as_producer"  # art. 34 c. 2 lett. c) / art. 133 c. 2 lett. c)
COOP_TRANSFER_EFFECTUATION = "coop_transfer_effectuation"  # art. 34 c. 7 / art. 133 c. 6
COOP_INVOICE_ON_BEHALF = "coop_invoice_on_behalf"  # art. 34 c. 7 / art. 133 c. 6
SELF_INVOICE_REGISTRATION = "self_invoice_registration"  # art. 25 / art. 88
RETAIL_INVOICE_ON_REQUEST = "retail_invoice_on_request"  # art. 22 / art. 81 (to be checked)
COOP_RISTORNI_DEDUCTION = "coop_ristorni_deduction"  # art. 12 DPR 601/1973 / art. 266 D.Lgs. 117/2026


def schema_for(day):
    """``(schema_version, spec_version)`` of a file made on ``day``."""
    schema = SCHEMA_124 if day >= SCHEMA_124_FROM else SCHEMA_123
    return schema, SPEC_VERSIONS[schema]


def _accepted(schema_from, schema_version) -> bool:
    if not schema_from:
        return True
    try:
        return SCHEMA_ORDER.index(schema_version) >= SCHEMA_ORDER.index(schema_from)
    except ValueError:
        return False


def _in_force(model, code, day, schema_version):
    rows = model.objects.filter(code=code, valid_from__lte=day).filter(Q(valid_to__isnull=True) | Q(valid_to__gte=day))
    row = rows.order_by("-valid_from").first()
    if row is None or not _accepted(row.schema_from, schema_version):
        return None
    return row


def regime(code, day, schema_version):
    return _in_force(FiscalRegimeCode, code, day, schema_version) if code else None


def nature(code, day, schema_version):
    return _in_force(VatNatureCode, code, day, schema_version) if code else None


def natures(day, schema_version):
    """The natures in force on ``day`` with the schema: ``{code: VatNatureCode}``."""
    rows = VatNatureCode.objects.filter(valid_from__lte=day).filter(Q(valid_to__isnull=True) | Q(valid_to__gte=day))
    found = {}
    for row in rows.order_by("code", "-valid_from"):
        if row.code not in found and _accepted(row.schema_from, schema_version):
            found[row.code] = row
    return found


def legal_reference(concept, day):
    row = (
        TaxLegalReference.objects.filter(concept=concept, valid_from__lte=day)
        .filter(Q(valid_to__isnull=True) | Q(valid_to__gte=day)).order_by("-valid_from").first()
    )
    return row.text if row is not None else None
