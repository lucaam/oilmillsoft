"""Small helpers shared by the services and the views: quantities, ids, actors and dates."""

from datetime import date, datetime, time
from decimal import ROUND_HALF_UP, Decimal

from django.utils import timezone
from django.utils.dateparse import parse_date

CENT = Decimal("0.01")
MILLI = Decimal("0.001")
DAY_DETAILS = {
    "missing": "Data mancante ({field}).",
    "invalid": "Data non valida, AAAA-MM-GG ({field}).",
    "future": "La data non può essere futura ({field}).",
}


def quantize(value, places=CENT) -> Decimal:
    """``value`` as a Decimal rounded half up to ``places``."""
    return Decimal(value).quantize(places, rounding=ROUND_HALF_UP)


def text(value, places=CENT):
    """``quantize(value, places)`` as a string (the API's decimals); None for None."""
    return None if value is None else str(quantize(value, places))


def user_or_none(actor):
    """The actor when it is a saved user; None for a device, an anonymous request or None."""
    return actor if getattr(actor, "pk", None) else None


def as_id(value):
    """A positive integer id from an int or a string of digits; None otherwise (booleans too)."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip()) or None
    return None


def acknowledged(data) -> set:
    """The ``acknowledge`` codes of a body: the strings of a list, nothing for anything else."""
    raw = data.get("acknowledge") if isinstance(data, dict) else None
    return {code for code in raw if isinstance(code, str)} if isinstance(raw, list) else set()


def refresh_reconciliation(**subjects):
    from . import reconciliation  # at call time: reconciliation imports this module

    reconciliation.refresh(**subjects)


def username(user):
    """A user's username; None when missing."""
    return user.get_username() if user is not None else None


def iso(moment):
    """A moment in local time as ISO 8601; None when missing."""
    return timezone.localtime(moment).isoformat() if moment else None


def day_iso(day):
    """A date as ISO 8601; None when missing."""
    return day.isoformat() if day else None


def local_day(moment):
    """The local date of a moment."""
    return timezone.localtime(moment).date()


def start_of(day):
    """The first moment of a local date."""
    return timezone.make_aware(datetime.combine(day, time.min))


def years_before(day, years):
    """``day`` ``years`` years earlier (29 February → 28 February)."""
    try:
        return day.replace(year=day.year - years)
    except ValueError:
        return day.replace(year=day.year - years, day=28)


def _iso_day(value):
    return parse_date(value.strip())


def parse_day(value, field, *, error, required=True, default=None, allow_future=False, details=None, parse=_iso_day):
    """A date, or a string read by ``parse``: ``default`` when absent and given or not ``required``,
    never after today (Europe/Rome) unless ``allow_future``. ``error`` is the module's error class,
    ``details`` the messages it words differently from ``DAY_DETAILS``."""
    messages = DAY_DETAILS | (details or {})
    if value in (None, ""):
        if default is not None or not required:
            return default
        raise error(400, "invalid_date", messages["missing"].format(field=field), field=field)
    if isinstance(value, date) and not isinstance(value, datetime):
        day = value
    else:
        try:
            day = parse(str(value))
        except ValueError:
            day = None
    if day is None:
        raise error(400, "invalid_date", messages["invalid"].format(field=field), field=field)
    if not allow_future and day > timezone.localdate():
        raise error(400, "date_in_future", messages["future"].format(field=field), field=field)
    return day
