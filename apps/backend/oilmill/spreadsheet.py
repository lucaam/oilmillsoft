"""The cells of the CSV exports for Italian spreadsheets (";" separator, decimal comma, UTF-8 BOM):
one rule for every export of the backend (credits, self-use, reconciliation), the same as the web
UI's ``csvSafeText``/``toCsv`` (apps/web-ui/src/lib/format.js).

CSV formula injection (OWASP "CSV Injection"): a text cell starting with ``=``, ``+``, ``-``,
``@``, a tab or a carriage return is run as a formula by Excel and LibreOffice ("=HYPERLINK(...)"
in a customer's name). Such a cell gets a leading apostrophe, which the spreadsheet reads as
"text". A text that is only a plain number with its sign ("-12,5", "-3", "+4.50") is no formula:
it stays as it is, and the spreadsheet still reads a number.
"""

import re

FORMULA_START = ("=", "+", "-", "@", "\t", "\r")
PLAIN_NUMBER = re.compile(r"[-+]?\d+(?:[.,]\d+)?")


def text_cell(value) -> str:
    """A text cell: ``""`` for None, the apostrophe before what a spreadsheet would run."""
    text = "" if value is None else str(value)
    if text.startswith(FORMULA_START) and not PLAIN_NUMBER.fullmatch(text):
        return f"'{text}"
    return text


def number_cell(value) -> str:
    """A decimal (a Decimal or its string) with the decimal comma; ``""`` for None."""
    return "" if value is None else str(value).replace(".", ",")
