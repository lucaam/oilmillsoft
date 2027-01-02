"""The life of the lines of a source key. ``sync`` brings them in line with their fact: a draft
follows it, a confirmation that changes is dropped, a line sent gets a revision (``update``) or a
``cancel`` with the original's quantities; the office's fields (document, notes, the category of a
load, the date of a T0A/T0B) are kept. ``registration_seq`` comes at the first confirmation
(``numbering.allocate``, the last lock). Locks: every row of the keys by increasing id."""

import hashlib
import logging
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Max, Q
from django.utils import timezone

from ...models import (
    AdminPolicy,
    BottlingRun,
    Campaign,
    DeliveryNote,
    MillingBatch,
    OilClassification,
    OilSettlement,
    SianOperation,
    SianOperationCode,
    TankMovement,
)
from .. import numbering, staff_alerts
from ..audit import record as audit
from ..common import start_of, text, user_or_none
from . import (
    AWAITING_SECOND,
    CANCEL,
    CANCELLED,
    CATEGORY_CHANGE_CODES,
    CONFIRMED,
    DATE_EDITABLE_CODES,
    DRAFT,
    INSERT,
    OPEN_STATUSES,
    REJECTED,
    SENT_STATUSES,
    UPDATE,
    SianError,
    ledger,
    normalize_category,
    sources,
)

logger = logging.getLogger(__name__)
TM = TankMovement
MISSING = object()

# the values at the end of a transfer or a change and the fields of the DOP/IGP oil
END_FIELDS = ("is_organic_end", "origin_code_end", "origin_specific_end")
DOP_FIELDS = sources.DOP_FIELD_NAMES
# what a revision copies from the line it follows
COPY_FIELDS = (
    "code_id", "operation_date", "campaign_id", "customer_id", "is_third_party", "tank_id", "tank_to_id", "bottling_run_id",
    "delivery_note_id", "ticket_id", "milling_batch_id", "tank_movement_id", "settlement_id", "olives_kg", "oil_kg",
    "oil_liters", "pomace_kg", "category", "category_end", "certification", "is_organic", "origin_code", "origin_specific",
    *END_FIELDS, "cold_extraction", "first_cold_pressing", *DOP_FIELDS, "document_type", "document_number", "document_date",
    "notes", "needs_code", "category_analysis_id",
    # the "committente" of a triangulation of the own account (guida v6 p. 83)
    "principal_customer_id",
)
# what the SIAN receives of a line: two lines with the same payload register the same thing
PAYLOAD_FIELDS = (
    "code_id", "operation_date", "customer_id", "is_third_party", "tank_id", "tank_to_id", "bottling_run_id", "delivery_note_id",
    "olives_kg", "oil_kg", "oil_liters", "pomace_kg", "category", "category_end", "certification", "is_organic", "origin_code",
    "origin_specific", *END_FIELDS, "cold_extraction", "first_cold_pressing", *DOP_FIELDS, "document_type", "document_number",
    "document_date", "notes", "principal_customer_id",
)
LINK_FIELDS = (
    "customer_id", "principal_customer_id", "is_third_party", "tank_id", "tank_to_id", "bottling_run_id", "delivery_note_id",
    "ticket_id", "milling_batch_id", "tank_movement_id", "settlement_id",
)
DERIVED_FIELDS = ("olives_kg", "oil_kg", "oil_liters", "pomace_kg", "certification", "is_organic", "origin_code", "origin_specific",
                  *END_FIELDS)

REASON_DEFAULT_CHANGE = "Dati della sorgente cambiati"
REASON_DEFAULT_GONE = "Fatto non più presente nel gestionale"
REASON_REINSERT = "Fatto di nuovo presente dopo l'annullamento"
LITER_MILLI = Decimal("0.001")
# the key of ``content_snapshot`` that keeps an entry by hand until its second confirmation (review.record_manual)
MANUAL_PENDING = "manual_pending"
# the fields of ``content`` compared only when the snapshot has them: a confirmation taken before they were in it holds
SNAPSHOT_SINCE = frozenset({"subject_digest"})
RELATED = ("customer", "principal_customer", "tank", "tank_to")


# --- small helpers -----------------------------------------------------------------------------


def policy_now():
    return AdminPolicy.get_current()


def code_row(code, on):
    """The SianOperationCode ``code`` valid on ``on`` (else its latest version), None if unknown."""
    rows = SianOperationCode.objects.filter(code=code).order_by("-valid_from")
    valid = rows.filter(valid_from__lte=on).filter(Q(valid_to__isnull=True) | Q(valid_to__gte=on)).first()
    return valid or rows.first()


def registration_term(day) -> int:
    from ..stock import registration_days  # services.stock imports the hooks, which import this package

    return registration_days(day)


def due_for(line, *, today=None):
    """A registration of a fact the SIAN does not hold (``insert``, also a new
    revision after a rejection or a cancellation) is due on the day of the fact + the term; an
    update or a cancellation of a registered line on its creation day + the term."""
    if line.action == INSERT:
        return line.operation_date + timedelta(days=registration_term(line.operation_date))
    created = timezone.localdate(line.created_at) if line.created_at else (today or timezone.localdate())
    return created + timedelta(days=registration_term(created))


def manual_pending(line):
    """The entry by hand of ``line`` awaiting a second user (four eyes): ``{sian_operation_number, operation_date, reason}``."""
    snapshot = line.content_snapshot if isinstance(line.content_snapshot, dict) else {}
    return snapshot.get(MANUAL_PENDING)


def at_sian(line) -> bool:
    """Whether the SIAN holds ``line``: sent, or entered by hand on the portal and awaiting its second confirmation."""
    return line.status in SENT_STATUSES or manual_pending(line) is not None


def is_discarded(line) -> bool:
    """A line the office discarded (``discard``): cancelled with its marker, never brought back."""
    return line.status == CANCELLED and isinstance(line.content_snapshot, dict) and "discarded" in line.content_snapshot


def payload(line) -> tuple:
    return tuple(getattr(line, field) for field in PAYLOAD_FIELDS)


def _iso(value):
    return value.isoformat() if value is not None else None


def same_content(current, snapshot) -> bool:
    """Whether ``current`` (``content`` now) is the ``snapshot`` of the confirmation: a field the
    snapshot does not have (taken before it existed) matches its empty value."""
    if not isinstance(snapshot, dict):
        return False
    for key, value in current.items():
        if key in snapshot:
            if snapshot[key] != value:
                return False
        elif key not in SNAPSHOT_SINCE and value not in (None, "", False):
            return False
    return True


def subject_digest(line) -> str:
    """A digest of what the file names of the line's subjects and tanks: CUAA, SIAN subject code, tank code."""
    from ..compliance import effective_cuaa

    parts = []
    for customer in (line.customer if line.customer_id else None, line.principal_customer if line.principal_customer_id else None):
        parts.extend((effective_cuaa(customer), customer.sian_subject_code or "") if customer is not None else ("", ""))
    parts.extend(tank.sian_code or "" if tank is not None else "" for tank in (line.tank if line.tank_id else None,
                                                                             line.tank_to if line.tank_to_id else None))
    # the snapshot compares them without keeping a tax code (the file reads them at the export)
    return hashlib.sha256("\x1f".join(parts).encode()).hexdigest()


def content(line) -> dict:
    """The exported fields of a line (ids, codes, dates and decimal strings): ``content_snapshot``
    at the confirmation, compared with the source at the export (``source_unchanged``)."""
    code = line.code.code if line.code_id else ""
    return {
        "action": line.action,
        "revision": line.revision,
        "code": code,
        "operation_date": line.operation_date.isoformat() if line.operation_date else None,
        "customer_id": line.customer_id,
        "principal_customer_id": line.principal_customer_id,
        "is_third_party": bool(line.is_third_party),
        "tank_id": line.tank_id,
        "tank_to_id": line.tank_to_id,
        "bottling_run_id": line.bottling_run_id,
        "delivery_note_id": line.delivery_note_id,
        "olives_kg": text(line.olives_kg),
        "oil_kg": text(line.oil_kg),
        "oil_liters": text(line.oil_liters),
        "pomace_kg": text(line.pomace_kg),
        "category": line.category,
        "category_end": line.category_end,
        "certification": line.certification,
        "is_organic": bool(line.is_organic),
        "origin_code": line.origin_code,
        "origin_specific": line.origin_specific,
        "is_organic_end": line.is_organic_end,
        "origin_code_end": line.origin_code_end,
        "origin_specific_end": line.origin_specific_end,
        "cold_extraction": bool(line.cold_extraction),
        "first_cold_pressing": bool(line.first_cold_pressing),
        "harvest_date": _iso(line.harvest_date),
        "harvest_time": _iso(line.harvest_time),
        "milling_date": _iso(line.milling_date),
        "milling_time": _iso(line.milling_time),
        "vintage": line.vintage,
        "collar_series_from": line.collar_series_from,
        "collar_series_to": line.collar_series_to,
        "package_capacity_liters": None if line.package_capacity_liters is None
        else str(Decimal(line.package_capacity_liters).quantize(LITER_MILLI)),
        "certificate_date": _iso(line.certificate_date),
        "certificate_number": line.certificate_number,
        "document_type": line.document_type,
        "document_number": line.document_number,
        "document_date": line.document_date.isoformat() if line.document_date else None,
        "notes": line.notes,
        "correction_reason": line.correction_reason,
        "corrects_id": line.corrects_id,
        "subject_digest": subject_digest(line),
    }


def audit_data(line) -> dict:
    """What the audit keeps of a line: ids, codes, states, dates, kg and litres; the customer by
    their number only, never a name, a CUAA or a free text but the reasons."""
    customer_number = None
    if line.customer_id:
        customer_number = getattr(line.customer, "customer_number", None)
    return {
        "operation_id": line.id,
        "source_key": line.source_key,
        "revision": line.revision,
        "action": line.action,
        "status": line.status,
        "code": line.code.code if line.code_id else None,
        "operation_date": line.operation_date.isoformat() if line.operation_date else None,
        "due_date": line.due_date.isoformat() if line.due_date else None,
        "customer_number": customer_number,
        "ticket_id": line.ticket_id,
        "tank_id": line.tank_id,
        "tank_to_id": line.tank_to_id,
        "bottling_run_id": line.bottling_run_id,
        "delivery_note_id": line.delivery_note_id,
        "olives_kg": text(line.olives_kg),
        "oil_kg": text(line.oil_kg),
        "oil_liters": text(line.oil_liters),
        "pomace_kg": text(line.pomace_kg),
        "category": line.category,
        "registration_seq": line.registration_seq,
    }


def publish(operation_ids, *, actor=None):
    ids = sorted({operation_id for operation_id in operation_ids if operation_id})
    if ids:
        staff_alerts.publish("sian.updated", actor=actor, operation_ids=ids)


def allocate_seq(line):
    """The internal progressive of the register, once: under the counter's lock, the last."""
    if line.registration_seq is None:
        floor = SianOperation.objects.aggregate(top=Max("registration_seq"))["top"] or 0
        line.registration_seq = numbering.allocate(SianOperation.REGISTRATION_COUNTER, floor=floor)
    return line.registration_seq


def clear_confirmation(line):
    line.confirmed_by = None
    line.confirmed_at = None
    line.second_confirmed_by = None
    line.second_confirmed_at = None
    line.content_snapshot = None


# --- applying a source -------------------------------------------------------------------------


def apply_spec(line, spec, *, creating=False) -> set:
    """Put the source's fields on ``line`` (unsaved); returns the names of the fields changed.
    The office's fields are kept (module doc)."""
    before = {field: getattr(line, field) for field in COPY_FIELDS}
    for field in LINK_FIELDS:
        setattr(line, field, spec[field])
    for field in DERIVED_FIELDS:
        setattr(line, field, spec[field])
    code = spec["code"]
    # the date: the fact's, but for the T0A/T0B the office may move it within the milling's bounds
    bounds = spec["date_bounds"]
    if code in DATE_EDITABLE_CODES and not creating and line.operation_date is not None and bounds is not None \
            and bounds[0] <= line.operation_date <= bounds[1]:
        pass
    else:
        line.operation_date = spec["operation_date"]
    if spec["needs_code"]:
        if creating or line.code_id is None:
            line.code = None
            line.needs_code = True
    else:
        row = code_row(code, line.operation_date)
        if row is None:  # a code removed from the table: chosen by hand
            line.code = None
            line.needs_code = True
        else:
            line.code = row
            line.needs_code = False
    mode = spec["category_mode"]
    old_category = line.category
    if mode == "load":
        # the office's; a load of a partita's oil (C4) follows its T0A/T0B while both are drafts
        follows = spec["category_follows"] and line.status == DRAFT and line.action != CANCEL and spec["category"]
        if creating or not line.category or follows:
            line.category = normalize_category(spec["category"])
    elif mode == "fixed" or spec["category"]:
        # derived from the register's stock; "" (only the base, no category known): the office's
        line.category = normalize_category(spec["category"])
    if line.category != old_category:
        line.category_analysis_id = None  # it proved the category the office chose, not the source's
    if spec["category_end_follows"]:
        # a transfer or a mix keeps the category, unless the office changed the end where the code
        # allows it (T12, M1/M2 may change the category: guida v6 pp. 69, 79)
        changeable = ledger.code_of(line) in CATEGORY_CHANGE_CODES
        if creating or not changeable or not line.category_end or line.category_end == old_category:
            line.category_end = line.category
    elif mode == "fixed" and spec["category_end"]:
        line.category_end = normalize_category(spec["category_end"])  # a classification's end
    elif creating:
        line.category_end = normalize_category(spec["category_end"])
    # the fields of the DOP/IGP oil: what the source knows fills what is still empty (the office
    # completes or corrects the rest)
    for field, value in (spec.get("dop") or {}).items():
        if value is not None and (creating or getattr(line, field) in (None, "")):
            setattr(line, field, value)
    # the document: the source's default at the creation; afterwards only a real document of the
    # source (a DDT, the customer's DDT of the olives) replaces the office's, and a document the
    # source lost (a DDT voided) goes
    if creating or spec["document_number"]:
        line.document_type = spec["document_type"]
        line.document_number = spec["document_number"]
        line.document_date = spec["document_date"]
    elif (line.document_type, line.document_number) in spec["documents_removed"]:
        line.document_type = spec["document_type"]
        line.document_number = spec["document_number"]
        line.document_date = spec["document_date"]
    if creating or (not line.notes and spec["notes"]):
        line.notes = spec["notes"]
    _apply_cold(line, spec, creating=creating)
    line.campaign = Campaign.for_date(line.operation_date)
    # the register's order only: the SIAN never receives it, so it never makes a revision nor drops a confirmation
    line.fact_at = spec["moment"]
    changed = {field for field in COPY_FIELDS if getattr(line, field) != before[field]}
    return changed


def _apply_cold(line, spec, *, creating):
    """The "a freddo" flags of a T0A/T0B (services.quality_cold). A new line takes the
    suggestion of its milling; a ``draft`` takes it again when the eligibility was recomputed
    (``refresh``); otherwise the office's flags stay, but a flag the milling no longer allows goes
    (a confirmation is invalidated, a line sent gets a revision)."""
    cold = spec.get("cold")
    if not cold:
        return
    if creating or (cold.get("refresh") and line.status == DRAFT and line.action != CANCEL):
        for field, value in cold["suggested"].items():
            setattr(line, field, bool(value))
        return
    for field, allowed in cold["allowed"].items():
        if getattr(line, field) and not allowed:
            setattr(line, field, False)


def _new_line(spec, *, actor, revision=0, action=INSERT, corrects=None, reason="", base=None):
    """A new line (unsaved) from ``spec`` (or, for a cancellation, from ``base``'s fields)."""
    line = SianOperation(source_key=spec["source_key"] if spec else base.source_key, revision=revision, action=action,
                         status=DRAFT, corrects=corrects, correction_reason=(reason or "")[:300],
                         created_by=user_or_none(actor))
    if base is not None:
        for field in COPY_FIELDS:
            setattr(line, field, getattr(base, field))
        line.fact_at = base.fact_at
    if spec is not None:
        apply_spec(line, spec, creating=base is None)
    line.due_date = due_for(line)
    return line


def _save_new(line):
    """Insert ``line`` in a savepoint: a concurrent writer of the same (source key, revision)
    makes it return None (the caller syncs again under the lock)."""
    try:
        with transaction.atomic():
            line.save()
    except IntegrityError:
        logger.info("SIAN line %s r%s written meanwhile by another transaction", line.source_key, line.revision)
        return None
    return line


def lock_keys(keys) -> list:
    """Lock every row of the source keys ``keys`` by increasing id (§1.4: the SIAN lines by id),
    before working on them one key at a time: two writers of the same keys always take the same
    order. Returns the ids locked."""
    keys = sorted({key for key in keys if key})
    if not keys:
        return []
    return list(SianOperation.objects.select_for_update().filter(source_key__in=keys).order_by("id").values_list("id", flat=True))


def lock_key(source_key) -> list:
    """The rows of ``source_key`` locked (the SIAN lines, §1.4), by revision."""
    return list(
        SianOperation.objects.select_for_update(of=("self",)).select_related("code", "customer")
        .filter(source_key=source_key).order_by("revision")
    )


def _cancel(line, *, actor, reason):
    """A line never sent cancelled by the system (its fact is gone, or a revision no longer
    needed): the reason of the revision is kept aside, so that the line restored has it again."""
    before = audit_data(line)
    was_confirmed = line.status in (AWAITING_SECOND, CONFIRMED)
    previous_reason = line.correction_reason
    line.status = CANCELLED
    line.needs_review = False
    clear_confirmation(line)
    if previous_reason:  # a revision's reason ("Respinta dal SIAN: ..."), back with the line restored
        line.content_snapshot = {"system_cancelled": {"previous_reason": previous_reason}}
    line.correction_reason = (reason or REASON_DEFAULT_GONE)[:300]
    line.save()
    audit("sian.draft_cancelled", {**audit_data(line), "reason": line.correction_reason, "was_confirmed": was_confirmed},
          actor=actor, target=line, before=before, after=audit_data(line))
    return line


def _invalidate(line, *, actor, reason, fields):
    before = audit_data(line)
    previous = line.status
    line.status = DRAFT
    line.needs_review = True
    clear_confirmation(line)
    line.due_date = due_for(line)
    line.save()
    audit("sian.confirmation_invalidated",
          {**audit_data(line), "previous_status": previous, "fields": sorted(fields), "reason": (reason or "")[:300]},
          actor=actor, target=line, before=before, after=audit_data(line))
    return line


def _revision(head, spec, *, actor, reason, action, base):
    """A revision after ``head``: ``revision + 1`` that ``corrects`` it, from ``base``'s fields and
    the source's (None for a cancellation, which keeps ``base``'s quantities)."""
    line = _new_line(spec, actor=actor, revision=head.revision + 1, action=action, corrects=head,
                     reason=reason or REASON_DEFAULT_CHANGE, base=base)
    if _save_new(line) is None:
        return None
    audit("sian.rettifica_created", {**audit_data(line), "corrects_id": head.id, "reason": line.correction_reason},
          actor=actor, target=line, after=audit_data(line))
    return line


def sync(source_key, *, actor, reason="", spec=MISSING, policy=None, _retry=True):
    """Bring the lines of ``source_key`` in line with its fact (module doc). Returns the lines
    created or changed. Called inside the caller's transaction; never raises for missing data."""
    if sources.is_manual_key(source_key):
        return []  # no fact behind it: what the office recorded is the source
    policy = policy or policy_now()
    if spec is MISSING:
        spec = sources.spec_for(source_key, policy=policy)
    with transaction.atomic():
        rows = lock_key(source_key)
        if not rows and spec is not None:
            line = _new_line(spec, actor=actor)
            if _save_new(line) is None:
                if not _retry:
                    raise RuntimeError(f"SIAN line {source_key} cannot be written")
                # created meanwhile by another transaction: sync again on it, under its lock
                return sync(source_key, actor=actor, reason=reason, spec=spec, policy=policy, _retry=False)
            audit("sian.draft_created", audit_data(line), actor=actor, target=line, after=audit_data(line))
            return [line]
        if not rows:
            return []
        head = rows[-1]
        # an entry by hand awaiting its second user is on the portal already: a revision corrects it, as a line sent
        sent = [row for row in rows if at_sian(row)]
        last_sent = sent[-1] if sent else None
        if spec is None:
            return _gone(head, last_sent, actor=actor, reason=reason)
        return _present(head, last_sent, spec, actor=actor, reason=reason)


def _gone(head, last_sent, *, actor, reason):
    reason = reason or REASON_DEFAULT_GONE
    if last_sent is None or last_sent.action == CANCEL:
        if head.status in OPEN_STATUSES and not at_sian(head):
            return [_cancel(head, actor=actor, reason=reason)]
        return []
    if head.status in OPEN_STATUSES and not at_sian(head):
        if head.action == CANCEL:
            return []
        # the revision still open becomes the cancellation, with the original's quantities
        before = audit_data(head)
        for field in COPY_FIELDS:
            setattr(head, field, getattr(last_sent, field))
        head.fact_at = last_sent.fact_at
        head.action = CANCEL
        head.correction_reason = reason[:300]
        if head.status != DRAFT:
            head.status = DRAFT
            head.needs_review = True
            clear_confirmation(head)
        head.save()
        audit("sian.draft_updated", {**audit_data(head), "fields": ["action"], "reason": head.correction_reason},
              actor=actor, target=head, before=before, after=audit_data(head))
        return [head]
    line = _revision(head, None, actor=actor, reason=reason, action=CANCEL, base=last_sent)
    return [line] if line is not None else []


def _previous_reason(line) -> str:
    snapshot = line.content_snapshot if isinstance(line.content_snapshot, dict) else {}
    return (snapshot.get("system_cancelled") or {}).get("previous_reason") or ""


def _present(head, last_sent, spec, *, actor, reason):
    registered = last_sent is not None and last_sent.action != CANCEL
    if last_sent is not None and not registered and not is_discarded(head) and (at_sian(head) or head.status == CANCELLED):
        # the SIAN holds the cancellation and no live registration of the fact, which is
        # back: it is registered again (a new insert), whatever the payload of the line cancelled
        line = _revision(head, spec, actor=actor, reason=reason or REASON_REINSERT, action=INSERT, base=head)
        return [line] if line is not None else []
    reason = reason or REASON_DEFAULT_CHANGE
    restorable = head.status == CANCELLED and not is_discarded(head) and last_sent is None
    if (head.status in OPEN_STATUSES and not at_sian(head)) or restorable:
        before = audit_data(head)
        previous = head.status
        moment = head.fact_at
        changed = apply_spec(head, spec)
        if head.action == CANCEL:  # the fact is back: the revision registers it again
            head.action = UPDATE if registered else INSERT
            changed.add("action")
        if restorable:
            head.status = DRAFT
            # a revision keeps its reason (a new revision after a rejection: "Respinta dal SIAN")
            head.correction_reason = _previous_reason(head) if head.revision > 0 else ""
            head.content_snapshot = None
            changed.add("status")
        if not changed:
            if head.fact_at != moment:
                head.save(update_fields=["fact_at"])
            return []
        head.due_date = due_for(head)
        if registered and head.revision > 0 and payload(head) == payload(last_sent):
            # the source went back to what the SIAN has: the revision is no longer needed
            return [_cancel(head, actor=actor, reason="Rettifica non più necessaria: la sorgente è tornata come registrata")]
        if previous in (AWAITING_SECOND, CONFIRMED):
            return [_invalidate(head, actor=actor, reason=reason, fields=changed)]
        head.save()
        audit("sian.draft_updated", {**audit_data(head), "fields": sorted(changed), "restored": restorable},
              actor=actor, target=head, before=before, after=audit_data(head))
        return [head]
    # a head sent, rejected, discarded, or cancelled after a line sent: a revision when needed
    base = last_sent if last_sent is not None else head
    candidate = _new_line(spec, actor=actor, revision=head.revision + 1, base=base)
    reference = head if at_sian(head) or is_discarded(head) else base
    if head.status != REJECTED and payload(candidate) == payload(reference):
        return []
    action = UPDATE if registered else INSERT
    line = _revision(head, spec, actor=actor, reason=reason, action=action, base=base)
    return [line] if line is not None else []


def sync_keys(keys, *, actor, reason="", policy=None):
    """``sync`` of many keys (one fact may give several); publishes ``sian.updated`` once."""
    policy = policy or policy_now()
    keys = list(dict.fromkeys(keys))
    changed = []
    with transaction.atomic():
        lock_keys(keys)
        for key in keys:
            changed.extend(sync(key, actor=actor, reason=reason, policy=policy))
    publish([line.id for line in changed], actor=actor)
    return changed


def batch_keys(batch_id, *, own=False) -> list:
    """The keys of a milling: T0A and T0B of a third-party partita, B3, B0, B1, B2 of an own one
    (``sources.own_batch_spec``)."""
    modes = sources.OWN_BATCH_CODES if own else ("T0A", "T0B")
    return [sources.batch_key(batch_id, mode) for mode in modes]


# --- the milling reopened: the drafts of a partita that is not completed any more ---------------


def drop_unsent_for_ticket(ticket_id, *, actor, reason):
    """Delete the lines of the partita's source keys that never reached the SIAN (no submission,
    no manual entry, no line sent or rejected): a milling reopened has no registration, and its
    drafts must not keep the partita (``ticket`` PROTECT) from going back to the queue and being
    removed. The keys with a line sent stay as they are. Returns the ids deleted."""
    keys = sorted(set(SianOperation.objects.filter(ticket_id=ticket_id).values_list("source_key", flat=True)))
    lock_keys(keys)
    deleted = []
    for key in keys:
        rows = lock_key(key)
        if any(row.submission_id or row.manual_entry or at_sian(row) or row.status == REJECTED for row in rows):
            continue
        ids = [row.id for row in rows]
        for row in sorted(rows, key=lambda item: -item.revision):
            row.delete()
        deleted.extend(ids)
        audit("sian.draft_deleted", {"source_key": key, "operation_ids": ids, "ticket_id": ticket_id, "reason": reason[:300]},
              actor=actor)
    return deleted


# --- rebuild -----------------------------------------------------------------------------------


def _fact_keys(*, since=None, ticket_id=None, policy):
    """``[(moment, source key)]`` of every fact that may register, in time order."""
    start = policy.sian_registry_start_date
    floor = max(day for day in (since, start) if day is not None) if (since or start) else None

    moment_floor = start_of(floor) if floor is not None else None
    keys = []
    batches = MillingBatch.objects.filter(completed_at__isnull=False)
    if ticket_id is not None:
        batches = batches.filter(ticket_id=ticket_id)
    if moment_floor is not None:
        batches = batches.filter(completed_at__gte=moment_floor)
    for batch_id, mode, completed in batches.values_list("id", "sian_mode", "completed_at"):
        if mode == MillingBatch.SIAN_MODE_OWN:  # B3, or B0 and B2 (their specs say which)
            keys.extend((completed, key) for key in batch_keys(batch_id, own=True))
            continue
        keys.append((completed, sources.batch_key(batch_id, "T0B" if mode == MillingBatch.SIAN_MODE_T0B else "T0A")))
    # the olives that became the mill's (A1/A2/A3, AP), per intake or per supplier and day
    from ...models import BulkOilSaleLine, OliveIntake

    intakes = OliveIntake.objects.filter(voided_at__isnull=True).exclude(sian_key="")
    if ticket_id is not None:
        intakes = intakes.none()  # an intake is not a fact of a partita
    if moment_floor is not None:
        intakes = intakes.filter(received_at__gte=moment_floor)
    for received, key in intakes.values_list("received_at", "sian_key"):
        keys.append((received, key))
    movements = TM.objects.filter(reversed_by__isnull=True).filter(
        Q(kind__in=sources.MOVEMENT_KINDS) | Q(kind__in=sources.MIX_KINDS, qualification_after__isnull=False))
    if ticket_id is not None:
        movements = movements.filter(ticket_id=ticket_id)
    if moment_floor is not None:
        movements = movements.filter(moved_at__gte=moment_floor)
    for movement_id, kind, moved, qualification in movements.values_list("id", "kind", "moved_at", "qualification_after"):
        if kind == TM.KIND_TRANSFER_OUT:
            keys.extend((moved, key) for key in sources.declass_keys(movement_id))  # before the transfer
        if kind in sources.MOVEMENT_KINDS:
            keys.append((moved, sources.movement_key(movement_id)))
        if kind in sources.MIX_KINDS and qualification:
            keys.append((moved, sources.mix_key(movement_id)))
    settlements = OilSettlement.objects.filter(molenda_kg__gt=0, tank_movement__isnull=True)
    if ticket_id is not None:
        settlements = settlements.filter(ticket_id=ticket_id)
    if moment_floor is not None:
        settlements = settlements.filter(delivered_at__gte=moment_floor)
    for settlement_id, delivered in settlements.values_list("id", "delivered_at"):
        keys.append((delivered, sources.settlement_key(settlement_id)))
    if ticket_id is None:
        runs = BottlingRun.objects.filter(reversed_at__isnull=True)
        if floor is not None:
            runs = runs.filter(performed_on__gte=floor)
        for run_id, performed in runs.values_list("id", "performed_at"):
            keys.append((performed, sources.run_key(run_id)))
        # the TL2 of the TL1 lots labelled since the start of the register (the TL1 may be older)
        labelled = BottlingRun.objects.filter(reversed_at__isnull=True, labelled=False, labelled_at__isnull=False)
        if moment_floor is not None:
            labelled = labelled.filter(labelled_at__gte=moment_floor)
        for run_id, labelled_at in labelled.values_list("id", "labelled_at"):
            keys.append((labelled_at, sources.labelling_key(run_id)))
        notes = DeliveryNote.objects.filter(status=DeliveryNote.STATUS_ISSUED).prefetch_related("lines")
        if floor is not None:
            notes = notes.filter(issued_on__gte=floor)
        for note in notes:
            moment = sources.ddt_moment(note)
            for run_id in sorted({line.run_id for line in note.lines.all() if line.run_id}):
                keys.append((moment, sources.ddt_key(note.id, run_id)))
        classifications = OilClassification.objects.filter(reversed_at__isnull=True)
        if floor is not None:
            classifications = classifications.filter(classified_on__gte=floor)
        for item in classifications.only("id", "classified_on", "classified_at", "created_at"):
            keys.append((sources.classification_moment(item), sources.classification_key(item.id)))
        # the O0/T10 of the lots "in attesa" a classification reclassified with its tank
        lots = BottlingRun.objects.filter(reversed_at__isnull=True, reclassified_by__reversed_at__isnull=True,
                                          reclassified_by__isnull=False).select_related("reclassified_by").only(
            "id", "reclassified_by__id", "reclassified_by__classified_on", "reclassified_by__classified_at",
            "reclassified_by__created_at")
        if floor is not None:
            lots = lots.filter(reclassified_by__classified_on__gte=floor)
        for run in lots:
            keys.append((sources.classification_moment(run.reclassified_by),
                         sources.lot_classification_key(run.reclassified_by_id, run.id)))
        # the C9 of the certifications of the mill's DOP/IGP oil
        from ...models import DopCertification

        certifications = DopCertification.objects.filter(voided_at__isnull=True)
        if moment_floor is not None:
            certifications = certifications.filter(certified_at__gte=moment_floor)
        for certification_id, certified in certifications.values_list("id", "certified_at"):
            keys.append((certified, sources.dop_cert_key(certification_id)))
        # the pomace exits and returns not reversed, the inventories with a difference
        from ...models import PomaceInventory, PomaceMovement

        pomace = PomaceMovement.objects.filter(kind__in=[PomaceMovement.KIND_EXIT, PomaceMovement.KIND_CUSTOMER_RETURN],
                                               reversed_by__isnull=True)
        if moment_floor is not None:
            pomace = pomace.filter(occurred_at__gte=moment_floor)
        for movement_id, occurred in pomace.values_list("id", "occurred_at"):
            keys.append((occurred, sources.pomace_key(movement_id)))
        inventories = PomaceInventory.objects.filter(voided_at__isnull=True, movements__isnull=False).distinct()
        if floor is not None:
            inventories = inventories.filter(counted_on__gte=floor)
        for inventory_id, day in inventories.values_list("id", "counted_on"):
            keys.append((timezone.make_aware(datetime.combine(day, time.max)), sources.pomace_inventory_key(inventory_id)))
        # the tanks of the bulk oil sales not voided (S1/S2/S3, S4, S5)
        lines = BulkOilSaleLine.objects.filter(sale__voided_at__isnull=True, tank_movement__isnull=False)
        if moment_floor is not None:
            lines = lines.filter(sale__delivered_at__gte=moment_floor)
        for line_id, delivered in lines.values_list("id", "sale__delivered_at"):
            keys.append((delivered, sources.sale_key(line_id)))
        # the S0 of the lots and periods of the counter's confirmed sales
        from ...models import RetailSaleLine

        retail = RetailSaleLine.objects.filter(kind=RetailSaleLine.KIND_FINISHED_PRODUCT, sale__status="confirmed").exclude(s0_period="")
        if floor is not None:
            retail = retail.filter(sale__sold_on__gte=floor)
        for run_id, period, day in retail.order_by().values_list("run_id", "s0_period", "sale__sold_on").distinct():
            keys.append((timezone.make_aware(datetime.combine(day, time.max)), sources.retail_key(run_id, period)))
        # the movements of the finished product of the mill's lots that register (S6, S9,
        # C8, X and the breakage's line to code), not reversed (sources.fg_movement_spec)
        from ...models import FinishedGoodsMovement as FGM

        finished = FGM.objects.filter(kind__in=[*sources.FG_CODES, FGM.KIND_BREAKAGE], reversed_by__isnull=True,
                                      run__owner__isnull=True)
        if moment_floor is not None:
            finished = finished.filter(occurred_at__gte=moment_floor)
        for movement_id, occurred in finished.values_list("id", "occurred_at"):
            keys.append((occurred, sources.fg_movement_key(movement_id)))
    # the declassifications of a transfer come before it (same moment: "declass:" < "movement:"),
    # its loss of the organic qualification after its changes of origin (sources.order_key)
    keys.sort(key=lambda item: (item[0], sources.order_key(item[1])))
    return keys


def _fact_for_update(source_key, policy) -> tuple:
    """``([source_key], keys left alone)`` for the draft of one fact, under the locks of a new line of it."""
    from .facts import DRAFTABLE, reason_of
    from .review import lock_key_links

    if not isinstance(source_key, str) or not sources.valid_key(source_key) or sources.is_manual_key(source_key):
        raise SianError(400, "invalid_source_key", "Chiave della sorgente non valida.", field="source_key")
    lock_key_links(source_key, policy=policy)  # 7, 11. the tanks and the lot its line references, before its rows (12)
    rows = [(row.revision, row.status, row.action) for row in lock_key(source_key)]
    # a draft only where the fact never had a line or the SIAN holds its cancellation (a line sent again)
    return [source_key], set() if reason_of(rows) in DRAFTABLE else {source_key}


def rebuild(*, actor, since=None, ticket_id=None, source_key=None):
    """Create the drafts missing for the facts (ADMINS): idempotent, a key with any line
    (a discarded one included) is left alone, and nothing before ``sian_registry_start_date``;
    ``source_key`` one fact only, also when the SIAN holds its cancellation.
    Returns ``{created, existing, skipped, operation_ids, ticket_ids}``."""
    if source_key is not None and (since is not None or ticket_id is not None):
        raise SianError(400, "invalid_value", "Indica il fatto oppure il periodo e la partita.", field="source_key")
    policy = policy_now()
    created, existing, skipped, tickets = [], 0, 0, set()
    with transaction.atomic():
        if source_key is not None:
            keys, present = _fact_for_update(source_key, policy)
        else:
            keys = [key for _moment, key in _fact_keys(since=since, ticket_id=ticket_id, policy=policy)]
            present = set(SianOperation.objects.filter(source_key__in=keys).values_list("source_key", flat=True))
        for key in dict.fromkeys(keys):
            if key in present:
                existing += 1
                continue
            spec = sources.spec_for(key, policy=policy)
            if spec is None:
                if not key.startswith("declass:"):  # a transfer that mixes no DOP/IGP or organic oil needs none
                    skipped += 1
                continue
            for line in sync(key, actor=actor, spec=spec, policy=policy):
                created.append(line.id)
                if line.ticket_id:
                    tickets.add(line.ticket_id)
        counts = {"created": len(created), "existing": existing, "skipped": skipped}
        audit("sian.rebuilt", {**counts, "since": since.isoformat() if since else None, "ticket_id": ticket_id,
                               **({"source_key": source_key} if source_key is not None else {}),
                               "operation_ids": created[:200]}, actor=actor)
        publish(created, actor=actor)
    return {**counts, "operation_ids": created, "ticket_ids": sorted(tickets)}


def fresh_copy(line, *, policy=None):
    """``line`` as its source would make it now (unsaved, a copy): None when the source is gone."""
    spec = sources.spec_for(line.source_key, policy=policy)
    if spec is None:
        return None
    copy = SianOperation(source_key=line.source_key, revision=line.revision, action=line.action, status=line.status,
                         corrects_id=line.corrects_id, correction_reason=line.correction_reason, created_at=line.created_at)
    for field in COPY_FIELDS:
        setattr(copy, field, getattr(line, field))
    apply_spec(copy, spec)
    for name in RELATED:  # the subjects and tanks the line holds already, read at the export under its lock
        if getattr(copy, f"{name}_id") is not None and getattr(copy, f"{name}_id") == getattr(line, f"{name}_id"):
            setattr(copy, name, getattr(line, name))
    return copy
