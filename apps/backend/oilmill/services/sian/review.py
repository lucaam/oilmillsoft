"""The office's actions on the SIAN register: edit a draft, check, confirm (four eyes by policy),
withdraw a confirmation, discard, correct a line sent, record a line entered by hand on the portal;
the codes, the customer's subject code, the ``sian`` policy, the deadlines. Locks (§1.4): the tanks
of a key before its rows when a new line is written, the SIAN lines by increasing id, the counter
of the progressive last. The permissions are the views' (``sian_confirm_roles``)."""

import re
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import Case, CharField, Q, Value, When
from django.db.models.functions import TruncDate
from django.db.models.lookups import Exact
from django.utils import timezone
from django.utils.dateparse import parse_date

from ... import oil_categories
from ...models import AdminPolicy, Campaign, Customer, OilAnalysis, SianOperation, SianOperationCode, StorageTank
from ...permissions import SUPERUSER, has_role
from ..audit import record as audit
from ..common import start_of, user_or_none
from . import (
    AWAITING_SECOND,
    CANCEL,
    CANCELLED,
    CATEGORY_CHANGE_CODES,
    CATEGORY_EDITABLE_CODES,
    CHANGE_CODES,
    CONFIRMED,
    DATE_EDITABLE_CODES,
    DRAFT,
    EXPORTED,
    INSERT,
    MANUAL_CODES,
    OPEN_STATUSES,
    ORIGIN_CODES,
    POMACE_CODES,
    SENT_STATUSES,
    UPDATE,
    SianError,
    checks,
    clean_reason,
    ledger,
    normalize_category,
    quantize,
    register,
    sources,
)

LINE_RELATED = (
    "code", "customer", "tank", "tank_to", "bottling_run", "delivery_note", "milling_batch", "campaign", "ticket__campaign",
    "submission", "confirmed_by", "second_confirmed_by", "created_by", "principal_customer",
)
MAX_IDS = 500
# the fields of the DOP/IGP oil the office completes (guida v6 §11.2 pp. 105-106)
DOP_EDITABLE_FIELDS = frozenset(sources.DOP_FIELD_NAMES)
EDITABLE_FIELDS = frozenset({
    "document_type", "document_number", "document_date", "notes", "category", "category_end", "code", "operation_date",
    "cold_extraction", "first_cold_pressing",
}) | DOP_EDITABLE_FIELDS
DERIVED_HINTS = {
    "quantity": "Le quantità vengono dalla sorgente: correggi l'olio misurato (correzione dell'olio).",
    "movement": "Il soggetto e le botti vengono dal movimento: storna il movimento e registralo di nuovo.",
    "provenance": "La provenienza viene dalle pesate della partita o dalla botte: correggila alla sorgente.",
    "lot": "Lotto e DDT vengono dal confezionamento: storna il lotto o annulla il DDT.",
    "state": "Lo stato cambia solo con le azioni del registro (conferma, ritiro, scarto, rettifica).",
    "category": "La categoria di uno scarico deriva dalla giacenza della botte nel registro.",
    "category_end": "La categoria finale cambia solo con un travaso (T12, M1, M2) o un cambio di categoria.",
    "date": "La data deriva dalla sorgente: correggi la data del fatto.",
    "code": "Il codice deriva dalla sorgente; si sceglie solo per le righe senza codice.",
}
DERIVED_FIELDS = {
    "olives_kg": "quantity", "oil_kg": "quantity", "oil_liters": "quantity", "pomace_kg": "quantity",
    "customer": "movement", "customer_id": "movement", "tank": "movement", "tank_id": "movement", "tank_to": "movement",
    "tank_to_id": "movement", "is_third_party": "movement", "tank_movement": "movement", "tank_movement_id": "movement",
    "settlement": "movement", "settlement_id": "movement", "ticket": "movement", "ticket_id": "movement",
    "milling_batch": "movement", "milling_batch_id": "movement",
    "certification": "provenance", "is_organic": "provenance", "origin_code": "provenance", "origin_specific": "provenance",
    "is_organic_end": "provenance", "origin_code_end": "provenance", "origin_specific_end": "provenance",
    "bottling_run": "lot", "bottling_run_id": "lot", "lot": "lot", "delivery_note": "lot", "delivery_note_id": "lot",
    "status": "state", "action": "state", "revision": "state", "source_key": "state", "registration_seq": "state",
    "sian_operation_number": "state", "submission": "state", "submission_id": "state", "manual_entry": "state",
    "confirmed_by": "state", "second_confirmed_by": "state", "corrects": "state", "corrects_id": "state",
    "correction_reason": "state", "needs_review": "state", "needs_code": "state", "content_snapshot": "state",
    "check_results": "state", "campaign": "date", "due_date": "date",
}
# the loads of a milling's oil: a category other than "in attesa" is a classification
MILLED_OIL_CODES = frozenset({"T0A", "T0B", "C4"})
DOCUMENT_TYPES = tuple(code for code, _label in SianOperation.DOCUMENT_TYPE_CHOICES)
SUBJECT_CODE = re.compile(r"^[A-Za-z0-9]{0,20}$")
OPERATOR_CUAA = re.compile(r"^(?:[A-Z0-9]{16}|[0-9]{11})$")
ESTABLISHMENT = re.compile(r"^[A-Za-z0-9/_-]{0,20}$")
NOTES_MAX = 1000


def _now():
    return timezone.now()


def parse_ids(value, *, field="ids"):
    """A list of 1 to 500 positive ids, sorted and without repeats."""
    if not isinstance(value, list) or not value or len(value) > MAX_IDS:
        raise SianError(400, "invalid_ids", f"Indica da 1 a {MAX_IDS} righe.", field=field)
    ids = []
    for item in value:
        if isinstance(item, bool) or not isinstance(item, int) or item <= 0:
            raise SianError(400, "invalid_ids", "Gli id delle righe devono essere numeri interi positivi.", field=field)
        ids.append(item)
    return sorted(set(ids))


def parse_day(value, field, *, required=True, not_future=True):
    if value in (None, ""):
        if required:
            raise SianError(400, "invalid_date", "Data nel formato AAAA-MM-GG.", field=field)
        return None
    try:
        day = parse_date(str(value)) if not isinstance(value, date) else value
    except ValueError:
        day = None
    if day is None:
        raise SianError(400, "invalid_date", "Data nel formato AAAA-MM-GG.", field=field)
    if not_future and day > timezone.localdate():
        raise SianError(400, "date_in_future", "La data non può essere futura.", field=field)
    return day


def parse_moment(value, field, *, future_detail="La data non può essere futura.", time_required=False):
    """An ISO moment, local time when naive (a date alone: its midnight, unless ``time_required``), at most a minute after
    now; None when empty."""
    if value in (None, ""):
        return None
    try:
        if isinstance(value, datetime):
            moment = value
        else:
            raw = str(value).strip()
            if len(raw) == 10 and time_required:
                raise SianError(400, "invalid_date", "Indica anche l'ora: AAAA-MM-GGTHH:MM.", field=field)
            moment = datetime.combine(date.fromisoformat(raw), datetime.min.time()) if len(raw) == 10 else datetime.fromisoformat(raw)
    except ValueError:
        raise SianError(400, "invalid_date", "Data nel formato AAAA-MM-GG o AAAA-MM-GGTHH:MM.", field=field) from None
    moment = moment if timezone.is_aware(moment) else timezone.make_aware(moment)
    if moment > timezone.now() + timedelta(minutes=1):
        raise SianError(400, "date_in_future", future_detail, field=field)
    return moment


def lines_for_update(ids):
    """The lines ``ids`` with their relations, after locking every row of their source keys by
    increasing id (§1.4; the revisions of a key are written under the same locks)."""
    keys = set(SianOperation.objects.filter(pk__in=ids).values_list("source_key", flat=True))
    register.lock_keys(keys)
    return list(SianOperation.objects.select_for_update(of=("self",)).select_related(*LINE_RELATED).filter(pk__in=ids).order_by("id"))


def lock_key_links(source_key, *, policy=None) -> dict:
    """The tanks, then the lots, a new line of ``source_key`` may reference (those of its rows and of
    its fact now), locked by id before the key's rows (§1.4: the tanks, the lots, then the SIAN
    lines). A revision or a manual line written under the rows' lock references them, and its
    deferred foreign keys are checked at the commit: with the rows only it would deadlock with a
    reversal of the fact (of a lot, of a movement), which holds the tank and the lot and waits for
    the rows. Returns the tanks."""
    from .. import finished_goods
    from ..stock import lock_tanks  # services.stock imports the hooks, which import this package

    if not source_key:
        return {}
    tanks, runs = set(), set()
    for tank_id, tank_to_id, run_id in SianOperation.objects.filter(source_key=source_key).values_list(
            "tank_id", "tank_to_id", "bottling_run_id"):
        tanks.update((tank_id, tank_to_id))
        runs.add(run_id)
    spec = sources.spec_for(source_key, policy=policy)
    if spec is not None:
        tanks.update((spec["tank_id"], spec["tank_to_id"]))
        runs.add(spec["bottling_run_id"])
    locked = lock_tanks(*tanks)
    finished_goods.lock_runs(*runs)
    return locked


def line_for_update(pk):
    lines = lines_for_update([pk])
    if not lines:
        raise SianError(404, "not_found", "Riga SIAN non trovata.")
    return lines[0]


def _reload(ids):
    return {line.id: line for line in SianOperation.objects.select_related(*LINE_RELATED).filter(pk__in=ids)}


def _refresh(lines, *, actor):
    """Decision 1: the open lines take their derived fields from the source again (an
    ``awaiting_second``/``confirmed`` one that changed goes back to draft)."""
    keys = [line.source_key for line in lines if line.status in OPEN_STATUSES]
    changed = []
    policy = register.policy_now()
    for key in dict.fromkeys(keys):
        changed.extend(register.sync(key, actor=actor, reason="Ricalcolo dalla sorgente", policy=policy))
    return changed


def suggestions_for(lines) -> dict:
    """``{line_id: code}`` suggested for the lines whose code is chosen by hand."""
    wanted = [line for line in lines if line.needs_code]
    found = {}
    for line in wanted:
        spec = sources.spec_for(line.source_key)
        if spec is not None and spec["suggested_code"]:
            found[line.id] = spec["suggested_code"]
    return found


def _official(policy) -> bool:
    from . import adapters

    adapter = adapters.get(policy.sian_export_adapter)
    return bool(adapter is not None and adapter.official)


def run_checks(lines, *, policy, request_ids=None):
    """``checks.run`` of ``lines``, the results of each as its line reads them (``line_results``)."""
    lines = list(lines)
    results = checks.run(lines, policy=policy, request_ids=request_ids, official=_official(policy), suggestions=suggestions_for(lines))
    return {line.id: line_results(line, results[line.id]) for line in lines}


def line_results(line, results) -> list:
    """The results of ``line``: those of an entry by hand waiting for its second user as ``manual_results``."""
    return manual_results(results) if register.manual_pending(line) is not None else results


def _store(line, results) -> bool:
    """The results stored on the line; True when they changed."""
    if line.check_results != results:
        line.check_results = results
        SianOperation.objects.filter(pk=line.pk).update(check_results=results, updated_at=_now())
        return True
    return False


# --- check -------------------------------------------------------------------------------------


def check(ids, *, actor):
    """``POST /sian/operations/check/``: the derived fields again from the source, then the checks
    of the lines together (the register view counts them all). The results are stored on the open
    lines. Returns ``[{id, status, checks, summary}]``.

    ``sian.updated`` names only the lines that changed (refreshed from the source, or with other
    results): a check is a read for whoever repeats it, and a client that checks again on every
    ``sian.`` event (the confirmation dialog of a line reloaded by the event) must not feed itself
    (the E2E ADM4-2b loop: check → event → reload → check, which starved the single sync thread
    of daphne)."""
    ids = parse_ids(ids)
    policy = register.policy_now()
    with transaction.atomic():
        lines = lines_for_update(ids)
        changed = {line.id for line in _refresh(lines, actor=actor)}
        current = _reload([line.id for line in lines])
        lines = [current[line.id] for line in lines]
        results = run_checks(lines, policy=policy)
        for line in lines:
            if line.status in OPEN_STATUSES and _store(line, results[line.id]):
                changed.add(line.id)
        register.publish(changed, actor=actor)
    found = {line.id for line in lines}
    rows = [{"id": line.id, "status": line.status, "checks": results[line.id], "summary": checks.summary(results[line.id])}
            for line in lines]
    rows.extend({"id": pk, "status": None, "outcome": "not_found"} for pk in ids if pk not in found)
    return rows


# --- confirm -----------------------------------------------------------------------------------


def _deadline_reason(value):
    """``{code, text}`` of the acknowledgement of a late registration, or None when not valid."""
    if not isinstance(value, dict):
        return None
    code = value.get("code")
    text_value = value.get("text")
    if code not in checks.DEADLINE_REASON_CODES or not isinstance(text_value, str):
        return None
    text_value = text_value.strip()
    if not 10 <= len(text_value) <= 300:
        return None
    return {"code": code, "text": text_value}


def four_eyes(policy, *, revision, sent_before) -> bool:
    """Four eyes: the policy for every line, or ``sian_rettifica_four_eyes`` for a revision of a line already sent
    (``sent_before``: a callable, read only when it decides)."""
    if policy.sian_four_eyes:
        return True
    return bool(policy.sian_rettifica_four_eyes and revision > 0 and sent_before())


def needs_two(line, policy) -> bool:
    return four_eyes(policy, revision=line.revision, sent_before=lambda: SianOperation.objects.filter(
        source_key=line.source_key, revision__lt=line.revision, status__in=SENT_STATUSES).exists())


def _parse_acknowledge(value):
    if value in (None, ""):
        return set()
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise SianError(400, "invalid_acknowledge", "Indica gli avvisi confermati come elenco di codici.", field="acknowledge")
    return set(value)


def confirm(ids, *, actor, acknowledge=None, deadline_reason=None):
    """``POST /sian/operations/confirm/``: returns ``(results, status)``.
    For each line: a ``block`` failed → ``check_failed``; a ``warn`` not in ``acknowledge`` (or
    ``deadline`` without a valid ``deadline_reason``) → ``confirmation_required``; else
    ``confirmed``, or ``awaiting_second`` with four eyes, then ``confirmed`` by a second, different
    user (``four_eyes_same_user`` for the same one). The checks run on the lines that are being
    confirmed together, again after a line drops out. 409 ``four_eyes_same_user`` when that is the
    outcome of every line."""
    ids = parse_ids(ids)
    acknowledged = _parse_acknowledge(acknowledge)
    late_reason = _deadline_reason(deadline_reason)
    policy = register.policy_now()
    outcomes = {}
    with transaction.atomic():
        lines = lines_for_update(ids)
        changed = {line.id for line in _refresh(lines, actor=actor)}
        current = _reload([line.id for line in lines])
        lines = [current[line.id] for line in lines]
        for pk in ids:
            if pk not in current:
                outcomes[pk] = {"id": pk, "outcome": "not_found", "status": None}
        candidates = []
        for line in lines:
            if line.status not in (DRAFT, AWAITING_SECOND):
                outcomes[line.id] = {"id": line.id, "outcome": "not_confirmable", "status": line.status}
            elif line.status == AWAITING_SECOND and line.confirmed_by_id == getattr(actor, "pk", None):
                outcomes[line.id] = {"id": line.id, "outcome": "four_eyes_same_user", "status": line.status}
            else:
                candidates.append(line)
        active = {line.id: line for line in candidates}
        results = {}
        while active:
            round_results = run_checks(list(active.values()), policy=policy, request_ids=set(active))
            results.update(round_results)
            dropped = set()
            for line_id, line_results in round_results.items():
                blocks = checks.failed(line_results, checks.BLOCK)
                if blocks:
                    outcomes[line_id] = {"id": line_id, "outcome": "check_failed", "status": active[line_id].status,
                                         "checks": blocks}
                    dropped.add(line_id)
                    continue
                warnings = checks.failed(line_results, checks.WARN)
                missing = [warning for warning in warnings if warning["code"] not in acknowledged]
                deadline = next((warning for warning in warnings if warning["code"] == "deadline"), None)
                if deadline is not None and deadline["code"] in acknowledged and late_reason is None:
                    missing.append({**deadline, "reason_required": True})
                if missing:
                    outcomes[line_id] = {"id": line_id, "outcome": "confirmation_required", "status": active[line_id].status,
                                         "warnings": missing}
                    dropped.add(line_id)
            if not dropped:
                break
            for line_id in dropped:
                active.pop(line_id)
        now = _now()
        # the numbers of the lines confirmed together follow the register's order (the file's)
        confirmed = sorted(active.values(), key=ledger.order_key)
        for line in confirmed:
            before = register.audit_data(line)
            warnings = [result["code"] for result in checks.failed(results[line.id], checks.WARN)]
            second = line.status == AWAITING_SECOND
            if second:
                line.status = CONFIRMED
                line.second_confirmed_by = user_or_none(actor)
                line.second_confirmed_at = now
                if register.manual_pending(line) is not None:
                    _accept_pending(line, actor=actor)  # the SIAN has it already: the second user's eyes make it accepted
                event = "sian.second_confirmed"
            else:
                line.confirmed_by = user_or_none(actor)
                line.confirmed_at = now
                line.status = AWAITING_SECOND if needs_two(line, policy) else CONFIRMED
                event = "sian.confirmed"
            line.needs_review = False
            line.check_results = results[line.id]
            register.allocate_seq(line)  # the counter's lock, the last one taken
            line.content_snapshot = register.content(line)
            line.save()
            payload = {**register.audit_data(line), "acknowledged": sorted(warnings)}
            if "deadline" in warnings and late_reason is not None:
                payload.update({"deadline_reason_code": late_reason["code"], "deadline_reason": late_reason["text"]})
            if event == "sian.second_confirmed":
                audit("sian.second_confirmed", payload, actor=actor, target=line, before=before, after=register.audit_data(line))
            else:
                audit("sian.confirmed", payload, actor=actor, target=line, before=before, after=register.audit_data(line))
            outcomes[line.id] = {"id": line.id, "outcome": line.status, "status": line.status,
                                 "registration_seq": line.registration_seq}
            changed.add(line.id)
        for line in lines:
            if line.id in results and line.id not in active and _store(line, results[line.id]):
                changed.add(line.id)
        # only what changed (as ``check``): a refused confirmation that stores the same results is no event
        register.publish(changed, actor=actor)
    rows = [outcomes[pk] for pk in ids if pk in outcomes]
    if rows and all(row["outcome"] == "four_eyes_same_user" for row in rows):
        return rows, 409
    return rows, 200


# --- withdraw, discard, revision ---------------------------------------------------------------


def _immutable(line):
    return SianError(409, "line_immutable", "La riga è già stata inviata: si corregge con una rettifica.", operation_id=line.id,
                     current_status=line.status)


def unconfirm(pk, *, reason, actor):
    """A line ``confirmed`` or ``awaiting_second``, not exported yet, back to ``draft``; an entry by hand waiting for
    its second user is withdrawn (``sian.manual_withdrawn`` with the number withdrawn)."""
    reason = clean_reason(reason)
    with transaction.atomic():
        line = line_for_update(pk)
        if line.status in SENT_STATUSES:
            raise _immutable(line)
        if line.status not in (CONFIRMED, AWAITING_SECOND):
            raise SianError(409, "not_confirmed", "La riga non è confermata.", operation_id=line.id, current_status=line.status)
        before = register.audit_data(line)
        pending = register.manual_pending(line)
        # an entry by hand of no fact waiting for its second user is withdrawn: as a draft it would leave in a file
        line.status = CANCELLED if sources.is_manual_key(line.source_key) else DRAFT
        register.clear_confirmation(line)
        line.save()
        if pending is not None:
            # the operation the office said was on the portal leaves the register: who, why and which number
            audit("sian.manual_withdrawn", {**register.audit_data(line), "previous_status": before["status"], "reason": reason,
                                            "sian_operation_number": pending["sian_operation_number"],
                                            "operation_date": pending["operation_date"]},
                  actor=actor, target=line, before=before, after=register.audit_data(line))
        else:
            audit("sian.unconfirmed", {**register.audit_data(line), "previous_status": before["status"], "reason": reason},
                  actor=actor, target=line, before=before, after=register.audit_data(line))
        register.publish([line.id], actor=actor)
    return line


def discard(pk, *, reason, actor):
    """A draft ``cancelled`` with the marker of the discard: neither the hooks nor ``rebuild``
    bring it back."""
    reason = clean_reason(reason)
    with transaction.atomic():
        line = line_for_update(pk)
        if line.status in SENT_STATUSES:
            raise _immutable(line)
        if line.status != DRAFT:
            raise SianError(409, "not_draft", "Si scarta solo una bozza (ritira prima la conferma).", operation_id=line.id,
                            current_status=line.status)
        before = register.audit_data(line)
        line.status = CANCELLED
        line.needs_review = False
        register.clear_confirmation(line)
        line.content_snapshot = {"discarded": {"reason": reason, "user_id": getattr(user_or_none(actor), "pk", None),
                                               "username": user_or_none(actor).get_username() if user_or_none(actor) else None,
                                               "at": timezone.localtime(_now()).isoformat()}}
        line.save()
        audit("sian.discarded", {**register.audit_data(line), "reason": reason}, actor=actor, target=line, before=before,
              after=register.audit_data(line))
        register.publish([line.id], actor=actor)
        _reconcile([line.ticket_id], actor=actor)
    return line


def rettifica(pk, *, reason, actor, action=UPDATE):
    """A revision of a line already sent: ``update`` (the derived fields of
    the source now; the office then edits document and notes) or ``cancel`` (the original's
    quantities)."""
    reason = clean_reason(reason)
    if action not in (UPDATE, CANCEL):
        raise SianError(400, "invalid_action", "Azione della rettifica: update o cancel.", field="action")
    with transaction.atomic():
        # 7, 11. the tanks and the lot the revision references, before the rows (12)
        lock_key_links(SianOperation.objects.filter(pk=pk).values_list("source_key", flat=True).first())
        line = line_for_update(pk)
        rows = register.lock_key(line.source_key)
        head = rows[-1]
        if line.status not in SENT_STATUSES:
            raise SianError(409, "rettifica_requires_sent", "Si rettifica solo una riga già inviata.", operation_id=line.id,
                            current_status=line.status)
        if head.id != line.id:
            raise SianError(409, "rettifica_exists", "La riga ha già una revisione successiva.", operation_id=line.id,
                            head_id=head.id, head_status=head.status)
        if line.action == CANCEL:
            raise SianError(409, "already_cancelled", "La riga è un annullamento.", operation_id=line.id)
        spec = sources.spec_for(line.source_key)
        if action == UPDATE and spec is None:
            raise SianError(409, "source_missing", "Il fatto non c'è più: la riga si annulla (action cancel).",
                            operation_id=line.id)
        if action == CANCEL:
            if spec is not None:
                # the next sync would register the fact again; reversed at its source, its hook cancels the line
                raise SianError(409, "source_present", "Il fatto c'è ancora nel gestionale: storna il fatto alla sorgente, "
                                "l'annullamento nasce da solo.", operation_id=line.id, source_key=line.source_key)
            spec = None
        revision = register._revision(head, spec, actor=actor, reason=reason, action=action, base=line)
        if revision is None:
            raise SianError(409, "rettifica_exists", "La riga ha già una revisione successiva.", operation_id=line.id)
        register.publish([revision.id], actor=actor)
    return revision


# --- manual entry ------------------------------------------------------------------------------


def _manual_number(data):
    number = data.get("sian_operation_number")
    if not isinstance(number, str) or not number.strip() or len(number.strip()) > 40 or "\x00" in number:
        raise SianError(400, "sian_number_required", "Indica il numero dell'operazione sul SIAN (al massimo 40 caratteri).",
                        field="sian_operation_number")
    return number.strip()


def _manual_day(data):
    day = parse_day(data.get("operation_date"), "operation_date")
    if day < timezone.localdate() - timedelta(days=366):
        raise SianError(400, "invalid_date", "La data dell'operazione risale al massimo a un anno fa.", field="operation_date")
    return day


def _mark_manual(line, *, actor, day, number, reason):
    """``line`` as a registration entered by hand on the portal: ``accepted``, its number, the
    confirmation of the actor, the internal progressive and the snapshot."""
    line.operation_date = day
    line.campaign = Campaign.for_date(day)
    line.status = "accepted"
    line.manual_entry = True
    line.needs_review = False
    line.sian_operation_number = number
    line.outcome_message = f"Inserita a mano sul portale SIAN: {reason}"[:500]
    line.outcome_at = _now()
    if line.confirmed_by_id is None:
        line.confirmed_by = user_or_none(actor)
        line.confirmed_at = _now()
    line.due_date = register.due_for(line)
    register.allocate_seq(line)
    line.content_snapshot = register.content(line)


def _enter_manual(line, *, actor, day, number, reason, policy):
    """``line`` recorded by hand: ``accepted``, or with four eyes ``awaiting_second`` first confirmed by who entered it."""
    if line.status == AWAITING_SECOND or needs_two(line, policy):
        # the number, the date and the content as they are now wait in the snapshot: a confirmation another user gives
        # after reading them closes the entry, whoever confirmed the line before
        line.status = AWAITING_SECOND
        line.needs_review = False
        line.confirmed_by, line.confirmed_at = user_or_none(actor), _now()
        line.second_confirmed_by = line.second_confirmed_at = None
        line.due_date = register.due_for(line)
        register.allocate_seq(line)
        line.content_snapshot = {**register.content(line), register.MANUAL_PENDING: {
            "sian_operation_number": number, "operation_date": day.isoformat(), "reason": reason}}
        return
    _mark_manual(line, actor=actor, day=day, number=number, reason=reason)


def _late_reason(line, data, policy):
    """The reason of the delay of an entry by hand past its term, as a confirmation asks it: None when on time."""
    late = (timezone.localdate() - line.due_date).days
    if late <= 0:
        return None
    acknowledged = _parse_acknowledge(data.get("acknowledge"))
    reason = _deadline_reason(data.get("deadline_reason"))
    warning = {"code": "deadline", "severity": checks.WARN, "passed": False, "message": "Registrazione tardiva: il termine è scaduto.",
               "due_date": line.due_date.isoformat(), "days_late": late, "reason_codes": list(checks.DEADLINE_REASON_CODES)}
    if "deadline" in acknowledged and reason is not None:
        return reason
    if "deadline" in acknowledged:
        warning["reason_required"] = True
    raise SianError(409, "confirmation_required", "Registrazione tardiva: conferma l'avviso e indica il motivo del ritardo.",
                    warnings=[warning])


def _late_audit(reason) -> dict:
    return {"deadline_reason_code": reason["code"], "deadline_reason": reason["text"]} if reason else {}


def _accept_pending(line, *, actor):
    """The entry by hand ``line`` waited for, accepted at its second confirmation."""
    pending = register.manual_pending(line)
    _mark_manual(line, actor=actor, day=parse_date(pending["operation_date"]), number=pending["sian_operation_number"],
                 reason=pending["reason"])


def manual_results(results) -> list:
    """The checks of an entry by hand: its deadline is a warning whatever the policy, asking the reason of the delay."""
    # the operation is on the portal already: refusing it would leave the register without it
    return [{**result, "severity": checks.WARN} if result["code"] == "deadline" else result for result in results]


def _block_checks(line, policy):
    """The checks of the line recorded by hand (saved, in the caller's transaction): a failed ``block`` refuses it."""
    results = run_checks([line], policy=policy, request_ids={line.id})[line.id]
    blocks = checks.failed(results, checks.BLOCK)
    if blocks:
        raise SianError(409, "check_failed", "La riga non supera i controlli bloccanti.", checks=blocks)
    line.check_results = results
    SianOperation.objects.filter(pk=line.pk).update(check_results=results)


def _save_manual(line, *, creating):
    """The new line in a savepoint: a hook writing the same (key, revision) meanwhile is
    a 409 to retry, never a 500."""
    if not creating:
        line.save()
        return
    try:
        with transaction.atomic():
            line.save()
    except IntegrityError:
        raise SianError(409, "concurrent_change", "La riga è stata scritta nel frattempo: aggiorna e riprova.",
                        source_key=line.source_key) from None


def _int_or_none(value, field):
    if value in (None, ""):
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise SianError(400, "invalid_value", "Indica un id valido.", field=field)
    return value


def _kg(value, field="oil_kg"):
    try:
        amount = Decimal(str(value)) if isinstance(value, (str, int)) and not isinstance(value, bool) else None
    except InvalidOperation:
        amount = None
    if amount is None or not amount.is_finite() or amount <= 0 or -amount.as_tuple().exponent > 2 or amount >= Decimal("1e8"):
        raise SianError(400, "invalid_quantity", "Indica i kg, maggiori di zero e con al massimo 2 decimali.", field=field)
    return quantize(amount)


def record_manual_without_fact(data, *, actor):
    """A line entered by hand on the portal with no fact of the system behind it:
    a classification or a change of category (T10/T11 of a customer's oil, O0/O1 of the mill's)
    or the generic Z (notes mandatory). Key ``manual:<hex>``; ``accepted``, ``manual_entry`` (with four eyes and
    the checks of ``record_manual``; a classification with its analysis, as the draft of a milling); it
    counts in the register view of the stock like any line (a TL of extra vergine after a manual
    T10 of that tank passes ``category_consistent``). Body: ``{code, operation_date,
    sian_operation_number, reason, tank_id, customer_id (null: the mill), oil_kg, category,
    category_end, notes?, origin_code?, origin_specific?, is_organic?}``."""
    code_value = data.get("code")
    if code_value not in MANUAL_CODES:
        raise SianError(400, "invalid_code", f"Senza un fatto del gestionale si registrano a mano solo {', '.join(sorted(MANUAL_CODES))}.",
                        field="code", allowed=sorted(MANUAL_CODES))
    number, day, reason = _manual_number(data), _manual_day(data), clean_reason(data.get("reason"))
    from .classifications import moment_in_day, parse_when

    at, order = parse_when(data, "fact_at", day=day, future_detail="L'operazione non può essere futura.")
    code = register.code_row(code_value, day)
    if code is None:
        raise SianError(400, "invalid_code", "Codice dell'operazione sconosciuto.", field="code")
    customer_id = _int_or_none(data.get("customer_id"), "customer_id")
    tank_id = _int_or_none(data.get("tank_id"), "tank_id")
    customer = Customer.objects.filter(pk=customer_id).first() if customer_id else None
    tank = StorageTank.objects.filter(pk=tank_id).first() if tank_id else None
    if customer_id and customer is None:
        raise SianError(400, "invalid_value", "Cliente non trovato.", field="customer_id")
    if tank_id and tank is None:
        raise SianError(400, "invalid_value", "Botte non trovata.", field="tank_id")
    if code_value != "Z" and code.third_party != (customer is not None):
        raise SianError(400, "invalid_value", "T10 e T11 sono dell'olio di un cliente, O0 e O1 dell'olio del frantoio.",
                        field="customer_id")
    if code.requires_tank and tank is None:
        raise SianError(400, "invalid_value", "Indica la botte.", field="tank_id")
    category = normalize_category(data.get("category") if isinstance(data.get("category"), str) else "")
    category_end = normalize_category(data.get("category_end") if isinstance(data.get("category_end"), str) else "")
    if code_value in CHANGE_CODES:
        for field, value in (("category", category), ("category_end", category_end)):
            if not oil_categories.is_known(value):
                raise SianError(400, "invalid_category", f"Categorie ammesse: {', '.join(oil_categories.CODES)}.", field=field)
    elif category and not oil_categories.is_known(category):
        raise SianError(400, "invalid_category", f"Categorie ammesse: {', '.join(oil_categories.CODES)}.", field="category")
    notes = data.get("notes") or ""
    if not isinstance(notes, str) or len(notes) > NOTES_MAX:
        raise SianError(400, "invalid_value", f"Al massimo {NOTES_MAX} caratteri.", field="notes")
    if code_value == "Z" and not notes.strip():
        raise SianError(400, "notes_required", "Per l'operazione generica Z le note sono obbligatorie.", field="notes")
    is_organic = data.get("is_organic", False)
    if not isinstance(is_organic, bool):
        raise SianError(400, "invalid_value", "Vero o falso.", field="is_organic")
    policy = register.policy_now()
    origin_code = data.get("origin_code") or (policy.sian_default_origin_code or "1")
    origin_specific = data.get("origin_specific") or ""
    if origin_code not in ORIGIN_CODES or not isinstance(origin_specific, str) or len(origin_specific) > 60:
        raise SianError(400, "invalid_value", "Macro-area da 1 a 14; l'origine specifica ha al massimo 60 caratteri.",
                        field="origin_code")
    with_origin = category in oil_categories.WITH_ORIGIN
    end_with_origin = (category_end or category) in oil_categories.WITH_ORIGIN
    kg = _kg(data.get("oil_kg"))
    with transaction.atomic():
        line = SianOperation(
            source_key=sources.manual_key(uuid.uuid4().hex), revision=0, action=INSERT, code=code, customer=customer,
            is_third_party=customer is not None, tank=tank, oil_kg=kg, category=category, category_end=category_end,
            is_organic=is_organic, origin_code=origin_code if with_origin else "",
            origin_specific=origin_specific.strip() if with_origin else "",
            is_organic_end=is_organic if code_value in CHANGE_CODES else None,
            origin_code_end=origin_code if code_value in CHANGE_CODES and end_with_origin else "",
            origin_specific_end=origin_specific.strip() if code_value in CHANGE_CODES and end_with_origin else "",
            notes=notes.strip(), created_by=user_or_none(actor),
        )
        line.operation_date, line.campaign = day, Campaign.for_date(day)
        # no fact to read it from: the time given; a classification or a change of category as one recorded here, among
        # the exits of its day (the 409 writes nothing); a Z at its recording, within its day
        if at is not None:
            line.fact_at = at
        elif code_value in CHANGE_CODES and tank is not None:
            line.fact_at = moment_in_day(day, order, tank=tank, owner=customer)
        else:
            line.fact_at = timezone.now() if day == timezone.localdate() else ledger.end_of_day(day)
        if code_value in CHANGE_CODES:
            # a classification or a change of category rests on its analysis as the draft of a milling does
            line.category_analysis = _category_analysis(category_end, policy, line)
        line.due_date = register.due_for(line)
        late = _late_reason(line, data, policy)
        _enter_manual(line, actor=actor, day=day, number=number, reason=reason, policy=policy)
        _save_manual(line, creating=True)
        _block_checks(line, policy)
        audit("sian.manual_recorded", {**register.audit_data(line), "sian_operation_number": number,
                                       "reason": reason, "without_fact": True, **_late_audit(late)},
              actor=actor, target=line, after=register.audit_data(line))
        register.publish([line.id], actor=actor)
    return line


def record_manual(data, *, actor):
    """``POST /sian/operations/manual/``: a line already entered by hand on the SIAN portal
    (``manual_entry``, ``accepted``, its SIAN number), on the same source key: the open line of
    the key becomes it, or a new one (a new revision after a rejection or a cancellation). With four
    eyes it waits in ``awaiting_second``, confirmed by who entered it, for another user's confirmation;
    a failed ``block`` check refuses it (409 ``check_failed``). Without ``source_key`` and with a ``code`` among T10, O0, T11,
    O1, Z: a line with no fact behind it (``record_manual_without_fact``)."""
    data = data if isinstance(data, dict) else {}
    key = data.get("source_key")
    if key in (None, "") and data.get("code") is not None:
        return record_manual_without_fact(data, actor=actor)
    if not isinstance(key, str) or not sources.valid_key(key) or sources.is_manual_key(key):
        raise SianError(400, "invalid_source_key", "Chiave della sorgente non valida.", field="source_key")
    number = _manual_number(data)
    day = _manual_day(data)
    reason = clean_reason(data.get("reason"))
    policy = register.policy_now()
    with transaction.atomic():
        lock_key_links(key, policy=policy)  # 7, 11. the tanks and the lot the line references, before the rows (12)
        rows = register.lock_key(key)
        head = rows[-1] if rows else None
        if head is not None and head.status in SENT_STATUSES and head.action != CANCEL:
            raise SianError(409, "already_sent", "La registrazione è già inviata.", operation_id=head.id, current_status=head.status)
        spec = sources.spec_for(key, policy=policy)
        creating = not (head is not None and head.status in OPEN_STATUSES)
        if not creating:
            line = head
            before = register.audit_data(line)
            if spec is not None:
                register.apply_spec(line, spec)
        else:
            if spec is None:
                raise SianError(400, "source_unknown", "Nessun fatto del gestionale corrisponde alla chiave.", field="source_key")
            before = None
            sent = [row for row in rows if row.status in SENT_STATUSES]
            registered = bool(sent) and sent[-1].action != CANCEL
            line = register._new_line(spec, actor=actor, revision=(head.revision + 1) if head else 0,
                                      action=UPDATE if registered else INSERT, corrects=head if head is not None else None,
                                      base=sent[-1] if sent else None)
        # a registration past its term, as a confirmation: the warning acknowledged and the reason of the delay
        late = _late_reason(line, data, policy)
        _enter_manual(line, actor=actor, day=day, number=number, reason=reason, policy=policy)
        _save_manual(line, creating=creating)
        _block_checks(line, policy)
        audit("sian.manual_recorded", {**register.audit_data(line), "sian_operation_number": number, "reason": reason,
                                       **_late_audit(late)}, actor=actor, target=line, before=before, after=register.audit_data(line))
        register.publish([line.id], actor=actor)
        _reconcile([line.ticket_id], actor=actor)
    return line


# --- edit a draft ------------------------------------------------------------------------------


def _derived_error(field):
    kind = DERIVED_FIELDS.get(field, "state")
    return SianError(400, "field_derived", f"Campo derivato dalla sorgente. {DERIVED_HINTS[kind]}", field=field,
                     hint=kind)


def _bool(value, field):
    if not isinstance(value, bool):
        raise SianError(400, "invalid_value", "Vero o falso.", field=field)
    return value


TIME_FORMAT = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)(?::00)?$")
TEXT_LIMITS = {"collar_series_from": 30, "collar_series_to": 30, "certificate_number": 40}
CAPACITY_MAX = Decimal("999.999")


def _dop_value(field, value):
    """A field of the DOP/IGP oil from a PATCH (None/"" clears it): dates not in the future, times
    ``HH:MM``, the vintage a year, the series and the certificate texts, the package capacity in
    litres with 3 decimals at most."""
    if field in ("harvest_date", "milling_date", "certificate_date"):
        return parse_day(value, field, required=False)
    if field in ("harvest_time", "milling_time"):
        if value in (None, ""):
            return None
        match = TIME_FORMAT.match(value) if isinstance(value, str) else None
        if match is None:
            raise SianError(400, "invalid_value", "Orario nel formato HH:MM.", field=field)
        return datetime.strptime(f"{match.group(1)}:{match.group(2)}", "%H:%M").time()
    if field == "vintage":
        if value in (None, ""):
            return None
        if isinstance(value, bool) or not isinstance(value, int) or not 2000 <= value <= timezone.localdate().year + 1:
            raise SianError(400, "invalid_value", "Indica il primo anno della campagna (per esempio 2026).", field=field)
        return value
    if field == "package_capacity_liters":
        if value in (None, ""):
            return None
        try:
            amount = Decimal(str(value)) if not isinstance(value, (bool, float)) else None
        except InvalidOperation:
            amount = None
        if amount is None or not amount.is_finite() or amount <= 0 or amount > CAPACITY_MAX or -amount.as_tuple().exponent > 3:
            raise SianError(400, "invalid_value", "Litri maggiori di zero, con al massimo 3 decimali.",
                            field=field)
        return amount.quantize(Decimal("0.001"))
    limit = TEXT_LIMITS[field]
    if value is None:
        return ""
    if not isinstance(value, str) or len(value.strip()) > limit:
        raise SianError(400, "invalid_value", f"Al massimo {limit} caratteri.", field=field)
    return value.strip()


def _line_analyses(line) -> list:
    """The live analyses of a live sample of the line's partita or milling, or of its tank and owner from its day on,
    the latest sampled first."""
    subject = Q(sample__ticket_id=line.ticket_id) if line.ticket_id else Q()
    if line.milling_batch_id:
        subject |= Q(sample__milling_batch_id=line.milling_batch_id)
    if line.tank_id and line.operation_date:
        subject |= Q(sample__tank_id=line.tank_id, sample__owner_id=line.customer_id, sample__sampled_at__gte=start_of(line.operation_date))
    if not subject:
        return []
    return list(OilAnalysis.objects.filter(subject, voided_at__isnull=True, sample__voided_at__isnull=True)
                .select_related("sample").order_by("-sample__sampled_at", "-id"))


def _assessment(line, analysis) -> dict:
    """``analysis`` read with the limits of its sampling and of the line's day, the stricter (as the classification)."""
    from .. import quality

    days = [quality.sampling_day(analysis.sample), *([line.operation_date] if line.operation_date else [])]
    return quality.evaluate_stricter(quality.analysis_values(analysis), days)


def _proving(line, analyses) -> dict:
    """``{category: analysis}``: the latest of ``analyses`` that proves each category."""
    from .. import quality

    proved = {}
    for analysis in analyses:
        status = _assessment(line, analysis)["status"]
        for category in quality.DECIDING:
            if status.get(category) == "met":
                proved.setdefault(category, analysis)
        proved.setdefault(oil_categories.LAMPANTE, analysis)  # the lowest category: any analysis allows it
    return proved


def requires_analysis(category, policy) -> bool:
    """Whether the policy blocks ``category`` on the oil of a milling without its analysis."""
    lampante = category == oil_categories.LAMPANTE
    setting = policy.classification_analysis_required_lampante if lampante else policy.classification_analysis_required
    return setting == AdminPolicy.QUALITY_BLOCK


def milled_category_choices(line, policy) -> list:
    """The categories the draft of a milling's oil takes: those the policy blocks only with an analysis that proves them."""
    proved = _proving(line, _line_analyses(line))
    return [category for category in oil_categories.CODES
            if category in (oil_categories.PENDING, line.category) or category in proved or not requires_analysis(category, policy)]


def _category_analysis(category, policy, line):
    """The analysis that proves ``category`` on the oil of ``line`` (None without one), or the refusal: the milled oil of a
    T0A/T0B draft, the oil of a tank of a T10/O0/T11/O1 recorded by hand without a fact."""
    if category == oil_categories.PENDING:
        return None
    analyses = _line_analyses(line)
    analysis = _proving(line, analyses).get(category)
    if analysis is None and requires_analysis(category, policy):
        # guida v6 p. 77: the oil of a milling stays "in attesa di classificazione" until an analysis proves its
        # category, by the limits of the classification (quality.classification_check); stricter than it on the
        # parameters missing, which the classification lets confirm with a reason: here the oil stays "in attesa"
        if analyses:
            latest = _assessment(line, analyses[0])
            missing = ([item["parameter"] for item in latest["missing"] if item["category"] == category]
                       if latest["status"].get(category) == "unknown" else [])
            raise SianError(409, "analysis_does_not_support_category", "Le analisi dell'olio non dimostrano questa categoria.",
                            field="category", category=category, analysis_ids=[item.id for item in analyses],
                            **({"missing": missing} if missing else {}))
        raise SianError(409, "category_requires_classification",
                        "Senza analisi l'olio resta in attesa: registra la classificazione con l'analisi.",
                        field="category", category=category)
    return analysis


def _edits(line, data, policy):
    """The validated changes of a PATCH body (``{field: value}``)."""
    code = ledger.code_of(line)
    changes = {}
    cache = {}

    def spec():
        if "spec" not in cache:
            cache["spec"] = sources.spec_for(line.source_key)
        return cache["spec"]

    for field, value in data.items():
        if field == "reason":
            continue
        if field in DERIVED_FIELDS:
            raise _derived_error(field)
        if field not in EDITABLE_FIELDS:
            raise SianError(400, "unknown_field", "Campo sconosciuto.", field=field)
        if field == "document_type":
            if value not in DOCUMENT_TYPES:
                raise SianError(400, "invalid_document_type", f"Tipi ammessi: {', '.join(item for item in DOCUMENT_TYPES if item)}.",
                                field=field)
            changes[field] = value
        elif field == "document_number":
            if not isinstance(value, str) or len(value.strip()) > 40:
                raise SianError(400, "invalid_value", "Al massimo 40 caratteri.", field=field)
            changes[field] = value.strip()
        elif field == "document_date":
            changes[field] = parse_day(value, field, required=False)
        elif field == "notes":
            if not isinstance(value, str) or len(value) > NOTES_MAX:
                raise SianError(400, "invalid_value", f"Al massimo {NOTES_MAX} caratteri.", field=field)
            changes[field] = value.strip()
        elif field in ("cold_extraction", "first_cold_pressing"):
            if code not in ("T0A", "T0B"):
                raise SianError(400, "field_derived", "Si indica solo sulla produzione (T0A, T0B).", field=field,
                                hint="state")
            changes[field] = _bool(value, field)
            if changes[field]:
                # only on a milling eligible to the mention, with the line's system
                from ..quality_cold import cold_flag_refusal

                refusal = cold_flag_refusal(line.milling_batch_id, field, category=changes.get("category", line.category))
                if refusal is not None:
                    raise SianError(409, refusal[0], refusal[1], field=field, batch_id=line.milling_batch_id)
        elif field == "category":
            category = normalize_category(value if isinstance(value, str) else "")
            if not oil_categories.is_known(category):
                raise SianError(400, "invalid_category", f"Categorie ammesse: {', '.join(oil_categories.CODES)}.", field=field)
            # a load's category is the office's; an unload's derives from the stock, unless the
            # register knows none (only the base of the opening balances)
            unknown_stock = spec() is not None and spec()["category_mode"] == "derived" and not spec()["category"]
            if code not in CATEGORY_EDITABLE_CODES and not unknown_stock:
                raise SianError(400, "field_derived", DERIVED_HINTS["category"], field=field, hint="category")
            if code in MILLED_OIL_CODES and category != line.category:
                # the line keeps the analysis its category rests on
                changes["category_analysis_id"] = getattr(_category_analysis(category, policy, line), "id", None)
            changes[field] = category
        elif field == "category_end":
            # the category at the end: a transfer (T12, M1/M2) or a change chosen by hand may change
            # it (guida v6 pp. 69, 79); a classification's comes from its fact
            category = normalize_category(value if isinstance(value, str) else "")
            if not oil_categories.is_known(category):
                raise SianError(400, "invalid_category", f"Categorie ammesse: {', '.join(oil_categories.CODES)}.", field=field)
            chosen = changes.get("code").code if changes.get("code") is not None else code
            fact_end = spec() is not None and spec()["category_mode"] == "fixed"
            if chosen not in CATEGORY_CHANGE_CODES or fact_end:
                raise SianError(400, "field_derived", DERIVED_HINTS["category_end"], field=field,
                                hint="category_end")
            changes[field] = category
        elif field in DOP_EDITABLE_FIELDS:
            changes[field] = _dop_value(field, value)
        elif field == "code":
            # chosen by hand only where the source does not say it (a mix: needs_code)
            if not line.needs_code and not (spec() is not None and spec()["needs_code"]):
                raise SianError(400, "field_derived", DERIVED_HINTS["code"], field=field, hint="code")
            row = register.code_row(value.strip(), line.operation_date) if isinstance(value, str) and value.strip() else None
            if row is None:
                raise SianError(400, "invalid_code", "Codice dell'operazione sconosciuto.", field=field)
            # a line of the pomace takes a G/TG code, a line of the oil never one
            if (row.code in POMACE_CODES) != sources.is_pomace_key(line.source_key):
                raise SianError(400, "invalid_code", "La sansa si registra con i codici G e TG, l'olio con gli altri.",
                                field=field)
            changes["code"] = row
        elif field == "operation_date":
            if code not in DATE_EDITABLE_CODES:
                raise SianError(400, "field_derived", DERIVED_HINTS["date"], field=field, hint="date")
            day = parse_day(value, field)
            bounds = spec()["date_bounds"] if spec() is not None else None
            if bounds is None or not bounds[0] <= day <= bounds[1]:
                raise SianError(400, "invalid_date", "La data va dalla prima pesata alla fine della molitura.", field=field,
                                min=bounds[0].isoformat() if bounds else None, max=bounds[1].isoformat() if bounds else None)
            changes[field] = day
    return changes


def _edit_view(line, fields):
    """The audit view of the edited fields: the notes only as changed, never their text."""
    view = {}
    for field in fields:
        value = getattr(line, field)
        if field == "notes":
            view["has_notes"] = bool(value)
        elif field == "code":
            view["code"] = value.code if value is not None else None
        elif field in ("collar_series_from", "collar_series_to", "certificate_number"):
            view[f"has_{field}"] = bool(value)  # free texts: only whether they are set
        elif hasattr(value, "isoformat"):
            view[field] = value.isoformat()
        elif isinstance(value, Decimal):
            view[field] = str(value)
        else:
            view[field] = value
    return view


def patch(pk, data, *, actor):
    """``PATCH /sian/operations/{id}/`` of a draft, with a reason: the
    document, the notes, the category of a load (of an unload whose stock has none), the code of a
    line without one, the date of a T0A/T0B within its bounds, the cold flags of a production."""
    data = data if isinstance(data, dict) else {}
    reason = clean_reason(data.get("reason"))
    policy = register.policy_now()
    with transaction.atomic():
        dependents = []
        if "category" in data:
            # the keys that follow the category, locked with the line's in one pass by increasing id
            unlocked = SianOperation.objects.select_related("code").filter(pk=pk).first()
            dependents = dependent_keys(unlocked) if unlocked is not None else []
            register.lock_keys(dependents + ([unlocked.source_key] if unlocked is not None else []))
        line = line_for_update(pk)
        if line.status in SENT_STATUSES:
            raise _immutable(line)
        if line.status != DRAFT:
            raise SianError(409, "draft_not_editable", "Si modifica solo una bozza (ritira prima la conferma).", operation_id=line.id,
                            current_status=line.status)
        changes = _edits(line, data, policy)
        if not changes:
            raise SianError(400, "nothing_to_change", "Nessun campo da modificare.")
        fields = sorted(changes)
        before = _edit_view(line, fields)
        old_category = line.category
        for field, value in changes.items():
            setattr(line, field, value)
        if "code" in changes:
            line.needs_code = False
        if "operation_date" in changes:
            line.campaign = Campaign.for_date(line.operation_date)
            line.due_date = register.due_for(line)
        line.save()
        results = run_checks([_reload([line.id])[line.id]], policy=policy)[line.id]
        _store(line, results)
        audit("sian.draft_edited", {"operation_id": line.id, "source_key": line.source_key, "fields": fields, "reason": reason},
              actor=actor, target=line, before=before, after=_edit_view(line, fields))
        touched = [line.id]
        if "category" in changes and changes["category"] != old_category:
            touched.extend(item.id for item in _resync_dependents(dependents, actor=actor))
        register.publish(touched, actor=actor)
    return line


def dependent_keys(line) -> list:
    """The keys whose open lines follow the category of ``line``: the lines of the same (tank,
    owner) take the category of the stock, the C4 of the partita of a T0A/T0B follow it."""
    condition = Q(pk__in=[])
    if line.tank_id:
        condition |= Q(tank_id=line.tank_id, customer_id=line.customer_id)
    if ledger.code_of(line) in ("T0A", "T0B") and line.ticket_id:
        condition |= Q(ticket_id=line.ticket_id, code__code="C4")
    return sorted(set(SianOperation.objects.filter(condition, status__in=OPEN_STATUSES).exclude(source_key=line.source_key)
                      .values_list("source_key", flat=True)))


def _resync_dependents(keys, *, actor):
    """``keys`` (``dependent_keys``, locked with the line by the caller) synced one at a time:
    every row of every key is locked by increasing id before the first sync."""
    register.lock_keys(keys)
    changed = []
    for key in keys:
        changed.extend(register.sync(key, actor=actor, reason="Categoria della giacenza cambiata"))
    return changed


# --- codes, subject code -----------------------------------------------------------------------


def patch_code(pk, data, *, actor):
    """``PATCH /sian/codes/{id}/`` (superuser): ``verified``, ``valid_to``, ``source``,
    ``description``. Audit ``sian.code_changed``."""
    data = data if isinstance(data, dict) else {}
    allowed = {"verified", "valid_to", "source", "description"}
    unknown = sorted(set(data) - allowed)
    if unknown:
        raise SianError(400, "unknown_field", f"{unknown[0]}: campo non modificabile.", field=unknown[0])
    if not data:
        raise SianError(400, "nothing_to_change", "Nessun campo da modificare.")
    with transaction.atomic():
        code = SianOperationCode.objects.select_for_update().filter(pk=pk).first()
        if code is None:
            raise SianError(404, "not_found", "Codice non trovato.")
        before = code_view(code)
        if "verified" in data:
            code.verified = _bool(data["verified"], "verified")
        if "valid_to" in data:
            day = parse_day(data["valid_to"], "valid_to", required=False, not_future=False)
            if day is not None and day < code.valid_from:
                raise SianError(400, "invalid_date", "La fine della validità non precede l'inizio.", field="valid_to")
            code.valid_to = day
        for field in ("source", "description"):
            if field in data:
                value = data[field]
                if not isinstance(value, str) or len(value.strip()) > 200 or (field == "description" and not value.strip()):
                    raise SianError(400, "invalid_value", "Testo di al massimo 200 caratteri.", field=field)
                setattr(code, field, value.strip())
        code.save()
        after = code_view(code)
        audit("sian.code_changed", {"code_id": code.id, "code": code.code, "fields": sorted(key for key in after if after[key] != before[key])},
              actor=actor, target=code, before=before, after=after)
    return code


def code_view(code) -> dict:
    return {"verified": code.verified, "valid_to": code.valid_to.isoformat() if code.valid_to else None, "source": code.source,
            "description": code.description}


def set_subject_code(customer_id, value, *, actor):
    """``PUT /customers/{id}/sian-subject/``: the customer's subject code at the SIAN (ANAGFCTO);
    "" clears it. Audit ``customer.sian_subject_changed`` with the customer number and whether a
    code is set, never the code."""
    if not isinstance(value, str) or not SUBJECT_CODE.match(value.strip()):
        raise SianError(400, "invalid_subject_code", "Codice soggetto SIAN: lettere e cifre, al massimo 20.", field="sian_subject_code")
    value = value.strip()
    with transaction.atomic():
        customer = Customer.objects.select_for_update().filter(pk=customer_id).first()
        if customer is None:
            raise SianError(404, "not_found", "Cliente non trovato.")
        before = {"has_subject_code": bool(customer.sian_subject_code)}
        if customer.sian_subject_code != value:
            customer.sian_subject_code = value
            customer.save(update_fields=["sian_subject_code"])
            audit("customer.sian_subject_changed", {"customer_id": customer.id, "customer_number": customer.customer_number,
                                                    "has_subject_code": bool(value)},
                  actor=actor, target=customer, before=before, after={"has_subject_code": bool(value)})
    return customer


# --- the policy --------------------------------------------------------------------------------

SECTION = "sian"
ROLE_VALUES = tuple(value for value, _label in AdminPolicy.ROLE_GROUP_CHOICES)
FOUR_EYES_FIELDS = ("sian_four_eyes", "sian_rettifica_four_eyes")


def policy_body(policy=None) -> dict:
    from . import adapters

    policy = policy or AdminPolicy.get_current()
    data = {field: getattr(policy, field) for field in AdminPolicy.SECTIONS[SECTION]}
    data["sian_registry_start_date"] = policy.sian_registry_start_date.isoformat() if policy.sian_registry_start_date else None
    data["sian_measured_tolerance_percent"] = str(policy.sian_measured_tolerance_percent)
    data["updated_at"] = policy.updated_at.isoformat() if policy.updated_at else None
    data["updated_by"] = policy.updated_by.username if policy.updated_by_id else None
    data["checks"] = checks.catalogue(policy, official=_official(policy))
    data["adapters"] = adapters.available()
    data["categories"] = [{"code": code, "label": label, "with_origin": code in oil_categories.WITH_ORIGIN}
                          for code, label in oil_categories.LABELS.items()]
    data["origin_codes"] = list(ORIGIN_CODES)
    data["manual_codes"] = sorted(MANUAL_CODES)
    data["sian_reg_days"] = register.registration_term(timezone.localdate())
    return data


def _policy_errors(body):
    from . import adapters

    errors = {}
    fields = AdminPolicy.SECTIONS[SECTION]
    for key, value in body.items():
        if key not in fields:
            errors[key] = "Campo non di questa sezione."
        elif key == "sian_confirm_roles" and value not in ROLE_VALUES:
            errors[key] = f"Valori ammessi: {', '.join(ROLE_VALUES)}."
        elif key in FOUR_EYES_FIELDS and not isinstance(value, bool):
            errors[key] = "Vero o falso."
        elif key == "sian_due_warning_days" and (isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= 30):
            errors[key] = "Un numero di giorni da 0 a 30."
        elif key == "sian_check_policies":
            if not isinstance(value, dict):
                errors[key] = "Un oggetto {codice: block | warn}."
                continue
            wrong = {code: ("Controllo fisso: non si configura." if code in checks.FIXED else "Controllo sconosciuto.")
                     for code in value if code not in checks.CONFIGURABLE}
            wrong.update({code: "Valori ammessi: block, warn." for code, level in value.items()
                          if code in checks.CONFIGURABLE and level not in (checks.BLOCK, checks.WARN)})
            if wrong:
                errors[key] = wrong
        elif key == "sian_export_adapter" and (not isinstance(value, str) or adapters.get(value) is None):
            errors[key] = "Adattatore non disponibile."
        elif key == "sian_establishment_code" and (not isinstance(value, str) or not ESTABLISHMENT.match(value.strip())):
            errors[key] = "Codice stabilimento: lettere, cifre, - / _, al massimo 20."
        elif key == "sian_operator_cuaa" and (not isinstance(value, str)
                                              or (value.strip() and not OPERATOR_CUAA.match(value.strip().upper()))):
            errors[key] = "CUAA del frantoio: 16 caratteri (codice fiscale) o 11 cifre (partita IVA)."
        elif key == "sian_registry_start_date" and value is not None:
            try:
                parsed = parse_date(value) if isinstance(value, str) else None
            except ValueError:
                parsed = None
            if parsed is None:
                errors[key] = "Una data AAAA-MM-GG, o null."
        elif key == "sian_default_origin_code" and value not in ORIGIN_CODES:
            errors[key] = "Una macro-area da 1 a 14."
        elif key == "sian_measured_tolerance_percent" and _percent(value) is None:
            errors[key] = "Una percentuale da 0 a 100, al massimo 2 decimali."
    return errors


def _percent(value):
    """A percentage from 0 to 100 with at most 2 decimals, else None."""
    if isinstance(value, (bool, float)) or not isinstance(value, (str, int)):
        return None
    try:
        number = Decimal(str(value).strip())
    except InvalidOperation:
        return None
    if not number.is_finite() or not Decimal("0") <= number <= Decimal("100") or -number.as_tuple().exponent > 2:
        return None
    return number.quantize(Decimal("0.01"))


def _masked(values):
    """The policy as the audit keeps it: the operator's CUAA only as set or not."""
    masked = dict(values)
    if "sian_operator_cuaa" in masked:
        masked["sian_operator_cuaa"] = "[impostato]" if masked["sian_operator_cuaa"] else ""
    if masked.get("sian_registry_start_date") is not None and not isinstance(masked["sian_registry_start_date"], str):
        masked["sian_registry_start_date"] = masked["sian_registry_start_date"].isoformat()
    if isinstance(masked.get("sian_measured_tolerance_percent"), Decimal):
        masked["sian_measured_tolerance_percent"] = str(masked["sian_measured_tolerance_percent"])
    return masked


def update_policy(body, *, actor):
    """``PATCH /admin-policy/sian/`` (ADMINS; the four eyes switched off by a superuser only): only the fields of
    the section, under the row's lock; audit ``policy.changed`` with the operator's CUAA masked."""
    body = body if isinstance(body, dict) else {}
    errors = _policy_errors(body)
    if errors or not body:
        raise SianError(400, "invalid_policy", "Regole SIAN non valide.", errors=errors)
    with transaction.atomic():
        AdminPolicy.get_current()
        policy = AdminPolicy.objects.select_for_update().get(pk=1)
        for field in FOUR_EYES_FIELDS:
            # an administrator switching them off could confirm alone and switch them back on: a superuser decides
            if body.get(field) is False and getattr(policy, field) and not has_role(actor, SUPERUSER):
                raise SianError(403, "superuser_required", "Solo un superuser spegne i quattro occhi.", field=field)
        fields = AdminPolicy.SECTIONS[SECTION]
        before = {field: getattr(policy, field) for field in fields}
        for key, value in body.items():
            if key == "sian_registry_start_date":
                value = parse_date(value) if value else None
            elif key in ("sian_establishment_code",):
                value = value.strip()
            elif key == "sian_operator_cuaa":
                value = value.strip().upper()
            elif key == "sian_measured_tolerance_percent":
                value = _percent(value)
            setattr(policy, key, value)
        policy.updated_by = user_or_none(actor)
        policy.save()
        after = {field: getattr(policy, field) for field in fields}
        changed = sorted(field for field in fields if after[field] != before[field])
        if changed:
            audit("policy.changed", {"section": SECTION, "fields": changed}, actor=actor, target=policy,
                  before=_masked(before), after=_masked(after))
    return policy


# --- deadlines ---------------------------------------------------------------------------------


DUE_STATES = ("overdue", "soon")


def due_state(day, policy=None) -> Case:
    """A line's deadline state on ``day``, the one rule of its badge, of the list's ``?due_state=`` and of
    the dashboard's counts: ``overdue``, ``soon`` (within ``sian_due_warning_days``) or ``ok`` while open
    or in a file not uploaded yet; then ``late`` if uploaded after the deadline, else ``ok`` (exported)
    or ``none`` (registered, rejected, cancelled)."""
    policy = policy or AdminPolicy.read_current()
    horizon = day + timedelta(days=policy.sian_due_warning_days or 0)
    awaiting = Q(status__in=OPEN_STATUSES) | Q(status=EXPORTED, submission__uploaded_at__isnull=True)
    return Case(
        When(awaiting & Q(due_date__lt=day), then=Value("overdue")),
        When(awaiting & Q(due_date__lte=horizon), then=Value("soon")),
        When(awaiting, then=Value("ok")),
        # the day of the upload in Europe/Rome (the current time zone)
        When(status__in=SENT_STATUSES, due_date__lt=TruncDate("submission__uploaded_at"), then=Value("late")),
        When(status=EXPORTED, then=Value("ok")),
        default=Value("none"), output_field=CharField())


def with_due_state(queryset, day, policy=None):
    """``queryset`` with each line's ``due_state`` on ``day`` (the badge ``bodies.line_body`` shows)."""
    return queryset.annotate(due_state=due_state(day, policy))


def due_filter(state, day, policy=None) -> Q:
    """The lines whose ``due_state`` on ``day`` is ``state`` (``overdue`` or ``soon``)."""
    if state not in DUE_STATES:
        raise SianError(400, "invalid_filters", f"Valori ammessi: {', '.join(DUE_STATES)}.", field="due_state")
    return Q(Exact(due_state(day, policy), state))


def due_counts(day, policy=None) -> dict:
    """``{due_soon, overdue}`` (``due_filter``; a line uploaded and waiting
    for its outcome is not late)."""
    policy = policy or AdminPolicy.read_current()
    return {"due_soon": SianOperation.objects.filter(due_filter("soon", day, policy)).count(),
            "overdue": SianOperation.objects.filter(due_filter("overdue", day, policy)).count()}


def deadline_refresh(*, today=None) -> int:
    """The morning recomputation of the ``deadline`` check of the open lines (Celery beat 06:30):
    returns how many lines changed."""
    today = today or timezone.localdate()
    policy = AdminPolicy.get_current()
    changed = 0
    with transaction.atomic():
        # the lines already checked (a line never checked shows "unchecked", not a lone deadline)
        lines = list(SianOperation.objects.select_for_update().filter(status__in=OPEN_STATUSES).exclude(check_results=[])
                     .order_by("id"))
        for line in lines:
            results = [result for result in (line.check_results or []) if result.get("code") != "deadline"]
            late = (today - line.due_date).days
            result = {"code": "deadline", "severity": checks.severity("deadline", policy, line), "passed": late <= 0,
                      "due_date": line.due_date.isoformat()}
            if late > 0:
                result.update({"message": "Registrazione tardiva: il termine è scaduto.", "days_late": late,
                               "reason_codes": list(checks.DEADLINE_REASON_CODES)})
            results = line_results(line, [*results, result])
            if results != (line.check_results or []):
                SianOperation.objects.filter(pk=line.pk).update(check_results=results)
                changed += 1
    return changed


def _reconcile(ticket_ids, *, actor):
    """The SIAN items of the reconciliation of these partite (after the SIAN lines, §1.4)."""
    from ...models import QueueTicket
    from .. import reconciliation

    for ticket in QueueTicket.objects.filter(pk__in=[pk for pk in ticket_ids if pk]):
        reconciliation.refresh(ticket=ticket, actor=actor)
