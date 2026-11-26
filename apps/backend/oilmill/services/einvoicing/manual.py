"""The adapter ``manual_xml_v1`` (WG-F, docs/specs/parere-ondata-g.md §3.7): the office downloads the
FatturaPA file (``IT<IdCodice>_<progressive>.xml``, or several in a ZIP), uploads it by hand to the
SdI (the portal Fatture e Corrispettivi of the AdE, or the panel of an intermediary), marks it sent,
and imports the receipts the SdI sends back (RC, MC, NS as XML files). Nothing leaves the
installation: no provider is ever called.

- ``build(einvoice, *, document)``: the FPR12 file of the dict made by services.einvoicing.issue;
- ``validate(xml, *, schema_version)``: services.einvoicing.schema (the structure of FPR12 and the
  deterministic SdI controls; not the official XSD, see that module);
- ``submit(einvoice)``: nothing to transmit; the office's "sent" (``issue.mark_sent``);
- ``import_receipt(file)``: services.einvoicing.receipts.parse;
- ``fetch_receipts()``: none (they come by hand).
"""

from . import EInvoiceAdapter, fatturapa, receipts, schema


class ManualXmlV1Adapter(EInvoiceAdapter):
    name = "manual_xml_v1"
    transmits = False

    def build(self, einvoice, *, document=None) -> bytes:
        if document is None:
            raise ValueError("ManualXmlV1Adapter.build needs the document of services.einvoicing.issue")
        return fatturapa.build(document)

    def validate(self, xml, *, schema_version="1.2.3") -> list:
        return schema.validate(xml, schema_version)

    def submit(self, einvoice):
        return {"transmitted": False, "detail": "Carica il file sul portale dello SdI e segna la fattura come inviata."}

    def import_receipt(self, file):
        data = file.read() if hasattr(file, "read") else file
        return receipts.parse(data)

    def fetch_receipts(self) -> list:
        return []
