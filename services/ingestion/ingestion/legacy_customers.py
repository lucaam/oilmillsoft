#!/usr/bin/env python3
"""
Go-live tool: import the legacy customer registry into OilMill through the API.

Second step of the legacy import (docs/go-live.md, "Clienti dal gestionale precedente"):
``services/ingestion`` (``python -m ingestion.main once --accdb ...``) exports the Access
table to ``customers.jsonl``; this script reads it and creates the customers with
``POST /api/v1/customers/``, logged in as a staff account (office, admin or superuser).

- Splits the legacy name ("Cognome Nome") into first_name, middle_name, last_name
- Parses address into street_type, street_name, street_number
- Validates fiscal code, VAT, phone/mobile and e-mail
- Duplicate detection by name (the fiscal data tell two namesakes apart)
- Generates data/ingestion/errors.json and warnings.json (git ignores data/): only the customer code and
  the name in clear, every other value of the payload masked, never the legacy row; delete them after use
- Supports --force-invalid-phone and --force-invalid-fiscal
- Retry from errors.json

Usage (the password is asked for at the prompt; OILMILL_MIGRATE_PASSWORD is for unattended
runs only, never typed inline on the command line: it would stay in the shell history):
  python migrate_customers.py customers.jsonl --dry-run
  python migrate_customers.py customers.jsonl --backend-url http://localhost:8010/api/v1 --username ufficio
  python migrate_customers.py customers.jsonl --username ufficio --retry-errors data/ingestion/errors.json
  python migrate_customers.py customers.jsonl --username ufficio --force-invalid-phone --force-invalid-fiscal
"""

import argparse
import getpass
import json
import logging
import os
import re
import sys
import unicodedata
from datetime import date, datetime

try:
    import requests
except ImportError:
    sys.exit("Il pacchetto 'requests' è richiesto. Installa con 'pip install requests'.")

# ----------------------------------------------------------------------
# Constants from Customer model (updated)
# ----------------------------------------------------------------------
PROVINCE_REGEX = re.compile(r"^[A-Z]{2,3}$")
COUNTRY_REGEX = re.compile(r"^[A-Z]{2}$")

MAX_LENGTHS = {
    "customer_number": 32,
    "full_name": 200,
    "first_name": 100,
    "middle_name": 100,
    "last_name": 100,
    "phone": 30,
    "mobile": 30,
    "residence": 50,
    "city": 50,
    "province": 3,
    "comune_code": 3,
    "country_code": 2,
    "conferitore": 1,
    "badge": 255,
    "address": 255,
    "street_type": 50,
    "street_name": 100,
    "street_number": 10,
    "tax_code": 16,
    "vat_number": 11,
    "email": 254,
}

PREFIXES = {
    "DE", "DI", "DAL", "DEL", "DELLA", "DEGLI", "DEI", "DA", "DALLA", "DALLE",
    "LA", "LO", "LI", "LE", "L", "D", "SAN", "SANT", "SANTA", "SANTO",
    "DON", "DONNA", "MAC", "MC", "VAN", "VON", "EL", "AL",
}

# ----------------------------------------------------------------------
# Static validation helpers
# ----------------------------------------------------------------------
EVEN_MAP = {str(i): i for i in range(10)}
EVEN_MAP.update({c: ord(c)-65 for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'})
ODD_MAP = {str(i): [1,0,5,7,9,13,15,17,19,21][i] for i in range(10)}
ODD_MAP.update({'A':1,'B':0,'C':5,'D':7,'E':9,'F':13,'G':15,'H':17,'I':19,'J':21,'K':2,'L':4,'M':18,'N':20,'O':11,'P':3,'Q':6,'R':8,'S':12,'T':14,'U':16,'V':10,'W':22,'X':25,'Y':24,'Z':23})
CHECK_CHAR = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

# omocodia: the digits of a fiscal code may be replaced by L M N P Q R S T U V (0-9); the month is a letter of
# ABCDEHLMPRST. The same rule as the backend (apps/backend/oilmill/customer_quality.py)
OMOCODE_DIGIT = "[0-9LMNPQRSTUV]"
PERSON_CODE_PATTERN = re.compile(rf"[A-Z]{{6}}{OMOCODE_DIGIT}{{2}}[ABCDEHLMPRST]{OMOCODE_DIGIT}{{2}}[A-Z]{OMOCODE_DIGIT}{{3}}[A-Z]")


def is_valid_codice_fiscale(cf):
    """A person's code (omocodia included) or a company's 11 digits, with its check character."""
    cf = cf.strip().upper()
    if len(cf) == 11 and cf.isdigit():
        return is_valid_partita_iva(cf)
    if not PERSON_CODE_PATTERN.fullmatch(cf):
        return False
    total = 0
    for i, ch in enumerate(cf[:15]):
        if (i+1) % 2 == 0:
            total += EVEN_MAP.get(ch, 0)
        else:
            total += ODD_MAP.get(ch, 0)
    check = CHECK_CHAR[total % 26]
    return cf[15] == check

def is_valid_partita_iva(piva):
    piva = piva.strip()
    if len(piva) != 11 or not piva.isdigit():
        return False
    total = 0
    for i in range(10):
        digit = int(piva[i])
        if (i+1) % 2 == 0:
            doubled = digit * 2
            total += doubled if doubled < 10 else doubled - 9
        else:
            total += digit
    check = (10 - (total % 10)) % 10
    return check == int(piva[10])

EMAIL_PATTERN = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')
# the column of the e-mail, whatever the legacy archive calls it
EMAIL_COLUMNS = ("EMAIL", "E_MAIL", "E-MAIL", "MAIL")
PHONE_PATTERN = re.compile(r'^0\d{8,10}$')
MOBILE_PATTERN = re.compile(r'^3\d{9}$')

def is_valid_phone(num):
    if not num:
        return True
    return bool(PHONE_PATTERN.match(num))

def is_valid_mobile(num):
    if not num:
        return True
    return bool(MOBILE_PATTERN.match(num))

# ----------------------------------------------------------------------
# Text cleaning helpers
# ----------------------------------------------------------------------
def normalize_apostrophes(text):
    if not isinstance(text, str):
        return text
    return re.sub(r"''+", "'", text).strip()

def norm_text(s):
    if not s or not isinstance(s, str):
        return s
    s = normalize_apostrophes(s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s

# A company: a legal form among the words of its name, a P.IVA or a numeric fiscal code (as the backend)
LEGAL_FORMS = {"SRL", "SRLS", "SNC", "SAS", "SPA", "SAPA", "SS", "SCARL", "SCRL", "SCA", "COOP", "SOC"}
VOWELS = "AEIOU"


def _letters(words):
    text = unicodedata.normalize("NFKD", "".join(words).upper())
    return [char for char in text if "A" <= char <= "Z"]


def _surname_code(words):
    """The three letters of a surname in the fiscal code (DM 23/12/1976)."""
    letters = _letters(words)
    return ("".join([c for c in letters if c not in VOWELS] + [c for c in letters if c in VOWELS]) + "XXX")[:3]


def _name_code(words):
    """The three letters of the names: with four consonants or more, the 1st, 3rd and 4th."""
    letters = _letters(words)
    consonants = [c for c in letters if c not in VOWELS]
    if len(consonants) >= 4:
        consonants = [consonants[0], consonants[2], consonants[3]]
    return ("".join(consonants + [c for c in letters if c in VOWELS]) + "XXX")[:3]


def _is_particle(word):
    return word.upper().rstrip("'") in PREFIXES


def _join(words):
    """Words of a surname: a particle ending in an apostrophe sticks to the next one ("D'" "Angelo")."""
    text = ""
    for word in words:
        text += word if not text or text.endswith("'") else " " + word
    return text


def split_person_name(words, tax_code=""):
    """(first, middle, last, ambiguous) of a name written "Cognome Nome": the surname is the first word
    with the particles before it ("De Luca", "Lo Russo"); when a second surname and a second name are
    both possible, the fiscal code chooses, else the split is ambiguous."""
    if len(words) == 1:
        return "", "", words[0], False
    shortest = 1
    while shortest < len(words) - 1 and _is_particle(words[shortest - 1]):
        shortest += 1
    sizes = range(shortest, len(words))  # the surname is words[:size]
    code = (tax_code or "").strip().upper()
    confirmed = [size for size in sizes if PERSON_CODE_PATTERN.fullmatch(code)
                 and (_surname_code(words[:size]), _name_code(words[size:])) == (code[:3], code[3:6])]
    size = confirmed[0] if confirmed else shortest
    names = words[size:]
    return names[0], " ".join(names[1:]), _join(words[:size]), len(sizes) > 1 and not confirmed


def split_legacy_name(raw_name, tax_code="", vat_number=""):
    """(full_name, first, middle, last, ambiguous) of the legacy name; None when it is empty or only digits.
    A company keeps its name as written (a sole trader also gets the split names of the person)."""
    if not raw_name or not isinstance(raw_name, str):
        return None
    name = re.sub(r"\s+", " ", normalize_apostrophes(raw_name)).strip()
    if not name or re.fullmatch(r"[-\d\s]+", name):
        return None
    words = name.split()
    tax_code = (tax_code or "").strip().upper()
    vat_number = (vat_number or "").strip()
    legal_form = any(re.sub(r"[^A-Z]", "", word.upper()) in LEGAL_FORMS for word in words)
    if legal_form or re.fullmatch(r"\d{11}", tax_code) or (vat_number and not PERSON_CODE_PATTERN.fullmatch(tax_code)):
        return name, "", "", name, False
    first, middle, last, ambiguous = split_person_name(words, tax_code)
    full_name = name if vat_number else " ".join(part for part in (first, middle, last) if part)
    return full_name, first, middle, last, ambiguous


def clean_address(raw_residenza):
    """Pulisce indirizzo: C/DA → Contrada, estrae civico, SNC se manca."""
    if not raw_residenza or not isinstance(raw_residenza, str):
        return None
    addr = norm_text(raw_residenza)
    addr = re.sub(r'\bC/DA\b', 'Contrada', addr, flags=re.IGNORECASE)
    return addr

def parse_address(addr_str):
    """
    Da una stringa indirizzo (es. "123 Via Roma", "SNC Contrada Maiorana")
    restituisce (street_type, street_name, street_number).
    """
    if not addr_str:
        return "", "", ""
    # Rimuovi virgole e spazi extra
    s = re.sub(r'\s+', ' ', addr_str.strip())
    # Tipi di strada più comuni
    street_types = {
        "VIA", "VIALE", "CORSO", "PIAZZA", "LARGO", "PIAZZALE", "VICOLO",
        "CONTRADA", "STRADA", "ROTONDA", "TRAVERSA", "BORGATA", "LOCALITÀ",
        "SALITA", "DISCESA", "PODERE", "FRAZIONE",
    }
    # Cerca un numero civico (sequenza di cifre, eventualmente con lettera)
    num_match = re.search(r'\b(\d+[A-Z]?)\b', s)
    street_number = num_match.group(1) if num_match else "SNC"
    # Rimuovi il numero per analizzare la via
    if num_match:
        s = s[:num_match.start()] + s[num_match.end():]
        s = re.sub(r'\s+', ' ', s).strip()
    # Ora cerca un tipo di via (parola chiave)
    words = s.split()
    street_type = ""
    street_name = s
    for i, w in enumerate(words):
        if w.upper() in street_types:
            street_type = w.upper()
            street_name = " ".join(words[i+1:]) if i+1 < len(words) else ""
            if i > 0:
                # Se il tipo di via non è il primo token, ciò che precede fa parte del nome
                street_name = " ".join(words[:i]) + " " + street_name
            street_name = street_name.strip()
            break
    # Se non trovato, lascia street_type vuoto e usa l'intera stringa come street_name
    return street_type, street_name, street_number

def parse_city(raw_citta, raw_sigla):
    city, cap, province = "", "", ""
    if not raw_citta:
        province = raw_sigla.strip().upper() if raw_sigla else ""
        return city, cap, province
    s = norm_text(raw_citta)
    m = re.match(r'^(\d{5})?\s*([^\(]+?)\s*(\(([A-Z]{2})\))?$', s, re.IGNORECASE)
    if m:
        cap = m.group(1) or ""
        city = m.group(2).strip()
        province = m.group(4) or ""
    else:
        city = s
    if not province and raw_sigla:
        province = raw_sigla.strip().upper()
    return city, cap, province

def normalize_phone_mobile(raw_telefono, raw_cellulare):
    def digits(s):
        return re.sub(r'[^\d]', '', s.replace('_', '')) if s else ""
    tel = digits(raw_telefono)
    cel = digits(raw_cellulare)
    phone, mobile = None, None
    for num in (tel, cel):
        if not num:
            continue
        if num.startswith('3'):
            mobile = num if mobile is None else mobile
        elif num.startswith('0'):
            phone = num if phone is None else phone
    if phone is None and mobile is None:
        if tel and tel.startswith('0'):
            phone = tel
        elif cel and cel.startswith('3'):
            mobile = cel
        elif tel:
            phone = tel
    return phone, mobile

def parse_birth_date(raw_data):
    if not raw_data or not isinstance(raw_data, str):
        return None
    date_str = raw_data.strip().split()[0]
    m = re.match(r'(\d{1,2})/(\d{1,2})/(\d{2,4})$', date_str)
    if not m:
        return None
    day, month, year = m.groups()
    day, month, year = int(day), int(month), int(year)
    if year < 100:
        year = 1900 if year == 0 else year + 1900
    day = day if day != 0 else 1
    month = month if month != 0 else 1
    try:
        d = date(year, month, day)
        return d.isoformat()
    except ValueError:
        return None

# ----------------------------------------------------------------------
# Validation (with force flags and warning collection)
# ----------------------------------------------------------------------
def validate_payload(payload, force_phone=False, force_fiscal=False):
    errors = []
    warnings = []
    cleaned = {}

    cn = payload.get("customer_number")
    if not cn:
        errors.append("customer_number mancante")
        return None, errors, warnings
    cn = str(cn).strip()[:MAX_LENGTHS["customer_number"]]
    cleaned["customer_number"] = cn

    # full_name (obbligatorio)
    name = payload.get("full_name")
    if not name:
        errors.append("full_name mancante")
        return None, errors, warnings
    name = str(name).strip()[:MAX_LENGTHS["full_name"]]
    cleaned["full_name"] = name

    # Nomi separati
    for f in ["first_name", "middle_name", "last_name"]:
        val = payload.get(f, "")
        cleaned[f] = str(val).strip()[:MAX_LENGTHS[f]]

    # Tax code
    tc = payload.get("tax_code")
    if tc and tc.strip():
        tc = str(tc).strip().upper().replace(" ", "")
        if not is_valid_codice_fiscale(tc):
            if force_fiscal:
                warnings.append(f"Codice fiscale non valido omesso: '{mask_value(tc)}'")
                tc = ""
            else:
                errors.append(f"Codice fiscale non valido: '{mask_value(tc)}'")
        cleaned["tax_code"] = tc if tc else ""
    else:
        cleaned["tax_code"] = ""

    # VAT
    vat = payload.get("vat_number")
    if vat and vat.strip():
        vat = re.sub(r'[^\d]', '', str(vat))
        if not is_valid_partita_iva(vat):
            if force_fiscal:
                warnings.append(f"Partita IVA non valida omessa: '{mask_value(vat)}'")
                vat = ""
            else:
                errors.append(f"Partita IVA non valida: '{mask_value(vat)}'")
        cleaned["vat_number"] = vat if vat else ""
    else:
        cleaned["vat_number"] = ""

    # Phone & mobile
    phone = payload.get("phone")
    mobile = payload.get("mobile")
    phone_valid = is_valid_phone(phone) if phone else True
    mobile_valid = is_valid_mobile(mobile) if mobile else True
    if not phone_valid or not mobile_valid:
        if force_phone:
            if phone and not phone_valid:
                warnings.append(f"Telefono non valido omesso: '{mask_value(phone)}'")
                phone = None
            if mobile and not mobile_valid:
                warnings.append(f"Cellulare non valido omesso: '{mask_value(mobile)}'")
                mobile = None
        else:
            if not phone_valid:
                errors.append(f"Telefono non valido: '{mask_value(phone)}'")
            if not mobile_valid:
                errors.append(f"Cellulare non valido: '{mask_value(mobile)}'")
    cleaned["phone"] = phone if phone else ""
    cleaned["mobile"] = mobile if mobile else ""

    if errors:
        return None, errors, warnings

    # Indirizzo scomposto
    for f in ["street_type", "street_name", "street_number"]:
        val = payload.get(f, "")
        cleaned[f] = str(val).strip()[:MAX_LENGTHS[f]]

    # Altri campi
    for f in ["residence", "city"]:
        val = payload.get(f, "")
        cleaned[f] = str(val).strip()[:MAX_LENGTHS[f]] if val else ""

    prov = payload.get("province", "")
    if prov:
        prov = str(prov).strip().upper()[:MAX_LENGTHS["province"]]
        if not PROVINCE_REGEX.match(prov):
            warnings.append(f"Provincia non valida omessa: '{mask_value(prov)}'")
            prov = ""
    cleaned["province"] = prov

    cc = payload.get("comune_code", "")
    if cc:
        cc = str(cc).strip()
        if cc.isdigit():
            cc = cc.zfill(3)[:MAX_LENGTHS["comune_code"]]
        else:
            cc = cc[:MAX_LENGTHS["comune_code"]]
    cleaned["comune_code"] = cc

    ctry = payload.get("country_code", "IT")
    if ctry:
        ctry = str(ctry).strip().upper()[:MAX_LENGTHS["country_code"]]
        if not COUNTRY_REGEX.match(ctry):
            warnings.append(f"Country code non valido, forzato 'IT': '{mask_value(ctry)}'")
            ctry = "IT"
    else:
        ctry = "IT"
    cleaned["country_code"] = ctry

    bd = payload.get("birth_date")
    if bd:
        try:
            datetime.strptime(bd, "%Y-%m-%d")
            cleaned["birth_date"] = bd
        except ValueError:
            warnings.append(f"Data nascita non valida omessa: '{mask_value(bd)}'")
            cleaned["birth_date"] = None
    else:
        cleaned["birth_date"] = None

    for f in ["customer_type", "customer_flag"]:
        val = payload.get(f)
        if val is not None and val != "":
            try:
                val = int(val)
            except (ValueError, TypeError):
                warnings.append(f"{f} non è un intero, omesso: '{val}'")
                val = None
        else:
            val = None
        cleaned[f] = val

    cleaned["is_member"] = bool(payload.get("is_member", False))

    conf = payload.get("conferitore", "N")
    if conf:
        conf = str(conf).strip().upper()[:1]
        if conf not in ("S", "N"):
            conf = "N"
    cleaned["conferitore"] = conf or "N"

    for f in ["badge", "address"]:
        val = payload.get(f, "")
        cleaned[f] = str(val).strip()[:MAX_LENGTHS[f]] if val else ""
    email = (payload.get("email") or "").strip()
    if email and (len(email) > MAX_LENGTHS["email"] or not EMAIL_PATTERN.match(email)):
        warnings.append(f"Email non valida omessa: '{mask_value(email)}'")
        email = ""
    cleaned["email"] = email

    return cleaned, errors, warnings

# ----------------------------------------------------------------------
# API call
# ----------------------------------------------------------------------
def _csrf_headers(session):
    token = next((cookie.value for cookie in session.cookies if cookie.name == "csrftoken"), None)
    return {"X-CSRFToken": token} if token else {}


def open_session(backend_url, username, password, timeout=30):
    """Session login, like the web UI: the CSRF cookie from /auth/state/, then /auth/login/.
    Every write sends Django's CSRF token back (the login rotates it)."""
    base = backend_url.rstrip('/')
    session = requests.Session()
    session.headers["Referer"] = f"{base}/"  # Django's CSRF check wants it over HTTPS
    session.get(f"{base}/auth/state/", timeout=timeout).raise_for_status()
    response = session.post(f"{base}/auth/login/", json={"username": username, "password": password},
                            headers=_csrf_headers(session), timeout=timeout)
    if response.status_code != 200:
        sys.exit(f"Login rifiutato (HTTP {response.status_code}): controlla utente e password "
                 "(serve un account di ruolo ufficio, admin o superuser).")
    return session


MEMBER_BOOK_WARNING = "Socio nel vecchio gestionale (SOCIO=1): da registrare nel libro soci."


def _code(response):
    try:
        body = response.json()
    except ValueError:
        return None
    return body.get("code") if isinstance(body, dict) else None


def create_customer(session, backend_url, payload, timeout=30):
    """POST the customer: ``(body, warning)``. With the cooperative on the members' book decides who is a member
    (409 member_book_managed): the customer is created without ``is_member``, the warning says to register it."""
    url = f"{backend_url.rstrip('/')}/customers/"
    response = session.post(url, json=payload, headers=_csrf_headers(session), timeout=timeout)
    warning = None
    if response.status_code == 409 and payload.get("is_member") and _code(response) == "member_book_managed":
        payload = {key: value for key, value in payload.items() if key != "is_member"}
        response = session.post(url, json=payload, headers=_csrf_headers(session), timeout=timeout)
        warning = MEMBER_BOOK_WARNING
    response.raise_for_status()
    return response.json(), warning

# ----------------------------------------------------------------------
# Detailed error/warning entry builders: the customer code finds the row, the payload is masked
# (the files sit on the office's disk, next to a checkout of a public repository)
# ----------------------------------------------------------------------
def make_error_entry(line, customer_code, error_msg, stage, payload=None, validation_errors=None, api_response=None):
    entry = {
        "line": line,
        "customer_code": customer_code,
        "error": error_msg,
        "stage": stage,
    }
    if payload is not None:
        entry["payload"] = report_payload(payload)
    if validation_errors:
        entry["validation_errors"] = validation_errors
    if api_response:
        entry["api_response"] = api_response
    return entry

def make_warning_entry(line, customer_code, warning_msg, stage, payload=None, details=None):
    entry = {
        "line": line,
        "customer_code": customer_code,
        "warning": warning_msg,
        "stage": stage,
    }
    if payload is not None:
        entry["payload"] = report_payload(payload)
    if details:
        entry["details"] = details
    return entry

# ----------------------------------------------------------------------
# Dry-run output: the identifiers masked (the terminal and its scrollback are not a safe place)
# ----------------------------------------------------------------------
MASKED_FIELDS = ("tax_code", "vat_number", "phone", "mobile", "email")


def mask_value(value):
    """'RSSMRA80A01H501U' -> '**************1U': the last two characters only, enough to
    tell two records apart; values of four characters or fewer are fully masked."""
    text = str(value or "")
    if not text:
        return text
    if len(text) <= 4:
        return "*" * len(text)
    return "*" * (len(text) - 2) + text[-2:]


def masked_payload(payload):
    """A copy of ``payload`` with CF, P.IVA, phones and e-mail masked (MASKED_FIELDS)."""
    return {key: mask_value(value) if key in MASKED_FIELDS else value for key, value in payload.items()}


# in clear in errors.json and warnings.json: what finds the row in the old program. An allowlist, so a
# field added to the payload is masked too
REPORT_CLEAR_FIELDS = ("customer_number", "full_name", "first_name", "middle_name", "last_name")


def report_payload(payload):
    """A copy of ``payload`` with every value masked but the customer code and the name (REPORT_CLEAR_FIELDS)."""
    return {key: value if key in REPORT_CLEAR_FIELDS else mask_value(value) for key, value in payload.items()}

# ----------------------------------------------------------------------
# Main migration & retry
# ----------------------------------------------------------------------
# under data/, which the repository's .gitignore excludes at any depth
DEFAULT_ERROR_FILE = os.path.join("data", "ingestion", "errors.json")
DEFAULT_WARNING_FILE = os.path.join("data", "ingestion", "warnings.json")


def write_report(path, entries):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, 'w', encoding='utf-8') as handle:
        json.dump(entries, handle, indent=2, ensure_ascii=False)


def main():
    parser = argparse.ArgumentParser(description="Migrate customers from JSONL to backend API.")
    parser.add_argument('input', help="Input JSONL file")
    parser.add_argument('--backend-url', default="http://localhost:8010/api/v1")
    parser.add_argument('--error-file', default=DEFAULT_ERROR_FILE)
    parser.add_argument('--warning-file', default=DEFAULT_WARNING_FILE)
    parser.add_argument('--retry-errors', default=None)
    parser.add_argument('--username', help="Staff account (office, admin or superuser); not needed with --dry-run")
    parser.add_argument('--dry-run', action='store_true', help="Validate and print the payloads (CF, P.IVA and phones masked), send nothing")
    parser.add_argument('--force-invalid-phone', action='store_true')
    parser.add_argument('--force-invalid-fiscal', action='store_true')
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format='%(message)s')
    logger = logging.getLogger(__name__)

    args.session = None
    if not args.dry_run:
        if not args.username:
            parser.error("--username is required (or use --dry-run)")
        password = os.getenv("OILMILL_MIGRATE_PASSWORD") or getpass.getpass(f"Password di {args.username}: ")
        args.session = open_session(args.backend_url, args.username, password)

    if args.retry_errors:
        try:
            with open(args.retry_errors, 'r', encoding='utf-8') as f:
                previous_errors = json.load(f)
        except Exception as e:
            logger.error(f"Impossibile leggere il file errori: {e}")
            return 1

        retry_codes = set()
        for err in previous_errors:
            code = err.get("customer_code")
            if code:
                retry_codes.add(str(code))

        logger.info(f"Riprovando {len(retry_codes)} codici cliente da {args.retry_errors}")

        records_by_code = {}
        with open(args.input, 'r', encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if not line or line.lower() == 'f':
                    continue
                try:
                    data = json.loads(line)
                    code = str(data.get("customer_code", "")).strip()
                    if code and code in retry_codes and code not in records_by_code:
                        records_by_code[code] = data
                except json.JSONDecodeError:
                    continue

        seen_names = {}
        errors = []
        warnings = []
        created = 0
        for code in sorted(retry_codes):
            if code not in records_by_code:
                errors.append(make_error_entry(
                    line=None,
                    customer_code=code,
                    error_msg="Codice cliente non trovato nel file sorgente",
                    stage="retry"
                ))
                continue
            data = records_by_code[code]
            created += process_single_record(
                data, code, None, seen_names, args, logger, errors, warnings
            )

        write_report(args.error_file, errors)
        write_report(args.warning_file, warnings)
        logger.info(f"Retry completato. Creati: {created}, Errori: {len(errors)}, Warnings: {len(warnings)}")
        return 0

    seen_names = {}
    errors = []
    warnings = []
    created = 0

    with open(args.input, 'r', encoding='utf-8') as f:
        for line_num, line in enumerate(f, 1):
            line = line.strip()
            if not line or line.lower() == 'f':
                continue
            try:
                data = json.loads(line)
            except json.JSONDecodeError as e:
                errors.append(make_error_entry(
                    line=line_num,
                    customer_code=None,
                    error_msg=f"JSON decode error: {e}",
                    stage="parse"
                ))
                continue
            raw = data.get('raw')
            customer_code = str(data.get('customer_code', '')).strip()
            if not raw:
                errors.append(make_error_entry(
                    line=line_num,
                    customer_code=customer_code,
                    error_msg="Missing 'raw' object",
                    stage="parse"
                ))
                continue
            created += process_single_record(
                data, customer_code, line_num, seen_names, args, logger, errors, warnings
            )

    write_report(args.error_file, errors)
    write_report(args.warning_file, warnings)
    logger.info(f"Migrazione completata. Creati: {created}, Errori: {len(errors)}, Warnings: {len(warnings)}")
    return 0

def process_single_record(data, customer_code, line_num, seen_names, args, logger, errors, warnings):
    raw = data.get('raw')
    if not raw:
        errors.append(make_error_entry(
            line=line_num,
            customer_code=customer_code,
            error_msg="raw assente",
            stage="parse"
        ))
        return 0

    # Pulizia nome e scomposizione
    split = split_legacy_name(raw.get('COGNOME'), norm_text(raw.get('CODFISCALE', '')), norm_text(raw.get('PARTITAIVA', '')))
    if split is None:
        errors.append(make_error_entry(
            line=line_num,
            customer_code=customer_code,
            error_msg="Nome invalido o mancante",
            stage="validation"
        ))
        return 0
    full_name, first_name, middle_name, last_name, ambiguous = split
    if ambiguous:  # in warnings.json, from the dry run on: the office checks these names
        warnings.append(make_warning_entry(
            line=line_num,
            customer_code=customer_code,
            warning_msg=f"Nome da verificare: cognome '{last_name}', nome '{' '.join(filter(None, (first_name, middle_name)))}'",
            stage="validation"
        ))

    # Pulizia indirizzo e scomposizione
    raw_addr = clean_address(raw.get('RESIDENZA'))
    street_type, street_name, street_number = parse_address(raw_addr) if raw_addr else ("", "", "")

    city_name, cap, province_city = parse_city(
        norm_text(raw.get('CITTA','')), norm_text(raw.get('SIGLA',''))
    )
    phone, mobile = normalize_phone_mobile(raw.get('TELEFONO'), raw.get('CELLULARE'))
    birth = parse_birth_date(raw.get('DATANASCITA'))

    # Costruzione payload completo
    payload = {
        "customer_number": customer_code,
        "full_name": full_name,
        "first_name": first_name,
        "middle_name": middle_name,
        "last_name": last_name,
        "street_type": street_type,
        "street_name": street_name,
        "street_number": street_number,
        "address": raw_addr or "",
        "tax_code": norm_text(raw.get('CODFISCALE','')).strip(),
        "vat_number": norm_text(raw.get('PARTITAIVA','')).strip(),
        "phone": phone,
        "mobile": mobile,
        "residence": city_name or norm_text(raw.get('RIFCOMUNE','')),
        "city": city_name or norm_text(raw.get('RIFCOMUNE','')),
        "province": province_city or norm_text(raw.get('SIGLA','')).upper(),
        "comune_code": norm_text(raw.get('COMUNE','')).strip(),
        "country_code": norm_text(raw.get('STATO','IT')).upper(),
        "birth_date": birth,
        "customer_type": raw.get('TIPOLOGIA'),
        "customer_flag": raw.get('FLAG'),
        "is_member": raw.get('SOCIO','0') in (1,'1',True,'True'),
        "conferitore": norm_text(raw.get('CONFERITORE','N')).upper(),
        "badge": norm_text(raw.get('BADGE','')),
        "email": next((norm_text(value) for key, value in raw.items() if key.upper() in EMAIL_COLUMNS and value), ""),
    }

    # Validazione
    cleaned, field_errors, field_warnings = validate_payload(
        payload, force_phone=args.force_invalid_phone, force_fiscal=args.force_invalid_fiscal
    )

    if cleaned is None:
        errors.append(make_error_entry(
            line=line_num,
            customer_code=customer_code,
            error_msg="Validazione fallita: " + "; ".join(field_errors),
            stage="validation",
            payload=payload,
            validation_errors=field_errors
        ))
        return 0

    # Warnings di validazione
    if field_warnings:
        for w in field_warnings:
            warnings.append(make_warning_entry(
                line=line_num,
                customer_code=customer_code,
                warning_msg=w,
                stage="validation",
                payload=cleaned
            ))

    # Controllo duplicati
    full_name_clean = cleaned["full_name"]
    current_ids = {"tax_code": cleaned.get("tax_code",""), "vat_number": cleaned.get("vat_number","")}
    has_id = any(current_ids.values())
    if full_name_clean in seen_names:
        prev_code, prev_ids = seen_names[full_name_clean]
        prev_has = any(prev_ids.values())
        if has_id and prev_has:
            match = True
            for k in ["tax_code","vat_number"]:
                if current_ids[k] and prev_ids[k] and current_ids[k] != prev_ids[k]:
                    match = False
                    break
            if match:
                errors.append(make_error_entry(
                    line=line_num,
                    customer_code=customer_code,
                    error_msg=f"Duplicato nome '{full_name_clean}' con stessi dati fiscali. Precedente: {prev_code}",
                    stage="duplicate",
                    payload=cleaned
                ))
                return 0
            else:
                logger.warning(f"[{customer_code}] Nome duplicato ma dati fiscali diversi")
        elif not has_id and not prev_has:
            errors.append(make_error_entry(
                line=line_num,
                customer_code=customer_code,
                error_msg=f"Duplicato nome senza dati fiscali, impossibile distinguere. Precedente: {prev_code}",
                stage="duplicate",
                payload=cleaned
            ))
            return 0
        else:
            warnings.append(make_warning_entry(
                line=line_num,
                customer_code=customer_code,
                warning_msg=f"Nome duplicato '{full_name_clean}' ma un cliente è senza dati fiscali. Precedente: {prev_code}. Creato comunque.",
                stage="duplicate",
                payload=cleaned
            ))
    else:
        seen_names[full_name_clean] = (customer_code, current_ids)

    if args.dry_run:
        # CF, P.IVA and phones masked: the checks already ran on the full values
        print(json.dumps(masked_payload(cleaned), indent=2, sort_keys=True, default=str))
        return 0

    # Chiamata API
    try:
        _body, member_warning = create_customer(args.session, args.backend_url, cleaned)
        if member_warning:
            warnings.append(make_warning_entry(line=line_num, customer_code=customer_code, warning_msg=member_warning,
                                               stage="member_book", payload=cleaned))
        logger.info(f"[OK] {cleaned['customer_number']}")
        return 1
    except requests.exceptions.RequestException as e:
        api_detail = str(e)
        if e.response is not None:
            try:
                api_detail = json.dumps(e.response.json(), ensure_ascii=False)
            except ValueError:  # not a JSON body: the error's own text
                pass
        logger.error(f"[FAIL] {cleaned['customer_number']}: {api_detail}")
        errors.append(make_error_entry(
            line=line_num,
            customer_code=customer_code,
            error_msg=f"API request failed: {api_detail}",
            stage="api",
            payload=cleaned,
            api_response=api_detail
        ))
        return 0
    except Exception as e:
        logger.error(f"[ERROR] {cleaned['customer_number']}: {e}")
        errors.append(make_error_entry(
            line=line_num,
            customer_code=customer_code,
            error_msg=f"Unexpected error: {e}",
            stage="unexpected",
            payload=cleaned
        ))
        return 0

if __name__ == "__main__":
    sys.exit(main())
