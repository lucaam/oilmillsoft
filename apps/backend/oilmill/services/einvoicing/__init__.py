"""E-invoicing: the FatturaPA of the mill, its SdI receipts and the commercial documents of the cash
register (WG-F, wave G; docs/specs/parere-ondata-g.md §3).

Modules:

- ``drafts``: the drafts from a partita, a by-product sale, free lines, the self-invoice of the
  molenda, the credit note (TD04);
- ``issue``: the checks, the generation with the number of the series, the file, the
  FiscalDocument that certifies once delivered, the sending, the receipts, the discard after a
  rejection, the courtesy copy, the ZIP;
- ``amounts`` (net lines, VAT summary, stamp duty), ``parties`` (the mill and the customer as the
  file names them), ``tables`` (schema versions, RFxx, Nx, legal references), ``fatturapa`` (the
  FPR12 file), ``schema`` (its structural validation), ``receipts`` (the SdI messages);
- ``manual`` (the adapter ``manual_xml_v1``) and ``rt`` (the cash register's abstraction, the
  ``manual`` adapter);
- ``courtesy``: the courtesy copy in PDF, drawn on request (not the fiscal document).

The adapter, independent of the provider (§3.7), named by ``AdminPolicy.einvoice_adapter``
(``manual_xml_v1`` by default):

- ``build(einvoice, *, document) -> bytes``: the FPR12 XML of the schema in force on the day (1.2.3
  until 10/1/2027, 1.2.4 from 11/1/2027);
- ``validate(xml, *, schema_version) -> list``: the structure of the schema and the deterministic
  checks 00400-00477;
- ``submit(einvoice)``; ``import_receipt(file)``; ``fetch_receipts()`` (optional).

``EInvoiceAdapter`` is that interface, ``ADAPTERS`` its registry; an intermediary's adapter (API)
is a later package, chosen with the policy. The RT's is in ``rt`` (``RtAdapter``, ``RT_ADAPTERS``,
``AdminPolicy.rt_adapter``). Nothing here ever calls a provider.
"""


class EInvoiceAdapter:
    """The interface of an e-invoice adapter (§3.7). ``name`` is the value of
    ``AdminPolicy.einvoice_adapter`` that selects it; ``transmits``: whether ``submit`` sends the
    file itself (an intermediary's API) or the office does (manual)."""

    name = ""
    transmits = False

    def build(self, einvoice, *, document=None) -> bytes:
        raise NotImplementedError

    def validate(self, xml, *, schema_version="1.2.3") -> list:
        raise NotImplementedError

    def submit(self, einvoice):
        raise NotImplementedError

    def import_receipt(self, file):
        raise NotImplementedError

    def fetch_receipts(self) -> list:
        return []


# {name: EInvoiceAdapter subclass}
ADAPTERS = {}


def register(adapter_class):
    ADAPTERS[adapter_class.name] = adapter_class
    return adapter_class


def adapter(name=None):
    """The adapter named ``name`` (default: the policy's), or None when none has that name."""
    if name is None:
        from ...models import AdminPolicy

        name = AdminPolicy.get_current().einvoice_adapter
    adapter_class = ADAPTERS.get(name)
    return adapter_class() if adapter_class is not None else None


from .manual import ManualXmlV1Adapter  # noqa: E402 (the registry above first)

register(ManualXmlV1Adapter)
