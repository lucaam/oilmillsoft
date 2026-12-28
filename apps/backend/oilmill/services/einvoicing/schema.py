"""The validation of a FatturaPA file before it is stored (WG-F, docs/specs/parere-ondata-g.md §3.7):
``validate(xml, schema_version) -> [errors]`` (empty: valid).

**Structural, not the XSD.** The official schemas (Schema_VFPR12_v1.2.3.xsd and
Schema_VFPR12_v1.2.4.xsd, fatturapa.gov.it, "Formato FatturaPA") are not bundled: the site's
copyright notice reserves every right on its contents and forbids their redistribution without the
written consent of the SdI, and the backend has no XSD engine (lxml or xmlschema are not among its
dependencies). This module encodes, by hand, the part of the FPR12 schema the package writes: the
sequence, the cardinality and the simple types (patterns, lengths, enumerations, decimals) of every
element under FatturaElettronica that services.einvoicing.fatturapa can produce, for both versions
(RF21 only in 1.2.4). An element outside that part is an error (``unsupported_element``), never
silently accepted. The conformance with the real XSD was checked on the files of the test suite in
development; ``tests/test_einvoice_xsd.py`` repeats it when ``OILMILL_FATTURAPA_XSD_DIR`` names a
folder with the official files and ``xmlschema`` is installed (skipped otherwise).

Then the controls of the AdE technical specifications that can be replicated without the SdI's
registers (Allegato A, controls 00400-00477 where deterministic): 00400/00401 and 00429/00430 (the
rate and the nature), 00419 (a summary for every rate and nature, and no summary without lines),
00421 (the VAT within a cent of taxable × rate), 00422 (the taxable equal to the lines' total: this
check is exact, the SdI's tolerance is wider), 00423 (the line's total within a cent of unit price ×
quantity), 00418 (a credit note not dated before the invoice it corrects), 00425 (a number with a
digit), 00426 (a PEC only with the code 0000000), 00427 (7 characters in FPR12), 00417 (the buyer
has a VAT number or a tax code), 00471 (seller and buyer differ), the total of the document equal
to the summary's, and the natures N2, N3, N6 refused since 2021.

Errors are ``{"code", "path", "message"}``: the path of the element and the rule, never its value
(it may be a name or a tax code).
"""

import re
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from ..common import CENT
from . import xmlsafe
from .common import HUNDRED
from .fatturapa import FORMAT, NAMESPACE

REGIMES_123 = ("RF01", "RF02", *(f"RF{n:02d}" for n in range(4, 21)))
REGIMES = {"1.2.3": REGIMES_123, "1.2.4": (*REGIMES_123, "RF21")}
NATURES = ("N1", "N2.1", "N2.2", "N3.1", "N3.2", "N3.3", "N3.4", "N3.5", "N3.6", "N4", "N5",
           *(f"N6.{n}" for n in range(1, 10)), "N7")
RETIRED_NATURES = ("N2", "N3", "N6")  # control 00445: not valid since 1/1/2021
DOCUMENT_TYPES = ("TD01", "TD02", "TD03", "TD04", "TD05", "TD06", "TD16", "TD17", "TD18", "TD19", "TD20", "TD21",
                  "TD22", "TD23", "TD24", "TD25", "TD26", "TD27", "TD28", "TD29")
PAYMENT_METHODS = tuple(f"MP{n:02d}" for n in range(1, 24))


def _pattern(regex):
    compiled = re.compile(regex)
    return lambda value, _version: bool(compiled.fullmatch(value))


def _latin(maximum):
    return _pattern(r"[\u0000-ÿ]{1,%d}" % maximum)


def _basic(minimum, maximum):
    return _pattern(r"[\u0000-\u007f]{%d,%d}" % (minimum, maximum))


def _enum(*values):
    return lambda value, _version: value in values


def _date(value, _version):
    try:
        return re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value) is not None and date.fromisoformat(value) >= date(1970, 1, 1)
    except ValueError:
        return False


def _rate(value, _version):
    return re.fullmatch(r"[0-9]{1,3}\.[0-9]{2}", value) is not None and Decimal(value) <= HUNDRED


def _integer(minimum, maximum):
    return lambda value, _version: re.fullmatch(r"[0-9]+", value) is not None and minimum <= int(value) <= maximum


SIMPLE = {
    "Nazione": _pattern(r"[A-Z]{2}"),
    "Provincia": _pattern(r"[A-Z]{2}"),
    "Codice": _pattern(r"[\s\S]{1,28}"),
    "String10": _basic(1, 10),
    "String20": _basic(1, 20),
    "NumeroCivico": _basic(1, 8),
    "Latin60": _latin(60),
    "Latin80": _latin(80),
    "Latin100": _latin(100),
    "Latin200": _latin(200),
    "Latin1000": _latin(1000),
    "CodiceDestinatario": _pattern(r"[A-Z0-9]{6,7}"),
    "Email": lambda value, _version: len(value) <= 256 and re.fullmatch(r"[^@\s]+@[^@\s]+", value) is not None,
    "Formato": _enum("FPA12", "FPR12"),
    "CodiceFiscale": _pattern(r"[A-Z0-9]{11,16}"),
    "CAP": _pattern(r"[0-9]{5}"),
    "Regime": lambda value, version: value in REGIMES.get(version, ()),
    "Natura": _enum(*NATURES, *RETIRED_NATURES),
    "TipoDocumento": _enum(*DOCUMENT_TYPES),
    "Divisa": _pattern(r"[A-Z]{3}"),
    "Date": _date,
    "Amount2": _pattern(r"-?[0-9]{1,11}\.[0-9]{2}"),
    "Amount8": _pattern(r"-?[0-9]{1,11}\.[0-9]{2,8}"),
    "Quantita": _pattern(r"[0-9]{1,12}\.[0-9]{2,8}"),
    "Rate": _rate,
    "NumeroLinea": _integer(1, 9999),
    "SI": _enum("SI"),
    "Soggetto": _enum("CC", "TZ"),
    "SocioUnico": _enum("SU", "SM"),
    "Liquidazione": _enum("LS", "LN"),
    "Esigibilita": _enum("D", "I", "S"),
    "Condizioni": _enum("TP01", "TP02", "TP03"),
    "Modalita": _enum(*PAYMENT_METHODS),
    "IBAN": _pattern(r"[a-zA-Z]{2}[0-9]{2}[a-zA-Z0-9]{11,30}"),
}

UNBOUNDED = None
# complex types: [(element, type, min, max)]; a type of SIMPLE is a leaf; None: not written by
# this package (``unsupported_element``)
COMPLEX = {
    "FatturaElettronica": [("FatturaElettronicaHeader", "Header", 1, 1), ("FatturaElettronicaBody", "Body", 1, UNBOUNDED)],
    "Header": [("DatiTrasmissione", "DatiTrasmissione", 1, 1), ("CedentePrestatore", "Cedente", 1, 1),
               ("RappresentanteFiscale", None, 0, 1), ("CessionarioCommittente", "Cessionario", 1, 1),
               ("TerzoIntermediarioOSoggettoEmittente", None, 0, 1), ("SoggettoEmittente", "Soggetto", 0, 1)],
    "DatiTrasmissione": [("IdTrasmittente", "IdFiscale", 1, 1), ("ProgressivoInvio", "String10", 1, 1),
                         ("FormatoTrasmissione", "Formato", 1, 1), ("CodiceDestinatario", "CodiceDestinatario", 1, 1),
                         ("ContattiTrasmittente", None, 0, 1), ("PECDestinatario", "Email", 0, 1)],
    "IdFiscale": [("IdPaese", "Nazione", 1, 1), ("IdCodice", "Codice", 1, 1)],
    "Cedente": [("DatiAnagrafici", "AnagraficiCedente", 1, 1), ("Sede", "Indirizzo", 1, 1),
                ("StabileOrganizzazione", None, 0, 1), ("IscrizioneREA", "REA", 0, 1), ("Contatti", None, 0, 1),
                ("RiferimentoAmministrazione", None, 0, 1)],
    "AnagraficiCedente": [("IdFiscaleIVA", "IdFiscale", 1, 1), ("CodiceFiscale", "CodiceFiscale", 0, 1),
                          ("Anagrafica", "Anagrafica", 1, 1), ("AlboProfessionale", None, 0, 1),
                          ("ProvinciaAlbo", None, 0, 1), ("NumeroIscrizioneAlbo", None, 0, 1),
                          ("DataIscrizioneAlbo", None, 0, 1), ("RegimeFiscale", "Regime", 1, 1)],
    "Indirizzo": [("Indirizzo", "Latin60", 1, 1), ("NumeroCivico", "NumeroCivico", 0, 1), ("CAP", "CAP", 1, 1),
                  ("Comune", "Latin60", 1, 1), ("Provincia", "Provincia", 0, 1), ("Nazione", "Nazione", 1, 1)],
    "REA": [("Ufficio", "Provincia", 1, 1), ("NumeroREA", "String20", 1, 1), ("CapitaleSociale", "Amount2", 0, 1),
            ("SocioUnico", "SocioUnico", 0, 1), ("StatoLiquidazione", "Liquidazione", 1, 1)],
    "Cessionario": [("DatiAnagrafici", "AnagraficiCessionario", 1, 1), ("Sede", "Indirizzo", 1, 1),
                    ("StabileOrganizzazione", None, 0, 1), ("RappresentanteFiscale", None, 0, 1)],
    "AnagraficiCessionario": [("IdFiscaleIVA", "IdFiscale", 0, 1), ("CodiceFiscale", "CodiceFiscale", 0, 1),
                              ("Anagrafica", "Anagrafica", 1, 1)],
    "Body": [("DatiGenerali", "DatiGenerali", 1, 1), ("DatiBeniServizi", "DatiBeniServizi", 1, 1),
             ("DatiVeicoli", None, 0, 1), ("DatiPagamento", "DatiPagamento", 0, UNBOUNDED), ("Allegati", None, 0, UNBOUNDED)],
    "DatiGenerali": [("DatiGeneraliDocumento", "Documento", 1, 1), ("DatiOrdineAcquisto", None, 0, UNBOUNDED),
                     ("DatiContratto", None, 0, UNBOUNDED), ("DatiConvenzione", None, 0, UNBOUNDED),
                     ("DatiRicezione", None, 0, UNBOUNDED), ("DatiFattureCollegate", "Correlati", 0, UNBOUNDED),
                     ("DatiSAL", None, 0, UNBOUNDED), ("DatiDDT", "DDT", 0, UNBOUNDED), ("DatiTrasporto", None, 0, 1),
                     ("FatturaPrincipale", None, 0, 1)],
    "Documento": [("TipoDocumento", "TipoDocumento", 1, 1), ("Divisa", "Divisa", 1, 1), ("Data", "Date", 1, 1),
                  ("Numero", "String20", 1, 1), ("DatiRitenuta", None, 0, UNBOUNDED), ("DatiBollo", "Bollo", 0, 1),
                  ("DatiCassaPrevidenziale", None, 0, UNBOUNDED), ("ScontoMaggiorazione", None, 0, UNBOUNDED),
                  ("ImportoTotaleDocumento", "Amount2", 0, 1), ("Arrotondamento", "Amount2", 0, 1),
                  ("Causale", "Latin200", 0, UNBOUNDED), ("Art73", None, 0, 1)],
    "Bollo": [("BolloVirtuale", "SI", 1, 1), ("ImportoBollo", "Amount2", 0, 1)],
    "Correlati": [("RiferimentoNumeroLinea", "NumeroLinea", 0, UNBOUNDED), ("IdDocumento", "String20", 1, 1),
                  ("Data", "Date", 0, 1), ("NumItem", None, 0, 1), ("CodiceCommessaConvenzione", None, 0, 1),
                  ("CodiceCUP", None, 0, 1), ("CodiceCIG", None, 0, 1)],
    "DDT": [("NumeroDDT", "String20", 1, 1), ("DataDDT", "Date", 1, 1),
            ("RiferimentoNumeroLinea", "NumeroLinea", 0, UNBOUNDED)],
    "DatiBeniServizi": [("DettaglioLinee", "Linea", 1, UNBOUNDED), ("DatiRiepilogo", "Riepilogo", 1, UNBOUNDED)],
    "Linea": [("NumeroLinea", "NumeroLinea", 1, 1), ("TipoCessionePrestazione", None, 0, 1),
              ("CodiceArticolo", None, 0, UNBOUNDED), ("Descrizione", "Latin1000", 1, 1), ("Quantita", "Quantita", 0, 1),
              ("UnitaMisura", "String10", 0, 1), ("DataInizioPeriodo", "Date", 0, 1), ("DataFinePeriodo", "Date", 0, 1),
              ("PrezzoUnitario", "Amount8", 1, 1), ("ScontoMaggiorazione", None, 0, UNBOUNDED),
              ("PrezzoTotale", "Amount8", 1, 1), ("AliquotaIVA", "Rate", 1, 1), ("Ritenuta", None, 0, 1),
              ("Natura", "Natura", 0, 1), ("RiferimentoAmministrazione", None, 0, 1),
              ("AltriDatiGestionali", "AltriDati", 0, UNBOUNDED)],
    "AltriDati": [("TipoDato", "String10", 1, 1), ("RiferimentoTesto", "Latin60", 0, 1),
                  ("RiferimentoNumero", "Amount8", 0, 1), ("RiferimentoData", "Date", 0, 1)],
    "Riepilogo": [("AliquotaIVA", "Rate", 1, 1), ("Natura", "Natura", 0, 1), ("SpeseAccessorie", "Amount2", 0, 1),
                  ("Arrotondamento", "Amount8", 0, 1), ("ImponibileImporto", "Amount2", 1, 1), ("Imposta", "Amount2", 1, 1),
                  ("EsigibilitaIVA", "Esigibilita", 0, 1), ("RiferimentoNormativo", "Latin100", 0, 1)],
    "DatiPagamento": [("CondizioniPagamento", "Condizioni", 1, 1), ("DettaglioPagamento", "DettaglioPagamento", 1, UNBOUNDED)],
    "DettaglioPagamento": [("Beneficiario", None, 0, 1), ("ModalitaPagamento", "Modalita", 1, 1),
                           ("DataRiferimentoTerminiPagamento", "Date", 0, 1), ("GiorniTerminiPagamento", None, 0, 1),
                           ("DataScadenzaPagamento", "Date", 0, 1), ("ImportoPagamento", "Amount2", 1, 1),
                           ("CodUfficioPostale", None, 0, 1), ("CognomeQuietanzante", None, 0, 1),
                           ("NomeQuietanzante", None, 0, 1), ("CFQuietanzante", None, 0, 1),
                           ("TitoloQuietanzante", None, 0, 1), ("IstitutoFinanziario", None, 0, 1),
                           ("IBAN", "IBAN", 0, 1), ("ABI", None, 0, 1), ("CAB", None, 0, 1), ("BIC", None, 0, 1),
                           ("ScontoPagamentoAnticipato", None, 0, 1), ("DataLimitePagamentoAnticipato", None, 0, 1),
                           ("PenalitaPagamentiRitardati", None, 0, 1), ("DataDecorrenzaPenale", None, 0, 1),
                           ("CodicePagamento", None, 0, 1)],
}


def _error(errors, code, path, message):
    errors.append({"code": code, "path": path, "message": message})


def _check_simple(element, kind, path, version, errors):
    if len(element):
        _error(errors, "xsd", path, "L'elemento non ammette figli.")
        return
    value = element.text or ""
    if not SIMPLE[kind](value, version):
        _error(errors, "xsd", path, f"Valore non conforme al tipo {kind}.")


def _check_anagrafica(element, path, version, errors):
    names = [child.tag for child in element]
    allowed = (["Denominazione"], ["Nome", "Cognome"])
    head = [name for name in names if name in ("Denominazione", "Nome", "Cognome")]
    tail = [name for name in names if name not in ("Denominazione", "Nome", "Cognome")]
    if head not in allowed or names[:len(head)] != head:
        _error(errors, "xsd", path, "Anagrafica: Denominazione, oppure Nome e Cognome.")
    for name in tail:
        _error(errors, "unsupported_element", f"{path}/{name}", "Elemento non previsto da questo validatore.")
    for child in element:
        if child.tag == "Denominazione":
            _check_simple(child, "Latin80", f"{path}/{child.tag}", version, errors)
        elif child.tag in ("Nome", "Cognome"):
            _check_simple(child, "Latin60", f"{path}/{child.tag}", version, errors)


def _check_complex(element, kind, path, version, errors):
    if kind == "Anagrafica":
        _check_anagrafica(element, path, version, errors)
        return
    if (element.text or "").strip():
        _error(errors, "xsd", path, "Testo non ammesso in un elemento composto.")
    sequence = COMPLEX[kind]
    position, counts = 0, {}
    for child in element:
        if not isinstance(child.tag, str):
            continue
        name = child.tag
        if name.startswith("{"):
            _error(errors, "xsd", f"{path}/{name}", "Gli elementi interni non hanno namespace.")
            continue
        index = next((i for i in range(position, len(sequence)) if sequence[i][0] == name), None)
        if index is None:
            known = any(item[0] == name for item in sequence)
            _error(errors, "xsd", f"{path}/{name}", "Elemento fuori ordine." if known else "Elemento non previsto.")
            continue
        for skipped in sequence[position:index]:
            if counts.get(skipped[0], 0) < skipped[2]:
                _error(errors, "xsd", f"{path}/{skipped[0]}", "Elemento obbligatorio mancante.")
        position = index
        item_name, item_type, _minimum, maximum = sequence[index]
        counts[item_name] = counts.get(item_name, 0) + 1
        child_path = f"{path}/{name}[{counts[item_name]}]" if maximum is None or maximum > 1 else f"{path}/{name}"
        if maximum is not None and counts[item_name] > maximum:
            _error(errors, "xsd", child_path, "Elemento ripetuto oltre il massimo.")
        if item_type is None:
            _error(errors, "unsupported_element", child_path, "Elemento non previsto da questo validatore.")
        elif item_type in SIMPLE:
            _check_simple(child, item_type, child_path, version, errors)
        else:
            _check_complex(child, item_type, child_path, version, errors)
    for item_name, _item_type, minimum, _maximum in sequence[position:]:
        if counts.get(item_name, 0) < minimum:
            _error(errors, "xsd", f"{path}/{item_name}", "Elemento obbligatorio mancante.")


def _decimal(element, name):
    child = element.find(name)
    if child is None or child.text is None:
        return None
    try:
        return Decimal(child.text)
    except InvalidOperation:
        return None


def _text(element, path):
    found = element.find(path)
    return found.text if found is not None else None


def _rules(root, errors):
    """The deterministic controls of the AdE technical specifications (see the module)."""
    header = root.find("FatturaElettronicaHeader")
    transmission = header.find("DatiTrasmissione")
    code = _text(transmission, "CodiceDestinatario") or ""
    if len(code) != 7:
        _error(errors, "00427", "FatturaElettronicaHeader/DatiTrasmissione/CodiceDestinatario",
               "Il formato FPR12 vuole un codice destinatario di 7 caratteri.")
    if transmission.find("PECDestinatario") is not None and code != "0000000":
        _error(errors, "00426", "FatturaElettronicaHeader/DatiTrasmissione/PECDestinatario",
               "La PEC si indica solo con il codice destinatario 0000000.")
    buyer = header.find("CessionarioCommittente/DatiAnagrafici")
    if buyer.find("IdFiscaleIVA") is None and buyer.find("CodiceFiscale") is None:
        _error(errors, "00417", "FatturaElettronicaHeader/CessionarioCommittente/DatiAnagrafici",
               "Il cessionario ha la partita IVA o il codice fiscale.")
    seller_id = (_text(header, "CedentePrestatore/DatiAnagrafici/IdFiscaleIVA/IdPaese"),
                 _text(header, "CedentePrestatore/DatiAnagrafici/IdFiscaleIVA/IdCodice"))
    buyer_id = (_text(buyer, "IdFiscaleIVA/IdPaese"), _text(buyer, "IdFiscaleIVA/IdCodice"))
    for index, body in enumerate(root.findall("FatturaElettronicaBody"), start=1):
        base = f"FatturaElettronicaBody[{index}]"
        document = body.find("DatiGenerali/DatiGeneraliDocumento")
        kind = _text(document, "TipoDocumento")
        if kind in ("TD01", "TD02", "TD04", "TD24") and buyer_id[1] and seller_id == buyer_id:
            _error(errors, "00471", f"{base}/DatiGenerali/DatiGeneraliDocumento/TipoDocumento",
                   "Cedente e cessionario non possono coincidere per questo tipo di documento.")
        number = _text(document, "Numero") or ""
        if not re.search(r"[0-9]", number):
            _error(errors, "00425", f"{base}/DatiGenerali/DatiGeneraliDocumento/Numero", "Il numero contiene almeno una cifra.")
        day = _text(document, "Data")
        for linked in body.findall("DatiGenerali/DatiFattureCollegate"):
            linked_day = _text(linked, "Data")
            if kind == "TD04" and day and linked_day and linked_day > day:
                _error(errors, "00418", f"{base}/DatiGenerali/DatiGeneraliDocumento/Data",
                       "La nota di credito non precede la fattura che rettifica.")
        groups = {}
        for line_index, line in enumerate(body.findall("DatiBeniServizi/DettaglioLinee"), start=1):
            path = f"{base}/DatiBeniServizi/DettaglioLinee[{line_index}]"
            line_rate, total = _decimal(line, "AliquotaIVA"), _decimal(line, "PrezzoTotale")
            nature = _text(line, "Natura") or ""
            if line_rate is None or total is None:
                continue
            if line_rate == 0 and not nature:
                _error(errors, "00400", path, "Aliquota zero senza Natura.")
            if line_rate != 0 and nature:
                _error(errors, "00401", path, "Natura con un'aliquota diversa da zero.")
            if nature in RETIRED_NATURES:
                _error(errors, "00445", path, "Natura generica non più ammessa: usa il sottocodice.")
            unit, quantity = _decimal(line, "PrezzoUnitario"), _decimal(line, "Quantita")
            if unit is not None and abs(unit * (quantity if quantity is not None else Decimal(1)) - total) > CENT:
                _error(errors, "00423", path, "PrezzoTotale diverso da PrezzoUnitario per Quantita.")
            groups.setdefault((line_rate, nature), Decimal("0"))
            groups[(line_rate, nature)] += total
        summary_total = Decimal("0")
        seen = set()
        for row_index, row in enumerate(body.findall("DatiBeniServizi/DatiRiepilogo"), start=1):
            path = f"{base}/DatiBeniServizi/DatiRiepilogo[{row_index}]"
            row_rate, taxable, vat = _decimal(row, "AliquotaIVA"), _decimal(row, "ImponibileImporto"), _decimal(row, "Imposta")
            nature = _text(row, "Natura") or ""
            if row_rate is None or taxable is None or vat is None:
                continue
            if row_rate == 0 and not nature:
                _error(errors, "00429", path, "Aliquota zero senza Natura nel riepilogo.")
            if row_rate != 0 and nature:
                _error(errors, "00430", path, "Natura con un'aliquota diversa da zero nel riepilogo.")
            key = (row_rate, nature)
            seen.add(key)
            if key not in groups:
                _error(errors, "00419", path, "Riepilogo senza righe con questa aliquota e natura.")
            elif groups[key] + (_decimal(row, "SpeseAccessorie") or 0) + (_decimal(row, "Arrotondamento") or 0) != taxable:
                _error(errors, "00422", path, "ImponibileImporto diverso dal totale delle righe.")
            expected = (taxable * row_rate / HUNDRED).quantize(CENT, rounding=ROUND_HALF_UP)
            if abs(expected - vat) > CENT:
                _error(errors, "00421", path, "Imposta diversa da ImponibileImporto per aliquota.")
            summary_total += taxable + vat
        for key in groups:
            if key not in seen:
                _error(errors, "00419", f"{base}/DatiBeniServizi", "Manca il riepilogo di un'aliquota o natura delle righe.")
        total = _decimal(document, "ImportoTotaleDocumento")
        if total is not None and total != summary_total:
            _error(errors, "total_mismatch", f"{base}/DatiGenerali/DatiGeneraliDocumento/ImportoTotaleDocumento",
                   "Il totale del documento non è la somma del riepilogo.")


def _parse(xml):
    """The root of ``xml`` read by services.einvoicing.xmlsafe (security review: the first 4096
    bytes are not enough to find a DOCTYPE): UTF-8 only, never a DTD or an entity."""
    if isinstance(xml, str):
        xml = xml.encode("utf-8")
    return xmlsafe.parse(xml)


def validate(xml, schema_version) -> list:
    """The errors of the file ``xml`` (bytes) against the FPR12 structure of ``schema_version``
    and the deterministic controls; empty when it is valid."""
    errors = []
    if schema_version not in REGIMES:
        return [{"code": "schema_version", "path": "", "message": "Versione dello schema non supportata."}]
    try:
        root = _parse(xml)
    except xmlsafe.XmlRefused as exc:
        return [{"code": "xml", "path": "", "message": "XML non leggibile.", "reason": exc.reason}]
    if root.tag != f"{{{NAMESPACE}}}FatturaElettronica":
        return [{"code": "xsd", "path": "", "message": "La radice è FatturaElettronica nel namespace della FatturaPA."}]
    if root.get("versione") != FORMAT:
        _error(errors, "00428", "FatturaElettronica/@versione", "Il formato è FPR12.")
    _check_complex(root, "FatturaElettronica", "FatturaElettronica", schema_version, errors)
    if not errors:
        _rules(root, errors)
    return errors
