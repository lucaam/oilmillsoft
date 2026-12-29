"""Shared helpers of the e-invoicing package: the error, the decimals and the parsers.

Amounts are ``Decimal`` at the cent (HALF_UP), the unit prices of the FatturaPA up to 8 decimals
(``PrezzoUnitario``), quantities at 3 decimals in the database and printed with at least 2 in the
file, rates at the cent. The API gives them as strings.
"""

from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.utils import timezone
from django.utils.dateparse import parse_date

from ...errors import DomainError
from ...models import EInvoice
from ...permissions import has_capability

GRAM = Decimal("0.001")
PRICE_STEP = Decimal("0.00000001")  # PrezzoUnitario: Amount8DecimalType
ZERO = Decimal("0.00")
HUNDRED = Decimal("100")
MAX_AMOUNT = Decimal("9999999999.99")
MAX_QUANTITY = Decimal("99999999999.999")
MAX_UNIT_PRICE = Decimal("9999999999.99999999")
REASON_MIN_LENGTH = 10
REASON_MAX_LENGTH = 200
# the series of the invoices on a member's behalf (art. 34 c. 7 DPR 633/72), seen only by cooperative.settlement
MEMBER_SERIES = "AS"
MEMBER_CAPABILITY = "cooperative.settlement"


def sees_member_invoices(user) -> bool:
    """The one rule of the invoices on a member's behalf (``source`` member_settlement, whatever their series): they
    name the members' settlements, seen only with ``cooperative.settlement`` (GDPR art. 5 c. 1 lett. c)."""
    return has_capability(user, MEMBER_CAPABILITY)


def visible_fiscal_documents(queryset, user):
    """The fiscal documents of ``queryset`` ``user`` sees: those of an invoice on a member's behalf hidden as absent."""
    if sees_member_invoices(user):
        return queryset
    # a subquery, not a join: the callers lock the documents (FOR UPDATE refuses an outer join)
    members = EInvoice.objects.filter(source=EInvoice.SOURCE_MEMBER_SETTLEMENT, fiscal_document__isnull=False)
    return queryset.exclude(pk__in=members.values("fiscal_document_id"))


class EInvoiceError(DomainError):
    """A refused e-invoicing operation: HTTP ``status``, a stable ``code`` and ``extra`` data (ids, codes, field names, amounts as strings: never
    a name or a tax code). The views answer ``{"detail", "code", **extra}``."""

    default_detail = "Operazione sulla fattura elettronica non consentita."


def price_text(value):
    return None if value is None else str(Decimal(value).quantize(PRICE_STEP, rounding=ROUND_HALF_UP))


def quantity_text(value):
    return None if value is None else str(Decimal(value).quantize(GRAM, rounding=ROUND_HALF_UP))


def iso(value):
    if value is None:
        return None
    if isinstance(value, date) and not hasattr(value, "hour"):
        return value.isoformat()
    return timezone.localtime(value).isoformat()


def parse_decimal(value, field, *, places, minimum=None, maximum=None, required=True, code="invalid_decimal"):
    """A decimal of at most ``places`` decimals: 400 ``invalid_decimal`` otherwise, or outside
    ``minimum``/``maximum``. None when absent and not ``required``."""
    if value is None or value == "":
        if required:
            raise EInvoiceError(400, code, "Valore mancante.", field=field)
        return None
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        raise EInvoiceError(400, code, "Valore non valido.", field=field)
    try:
        number = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        raise EInvoiceError(400, code, "Valore non valido.", field=field) from None
    if not number.is_finite():
        raise EInvoiceError(400, code, "Valore non valido.", field=field)
    step = Decimal(1).scaleb(-places)
    try:
        rounded = number.quantize(step, rounding=ROUND_HALF_UP)
    except InvalidOperation:
        raise EInvoiceError(400, code, "Valore troppo grande.", field=field) from None
    if rounded != number:
        raise EInvoiceError(400, code, f"Al massimo {places} decimali.", field=field, places=places)
    if (minimum is not None and rounded < minimum) or (maximum is not None and rounded > maximum):
        raise EInvoiceError(400, code, "Valore fuori dall'intervallo ammesso.", field=field)
    return rounded


def parse_day(value, field, *, default=None, allow_future=False):
    """An ISO date; ``default`` when absent; 400 ``invalid_date``, or ``date_in_future`` when it is
    after today (Europe/Rome) and the future is not allowed."""
    if value is None or value == "":
        if default is not None:
            return default
        raise EInvoiceError(400, "invalid_date", "Data mancante.", field=field)
    if isinstance(value, date):
        day = value
    else:
        try:
            day = parse_date(str(value).strip())
        except ValueError:
            day = None
    if day is None:
        raise EInvoiceError(400, "invalid_date", "Data non valida (AAAA-MM-GG).", field=field)
    if not allow_future and day > timezone.localdate():
        raise EInvoiceError(400, "date_in_future", "La data non può essere futura.", field=field)
    return day


def parse_id(value, field):
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value)
    if not isinstance(value, int) or isinstance(value, bool) or value < 1:
        raise EInvoiceError(400, "invalid_id", "Identificativo non valido.", field=field)
    return value


def optional_text(value, field, maximum, *, code="invalid_text"):
    if value is None:
        return ""
    if not isinstance(value, str):
        raise EInvoiceError(400, code, "Testo non valido.", field=field)
    value = value.strip()
    if len(value) > maximum:
        raise EInvoiceError(400, code, f"Al massimo {maximum} caratteri.", field=field, max_length=maximum)
    return value


def reason_text(value, *, field="reason", code="reason_required", maximum=REASON_MAX_LENGTH):
    reason = value.strip() if isinstance(value, str) else ""
    if len(reason) < REASON_MIN_LENGTH:
        raise EInvoiceError(400, code, f"Scrivi un motivo di almeno {REASON_MIN_LENGTH} caratteri.", field=field,
                            min_length=REASON_MIN_LENGTH)
    if len(reason) > maximum:
        raise EInvoiceError(400, "reason_too_long", f"Il motivo supera i {maximum} caratteri.", field=field)
    return reason
