"""Fictional Italian customers of an olive mill in Apulia, as the office would type them.

- People have a codice fiscale computed from their name, surname, birth date and birth place
  (Belfiore code), so it passes both the checksum and the name/date check of
  apps/backend/oilmill/customer_quality.py; companies have a P.IVA with a valid check digit
  and, often, the same 11 digits as codice fiscale.
- A share of customers is incomplete in the ways the "da correggere" filters look for: no
  codice fiscale (people only: a company is recognised by its P.IVA), no mobile, no email, or
  created with ``quick_create`` and no address. Never an invalid checksum.
- E-mail addresses are on the reserved example.com domain. Phone numbers look real: the
  simulators never record a notice consent, so no message is ever sent to them.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from random import Random


@dataclass(frozen=True)
class Comune:
    istat: str
    name: str
    province: str
    cap: str
    belfiore: str
    area_code: str


COMUNI = (
    Comune("072006", "Bari", "BA", "70122", "A662", "080"),
    Comune("072011", "Bitonto", "BA", "70032", "A893", "080"),
    Comune("072029", "Molfetta", "BA", "70056", "F284", "080"),
    Comune("072020", "Corato", "BA", "70033", "D007", "080"),
    Comune("072038", "Ruvo di Puglia", "BA", "70037", "H645", "080"),
    Comune("072043", "Terlizzi", "BA", "70038", "L109", "080"),
    Comune("072030", "Monopoli", "BA", "70043", "F376", "080"),
    Comune("072004", "Altamura", "BA", "70022", "A225", "080"),
    Comune("072021", "Gioia del Colle", "BA", "70023", "E038", "080"),
    Comune("072019", "Conversano", "BA", "70014", "C975", "080"),
    Comune("072022", "Giovinazzo", "BA", "70054", "E047", "080"),
    Comune("072027", "Modugno", "BA", "70026", "F262", "080"),
    Comune("110001", "Andria", "BT", "76123", "A285", "0883"),
    Comune("110002", "Barletta", "BT", "76121", "A669", "0883"),
    Comune("110009", "Trani", "BT", "76125", "L328", "0883"),
    Comune("110003", "Bisceglie", "BT", "76011", "A883", "080"),
    Comune("074012", "Ostuni", "BR", "72017", "G187", "0831"),
    Comune("074007", "Fasano", "BR", "72015", "D508", "080"),
    Comune("075035", "Lecce", "LE", "73100", "E506", "0832"),
    Comune("075031", "Gallipoli", "LE", "73014", "D883", "0833"),
)

MALE_NAMES = (
    "Vito", "Giuseppe", "Nicola", "Michele", "Francesco", "Antonio", "Domenico", "Savino", "Sabino",
    "Riccardo", "Luigi", "Giovanni", "Pasquale", "Cosimo", "Leonardo", "Mauro", "Onofrio", "Ruggiero",
    "Vincenzo", "Angelo",
)
FEMALE_NAMES = (
    "Maria", "Anna", "Rosa", "Angela", "Teresa", "Lucia", "Giovanna", "Carmela", "Grazia", "Isabella",
    "Antonella", "Michela", "Nicoletta", "Rosaria", "Filomena", "Francesca", "Sabina", "Vita",
    "Addolorata", "Arcangela",
)
SURNAMES = (
    "Lorusso", "Losito", "Amoruso", "Lamorgese", "Caputo", "Colella", "Sgaramella", "Cassano", "Loiacono",
    "Mastrototaro", "Tarantini", "De Palma", "Ferrara", "Russo", "Lopopolo", "Di Bari", "Tota", "Piscitelli",
    "Tedone", "Gadaleta", "Carabellese", "Sasso", "Bufo", "Valente", "Leone", "Fiore", "Caldarola",
    "Pappagallo", "Altomare", "Mininni", "D'Introno", "Lacasella", "De Robertis", "Cotugno", "Pastore",
    "Cafagna", "Del Vecchio", "Fiorentino", "Lotito", "Marzano",
)
TOWN_STREETS = (
    ("Via", "Roma"), ("Via", "Giuseppe Garibaldi"), ("Corso", "Vittorio Emanuele II"), ("Via", "Giuseppe Mazzini"),
    ("Via", "Aldo Moro"), ("Via", "Dante Alighieri"), ("Via", "XX Settembre"), ("Via", "Camillo Benso di Cavour"),
    ("Via", "Giacomo Matteotti"), ("Via", "Papa Giovanni XXIII"), ("Piazza", "della Repubblica"),
    ("Viale", "Unità d'Italia"), ("Via", "San Francesco d'Assisi"), ("Via", "Antonio Gramsci"), ("Via", "Padre Pio"),
)
RURAL_STREETS = (
    ("Contrada", "Lama Paterno"), ("Contrada", "Torre di Mizzo"), ("Contrada", "Sant'Elia"), ("Contrada", "Coppe"),
    ("Contrada", "San Martino"), ("Strada Provinciale", "231"), ("Strada Vicinale", "dei Mandorli"),
)
MOBILE_PREFIXES = ("320", "324", "328", "329", "330", "331", "333", "334", "335", "338", "339", "340", "345", "346",
                   "347", "348", "349", "366", "368", "377", "380", "388", "389", "391", "392", "393")
COMPANY_PATTERNS = (
    "Azienda Agricola {last} {first}",
    "Società Agricola {last} & Figli s.s.",
    "Oleificio {last} S.r.l.",
    "Fratelli {last} s.n.c.",
    "Cooperativa Olivicola {town} Soc. Coop.",
)

# --- codice fiscale and partita IVA ----------------------------------------------------------

_MONTH_LETTERS = "ABCDEHLMPRST"
_CF_ODD = dict(zip("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ",
                   (1, 0, 5, 7, 9, 13, 15, 17, 19, 21,
                    1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23),
                   strict=True))
_CF_EVEN = {**{str(digit): digit for digit in range(10)}, **{chr(ord("A") + i): i for i in range(26)}}
_VOWELS = "AEIOU"


def _letters(text: str) -> str:
    return "".join(ch for ch in text.upper() if "A" <= ch <= "Z")


def surname_code(surname: str) -> str:
    letters = _letters(surname)
    consonants = "".join(ch for ch in letters if ch not in _VOWELS)
    vowels = "".join(ch for ch in letters if ch in _VOWELS)
    return (consonants + vowels + "XXX")[:3]


def name_code(name: str) -> str:
    letters = _letters(name)
    consonants = "".join(ch for ch in letters if ch not in _VOWELS)
    if len(consonants) >= 4:  # first, third and fourth consonant
        return consonants[0] + consonants[2] + consonants[3]
    vowels = "".join(ch for ch in letters if ch in _VOWELS)
    return (consonants + vowels + "XXX")[:3]


def cf_check_char(first15: str) -> str:
    total = sum((_CF_ODD if index % 2 == 0 else _CF_EVEN)[ch] for index, ch in enumerate(first15))
    return chr(ord("A") + total % 26)


def codice_fiscale(first_name: str, last_name: str, birth: date, *, female: bool, belfiore: str) -> str:
    body = (
        surname_code(last_name)
        + name_code(first_name)
        + f"{birth.year % 100:02d}"
        + _MONTH_LETTERS[birth.month - 1]
        + f"{birth.day + (40 if female else 0):02d}"
        + belfiore
    )
    return body + cf_check_char(body)


def piva_check_digit(first10: str) -> str:
    total = 0
    for index, ch in enumerate(first10):
        digit = int(ch)
        if index % 2 == 1:  # 2nd, 4th, ... digit doubled
            digit *= 2
            digit = digit - 9 if digit > 9 else digit
        total += digit
    return str((10 - total % 10) % 10)


def partita_iva(rng: Random, office: str) -> str:
    """Seven-digit company number, three-digit provincial office, check digit."""
    first10 = f"{rng.randint(1, 9_999_999):07d}{office}"
    return first10 + piva_check_digit(first10)


# --- customers ----------------------------------------------------------------------------------

PERSON_DEFECTS = ("senza_cf", "senza_cellulare", "senza_email", "senza_indirizzo")
COMPANY_DEFECTS = ("senza_cellulare", "senza_email", "senza_indirizzo")


@dataclass
class GeneratedCustomer:
    """The API payload and what may be logged about it (no names, codes or contacts)."""

    payload: dict
    company: bool
    member: bool
    defects: list[str] = field(default_factory=list)

    def summary(self) -> str:
        kind = "azienda" if self.company else "persona"
        member = "socio" if self.member else "non socio"
        state = "incompleto: " + ", ".join(self.defects) if self.defects else "completo"
        return f"{kind}, {member}, {state}"


def _slug(text: str) -> str:
    return "".join(ch for ch in text.lower() if ch.isascii() and ch.isalnum())


def _mobile(rng: Random) -> str:
    return rng.choice(MOBILE_PREFIXES) + f"{rng.randint(0, 9_999_999):07d}"


def _landline(rng: Random, comune: Comune) -> str:
    digits = 10 - len(comune.area_code)
    return comune.area_code + f"{rng.randint(0, 10**digits - 1):0{digits}d}"


def _birth_date(rng: Random) -> date:
    year = round(rng.triangular(1940, 2001, 1963))
    return date(year, 1, 1) + timedelta(days=rng.randint(0, 364))


def _address(rng: Random) -> dict:
    if rng.random() < 0.25:  # farms: a contrada without a house number
        street_type, street_name = rng.choice(RURAL_STREETS)
        return {"street_type": street_type, "street_name": street_name, "street_number": "", "street_snc": True}
    street_type, street_name = rng.choice(TOWN_STREETS)
    number = str(rng.randint(1, 180)) + (rng.choice("ABC") if rng.random() < 0.1 else "")
    return {"street_type": street_type, "street_name": street_name, "street_number": number, "street_snc": False}


def random_customer(rng: Random, *, company_share: float = 0.2, member_share: float = 0.4,
                    incomplete_share: float = 0.25) -> GeneratedCustomer:
    """One customer for POST /api/v1/customers/ (the server assigns the customer number)."""
    company = rng.random() < company_share
    member = rng.random() < member_share
    incomplete = rng.random() < incomplete_share
    comune = rng.choice(COMUNI)
    female = rng.random() < 0.4
    first_name = rng.choice(FEMALE_NAMES if female else MALE_NAMES)
    last_name = rng.choice(SURNAMES)

    payload: dict = {
        "city": comune.name,
        "residence": comune.name,
        "province": comune.province,
        "postal_code": comune.cap,
        "comune_code": comune.istat,
        "country_code": "IT",
        "is_member": member,
        **_address(rng),
    }
    if company:
        name = rng.choice(COMPANY_PATTERNS).format(last=last_name, first=first_name, town=comune.name)
        vat = partita_iva(rng, comune.istat[:3])
        payload.update({
            "full_name": name,
            "vat_number": vat,
            "tax_code": vat if rng.random() < 0.7 else "",
            "phone": _landline(rng, comune),
            "mobile": _mobile(rng),
            "email": f"info@{_slug(name)[:40]}.example.com",
        })
    else:
        birth = _birth_date(rng)
        payload.update({
            "first_name": first_name,
            "last_name": last_name,
            "birth_date": birth.isoformat(),
            "tax_code": codice_fiscale(first_name, last_name, birth, female=female, belfiore=rng.choice(COMUNI).belfiore),
            "mobile": _mobile(rng),
            "email": f"{_slug(first_name)}.{_slug(last_name)}{rng.randint(1, 99)}@example.com",
        })

    defects: list[str] = []
    if incomplete:
        catalogue = COMPANY_DEFECTS if company else PERSON_DEFECTS
        defects = sorted(rng.sample(catalogue, k=rng.choice((1, 1, 2))))
        if {"senza_cf", "senza_cellulare"} <= set(defects):
            defects.remove("senza_cellulare")  # keep one exact identifier (lookup_filter)
        for defect in defects:
            if defect == "senza_cf":
                payload["tax_code"] = ""
            elif defect == "senza_cellulare":
                payload["mobile"] = ""
            elif defect == "senza_email":
                payload["email"] = ""
            elif defect == "senza_indirizzo":
                # registered at the desk in a hurry: the town is known, the street is not
                for key in ("street_type", "street_name", "street_number"):
                    payload[key] = ""
                payload["street_snc"] = False
                payload["quick_create"] = True
    return GeneratedCustomer(payload=payload, company=company, member=member, defects=defects)


def lookup_filter(payload: dict) -> dict:
    """An exact filter of GET /api/v1/customers/ that finds this customer once created (the
    customers simulator checks it before resending after a lost response): tax code, P.IVA or
    mobile, one of which every generated customer has."""
    for field_name in ("tax_code", "vat_number", "mobile"):
        if payload.get(field_name):
            return {field_name: payload[field_name]}
    raise ValueError("generated customer without tax code, P.IVA or mobile")
