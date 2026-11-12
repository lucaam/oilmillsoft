"""Extrim K54 forklift log lines, in the shape the ingestion parser reads
(services/ingestion/ingestion/sources/forklift.py, ``parse_extrim_log_line``)::

    11/11/2026 09:15:02 01 RX0000001412.5,22.0 12345
    date       time     |  |        |     |    customer code typed by the operator
                        |  |        |     tare measured by the forklift (0.0 = none)
                        |  |        gross weight: the field the parser used to call "netto"
                        |  "RX" + 7-digit transmitter id: the 9 characters the parser skips
                        channel

- Local time of the forklift's PC (Europe/Rome), one decimal for the kilos, half-kilo steps.
- The customer code is digits only. The parser never reads a 6-digit token as a customer code
  (6-digit numbers are other fields of the device), so such codes are never used.
"""

from __future__ import annotations

from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal
from random import Random

HALF_KG = Decimal("0.5")
TENTH = Decimal("0.1")

# Gross weight of what the forklift lifts: a bin or a pallet of crates of olives.
GROSS_MIN_KG, GROSS_MODE_KG, GROSS_MAX_KG = 150.0, 380.0, 720.0
NO_TARE_SHARE = 0.6  # most lifts are weighed without tare: the K54 then writes 0.0
BIN_TARES_KG = (18.0, 22.0, 25.0, 32.0, 38.0, 45.0)  # empty bins and pallets
# Codes typed for customers the office has not registered (yet): five digits, so never the
# six-digit tokens the parser skips, and far above the customer numbers of a development base.
UNKNOWN_CODE_RANGE = (90000, 99999)


def half_kg(value: float) -> Decimal:
    return (Decimal(str(value)) / HALF_KG).quantize(Decimal("1"), rounding=ROUND_HALF_UP) * HALF_KG


def kg_text(value: Decimal) -> str:
    """Kilos as the K54 writes them: one decimal, dot separator ("412.5")."""
    return str(Decimal(value).quantize(TENTH, rounding=ROUND_HALF_UP))


def usable_code(code: str) -> bool:
    """A customer number the forklift operator can type and the parser reads back."""
    return code.isdigit() and len(code) != 6


def random_load(rng: Random) -> tuple[Decimal, Decimal]:
    """(gross, tare) of one lift, in kilos (gross > tare, net = gross - tare)."""
    gross = half_kg(rng.triangular(GROSS_MIN_KG, GROSS_MAX_KG, GROSS_MODE_KG))
    if rng.random() < NO_TARE_SHARE:
        return gross, Decimal("0.0")
    return gross, half_kg(rng.choice(BIN_TARES_KG))


def unknown_code(rng: Random, known: set[str] | frozenset[str] = frozenset()) -> str:
    low, high = UNKNOWN_CODE_RANGE
    for _ in range(1000):
        code = str(rng.randint(low, high))
        if code not in known:
            return code
    raise RuntimeError("no free unknown customer code left")


def pick_code(rng: Random, known_codes: list[str], unknown_share: float) -> tuple[str, bool]:
    """(code, known): a code of an existing customer, or with probability ``unknown_share``
    (always, without known codes) a code no customer has: the weighing arrives "da assegnare".
    The draw for known/unknown always comes first, so a seed gives the same sequence of
    decisions whatever the customers are."""
    unknown = rng.random() < unknown_share
    if unknown or not known_codes:
        return unknown_code(rng, set(known_codes)), False
    return rng.choice(known_codes), True


def k54_line(when: datetime, gross_kg: Decimal, tare_kg: Decimal, customer_code: str | None,
             *, channel: int = 1, transmitter: int = 1) -> str:
    """One log line, without the line terminator."""
    if customer_code and not usable_code(customer_code):
        raise ValueError(f"the K54 parser cannot read customer code {customer_code!r}")
    fields = [
        when.strftime("%d/%m/%Y"),
        when.strftime("%H:%M:%S"),
        f"{channel:02d}",
        f"RX{transmitter:07d}{kg_text(gross_kg)},{kg_text(tare_kg)}",
    ]
    if customer_code:
        fields.append(customer_code)
    return " ".join(fields)
