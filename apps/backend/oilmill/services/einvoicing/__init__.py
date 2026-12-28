"""E-invoicing: the FatturaPA of the mill and its SdI receipts, through an adapter independent of the
provider (``AdminPolicy.einvoice_adapter``, ``manual_xml_v1``: nothing is ever transmitted), and the
commercial documents of the cash register (``rt``).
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
