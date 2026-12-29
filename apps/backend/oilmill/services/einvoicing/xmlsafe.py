"""The XML the e-invoicing reads, parsed with expat refusing any DOCTYPE, entity or encoding but UTF-8
(as defusedxml does), with the standard library only.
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
