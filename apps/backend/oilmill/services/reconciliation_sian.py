"""SIAN side of the reconciliation (ADM-4, wave F; docs/specs/amministrazione-sian-pacchetti.md
§1.5 and §9.3 "Riconciliazione"). The fiscal checks never read the SIAN, and these checks never
read payments and documents.

- ``detect(tickets) -> list[Finding]``, for the partite whose milling was completed with oil (from
  ``sian_registry_start_date``):
  - ``MILLING_WITHOUT_SIAN``: no line of its ``batch:<id>:T0A``/``T0B`` key that is not
    ``cancelled``; details ``{batch_id, oil_kg, source_key}`` (the key of its destination: the
    reconciliation's ``create_sian_draft`` is a ``rebuild`` of the partita, its
    ``record_manual_sian`` a manual entry on that key);
  - ``SIAN_OIL_MISMATCH``: what the SIAN has for the milling (the last line sent of each key, a
    cancellation counting 0) differs from the batch's kg, e.g. while a revision is not sent yet;
    details ``{batch_id, oil_kg, registered_kg, operation_id, source_key}`` (``open_sian_line``
    opens ``operation_id``, the head of the key).
- ``oil_registered(ticket_ids) -> dict[int, dict]``: per partita ``{available, source_key,
  operation_id, status, draft_kg, confirmed_kg, exported_kg, accepted_kg}``, the kg of the head of
  its key by state (strings; None when not in that state).

``Finding`` (§1.5): ``{"code", "subject": ("ticket", id), "customer_id", "campaign_id",
"details": {...}}``, with ids, kg and codes only in ``details``.
"""

from decimal import Decimal

from .common import text
from .sian import (
    ACCEPTED,
    ACCEPTED_WITH_ERRORS,
    AWAITING_SECOND,
    CANCEL,
    CANCELLED,
    CONFIRMED,
    DRAFT,
    EXPORTED,
    REJECTED,
)

AVAILABLE = True
SENT = (EXPORTED, ACCEPTED, ACCEPTED_WITH_ERRORS)
MILLING_WITHOUT_SIAN = "MILLING_WITHOUT_SIAN"
SIAN_OIL_MISMATCH = "SIAN_OIL_MISMATCH"


def _lines_of(batch_ids):
    from ..models import SianOperation
    from .sian import sources

    keys = {sources.batch_key(batch_id, mode): batch_id for batch_id in batch_ids for mode in ("T0A", "T0B")}
    lines = {}
    for line in SianOperation.objects.filter(source_key__in=list(keys)).order_by("revision", "id"):
        lines.setdefault(keys[line.source_key], []).append(line)
    return lines


def _batches(tickets):
    from ..models import MillingBatch

    ids = [getattr(ticket, "pk", ticket) for ticket in tickets]
    # wave H (H0-1): the T0A/T0B of the third-party millings; an own one registers B3 (WH-P's checks)
    return {batch.ticket_id: batch for batch in MillingBatch.objects.filter(
        ticket_id__in=ids, completed_at__isnull=False, ticket__account="third_party")}


def detect(tickets) -> list:
    from django.utils import timezone

    from ..models import AdminPolicy, Campaign, MillingBatch
    from .sian import sources

    tickets = {getattr(ticket, "pk", ticket): ticket for ticket in tickets}
    if not tickets:
        return []
    policy = AdminPolicy.objects.filter(pk=1).first() or AdminPolicy()
    start = policy.sian_registry_start_date
    batches = _batches(tickets.values())
    lines_by_batch = _lines_of([batch.id for batch in batches.values()])
    customers = dict(
        MillingBatch.objects.filter(pk__in=[batch.id for batch in batches.values()]).values_list("id", "ticket__customer_id")
    )
    findings = []
    for ticket_id, batch in batches.items():
        oil_kg = sources.batch_oil_kg(batch)
        if oil_kg is None or oil_kg <= 0:
            continue
        day = timezone.localtime(batch.completed_at).date()
        if start is not None and day < start:
            continue
        mode = "T0B" if batch.sian_mode == MillingBatch.SIAN_MODE_T0B else "T0A"
        key = sources.batch_key(batch.id, mode)
        lines = lines_by_batch.get(batch.id, [])
        common = {"subject": ("ticket", ticket_id), "customer_id": customers.get(batch.id),
                  "campaign_id": Campaign.for_date(day).id}
        if not [line for line in lines if line.status != CANCELLED]:
            findings.append({"code": MILLING_WITHOUT_SIAN, **common,
                             "details": {"batch_id": batch.id, "oil_kg": text(oil_kg), "source_key": key}})
            continue
        registered, any_sent = Decimal("0.00"), False
        for source_key in {line.source_key for line in lines}:
            sent = [line for line in lines if line.source_key == source_key and line.status in SENT]
            if sent:
                any_sent = True
                last = sent[-1]
                if last.action != CANCEL:
                    registered += last.oil_kg or Decimal("0.00")
        if any_sent and registered != oil_kg:
            head = [line for line in lines if line.source_key == key] or lines
            findings.append({"code": SIAN_OIL_MISMATCH, **common,
                             "details": {"batch_id": batch.id, "oil_kg": text(oil_kg), "registered_kg": text(registered),
                                         "operation_id": head[-1].id, "source_key": key}})
    return findings


BUCKETS = {
    DRAFT: "draft_kg", AWAITING_SECOND: "confirmed_kg", CONFIRMED: "confirmed_kg", EXPORTED: "exported_kg",
    ACCEPTED: "accepted_kg", ACCEPTED_WITH_ERRORS: "accepted_kg",
}


def oil_registered(ticket_ids) -> dict:
    from ..models import MillingBatch
    from .sian import sources

    batches = _batches(ticket_ids)
    lines_by_batch = _lines_of([batch.id for batch in batches.values()])
    result = {}
    for ticket_id, batch in batches.items():
        mode = "T0B" if batch.sian_mode == MillingBatch.SIAN_MODE_T0B else "T0A"
        key = sources.batch_key(batch.id, mode)
        lines = [line for line in lines_by_batch.get(batch.id, []) if line.source_key == key]
        row = {"available": True, "source_key": key, "operation_id": None, "status": None, "draft_kg": None,
               "confirmed_kg": None, "exported_kg": None, "accepted_kg": None}
        if lines:
            head = lines[-1]
            row.update({"operation_id": head.id, "status": head.status})
            for line in lines:
                bucket = BUCKETS.get(line.status)
                if bucket is not None and line.status not in (REJECTED, CANCELLED):
                    row[bucket] = text(Decimal("0.00") if line.action == CANCEL else line.oil_kg)
        result[ticket_id] = row
    return result
