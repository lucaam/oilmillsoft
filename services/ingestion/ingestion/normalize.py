from __future__ import annotations

from datetime import date, datetime, time
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation


def parse_decimal(value: str | int | float | None) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)

    cleaned = str(value).strip().replace(" ", "").replace(",", ".")
    if not cleaned:
        return None

    try:
        return float(cleaned)
    except ValueError:
        return None


def parse_int(value: str | int | None) -> int | None:
    if value is None:
        return None
    if isinstance(value, int):
        return value

    cleaned = str(value).strip()
    if not cleaned:
        return None

    if cleaned.isdigit():
        return int(cleaned)

    try:
        return int(float(cleaned.replace(",", ".")))
    except ValueError:
        return None


def parse_date_ddmmyyyy(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return datetime.strptime(value.strip(), "%d/%m/%Y").date()
    except ValueError:
        return None


def parse_time_hhmmss(value: str | None) -> time | None:
    if not value:
        return None
    try:
        return datetime.strptime(value.strip(), "%H:%M:%S").time()
    except ValueError:
        return None


def parse_excel_datetime(value: object) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime.combine(value, time(0, 0, 0))
    if isinstance(value, str):
        parsed = parse_date_ddmmyyyy(value)
        if parsed is not None:
            return datetime.combine(parsed, time(0, 0, 0))
    return None


def parse_kg(value: str | int | float | None) -> Decimal | None:
    """Kilograms as Decimal to the gram (the backend contract): "412,5" -> Decimal("412.500")."""
    number = parse_decimal(value)
    if number is None:
        return None
    try:
        return Decimal(str(number)).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    except InvalidOperation:
        return None

