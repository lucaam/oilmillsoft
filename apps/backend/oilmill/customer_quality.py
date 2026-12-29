import re
from datetime import date

_CF_ODD_VALUES = {
    **dict(zip("0123456789", [1, 0, 5, 7, 9, 13, 15, 17, 19, 21], strict=True)),
    **dict(zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ", [1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23], strict=True)),
}
_CF_EVEN_VALUES = {str(index): index for index in range(10)}
_CF_EVEN_VALUES.update({letter: index for index, letter in enumerate("ABCDEFGHIJKLMNOPQRSTUVWXYZ")})
_CF_MONTHS = dict(zip("ABCDEHLMPRST", range(1, 13), strict=True))


def normalize_tax_code(value):
    return re.sub(r"[^A-Z0-9]", "", str(value or "").upper())


def normalize_vat(value):
    return re.sub(r"\D", "", str(value or ""))


# Omocodia: when two people share a code, digits at these positions become letters.
_OMOCODE_POSITIONS = (6, 7, 9, 10, 12, 13, 14)
_OMOCODE_LETTERS = {letter: str(digit) for digit, letter in enumerate("LMNPQRSTUV")}


def _decode_omocode(code):
    chars = list(code)
    for position in _OMOCODE_POSITIONS:
        chars[position] = _OMOCODE_LETTERS.get(chars[position], chars[position])
    return "".join(chars)


def is_valid_company_tax_code(value):
    """Numeric codice fiscale of companies/organisations: 11 digits, same check digit as the P.IVA."""
    code = normalize_vat(value)
    return len(code) == 11 and str(value or "").strip().isdigit() and is_valid_vat_number(code)


# a person's code: surname and name, year, month letter, day, place, with omocodia on the digits (DM 23/12/1976);
# the same rule as services/ingestion (legacy_customers.PERSON_CODE_PATTERN)
_PERSON_CODE = re.compile(r"[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]")


def is_valid_tax_code(value):
    code = normalize_tax_code(value)
    if len(code) == 11 and code.isdigit():
        return is_valid_company_tax_code(code)
    if not _PERSON_CODE.fullmatch(code):
        return False
    checksum = sum(
        (_CF_ODD_VALUES if index % 2 == 0 else _CF_EVEN_VALUES)[character]
        for index, character in enumerate(code[:15])
    )
    return chr((checksum % 26) + ord("A")) == code[-1]


def is_valid_vat_number(value):
    vat = normalize_vat(value)
    if len(vat) != 11:
        return False
    checksum = 0
    for index, character in enumerate(vat[:10]):
        digit = int(character)
        if index % 2 == 1:  # 2nd, 4th, ... digit (0-based odd index) is doubled
            doubled = digit * 2
            checksum += doubled - 9 if doubled > 9 else doubled
        else:
            checksum += digit
    return (10 - (checksum % 10)) % 10 == int(vat[-1])


def is_valid_phone(value):
    digits = re.sub(r"\D", "", str(value or ""))
    return 8 <= len(digits) <= 15


def is_valid_email(value):
    return bool(re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", str(value or "").strip()))


def _name_code(value, is_name=False):
    letters = re.sub(r"[^A-Z]", "", str(value or "").upper())
    consonants = "".join(character for character in letters if character not in "AEIOU")
    vowels = "".join(character for character in letters if character in "AEIOU")
    if is_name and len(consonants) > 3:
        consonants = consonants[0] + consonants[2:]
    return (consonants + vowels + "XXX")[:3]


def tax_code_matches_person(value, first_name, last_name, birth_date=None):
    code = normalize_tax_code(value)
    if len(code) != 16 or not is_valid_tax_code(code):
        return False
    code = _decode_omocode(code)
    if _name_code(last_name) != code[:3] or _name_code(first_name, is_name=True) != code[3:6]:
        return False
    if birth_date is None:
        return True
    if isinstance(birth_date, str):
        try:
            birth_date = date.fromisoformat(birth_date)
        except ValueError:
            return False
    if not isinstance(birth_date, date):
        return False
    if code[6:8] != f"{birth_date.year % 100:02d}":
        return False
    if _CF_MONTHS.get(code[8]) != birth_date.month:
        return False
    expected_day = birth_date.day
    try:
        encoded_day = int(code[9:11])
    except ValueError:
        return False
    return encoded_day in {expected_day, expected_day + 40}


# Contacts that are simply missing make a record incomplete, not wrong: a warning. Every other issue
# (fiscal ids, names, address, malformed contacts) is to be corrected.
WARNINGS = frozenset({"missing_email", "missing_mobile"})


def data_quality(customer) -> dict:
    """``{needs_correction, issues: [{code, severity}]}``, ``severity`` ``correction`` or ``warning``."""
    issues = customer_quality_issues(customer)
    return {
        "needs_correction": any(code not in WARNINGS for code in issues),
        "issues": [{"code": code, "severity": "warning" if code in WARNINGS else "correction"} for code in issues],
    }


# the fields customer_quality_issues reads: a queryset of the checks loads these only
FIELDS = (
    "country_code", "tax_code", "vat_number", "mobile", "phone", "email", "first_name", "last_name", "full_name",
    "street_name", "address", "birth_date",
)


def customer_quality_issues(customer):
    issues = []
    is_italian = str(getattr(customer, "country_code", "IT") or "IT").upper() == "IT"
    if is_italian:
        tax_code = normalize_tax_code(getattr(customer, "tax_code", ""))
        vat_number = normalize_vat(getattr(customer, "vat_number", ""))
    else:
        tax_code = str(getattr(customer, "tax_code", "") or "").strip()
        vat_number = str(getattr(customer, "vat_number", "") or "").strip()
    mobile = str(getattr(customer, "mobile", "") or "").strip()
    phone = str(getattr(customer, "phone", "") or "").strip()
    email = str(getattr(customer, "email", "") or "").strip()
    first_name = str(getattr(customer, "first_name", "") or "").strip()
    last_name = str(getattr(customer, "last_name", "") or "").strip()
    full_name = str(getattr(customer, "full_name", "") or "").strip()

    if not tax_code and not vat_number:
        issues.append("missing_fiscal")
    has_address = bool(str(getattr(customer, "street_name", "") or "").strip() or str(getattr(customer, "address", "") or "").strip())
    if not has_address:
        issues.append("missing_address")
    if tax_code and is_italian and not is_valid_tax_code(tax_code):
        issues.append("invalid_tax_code")
    if vat_number and is_italian and not is_valid_vat_number(vat_number):
        issues.append("invalid_vat_number")

    if not mobile:
        issues.append("missing_mobile")
    elif not is_valid_phone(mobile):
        issues.append("invalid_mobile")
    if not email:
        issues.append("missing_email")
    elif not is_valid_email(email):
        issues.append("invalid_email")

    is_company = bool(vat_number) or (is_italian and len(tax_code) == 11 and tax_code.isdigit())
    if is_company:
        if not full_name:
            issues.append("missing_company_name")
    else:
        if not first_name:
            issues.append("missing_first_name")
        if not last_name:
            issues.append("missing_last_name")
        if is_italian and tax_code and first_name and last_name and not tax_code_matches_person(
            tax_code, first_name, last_name, getattr(customer, "birth_date", None)
        ):
            issues.append("name_surname_mismatch")

    if phone and not is_valid_phone(phone):
        issues.append("invalid_phone")
    return sorted(set(issues))
