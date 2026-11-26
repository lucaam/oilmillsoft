"""The vocabulary shared by the quality modules (WG-Q, wave G; docs/specs/parere-ondata-g.md §1):
services.quality (limits, proposed category, laboratories, panels, samples, analyses, the
classification's checks), services.quality_cold (processing lines, temperature readings, the
"a freddo" eligibility and its propagation) and services.quality_tanks (the quality view of a
tank, the classification deadlines, the tank's sign).

- ``QualityError(status, code, detail, **extra)``: a refusal; the views answer ``{"detail",
  "code", **extra}`` (ids, codes and states only).
- The parsers of a JSON body: ``parse_id``, ``parse_decimal`` (a string or a number, never more
  decimals than the column, never a float rounding), ``parse_day``, ``parse_moment``, ``parse_text``,
  ``parse_reason``, ``parse_bool``, ``parse_choice``: each one names the field it refuses.
- ``publish(**ids)``: ``quality.updated`` on the staff sockets after the commit (ids only).
- ``customer_ref(customer)``: the owner as the STAFF endpoints show it; ``audit_owner(customer)``:
  as the audit keeps it (the customer number, never a name).
"""

from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from . import staff_alerts

CENT = Decimal("0.01")
TENTH = Decimal("0.1")
REASON_MIN, REASON_MAX = 10, 300
# a moment sent by a client whose clock is a little ahead (a tablet, a probe)
CLOCK_SKEW = timedelta(minutes=2)
MAX_BACK_DAYS = 366
EVENT = "quality.updated"


class QualityError(Exception):
    """A quality operation refused: HTTP ``status``, a stable ``code``, ``extra`` data (ids,
    codes, states and values as text, never a name)."""

    def __init__(self, status, code, detail=None, **extra):
        super().__init__(detail or "Operazione sulla qualità non consentita.")
        self.status = status
        self.code = code
        self.extra = extra

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


def user_of(actor):
    return actor if getattr(actor, "pk", None) else None


def quantize(value, places=CENT):
    return None if value is None else Decimal(value).quantize(places, rounding=ROUND_HALF_UP)


def text(value, places=CENT):
    """A decimal as the API gives it: a string at ``places`` (None stays None)."""
    return None if value is None else str(quantize(value, places))


def column_text(value, decimal_places):
    """A decimal at the decimals of its column (``0``: an integer string)."""
    if value is None:
        return None
    return str(quantize(value, Decimal(1).scaleb(-decimal_places)))


def parse_id(value, field, *, required=True):
    if value in (None, ""):
        if required:
            raise QualityError(400, "invalid_value", f"{field}: un id.", field=field)
        return None
    if isinstance(value, bool):
        raise QualityError(400, "invalid_value", f"{field}: un id.", field=field)
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value.strip())
    if not isinstance(value, int) or value <= 0:
        raise QualityError(400, "invalid_value", f"{field}: un id.", field=field)
    return value


def parse_decimal(value, field, *, decimal_places, max_digits, minimum=None, maximum=None, required=False,
                  code="invalid_value"):
    """A decimal from the API (``"0,80"``, ``"0.80"`` or a number): at most ``decimal_places``
    decimals (400 ``invalid_decimal``), within ``minimum``…``maximum`` (400 ``code``), returned at
    the column's decimals. None or "" is None unless ``required``."""
    if value is None or value == "":
        if required:
            raise QualityError(400, code, f"{field}: obbligatorio.", field=field)
        return None
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        raise QualityError(400, code, f"{field}: un numero.", field=field)
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        raise QualityError(400, code, f"{field}: un numero.", field=field) from None
    if not number.is_finite():
        raise QualityError(400, code, f"{field}: un numero.", field=field)
    places = Decimal(1).scaleb(-decimal_places)
    try:
        rounded = number.quantize(places)
    except InvalidOperation:
        raise QualityError(400, code, f"{field}: valore troppo grande.", field=field) from None
    if rounded != number:
        raise QualityError(400, "invalid_decimal", f"{field}: al massimo {decimal_places} decimali.", field=field,
                           decimal_places=decimal_places)
    if len(rounded.as_tuple().digits) > max_digits or (minimum is not None and rounded < minimum) or (
            maximum is not None and rounded > maximum):
        bounds = {}
        if minimum is not None:
            bounds["min"] = str(minimum)
        if maximum is not None:
            bounds["max"] = str(maximum)
        raise QualityError(400, code, f"{field}: valore fuori dai limiti ammessi.", field=field, **bounds)
    return rounded


def parse_day(value, field, *, required=True, not_future=True, default=None):
    if value in (None, ""):
        if required:
            raise QualityError(400, "invalid_date", f"{field}: una data AAAA-MM-GG.", field=field)
        return default
    try:
        day = value if isinstance(value, date) and not isinstance(value, datetime) else parse_date(str(value))
    except ValueError:
        day = None
    if day is None:
        raise QualityError(400, "invalid_date", f"{field}: una data AAAA-MM-GG.", field=field)
    today = timezone.localdate()
    if not_future and day > today:
        raise QualityError(400, "invalid_date", f"{field}: la data non può essere futura.", field=field)
    if day < today - timedelta(days=MAX_BACK_DAYS * 3):
        raise QualityError(400, "invalid_date", f"{field}: data troppo vecchia.", field=field)
    return day


def parse_moment(value, field, *, required=False, default_now=True):
    """A moment from the API: an ISO 8601 date and time (naive: Europe/Rome), or a day (today:
    now; another day: noon); never in the future (two minutes of clock skew), never more than a
    year back (400 ``invalid_date``). Absent: now (``default_now``) or None."""
    now = timezone.now()
    if value in (None, ""):
        if required:
            raise QualityError(400, "invalid_date", f"{field}: data e ora obbligatorie.", field=field)
        return now if default_now else None
    raw = value.strip() if isinstance(value, str) else ""
    try:
        if len(raw) == 10:
            day = parse_date(raw)
            moment = None if day is None else (
                now if day == timezone.localdate() else timezone.make_aware(datetime.combine(day, time(12, 0)))
            )
        else:
            moment = parse_datetime(raw)
            if moment is not None and timezone.is_naive(moment):
                moment = timezone.make_aware(moment)
    except ValueError:
        moment = None
    if moment is None:
        raise QualityError(400, "invalid_date", f"{field}: data e ora ISO 8601.", field=field)
    if moment > now + CLOCK_SKEW:
        raise QualityError(400, "invalid_date", f"{field}: non può essere nel futuro.", field=field)
    if moment < now - timedelta(days=MAX_BACK_DAYS):
        raise QualityError(400, "invalid_date", f"{field}: al massimo un anno fa.", field=field)
    return min(moment, now)


def parse_text(value, field, *, max_length, required=False, multiline=False):
    if value is None:
        value = ""
    if not isinstance(value, str) or "\x00" in value:
        raise QualityError(400, "invalid_value", f"{field}: un testo.", field=field)
    value = value.strip()
    if not multiline:
        value = " ".join(value.split())
    if required and not value:
        raise QualityError(400, "invalid_value", f"{field}: obbligatorio.", field=field)
    if len(value) > max_length:
        raise QualityError(400, "invalid_value", f"{field}: al massimo {max_length} caratteri.", field=field,
                           max_length=max_length)
    return value


def parse_reason(value, *, field="reason", required=True, code="reason_required"):
    reason = value.strip() if isinstance(value, str) else ""
    if not reason and not required:
        return ""
    if len(reason) < REASON_MIN or len(reason) > REASON_MAX:
        raise QualityError(400, code, f"Indica un motivo da {REASON_MIN} a {REASON_MAX} caratteri.", field=field,
                           min_length=REASON_MIN, max_length=REASON_MAX)
    return reason


def parse_bool(value, field):
    if not isinstance(value, bool):
        raise QualityError(400, "invalid_value", f"{field}: vero o falso.", field=field)
    return value


def parse_choice(value, field, choices, *, allow_blank=False):
    allowed = [code for code, _label in choices] if choices and isinstance(choices[0], (tuple, list)) else list(choices)
    if value in (None, "") and allow_blank:
        return ""
    if not isinstance(value, str) or value not in allowed:
        raise QualityError(400, "invalid_value", f"{field}: uno di {', '.join(code for code in allowed if code)}.",
                           field=field, allowed=[code for code in allowed if code])
    return value


def parse_codes(value, field="acknowledge"):
    """A list of warning codes (``acknowledge``): strings, at most 20."""
    if value in (None, ""):
        return set()
    if not isinstance(value, (list, tuple)) or len(value) > 20 or not all(isinstance(item, str) and item for item in value):
        raise QualityError(400, "invalid_value", f"{field}: un elenco di codici.", field=field)
    return {item.strip() for item in value}


def iso(moment):
    return timezone.localtime(moment).isoformat() if moment else None


def day_iso(day):
    return day.isoformat() if day else None


def local_day(moment):
    return timezone.localtime(moment).date() if moment else None


def customer_ref(customer):
    """The owner as the STAFF endpoints show it (None: the mill)."""
    if customer is None:
        return None
    return {"id": customer.id, "customer_number": customer.customer_number, "name": customer.full_name}


def audit_owner(customer_id, customer_number=None) -> dict:
    """The owner as the audit keeps it: ``customer`` or ``mill`` and the customer number."""
    return {"owner": "customer" if customer_id else "mill", "customer_number": customer_number if customer_id else None}


def publish(*, actor=None, **ids):
    """``quality.updated`` with ids only, after the commit (staff_alerts)."""
    staff_alerts.publish(EVENT, actor=actor, **{key: value for key, value in ids.items() if value is not None})
