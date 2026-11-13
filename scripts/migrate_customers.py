#!/usr/bin/env python3
"""
Go-live tool: import the legacy customer registry into OilMill through the API.

Second step of the legacy import (docs/go-live.md, "Clienti dal gestionale precedente"):
``services/ingestion`` (``python -m ingestion.main once --accdb ...``) exports the Access
table to ``customers.jsonl``; this script reads it and creates the customers with
``POST /api/v1/customers/``, logged in as a staff account (office, admin or superuser).

- Parses full_name into first_name, middle_name, last_name
- Parses address into street_type, street_name, street_number
- Validates fiscal code, VAT, phone/mobile
- Duplicate detection based on tax code/VAT
- Generates errors.json and warnings.json (they hold the customers' data: delete them after use)
- Supports --force-invalid-phone and --force-invalid-fiscal
- Retry from errors.json

Usage (the password is asked for at the prompt; OILMILL_MIGRATE_PASSWORD is for unattended
runs only, never typed inline on the command line: it would stay in the shell history):
  python migrate_customers.py customers.jsonl --dry-run
  python migrate_customers.py customers.jsonl --backend-url http://localhost:8010/api/v1 --username ufficio
  python migrate_customers.py customers.jsonl --username ufficio --retry-errors errors.json
  python migrate_customers.py customers.jsonl --username ufficio --force-invalid-phone --force-invalid-fiscal
"""

import argparse
import getpass
import json
import logging
import os
import re
import sys
from datetime import datetime, date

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

def is_valid_codice_fiscale(cf):
    cf = cf.strip().upper()
    if len(cf) != 16:
        return False
    if not re.match(r'^[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]$', cf):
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

def clean_full_name(raw_cognome):
    """
    Pulisce e normalizza il nome completo restituendo "Nome Cognome".
    Inverte "Cognome Nome" e gestisce prefissi (De, Di, D', ...).
    """
    if not raw_cognome or not isinstance(raw_cognome, str):
        return None
    name = normalize_apostrophes(raw_cognome)
    name = re.sub(r'\s+', ' ', name).strip()
    if re.match(r'^[-\d\s]+$', name):
        return None
    parts = name.split()
    if not parts:
        return None
    if len(parts) == 1:
        return name
    # Azienda? ultimo token tutto maiuscolo e corto
    if parts[-1].isupper() and len(parts[-1]) <= 4:
        return name
    # Inversione Cognome Nome -> Nome Cognome
    name = ' '.join(parts[1:] + [parts[0]])
    parts = name.split()
    # Gestione prefissi rimasti dopo inversione (es. "De Fortuna Giuseppe" -> dopo inversione "Fortuna Giuseppe De")
    # Cerchiamo di riportare il prefisso all'inizio del cognome
    if len(parts) >= 3:
        # Se l'ultimo token è un prefisso (es. "De") spostiamolo prima del primo token
        if parts[-1].upper() in PREFIXES or re.match(r"^[DL]'$", parts[-1], re.IGNORECASE):
            surname = parts.pop() + ' ' + parts[0] if not parts[-1].endswith("'") else parts.pop() + parts[0]
            name = ' '.join([surname] + parts[1:]) if len(parts) > 1 else surname
    return name

def parse_name_parts(full_name):
    """
    Da un nome pulito (Nome Cognome) estrae first_name, middle_name, last_name.
    Es. "Giuseppe De Fortuna" -> first="Giuseppe", last="De Fortuna"
        "Mario Rossi" -> first="Mario", last="Rossi"
        "Azienda Bianchi SRL" -> last="Azienda Bianchi SRL"
    """
    if not full_name:
        return "", "", ""
    parts = full_name.split()
    if len(parts) == 1:
        return "", "", parts[0]
    # Se l'ultimo token è una sigla (SRL, SNC, ...) tratto come nome azienda e lo lascio in last_name
    if parts[-1].isupper() and len(parts[-1]) <= 4:
        return "", "", full_name
    # Cerco di capire se il cognome è composto da prefisso
    last_name = parts[-1]
    if len(parts) >= 2:
        possible_prefix = parts[-2].upper().rstrip("'")
        if possible_prefix in PREFIXES or re.match(r"^[DL]'$", parts[-2], re.IGNORECASE):
            last_name = parts[-2] + " " + parts[-1] if not parts[-2].endswith("'") else parts[-2] + parts[-1]
            first_middle = parts[:-2]
        else:
            first_middle = parts[:-1]
    else:
        first_middle = parts[:-1]
    first_name = first_middle[0] if first_middle else ""
    middle_name = " ".join(first_middle[1:]) if len(first_middle) > 1 else ""
    return first_name, middle_name, last_name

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
                warnings.append(f"Codice fiscale non valido omesso: '{tc}'")
                tc = ""
            else:
                errors.append(f"Codice fiscale non valido: '{tc}'")
        cleaned["tax_code"] = tc if tc else ""
    else:
        cleaned["tax_code"] = ""

    # VAT
    vat = payload.get("vat_number")
    if vat and vat.strip():
        vat = re.sub(r'[^\d]', '', str(vat))
        if not is_valid_partita_iva(vat):
            if force_fiscal:
                warnings.append(f"Partita IVA non valida omessa: '{vat}'")
                vat = ""
            else:
                errors.append(f"Partita IVA non valida: '{vat}'")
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
                warnings.append(f"Telefono non valido omesso: '{phone}'")
                phone = None
            if mobile and not mobile_valid:
                warnings.append(f"Cellulare non valido omesso: '{mobile}'")
                mobile = None
        else:
            if not phone_valid:
                errors.append(f"Telefono non valido: '{phone}'")
            if not mobile_valid:
                errors.append(f"Cellulare non valido: '{mobile}'")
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
            warnings.append(f"Provincia non valida omessa: '{prov}'")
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
            warnings.append(f"Country code non valido, forzato 'IT': '{ctry}'")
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
            warnings.append(f"Data nascita non valida omessa: '{bd}'")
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
    cleaned["email"] = ""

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


def create_customer(session, backend_url, payload, timeout=30):
    url = f"{backend_url.rstrip('/')}/customers/"
    response = session.post(url, json=payload, headers=_csrf_headers(session), timeout=timeout)
    response.raise_for_status()
    return response.json()

# ----------------------------------------------------------------------
# Detailed error/warning entry builders
# ----------------------------------------------------------------------
def make_error_entry(line, customer_code, error_msg, stage, raw=None, payload=None, validation_errors=None, api_response=None):
    entry = {
        "line": line,
        "customer_code": customer_code,
        "error": error_msg,
        "stage": stage,
    }
    if raw is not None:
        entry["raw"] = raw
    if payload is not None:
        entry["payload"] = payload
    if validation_errors:
        entry["validation_errors"] = validation_errors
    if api_response:
        entry["api_response"] = api_response
    return entry

def make_warning_entry(line, customer_code, warning_msg, stage, raw=None, payload=None, details=None):
    entry = {
        "line": line,
        "customer_code": customer_code,
        "warning": warning_msg,
        "stage": stage,
    }
    if raw is not None:
        entry["raw"] = raw
    if payload is not None:
        entry["payload"] = payload
    if details:
        entry["details"] = details
    return entry

# ----------------------------------------------------------------------
# Dry-run output: the identifiers masked (the terminal and its scrollback are not a safe place)
# ----------------------------------------------------------------------
MASKED_FIELDS = ("tax_code", "vat_number", "phone", "mobile")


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
    """A copy of ``payload`` with CF, P.IVA and phones masked (MASKED_FIELDS)."""
    return {key: mask_value(value) if key in MASKED_FIELDS else value for key, value in payload.items()}

# ----------------------------------------------------------------------
# Main migration & retry
# ----------------------------------------------------------------------
def main():
    parser = argparse.ArgumentParser(description="Migrate customers from JSONL to backend API.")
    parser.add_argument('input', help="Input JSONL file")
    parser.add_argument('--backend-url', default="http://localhost:8010/api/v1")
    parser.add_argument('--error-file', default="errors.json")
    parser.add_argument('--warning-file', default="warnings.json")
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

        with open(args.error_file, 'w', encoding='utf-8') as ef:
            json.dump(errors, ef, indent=2, ensure_ascii=False)
        with open(args.warning_file, 'w', encoding='utf-8') as wf:
            json.dump(warnings, wf, indent=2, ensure_ascii=False)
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

    with open(args.error_file, 'w', encoding='utf-8') as ef:
        json.dump(errors, ef, indent=2, ensure_ascii=False)
    with open(args.warning_file, 'w', encoding='utf-8') as wf:
        json.dump(warnings, wf, indent=2, ensure_ascii=False)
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
    full_name = clean_full_name(raw.get('COGNOME'))
    if not full_name:
        errors.append(make_error_entry(
            line=line_num,
            customer_code=customer_code,
            error_msg="Nome invalido o mancante",
            stage="validation",
            raw=raw
        ))
        return 0

    first_name, middle_name, last_name = parse_name_parts(full_name)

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
            raw=raw,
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
                raw=raw,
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
                    raw=raw,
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
                raw=raw,
                payload=cleaned
            ))
            return 0
        else:
            warnings.append(make_warning_entry(
                line=line_num,
                customer_code=customer_code,
                warning_msg=f"Nome duplicato '{full_name_clean}' ma un cliente è senza dati fiscali. Precedente: {prev_code}. Creato comunque.",
                stage="duplicate",
                raw=raw,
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
        create_customer(args.session, args.backend_url, cleaned)
        logger.info(f"[OK] {cleaned['customer_number']}")
        return 1
    except requests.exceptions.RequestException as e:
        api_detail = str(e)
        if e.response is not None:
            try:
                api_detail = json.dumps(e.response.json(), ensure_ascii=False)
            except:
                pass
        logger.error(f"[FAIL] {cleaned['customer_number']}: {api_detail}")
        errors.append(make_error_entry(
            line=line_num,
            customer_code=customer_code,
            error_msg=f"API request failed: {api_detail}",
            stage="api",
            raw=raw,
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
            raw=raw,
            payload=cleaned
        ))
        return 0

if __name__ == "__main__":
    sys.exit(main())
