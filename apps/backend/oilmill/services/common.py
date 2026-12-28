"""Small helpers shared by the services and the views: quantities, ids, actors and dates."""

from datetime import datetime, time
from decimal import ROUND_HALF_UP, Decimal

from django.utils import timezone

CENT = Decimal("0.01")
MILLI = Decimal("0.001")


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
