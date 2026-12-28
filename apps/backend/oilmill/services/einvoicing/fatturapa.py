"""The FatturaPA file of an e-invoice, format FPR12 (WG-F, docs/specs/parere-ondata-g.md §3.1, §3.7):
the schema FatturaPA Ordinaria 1.2.3 until 10/1/2027 and 1.2.4 from 11/1/2027 (``tables.schema_for``;
fatturapa.gov.it, "Formato FatturaPA"). The two schemas have the same structure for what this
package writes: 1.2.4 adds RF21 and renames the descriptions after the D.Lgs. 10/2026.

``build(document) -> bytes``: the UTF-8 XML of ``document``, a plain dict made by
services.einvoicing.issue from the e-invoice, its lines and the parties' snapshot:

    {"schema_version", "transmitter": {"country", "code"}, "progressive", "recipient_code", "pec",
     "seller": party, "buyer": party, "issuer": "CC" | None, "document_type", "currency", "date",
     "number", "stamp_duty": {"amount"} | None, "total", "causale": [str], "linked": [{"number",
     "date"}], "ddt": [{"number", "date", "lines": [int]}], "lines": [{"number", "description",
     "quantity", "unit", "unit_price", "total_price", "vat_rate", "nature", "other_data"}],
     "summary": [{"vat_rate", "nature", "taxable", "vat", "legal_reference"}],
     "payment": {"terms", "method", "amount", "due_date", "iban"} | None}

The root element is in the FatturaPA namespace (prefix ``p``), its children are unqualified as the
schema declares them. Decimals: amounts with 2 decimals, unit prices and quantities with 2 to 8.
"""

import xml.etree.ElementTree as ET
from decimal import Decimal

from ..common import quantize

NAMESPACE = "http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2"
FORMAT = "FPR12"
DECLARATION = b'<?xml version="1.0" encoding="UTF-8"?>\n'
ET.register_namespace("p", NAMESPACE)


def amount2(value) -> str:
    return f"{quantize(value):.2f}"


def amount8(value) -> str:
    """At least 2 and at most 8 decimals, without the trailing zeros beyond the second."""
    text = f"{Decimal(value):.8f}"
    whole, fraction = text.split(".")
    fraction = fraction.rstrip("0")
    return f"{whole}.{fraction.ljust(2, '0')}"


def rate(value) -> str:
    return f"{Decimal(value):.2f}"


def _sub(parent, name, value=None):
    element = ET.SubElement(parent, name)
    if value is not None:
        element.text = str(value)
    return element


def _id_fiscale(parent, name, country, code):
    element = _sub(parent, name)
    _sub(element, "IdPaese", country)
    _sub(element, "IdCodice", code)
    return element


def _anagrafica(parent, name):
    element = _sub(parent, "Anagrafica")
    if "denomination" in name:
        _sub(element, "Denominazione", name["denomination"])
    else:
        _sub(element, "Nome", name["first_name"])
        _sub(element, "Cognome", name["last_name"])


def _seat(parent, seat, name="Sede"):
    element = _sub(parent, name)
    _sub(element, "Indirizzo", seat["address"])
    if seat.get("street_number"):
        _sub(element, "NumeroCivico", seat["street_number"])
    _sub(element, "CAP", seat["postal_code"])
    _sub(element, "Comune", seat["city"])
    if seat.get("province"):
        _sub(element, "Provincia", seat["province"])
    _sub(element, "Nazione", seat["country"])


def _seller(header, party):
    seller = _sub(header, "CedentePrestatore")
    data = _sub(seller, "DatiAnagrafici")
    _id_fiscale(data, "IdFiscaleIVA", party["vat_country"], party["vat_number"])
    if party.get("tax_code"):
        _sub(data, "CodiceFiscale", party["tax_code"])
    _anagrafica(data, party["name"])
    _sub(data, "RegimeFiscale", party["fiscal_regime"])
    _seat(seller, party["seat"])
    rea = party.get("rea")
    if rea:
        element = _sub(seller, "IscrizioneREA")
        _sub(element, "Ufficio", rea["office"])
        _sub(element, "NumeroREA", rea["number"])
        if rea.get("share_capital") is not None:
            _sub(element, "CapitaleSociale", amount2(rea["share_capital"]))
        if rea.get("sole_shareholder"):
            _sub(element, "SocioUnico", rea["sole_shareholder"])
        _sub(element, "StatoLiquidazione", rea["liquidation"])


def _buyer(header, party):
    buyer = _sub(header, "CessionarioCommittente")
    data = _sub(buyer, "DatiAnagrafici")
    if party.get("vat_number"):
        _id_fiscale(data, "IdFiscaleIVA", party["vat_country"], party["vat_number"])
    if party.get("tax_code"):
        _sub(data, "CodiceFiscale", party["tax_code"])
    _anagrafica(data, party["name"])
    _seat(buyer, party["seat"])


def _header(root, document):
    header = _sub(root, "FatturaElettronicaHeader")
    transmission = _sub(header, "DatiTrasmissione")
    _id_fiscale(transmission, "IdTrasmittente", document["transmitter"]["country"], document["transmitter"]["code"])
    _sub(transmission, "ProgressivoInvio", document["progressive"])
    _sub(transmission, "FormatoTrasmissione", FORMAT)
    _sub(transmission, "CodiceDestinatario", document["recipient_code"])
    if document.get("pec"):
        _sub(transmission, "PECDestinatario", document["pec"])
    _seller(header, document["seller"])
    _buyer(header, document["buyer"])
    if document.get("issuer"):
        _sub(header, "SoggettoEmittente", document["issuer"])


def _general(body, document):
    general = _sub(body, "DatiGenerali")
    data = _sub(general, "DatiGeneraliDocumento")
    _sub(data, "TipoDocumento", document["document_type"])
    _sub(data, "Divisa", document.get("currency") or "EUR")
    _sub(data, "Data", document["date"].isoformat())
    _sub(data, "Numero", document["number"])
    stamp = document.get("stamp_duty")
    if stamp:
        element = _sub(data, "DatiBollo")
        _sub(element, "BolloVirtuale", "SI")
        _sub(element, "ImportoBollo", amount2(stamp["amount"]))
    _sub(data, "ImportoTotaleDocumento", amount2(document["total"]))
    for text in document.get("causale") or []:
        _sub(data, "Causale", text)
    for linked in document.get("linked") or []:
        element = _sub(general, "DatiFattureCollegate")
        _sub(element, "IdDocumento", linked["number"])
        _sub(element, "Data", linked["date"].isoformat())
    for ddt in document.get("ddt") or []:
        element = _sub(general, "DatiDDT")
        _sub(element, "NumeroDDT", ddt["number"])
        _sub(element, "DataDDT", ddt["date"].isoformat())
        for number in ddt.get("lines") or []:
            _sub(element, "RiferimentoNumeroLinea", number)


def _goods(body, document):
    goods = _sub(body, "DatiBeniServizi")
    for line in document["lines"]:
        element = _sub(goods, "DettaglioLinee")
        _sub(element, "NumeroLinea", line["number"])
        _sub(element, "Descrizione", line["description"])
        if line.get("quantity") is not None:
            _sub(element, "Quantita", amount8(line["quantity"]))
            if line.get("unit"):
                _sub(element, "UnitaMisura", line["unit"])
        _sub(element, "PrezzoUnitario", amount8(line["unit_price"]))
        _sub(element, "PrezzoTotale", amount2(line["total_price"]))
        _sub(element, "AliquotaIVA", rate(line["vat_rate"]))
        if line.get("nature"):
            _sub(element, "Natura", line["nature"])
        for other in line.get("other_data") or []:
            data = _sub(element, "AltriDatiGestionali")
            _sub(data, "TipoDato", other["type"])
            if other.get("text"):
                _sub(data, "RiferimentoTesto", other["text"])
            if other.get("number") is not None:
                _sub(data, "RiferimentoNumero", amount8(other["number"]))
    for row in document["summary"]:
        element = _sub(goods, "DatiRiepilogo")
        _sub(element, "AliquotaIVA", rate(row["vat_rate"]))
        if row.get("nature"):
            _sub(element, "Natura", row["nature"])
        _sub(element, "ImponibileImporto", amount2(row["taxable"]))
        _sub(element, "Imposta", amount2(row["vat"]))
        if not row.get("nature"):
            _sub(element, "EsigibilitaIVA", "I")
        if row.get("legal_reference"):
            _sub(element, "RiferimentoNormativo", row["legal_reference"])


def _payment(body, payment):
    if not payment:
        return
    element = _sub(body, "DatiPagamento")
    _sub(element, "CondizioniPagamento", payment.get("terms") or "TP02")
    detail = _sub(element, "DettaglioPagamento")
    _sub(detail, "ModalitaPagamento", payment["method"])
    if payment.get("due_date"):
        _sub(detail, "DataScadenzaPagamento", payment["due_date"].isoformat())
    _sub(detail, "ImportoPagamento", amount2(payment["amount"]))
    if payment.get("iban"):
        _sub(detail, "IBAN", payment["iban"])


def build(document) -> bytes:
    root = ET.Element(f"{{{NAMESPACE}}}FatturaElettronica", {"versione": FORMAT})
    _header(root, document)
    body = _sub(root, "FatturaElettronicaBody")
    _general(body, document)
    _goods(body, document)
    _payment(body, document.get("payment"))
    return DECLARATION + ET.tostring(root, encoding="unicode").encode("utf-8")


def file_name(country, code, progressive, extension="xml") -> str:
    """``IT01234567890_0000A.xml``: the SdI's naming (country and code of the transmitter, a
    progressive of 5 alphanumeric characters)."""
    return f"{country}{code}_{progressive}.{extension}"


ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"


def progressive_text(number) -> str:
    """The progressive of a file, 5 alphanumeric characters (base 36 of the counter: 60 million
    files before it wraps)."""
    number = int(number) % (36 ** 5)
    digits = []
    for _ in range(5):
        number, rest = divmod(number, 36)
        digits.append(ALPHABET[rest])
    return "".join(reversed(digits))
