"""The parties of a FatturaPA (WG-F, docs/specs/parere-ondata-g.md §3.3): the mill
(``AppConfiguration``) and the customer, as the file names them, with what is missing.

- ``mill_party(config) -> (party, missing)``: CedentePrestatore of an invoice, or
  CessionarioCommittente of a self-invoice. Required: the legal name, the VAT number, the fiscal
  regime, the seat (street, CAP, comune, province); the REA block only when its office and number
  are set (then the liquidation status too). ``missing``: the AppConfiguration fields
  (``mill_fiscal_data_missing``).
- ``customer_party(customer, *, seller=False) -> (party, missing, warnings)``: the customer as
  CessionarioCommittente, or as CedentePrestatore of a self-invoice (``seller``: its VAT number
  and its fiscal regime are required). Required: the name (Denominazione, or Nome and Cognome),
  a tax code or a VAT number, the address, the CAP (5 digits), the comune and the province (2
  letters). ``missing``: the Customer fields (``customer_data_incomplete``). ``warnings``:
  ``vat_number_checksum``, ``tax_code_checksum`` (a check digit that does not add up: a warning,
  never a block).
- ``channel(code, pec) -> {"recipient_code", "pec", "courtesy_copy"}``: the recipient code of 7
  characters, else ``0000000`` with the PEC, else ``0000000`` alone (the copy to hand over:
  ``courtesy_copy_required``).

The party dicts hold personal data: they go only into the file and into
``EInvoice.recipient_snapshot``, never into the audit, the events or an error's extra.
"""

import re
import unicodedata

NO_CODE = "0000000"
SDI_CODE_RE = re.compile(r"^[A-Z0-9]{7}$")
VAT_RE = re.compile(r"^[0-9]{11}$")
TAX_CODE_RE = re.compile(r"^[A-Z0-9]{16}$")
NUMERIC_TAX_CODE_RE = re.compile(r"^[0-9]{11}$")
CAP_RE = re.compile(r"^[0-9]{5}$")
PROVINCE_RE = re.compile(r"^[A-Z]{2}$")
CUSTOMER_TYPE_COMPANY = 2
_PUNCTUATION = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-",
                              "…": "...", " ": " "})


# the control characters (C0, DEL, C1: review #10 and the security review) become a space: an XML
# file cannot hold most of them ("XML non leggibile", without a field), the schema's Latin types none
_CONTROLS = str.maketrans({code: " " for code in (*range(0x00, 0x20), *range(0x7F, 0xA0))})


def latin(value, maximum) -> str:
    """``value`` within the FatturaPA's Latin types (Basic Latin and Latin-1 Supplement), the
    control characters as spaces, the whitespace collapsed, at most ``maximum`` characters:
    typographic quotes become plain ones, other letters lose their accents, what is left outside
    becomes ``?``."""
    text = " ".join(str(value or "").translate(_CONTROLS).translate(_PUNCTUATION).split())
    out = []
    for char in text:
        if ord(char) <= 0xFF:
            out.append(char)
            continue
        base = "".join(c for c in unicodedata.normalize("NFKD", char) if not unicodedata.combining(c))
        out.append(base if base and all(ord(c) <= 0xFF for c in base) else "?")
    return "".join(out)[:maximum].strip()


def basic_latin(value, maximum) -> str:
    """``value`` within Basic Latin (ASCII), as ``latin``."""
    text = latin(value, maximum * 2)
    text = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))
    return "".join(c if 32 <= ord(c) < 127 else "?" for c in text)[:maximum].strip()


# --- check digits (warnings only) ----------------------------------------------------------------


def vat_number_ok(value) -> bool:
    """The check digit of an Italian VAT number (11 digits)."""
    if not VAT_RE.fullmatch(value or ""):
        return False
    digits = [int(c) for c in value]
    total = 0
    for index, digit in enumerate(digits[:10]):
        if index % 2 == 0:
            total += digit
        else:
            doubled = digit * 2
            total += doubled - 9 if doubled > 9 else doubled
    return (10 - total % 10) % 10 == digits[10]


_ODD = {**dict(zip("0123456789", (1, 0, 5, 7, 9, 13, 15, 17, 19, 21), strict=True)),
        **dict(zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ",
                   (1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23),
                   strict=True))}
_EVEN = {**{c: int(c) for c in "0123456789"}, **{c: i for i, c in enumerate("ABCDEFGHIJKLMNOPQRSTUVWXYZ")}}


def tax_code_ok(value) -> bool:
    """The check character of a person's tax code (16 characters), or the check digit of a
    numeric one (11 digits, as a VAT number)."""
    value = value or ""
    if NUMERIC_TAX_CODE_RE.fullmatch(value):
        return vat_number_ok(value)
    if not TAX_CODE_RE.fullmatch(value):
        return False
    total = sum(_ODD[c] if index % 2 == 0 else _EVEN[c] for index, c in enumerate(value[:15]))
    return chr(ord("A") + total % 26) == value[15]


# --- the parties ---------------------------------------------------------------------------------


def channel(code, pec) -> dict:
    code = (code or "").strip().upper()
    pec = (pec or "").strip()
    if code and code != NO_CODE:
        return {"recipient_code": code, "pec": "", "courtesy_copy": False}
    if pec:
        return {"recipient_code": NO_CODE, "pec": pec, "courtesy_copy": False}
    return {"recipient_code": NO_CODE, "pec": "", "courtesy_copy": True}


def _seat(address, number, postal_code, city, province, country):
    seat = {"address": latin(address, 60), "street_number": basic_latin(number, 8), "postal_code": postal_code or "",
            "city": latin(city, 60), "province": (province or "").upper(), "country": (country or "IT").upper()}
    if not seat["street_number"]:
        seat.pop("street_number")
    if not seat["province"]:
        seat.pop("province")
    return seat


def mill_party(config):
    missing = []
    legal_name = latin(config.legal_name, 80)
    vat = (config.vat_number or "").replace(" ", "")
    tax_code = (config.tax_code or "").strip().upper()
    if not legal_name:
        missing.append("legal_name")
    if not VAT_RE.fullmatch(vat):
        missing.append("vat_number")
    if not config.fiscal_regime_code:
        missing.append("fiscal_regime_code")
    seat = _seat(config.seat_address, config.seat_street_number, config.seat_postal_code, config.seat_city,
                 config.seat_province, config.seat_country_code)
    if not seat["address"]:
        missing.append("seat_address")
    if not CAP_RE.fullmatch(seat["postal_code"]):
        missing.append("seat_postal_code")
    if not seat["city"]:
        missing.append("seat_city")
    if seat["country"] == "IT" and not PROVINCE_RE.fullmatch(seat.get("province", "")):
        missing.append("seat_province")
    party = {"vat_country": "IT", "vat_number": vat, "name": {"denomination": legal_name}, "seat": seat,
             "fiscal_regime": config.fiscal_regime_code}
    if tax_code and tax_code != vat:
        party["tax_code"] = tax_code
    if config.rea_office and config.rea_number:
        if not config.liquidation_status:
            missing.append("liquidation_status")
        rea = {"office": config.rea_office, "number": basic_latin(config.rea_number, 20),
               "liquidation": config.liquidation_status}
        if config.share_capital is not None:
            rea["share_capital"] = str(config.share_capital)
        if config.sole_shareholder:
            rea["sole_shareholder"] = config.sole_shareholder
        party["rea"] = rea
    return party, missing


def is_company(customer) -> bool:
    return customer.customer_type == CUSTOMER_TYPE_COMPANY or (
        bool((customer.vat_number or "").strip()) and not (customer.first_name.strip() and customer.last_name.strip()))


def customer_party(customer, *, seller=False):
    missing, warnings = [], []
    vat = (customer.vat_number or "").replace(" ", "")
    tax_code = (customer.tax_code or "").strip().upper()
    if is_company(customer) or not (customer.first_name.strip() and customer.last_name.strip()):
        name = {"denomination": latin(customer.full_name, 80)}
        if not name["denomination"]:
            missing.append("full_name")
    else:
        name = {"first_name": latin(customer.first_name, 60), "last_name": latin(customer.last_name, 60)}
    if vat and not VAT_RE.fullmatch(vat):
        missing.append("vat_number")
        vat = ""
    if tax_code and not (TAX_CODE_RE.fullmatch(tax_code) or NUMERIC_TAX_CODE_RE.fullmatch(tax_code)):
        missing.append("tax_code")
        tax_code = ""
    if seller and not vat:
        missing.append("vat_number")  # CedentePrestatore: IdFiscaleIVA is required
    elif not vat and not tax_code and "tax_code" not in missing and "vat_number" not in missing:
        missing.append("vat_number" if is_company(customer) else "tax_code")
    if vat and not vat_number_ok(vat):
        warnings.append({"code": "vat_number_checksum", "severity": "warning", "field": "vat_number"})
    if tax_code and not tax_code_ok(tax_code):
        warnings.append({"code": "tax_code_checksum", "severity": "warning", "field": "tax_code"})
    street = customer.address or " ".join(part for part in (customer.street_type, customer.street_name) if part)
    number = "" if customer.address else (customer.street_number or ("snc" if customer.street_snc else ""))
    seat = _seat(street, number, (customer.postal_code or "").strip(), customer.city, customer.province,
                 customer.country_code)
    if not seat["address"]:
        missing.append("address")
    if not CAP_RE.fullmatch(seat["postal_code"]):
        missing.append("postal_code")
    if not seat["city"]:
        missing.append("city")
    if not PROVINCE_RE.fullmatch(seat.get("province", "")):
        missing.append("province")
    party = {"customer_number": customer.customer_number, "name": name, "seat": seat}
    if vat:
        party.update({"vat_country": "IT", "vat_number": vat})
    if tax_code:
        party["tax_code"] = tax_code
    if seller:
        if not customer.fiscal_regime_code:
            missing.append("fiscal_regime_code")
        party["fiscal_regime"] = customer.fiscal_regime_code
    return party, sorted(set(missing), key=missing.index), warnings


def is_foreign(customer) -> bool:
    return (customer.country_code or "IT").upper() != "IT"


def is_public_administration(customer) -> bool:
    """A public administration (FPA12, out of scope: ``pa_not_supported``): a 6-character office
    code, or the flag ``extra["public_administration"]`` of the import."""
    code = (customer.sdi_recipient_code or "").strip()
    extra = customer.extra if isinstance(customer.extra, dict) else {}
    return len(code) == 6 or bool(extra.get("public_administration"))


def transmitter(config):
    """The transmitter of the files (IdTrasmittente): the mill's tax code, else its VAT number."""
    code = (config.tax_code or "").strip().upper() or (config.vat_number or "").replace(" ", "")
    return {"country": "IT", "code": code}
