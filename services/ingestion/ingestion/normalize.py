from __future__ import annotations

from datetime import date, datetime, time
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation


def parse_decimal(value: str | int | float | None) -> Decimal | None:
    """The number as written, through no float: "1 234,5" -> Decimal("1234.5"); None if empty or not finite."""
    if value is None:
        return None
    cleaned = str(value).strip().replace(" ", "").replace(",", ".")
    try:
        number = Decimal(cleaned)
    except InvalidOperation:
        return None
    # NaN and infinity are Decimals too, but no quantity: the records refuse them
    return number if number.is_finite() else None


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
        return number.quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    except InvalidOperation:  # more digits than the context holds
        return None
