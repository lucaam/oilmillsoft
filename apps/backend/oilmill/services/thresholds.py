"""Legal thresholds in force on a day (wave E, E0; docs/specs/amministrazione-sian-pacchetti.md §1.3
and §2 E0, fase-2-pagamenti-e-limiti.md §2.3).

``value(code, on=None)`` is the ``Decimal`` of the ``RegulatoryThreshold`` row of ``code`` with
the latest ``valid_from`` not after ``on`` (default: today, Europe/Rome), among the rows still
valid on that day (``valid_to`` empty or not before it). No row: ``ThresholdMissing``, never a
silent default. The rows are seeded by migration 0061 and versioned by the superuser (ADM-1's
API): a change of the law is a new row with its date, so a past operation keeps the value it
was checked against.

The callers (ADM-1, WP-PAG+ADM-5, ADM-4, ADM-6) quantize the value for their quantity; a
policy may be stricter than the law (``AdminPolicy``), never looser.
"""

from datetime import datetime
from decimal import Decimal

from django.db.models import Q
from django.utils import timezone

from ..models import RegulatoryThreshold

CASH_LIMIT = "CASH_LIMIT"
FASCICOLO_SELF_USE_MAX = "FASCICOLO_SELF_USE_MAX"
MONTHLY_REG_MAX = "MONTHLY_REG_MAX"
AGRI_EXEMPT_TURNOVER = "AGRI_EXEMPT_TURNOVER"
SIAN_REG_DAYS = "SIAN_REG_DAYS"
# the term for the mills in an area without broadband (guida v6 §7.3; AdminPolicy.sian_no_broadband,
# domain review B3, seeded by migration 0072)
SIAN_REG_DAYS_NO_BROADBAND = "SIAN_REG_DAYS_NO_BROADBAND"
B2B_TERMS_DAYS = "B2B_TERMS_DAYS"
B2B_TERMS_AGREEMENT_OVER = "B2B_TERMS_AGREEMENT_OVER"
# the VAT rate of a price list item without its own (review C2, percent): the rate of the good
# produced (DPR 633/72 art. 16 c. 3), seeded at 4 % by migration 0077, to be confirmed by the
# commercialista
DEFAULT_VAT_RATE = "DEFAULT_VAT_RATE"
CODES = (
    CASH_LIMIT,
    FASCICOLO_SELF_USE_MAX,
    MONTHLY_REG_MAX,
    AGRI_EXEMPT_TURNOVER,
    SIAN_REG_DAYS,
    SIAN_REG_DAYS_NO_BROADBAND,
    B2B_TERMS_DAYS,
    B2B_TERMS_AGREEMENT_OVER,
    DEFAULT_VAT_RATE,
)


class ThresholdMissing(LookupError):
    """No threshold ``code`` in force on ``day``: a configuration error to fix, never a 0."""

    def __init__(self, code, day):
        super().__init__(f"Soglia normativa {code} non definita al {day.isoformat()}.")
        self.code = code
        self.day = day


def _day(on):
    if on is None:
        return timezone.localdate()
    if isinstance(on, datetime):
        return timezone.localtime(on).date() if timezone.is_aware(on) else on.date()
    return on


def in_force(code, *, on=None):
    """The ``RegulatoryThreshold`` row of ``code`` in force on ``on`` (date or datetime;
    default today), or ``ThresholdMissing``."""
    day = _day(on)
    row = (
        RegulatoryThreshold.objects.filter(code=code, valid_from__lte=day)
        .filter(Q(valid_to__isnull=True) | Q(valid_to__gte=day))
        .order_by("-valid_from")
        .first()
    )
    if row is None:
        raise ThresholdMissing(code, day)
    return row


def value(code, *, on=None) -> Decimal:
    """The value of threshold ``code`` in force on ``on`` (default today), as stored
    (4 decimals); ``ThresholdMissing`` when there is none."""
    return in_force(code, on=on).value
