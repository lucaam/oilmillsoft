"""E-invoicing: the FatturaPA of the mill, its SdI receipts and the commercial documents of the cash
register (WG-F, wave G; docs/specs/parere-ondata-g.md §3).

PLACEHOLDER written by G0. The schema is in place (migration 0092): ``EInvoice`` (OneToOne with the
``FiscalDocument`` it is, ``source="sdi"``, which certifies only from ``delivered`` or
``issued_not_delivered``: ``FiscalDocument.certifies`` and ``certifying_q`` already say so),
``EInvoiceLine``, ``EInvoiceReceipt``, ``EInvoiceSeries`` (``A`` and ``AF`` seeded by 0093),
``FiscalRegimeCode``, ``VatNatureCode``, ``TaxLegalReference`` (empty: WG-F fills them with their
sources), the FatturaPA fields of ``Customer`` (``sdi_recipient_code``, ``pec``,
``fiscal_regime_code``, ``einvoice_checked_at``; for the STAFF only) and of ``AppConfiguration``
(``fiscal_regime_code``, ``rea_office``, ``rea_number``, ``share_capital``, ``sole_shareholder``,
``liquidation_status``, ``iban``, ``sdi_recipient_code``, ``pec``), ``FiscalDocument.rt_document_kind``,
``rt_original``, ``amount_cash``, ``amount_electronic``, ``amount_not_collected``, ``vat_breakdown``,
the AdminPolicy section ``einvoicing``, the thresholds ``INVOICE_ISSUE_DAYS``,
``DEFERRED_INVOICE_DAY``, ``BOLLO_THRESHOLD``, ``BOLLO_AMOUNT`` (``AGRI_COMPENSATION_OLIVE_OIL``
named, not seeded).

The adapter, independent of the provider (§3.7), named by ``AdminPolicy.einvoice_adapter``
(``manual_xml_v1`` by default):

- ``build(einvoice) -> bytes``: the FPR12 XML of the schema in force on the date (1.2.3 until
  10/1/2027, 1.2.4 from 11/1/2027);
- ``validate(xml) -> list``: the XSD of the version and the deterministic checks 00400-00477;
- ``submit(einvoice)``; ``import_receipt(file)``; ``fetch_receipts()`` (optional).

``EInvoiceAdapter`` is that interface; WG-F registers its adapters in ``ADAPTERS`` and the RT one
behind ``AdminPolicy.rt_adapter`` (``manual``: serial, number and date copied by the operator).
Seams: ``numbering.allocate(f"einvoice:{series.code}:{year}")`` at the generation, never on a
draft; ``archive.store(kind=ProtectedFile.KIND_EINVOICE_XML | KIND_SDI_RECEIPT)`` and
``views.archive.ProtectedFileView``; ``reconciliation.refresh(document=...)`` after a receipt;
``audit.record("einvoice.*", ...)`` with ids, numbers, amounts and codes, never a name or a tax
code (``recipient_snapshot`` stays out of the audit).
"""


class EInvoiceAdapter:
    """The interface of an e-invoice adapter (§3.7). ``name`` is the value of
    ``AdminPolicy.einvoice_adapter`` that selects it."""

    name = ""

    def build(self, einvoice) -> bytes:
        raise NotImplementedError

    def validate(self, xml) -> list:
        raise NotImplementedError

    def submit(self, einvoice):
        raise NotImplementedError

    def import_receipt(self, file):
        raise NotImplementedError

    def fetch_receipts(self) -> list:
        return []


# {name: EInvoiceAdapter subclass}: empty until WG-F registers ``manual_xml_v1``
ADAPTERS = {}


def adapter(name=None):
    """The adapter named ``name`` (default: the policy's), or None while none is registered."""
    if name is None:
        from ...models import AdminPolicy

        name = AdminPolicy.get_current().einvoice_adapter
    adapter_class = ADAPTERS.get(name)
    return adapter_class() if adapter_class is not None else None
