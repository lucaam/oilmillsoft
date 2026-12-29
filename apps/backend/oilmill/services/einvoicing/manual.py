"""The adapter ``manual_xml_v1``: the office uploads the file to the SdI by hand, marks it sent and imports
the receipts. Nothing leaves the installation.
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
