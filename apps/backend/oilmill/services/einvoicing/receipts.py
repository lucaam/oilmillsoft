"""The receipts and notices of the SdI, read from their XML files (WG-F, docs/specs/parere-ondata-g.md
§3.4; the SdI messages, namespace ``http://www.fatturapa.gov.it/sdi/messaggi/v1.0``).

``parse(data) -> dict``: ``{"kind", "sdi_id", "file_name", "received_at", "delivered_at", "hash",
"errors", "signed_envelope"}`` of a file, or ``EInvoiceError``:

- ``RicevutaConsegna`` → RC (delivered), ``NotificaMancataConsegna`` → MC (not delivered: issued,
  at the customer's disposal in the reserved area), ``NotificaScarto`` → NS (rejected, with its
  ``ListaErrori``: ``[{"code", "description", "suggestion"}]``);
- ``NotificaEsito`` (NE), ``NotificaDecorrenzaTermini`` (DT), ``AttestazioneTrasmissioneFattura``
  (AT) and the messages of the recipient side (EC, SE, MT): 400 ``receipt_kind_not_supported``
  ``{kind}``: they concern the invoices to a public administration (out of scope) or those received;
- a file that is not XML, is not UTF-8, has a DOCTYPE or an entity, or is no SdI message: 400
  ``receipt_invalid`` (``reason``: ``encoding``, ``doctype``, ``syntax`` when the XML itself is
  refused).

The file is read by services.einvoicing.xmlsafe (reviews #8 and of security): an expat parser that
refuses any DOCTYPE, entity declaration or external entity wherever it stands (as defusedxml
does), and any encoding but UTF-8: no entity is ever expanded, and without a DTD only the five
predefined ones and the character references exist.
A receipt in a signed envelope (``.p7m``: CMS SignedData in DER/BER, or base64; review F-7) is read
from its inner content (``signed_envelope`` True): the signature is the SdI's, not checked here.
Its texts may hold the recipient's name (``Destinatario/Descrizione``): only the codes and the
dates above are read.

``signed_file_name(name) -> (name, signed)``: the name of the file a receipt answers without its
``.p7m`` (a file the office signed before sending it), and whether it had it.
"""

import base64
import binascii
import re
from datetime import datetime

from django.utils import timezone
from django.utils.dateparse import parse_datetime

from . import xmlsafe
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
SIGNED_SUFFIX = ".p7m"
SIGNED_DATA_OID = bytes.fromhex("2a864886f70d010702")  # CMS id-signedData, 1.2.840.113549.1.7.2
MAX_DEPTH = 24
BASE64_RE = re.compile(rb"[A-Za-z0-9+/=\s]+")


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


def signed_file_name(name):
    if isinstance(name, str) and name.lower().endswith(SIGNED_SUFFIX):
        return name[:-len(SIGNED_SUFFIX)], True
    return name, False


# --- the XML, read safely --------------------------------------------------------------------------

REFUSED = {
    "doctype": "Il file contiene una dichiarazione DOCTYPE o un'entità: non è una ricevuta dello SdI.",
    "encoding": "La ricevuta non è in UTF-8: lo SdI le scrive in UTF-8.",
}


def tree(data):
    """The root ``Element`` of the XML ``data`` (services.einvoicing.xmlsafe), or 400
    ``receipt_invalid {reason}`` (``doctype``, ``encoding``, ``syntax``)."""
    try:
        return xmlsafe.parse(data)
    except xmlsafe.XmlRefused as exc:
        error = _invalid(REFUSED.get(exc.reason, "Il file non è una ricevuta dello SdI leggibile."))
        error.extra["reason"] = exc.reason
        raise error from None


# --- a receipt in a signed envelope (.p7m) ---------------------------------------------------------


def _element(data, pos, depth):
    """``(tag, value, end)`` of the BER element at ``pos``: ``value`` the bytes of a primitive one,
    the ``[(tag, value)]`` of the children of a constructed one (definite or indefinite length)."""
    if depth > MAX_DEPTH or pos + 2 > len(data):
        raise ValueError("BER")
    tag = data[pos]
    pos += 1
    if tag & 0x1F == 0x1F:  # a tag number above 30: its octets, then the length
        while pos < len(data) and data[pos] & 0x80:
            pos += 1
        pos += 1
    if pos >= len(data):
        raise ValueError("BER")
    length = data[pos]
    pos += 1
    constructed = bool(tag & 0x20)
    if length == 0x80:  # indefinite: constructed, up to the end-of-contents octets
        if not constructed:
            raise ValueError("BER")
        children = []
        while data[pos:pos + 2] != b"\x00\x00":
            child_tag, child_value, pos = _element(data, pos, depth + 1)
            children.append((child_tag, child_value))
        return tag, children, pos + 2
    if length & 0x80:
        size = length & 0x7F
        if size == 0 or size > 4 or pos + size > len(data):
            raise ValueError("BER")
        length = int.from_bytes(data[pos:pos + size], "big")
        pos += size
    end = pos + length
    if end > len(data):
        raise ValueError("BER")
    if not constructed:
        return tag, data[pos:end], end
    children = []
    while pos < end:
        child_tag, child_value, pos = _element(data, pos, depth + 1)
        children.append((child_tag, child_value))
    if pos != end:
        raise ValueError("BER")
    return tag, children, end


def _octets(node):
    """The content of an OCTET STRING: primitive (0x04), or constructed of chunks (0x24, BER)."""
    tag, value = node
    if tag == 0x04:
        return value
    if tag == 0x24:
        return b"".join(_octets(child) for child in value)
    raise ValueError("BER")


def unwrap_signed(data):
    """The content of a CMS SignedData (a ``.p7m``, DER/BER or base64), or None when ``data`` is
    not one (an XML file); 400 ``receipt_invalid`` for an envelope that cannot be read."""
    data = bytes(data)
    head = data.lstrip()[:1]
    if head != b"\x30":
        if not head or head == b"<" or not BASE64_RE.fullmatch(data):
            return None  # XML (xmlsafe refuses it unless UTF-8), or nothing to unwrap
        try:
            data = base64.b64decode(b"".join(data.split()), validate=True)
        except (binascii.Error, ValueError):
            return None
        if data[:1] != b"\x30":
            return None
    try:
        tag, children, _end = _element(data, 0, 0)
        if tag != 0x30 or len(children) < 2 or children[0] != (0x06, SIGNED_DATA_OID) or children[1][0] != 0xA0:
            raise ValueError("CMS")
        signed_data = children[1][1][0]
        if signed_data[0] != 0x30 or len(signed_data[1]) < 3:
            raise ValueError("CMS")
        encapsulated = signed_data[1][2]  # version, digestAlgorithms, encapContentInfo
        if encapsulated[0] != 0x30 or len(encapsulated[1]) < 2 or encapsulated[1][1][0] != 0xA0:
            raise ValueError("CMS")
        return _octets(encapsulated[1][1][1][0])
    except (ValueError, IndexError, TypeError):
        raise _invalid("La busta firmata (.p7m) della ricevuta non è leggibile.") from None


def parse(data) -> dict:
    if not data:
        raise _invalid()
    inner = unwrap_signed(data)
    root = tree(inner if inner is not None else data)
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
        "signed_envelope": inner is not None,
    }
