"""Race-free numbering backed by the Counter table.

``allocate`` locks the counter row (SELECT ... FOR UPDATE) and never returns a value below
``floor + 1`` nor below the start an administrator declared (``start_number``, the last number of
the previous program): imported or typed numbers keep the sequence consistent.
"""

import re

from django.db import IntegrityError, transaction
from django.db.models import Max

from ..models import Counter, Customer, QueueTicket

POSITION_KEY = "queue-position"
CUSTOMER_KEY = "customer"


def lock(key: str) -> Counter:
    """The counter row ``key``, created when missing, FOR UPDATE (the caller's transaction)."""
    try:
        with transaction.atomic():
            counter, _ = Counter.objects.select_for_update().get_or_create(key=key)
    except IntegrityError:  # created concurrently: lock the existing row
        counter = Counter.objects.select_for_update().get(key=key)
    return counter


def allocate(key: str, floor: int = 0) -> int:
    with transaction.atomic():
        counter = lock(key)
        value = max(counter.value, counter.start_number or 0, floor) + 1
        counter.value = value
        counter.save(update_fields=["value", "updated_at"])
        return value


def declared_start(key: str):
    """``(start_number, start_date)`` an administrator declared for ``key``, or None (read without a lock)."""
    row = Counter.objects.filter(key=key, start_number__isnull=False).values_list("start_number", "start_date").first()
    return tuple(row) if row else None


def queue_key(campaign) -> str:
    return f"queue:{campaign.label}"


def next_queue_number(campaign) -> int:
    floor = QueueTicket.objects.filter(campaign=campaign).aggregate(m=Max("queue_number"))["m"] or 0
    return allocate(queue_key(campaign), floor=floor)


def next_position() -> int:
    floor = QueueTicket.objects.aggregate(m=Max("position"))["m"] or 0
    return allocate(POSITION_KEY, floor=floor)


# Counters are bigint: longer digit runs (e.g. a 19-digit code typed as customer number)
# are not sequence numbers and must not push the floor out of range.
MAX_SEQUENCE_NUMBER = 10**15


def _numeric(value):
    match = re.search(r"(\d+)", str(value or ""))
    if not match:
        return None
    number = int(match.group(1))
    return number if number < MAX_SEQUENCE_NUMBER else None


def _customer_floor() -> int:
    numbers = [n for n in (_numeric(v) for v in Customer.objects.values_list("customer_number", flat=True)) if n is not None]
    legacy = Customer.objects.aggregate(m=Max("legacy_id"))["m"] or 0
    return max(numbers + [int(legacy)], default=0)


def next_customer_number() -> str:
    """Allocate the next customer number (explicit numbers typed by users raise the floor)."""
    return str(allocate(CUSTOMER_KEY, floor=_customer_floor()))


def peek_customer_number() -> str:
    """The number ``next_customer_number`` would return now, without allocating it (form preview)."""
    current = Counter.objects.filter(key=CUSTOMER_KEY).values_list("value", flat=True).first() or 0
    return str(max(current, _customer_floor()) + 1)
