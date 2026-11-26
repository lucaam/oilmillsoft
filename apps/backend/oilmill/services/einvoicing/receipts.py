"""The receipts and notices of the SdI, read from their XML files (WG-F, docs/specs/parere-ondata-g.md
§3.4; the SdI messages, namespace ``http://www.fatturapa.gov.it/sdi/messaggi/v1.0``).

``parse(data) -> dict``: ``{"kind", "sdi_id", "file_name", "received_at", "delivered_at", "hash",
"errors"}`` of a file, or ``EInvoiceError``:

- ``RicevutaConsegna`` → RC (delivered), ``NotificaMancataConsegna`` → MC (not delivered: issued,
  at the customer's disposal in the reserved area), ``NotificaScarto`` → NS (rejected, with its
  ``ListaErrori``: ``[{"code", "description", "suggestion"}]``);
- ``NotificaEsito`` (NE), ``NotificaDecorrenzaTermini`` (DT), ``AttestazioneTrasmissioneFattura``
  (AT) and the messages of the recipient side (EC, SE, MT): 400 ``receipt_kind_not_supported``
  ``{kind}``: they concern the invoices to a public administration (out of scope) or those received;
- a file that is not XML, has a DOCTYPE or an entity, or is no SdI message: 400 ``receipt_invalid``.

The file is parsed with the standard library after refusing any DOCTYPE (no entity is ever
expanded). Its texts may hold the recipient's name (``Destinatario/Descrizione``): only the codes
and the dates above are read.
"""

import xml.etree.ElementTree as ET
from datetime import datetime

from django.utils import timezone
from django.utils.dateparse import parse_datetime

from .common import EInvoiceError

KINDS = {
    "RicevutaConsegna": "RC",
    "NotificaMancataConsegna": "MC",
    "NotificaScarto": "NS",
    "NotificaEsito": "NE",
    "NotificaDecorrenzaTermini": "DT",
    "AttestazioneTrasmissioneFattura": "AT",
    "NotificaEsitoCommittente": "EC",
    "ScartoEsitoCommittente": "SE",
    "MetadatiInvioFile": "MT",
}
SUPPORTED = ("RC", "MC", "NS")
NAMESPACE_HINT = "fatturapa.gov.it/sdi/messaggi"


def _invalid(detail="Il file non è una ricevuta dello SdI leggibile."):
    return EInvoiceError(400, "receipt_invalid", detail)


def _local(tag):
    return tag.rsplit("}", 1)[-1] if isinstance(tag, str) else ""


def _child(element, name):
    for child in element:
        if _local(child.tag) == name:
            return child
    return None


def _text(element, name, maximum=200):
    child = _child(element, name)
    if child is None or child.text is None:
        return ""
    return child.text.strip()[:maximum]


def _moment(value):
    if not value:
        return None
    try:
        moment = parse_datetime(value)
    except ValueError:
        moment = None
    if moment is None:
        try:
            moment = datetime.fromisoformat(value)
        except ValueError:
            return None
    if timezone.is_naive(moment):
        moment = timezone.make_aware(moment)
    return moment


def parse(data) -> dict:
    if not data:
        raise _invalid()
    head = bytes(data[:4096]).upper()
    if b"<!DOCTYPE" in head or b"<!ENTITY" in head:
        raise _invalid("Il file contiene una dichiarazione DOCTYPE: non è una ricevuta dello SdI.")
    try:
        root = ET.fromstring(bytes(data))
    except ET.ParseError:
        raise _invalid() from None
    name = _local(root.tag)
    namespace = root.tag[1:].split("}", 1)[0] if root.tag.startswith("{") else ""
    if name not in KINDS or NAMESPACE_HINT not in namespace:
        raise _invalid()
    kind = KINDS[name]
    if kind not in SUPPORTED:
        raise EInvoiceError(400, "receipt_kind_not_supported",
                            "Ricevuta non gestita: riguarda le fatture alla pubblica amministrazione o quelle ricevute.",
                            kind=kind)
    sdi_id = _text(root, "IdentificativoSdI", 40)
    file_name = _text(root, "NomeFile", 60)
    if not file_name:
        raise _invalid("La ricevuta non indica il nome del file a cui risponde.")
    errors = []
    if kind == "NS":
        listing = _child(root, "ListaErrori")
        for error in (listing if listing is not None else []):
            if _local(error.tag) != "Errore":
                continue
            errors.append({"code": _text(error, "Codice", 10), "description": _text(error, "Descrizione", 400),
                           "suggestion": _text(error, "Suggerimento", 400)})
    return {
        "kind": kind,
        "sdi_id": sdi_id,
        "file_name": file_name,
        "received_at": _moment(_text(root, "DataOraRicezione", 40)),
        "delivered_at": _moment(_text(root, "DataOraConsegna", 40)),
        "hash": _text(root, "Hash", 64).lower(),
        "errors": errors,
    }
