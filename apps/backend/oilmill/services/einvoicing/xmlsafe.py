"""The XML the e-invoicing reads (WG-F fix round, security review): the SdI receipts
(services.einvoicing.receipts) and the FatturaPA files checked before they are stored
(services.einvoicing.schema).

``parse(data) -> Element``: the root ``ElementTree.Element`` of ``data`` (bytes), or
``XmlRefused(reason)``:

- ``encoding``: the file is not UTF-8 (a UTF-16 or UTF-32 byte order mark, NUL bytes at the start,
  or an XML declaration naming another encoding): the SdI files are UTF-8, and refusing the others
  leaves nothing to guess from the bytes;
- ``doctype``: a DOCTYPE, an entity or notation declaration, an external entity, wherever it
  stands (after a comment of any length too): the expat parser's handlers raise as soon as they
  meet one, as defusedxml does, so no entity is ever declared nor expanded (without a DTD only the
  five predefined entities and the character references exist);
- ``syntax``: not well-formed XML.

Only the standard library (``xml.parsers.expat``): no dependency added.
"""

import xml.etree.ElementTree as ET
from xml.parsers import expat

UTF8_BOM = b"\xef\xbb\xbf"
OTHER_BOMS = (b"\x00\x00\xfe\xff", b"\xff\xfe\x00\x00", b"\xfe\xff", b"\xff\xfe")
UTF8_NAMES = {"UTF-8", "UTF8"}


class XmlRefused(ValueError):
    """An XML the e-invoicing does not read: ``reason`` ``encoding``, ``doctype`` or ``syntax``."""

    def __init__(self, reason):
        super().__init__(reason)
        self.reason = reason


def _doctype(*_args):
    raise XmlRefused("doctype")


def _declaration(_version, encoding, _standalone):
    if encoding is not None and encoding.strip().upper() not in UTF8_NAMES:
        raise XmlRefused("encoding")


def _qualified(name):
    # expat with ``namespace_separator="}"`` names ``uri}local``: ElementTree's ``{uri}local``
    return "{" + name if "}" in name else name


def parse(data):
    data = bytes(data)
    if data.startswith(OTHER_BOMS) or (not data.startswith(UTF8_BOM) and b"\x00" in data[:4]):
        raise XmlRefused("encoding")
    builder = ET.TreeBuilder()
    parser = expat.ParserCreate("UTF-8", namespace_separator="}")
    parser.XmlDeclHandler = _declaration
    parser.StartDoctypeDeclHandler = _doctype
    parser.EntityDeclHandler = _doctype
    parser.UnparsedEntityDeclHandler = _doctype
    parser.NotationDeclHandler = _doctype
    parser.ExternalEntityRefHandler = _doctype
    parser.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
    parser.buffer_text = True
    parser.StartElementHandler = lambda name, attributes: builder.start(
        _qualified(name), {_qualified(key): value for key, value in attributes.items()})
    parser.EndElementHandler = lambda name: builder.end(_qualified(name))
    parser.CharacterDataHandler = builder.data
    try:
        parser.Parse(data, True)
        return builder.close()
    except (expat.ExpatError, AssertionError, IndexError, UnicodeError):
        raise XmlRefused("syntax") from None
