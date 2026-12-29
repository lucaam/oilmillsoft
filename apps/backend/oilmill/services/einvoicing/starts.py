"""Where the numbering continues from another program: the last number and date of a series (the
e-invoice series, the DDT) in a year, declared once before its first document, and the last
progressive of the files sent to the SdI, only forward (art. 21 c. 2 lett. b DPR 633/72: one
progressive per series and year; the SdI refuses a file name already used).
"""

from django.db import transaction
from django.utils import timezone

from ...models import AppConfiguration, Counter, DeliveryNote, EInvoice, EInvoiceSeries
from ...permissions import has_capability
from .. import delivery_notes, numbering
from ..audit import record as audit
from ..common import day_iso, user_or_none
from .common import MEMBER_SERIES, EInvoiceError, parse_day, reason_text, sees_member_invoices
from .fatturapa import ALPHABET, file_name, progressive_text
from .parties import transmitter

DDT_SERIES = "DDT"
CAPABILITY = "einvoicing.policy"
REASON_MAX_LENGTH = 300
MAX_START_NUMBER = 10**7
PROGRESSIVE_KEY = "einvoice:progressive"


def _key(series, year):
    return delivery_notes.key(year) if series == DDT_SERIES else f"einvoice:{series}:{year}"


def _series(value, user=None):
    code = value.strip().upper() if isinstance(value, str) else ""
    # the members' series says whether invoices on their behalf exist: unknown to who does not see them
    hidden = user is not None and code == MEMBER_SERIES and not sees_member_invoices(user)
    if hidden or (code != DDT_SERIES and not EInvoiceSeries.objects.filter(code=code).exists()):
        raise EInvoiceError(400, "invalid_series", "Serie non valida.", field="series")
    return code


def _year(value):
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value)
    if not isinstance(value, int) or isinstance(value, bool) or not 2000 <= value <= timezone.localdate().year + 1:
        raise EInvoiceError(400, "invalid_year", "Anno non valido.", field="year")
    return value


def _in_use(series, year, counter):
    if counter is not None and counter.value:
        return True
    if series == DDT_SERIES:
        return DeliveryNote.objects.filter(year=year).exists()
    return EInvoice.objects.filter(series__code=series, year=year, number__isnull=False).exists()


def _start_payload(series, year, counter, *, user, in_use):
    return {"series": series, "year": year, "last_number": counter.start_number if counter else None,
            "last_date": day_iso(counter.start_date) if counter else None,
            "reason": counter.start_reason if counter else "",
            "editable": not in_use and has_capability(user, CAPABILITY)}


def series_start(series, year, *, user):
    """What was declared for ``series`` in ``year``; ``editable`` only before its first document."""
    series, year = _series(series, user), _year(year)
    counter = Counter.objects.filter(key=_key(series, year)).first()
    return _start_payload(series, year, counter, user=user, in_use=_in_use(series, year, counter))


def set_series_start(data, *, actor):
    data = data if isinstance(data, dict) else {}
    series, year = _series(data.get("series")), _year(data.get("year"))
    number = data.get("last_number")
    if isinstance(number, str) and number.strip().isdigit():
        number = int(number)
    if not isinstance(number, int) or isinstance(number, bool) or not 0 <= number <= MAX_START_NUMBER:
        raise EInvoiceError(400, "invalid_number", "Numero non valido.", field="last_number")
    day = None
    if number:
        day = parse_day(data.get("last_date"), "last_date")
        if day.year != year:
            raise EInvoiceError(400, "start_date_outside_year", "La data dell'ultimo documento è di un altro anno.",
                                field="last_date")
    reason = reason_text(data.get("reason"), maximum=REASON_MAX_LENGTH)
    with transaction.atomic():
        # the counter is the last lock of §1.4: a generation holds it while it numbers, so the
        # check below sees its document once it commits
        counter = numbering.lock(_key(series, year))
        if _in_use(series, year, counter):
            raise EInvoiceError(409, "series_in_use", "La serie ha già documenti in quest'anno.", series=series,
                                year=year)
        before = {"last_number": counter.start_number, "last_date": day_iso(counter.start_date)}
        counter.start_number, counter.start_date = number or None, day
        counter.start_reason, counter.start_set_by, counter.start_set_at = reason, user_or_none(actor), timezone.now()
        counter.save(update_fields=["start_number", "start_date", "start_reason", "start_set_by", "start_set_at",
                                    "updated_at"])
        audit("einvoice.series_start_set", {"series": series, "year": year, "last_number": number or None,
                                            "last_date": day_iso(day), "reason": reason},
              actor=actor, before=before)
    return _start_payload(series, year, counter, user=actor, in_use=False)


def last_declared(series_code, year):
    """``(number_text, date)`` of the last document declared for an e-invoice series in ``year``, or None."""
    start = numbering.declared_start(_key(series_code, year))
    if start is None or start[1] is None:
        return None
    return f"{series_code}/{start[0]}", start[1]


# --- the progressive of the files -------------------------------------------------------------


def _progressive_payload(value, *, user):
    sender = transmitter(AppConfiguration.get_current())
    following = progressive_text(value + 1)
    return {"last_progressive": progressive_text(value) if value else None, "next_progressive": following,
            "next_name": file_name(sender["country"], sender["code"], following),
            "editable": has_capability(user, CAPABILITY)}


def progressive(*, user):
    value = Counter.objects.filter(key=PROGRESSIVE_KEY).values_list("value", flat=True).first() or 0
    return _progressive_payload(value, user=user)


def _progressive_value(value):
    text = value.strip().upper() if isinstance(value, str) else ""
    if len(text) != 5 or any(char not in ALPHABET for char in text):
        raise EInvoiceError(400, "invalid_progressive", "Il progressivo ha 5 caratteri, cifre o lettere maiuscole.",
                            field="last_progressive")
    return int(text, 36)


def set_progressive(data, *, actor):
    data = data if isinstance(data, dict) else {}
    value = _progressive_value(data.get("last_progressive"))
    reason = reason_text(data.get("reason"), maximum=REASON_MAX_LENGTH)
    with transaction.atomic():
        counter = numbering.lock(PROGRESSIVE_KEY)
        # the SdI refuses a file name already sent: the progressive only moves forward
        if value <= counter.value:
            raise EInvoiceError(400, "progressive_not_increasing", "Il progressivo può solo aumentare.",
                                field="last_progressive", last_progressive=progressive_text(counter.value))
        before = progressive_text(counter.value)
        counter.value = value
        counter.start_reason, counter.start_set_by, counter.start_set_at = reason, user_or_none(actor), timezone.now()
        counter.save(update_fields=["value", "start_reason", "start_set_by", "start_set_at", "updated_at"])
        audit("einvoice.progressive_set", {"last_progressive": progressive_text(value), "reason": reason}, actor=actor,
              before={"last_progressive": before})
    return _progressive_payload(value, user=actor)
