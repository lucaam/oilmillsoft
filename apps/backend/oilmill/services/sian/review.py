"""The office's actions on the SIAN register (docs/specs/amministrazione-sian-pacchetti.md §9.3,
§9.4; amministrazione-parere-ondata-f.md §2): edit a draft, check, confirm (four eyes by policy),
withdraw a confirmation, discard, correct a line sent (revision), record a line entered by hand on
the portal; the codes, the customer's subject code, the ``sian`` policy, the deadlines.

Every write locks the lines (§1.4: the SIAN lines by increasing id, then the counter of the
progressive), recomputes the derived fields from the source where the rules say so (decision 1),
writes an AuditEvent with the actor and publishes ``sian.updated`` after the commit. Refusals are
``SianError`` with a stable code. The permissions are the views' (``sian_confirm_roles``).
"""

import re
from datetime import date, timedelta

from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_date

from ...models import AdminPolicy, Campaign, Customer, SianOperation, SianOperationCode
from ..audit import record as audit
from . import (
    AWAITING_SECOND,
    CANCEL,
    CANCELLED,
    CATEGORIES,
    CATEGORY_EDITABLE_CODES,
    CONFIRMED,
    DATE_EDITABLE_CODES,
    DRAFT,
    INSERT,
    OPEN_STATUSES,
    ORIGIN_CODES,
    SENT_STATUSES,
    UPDATE,
    SianError,
    checks,
    clean_reason,
    ledger,
    normalize_category,
    register,
    sources,
)

LINE_RELATED = (
    "code", "customer", "tank", "tank_to", "bottling_run", "delivery_note", "milling_batch", "campaign", "ticket__campaign",
    "submission", "confirmed_by", "second_confirmed_by", "created_by",
)
MAX_IDS = 500
EDITABLE_FIELDS = frozenset({
    "document_type", "document_number", "document_date", "notes", "category", "code", "operation_date",
    "cold_extraction", "first_cold_pressing",
})
DERIVED_HINTS = {
    "quantity": "Le quantità vengono dalla sorgente: correggi l'olio misurato (correzione dell'olio).",
    "movement": "Il soggetto e le botti vengono dal movimento: storna il movimento e registralo di nuovo.",
    "provenance": "La provenienza viene dalle pesate della partita o dalla botte: correggila alla sorgente.",
    "lot": "Lotto e DDT vengono dal confezionamento: storna il lotto o annulla il DDT.",
    "state": "Lo stato cambia solo con le azioni del registro (conferma, ritiro, scarto, rettifica).",
    "category": "La categoria di uno scarico deriva dalla giacenza della botte nel registro.",
    "date": "La data deriva dalla sorgente: correggi la data del fatto (occurred_on).",
    "code": "Il codice deriva dalla sorgente; si sceglie solo per le righe senza codice.",
}
DERIVED_FIELDS = {
    "olives_kg": "quantity", "oil_kg": "quantity", "oil_liters": "quantity",
    "customer": "movement", "customer_id": "movement", "tank": "movement", "tank_id": "movement", "tank_to": "movement",
    "tank_to_id": "movement", "is_third_party": "movement", "tank_movement": "movement", "tank_movement_id": "movement",
    "settlement": "movement", "settlement_id": "movement", "ticket": "movement", "ticket_id": "movement",
    "milling_batch": "movement", "milling_batch_id": "movement",
    "certification": "provenance", "is_organic": "provenance", "origin_code": "provenance", "origin_specific": "provenance",
    "bottling_run": "lot", "bottling_run_id": "lot", "lot": "lot", "delivery_note": "lot", "delivery_note_id": "lot",
    "status": "state", "action": "state", "revision": "state", "source_key": "state", "registration_seq": "state",
    "sian_operation_number": "state", "submission": "state", "submission_id": "state", "manual_entry": "state",
    "confirmed_by": "state", "second_confirmed_by": "state", "corrects": "state", "corrects_id": "state",
    "correction_reason": "state", "needs_review": "state", "needs_code": "state", "content_snapshot": "state",
    "check_results": "state", "campaign": "date", "due_date": "date", "category_end": "category",
}
DOCUMENT_TYPES = tuple(code for code, _label in SianOperation.DOCUMENT_TYPE_CHOICES)
SUBJECT_CODE = re.compile(r"^[A-Za-z0-9]{0,20}$")
OPERATOR_CUAA = re.compile(r"^(?:[A-Z0-9]{16}|[0-9]{11})$")
ESTABLISHMENT = re.compile(r"^[A-Za-z0-9/_-]{0,20}$")
NOTES_MAX = 1000


def _now():
    return timezone.now()


def _user(actor):
    return actor if getattr(actor, "pk", None) else None


def parse_ids(value, *, field="ids"):
    """A list of 1 to 500 positive ids (400 ``invalid_ids``)."""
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
            raise SianError(400, "invalid_date", f"{field}: una data AAAA-MM-GG.", field=field)
        return None
    try:
        day = parse_date(str(value)) if not isinstance(value, date) else value
    except ValueError:
        day = None
    if day is None:
        raise SianError(400, "invalid_date", f"{field}: una data AAAA-MM-GG.", field=field)
    if not_future and day > timezone.localdate():
        raise SianError(400, "invalid_date", f"{field}: la data non può essere futura.", field=field)
    return day


def lines_for_update(ids):
    """The lines ``ids`` with their relations, after locking every row of their source keys by
    increasing id (§1.4; the revisions of a key are written under the same locks)."""
    keys = set(SianOperation.objects.filter(pk__in=ids).values_list("source_key", flat=True))
    register.lock_keys(keys)
    return list(SianOperation.objects.select_for_update(of=("self",)).select_related(*LINE_RELATED).filter(pk__in=ids).order_by("id"))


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
    return checks.run(lines, policy=policy, request_ids=request_ids, official=_official(policy), suggestions=suggestions_for(lines))


def _store(line, results):
    if line.check_results != results:
        line.check_results = results
        SianOperation.objects.filter(pk=line.pk).update(check_results=results, updated_at=_now())


# --- check -------------------------------------------------------------------------------------


def check(ids, *, actor):
    """``POST /sian/operations/check/``: the derived fields again from the source, then the checks
    of the lines together (the register view counts them all). The results are stored on the open
    lines. Returns ``[{id, status, checks, summary}]``."""
    ids = parse_ids(ids)
    policy = register.policy_now()
    with transaction.atomic():
        lines = lines_for_update(ids)
        _refresh(lines, actor=actor)
        current = _reload([line.id for line in lines])
        lines = [current[line.id] for line in lines]
        results = run_checks(lines, policy=policy)
        for line in lines:
            if line.status in OPEN_STATUSES:
                _store(line, results[line.id])
    found = {line.id for line in lines}
    rows = [{"id": line.id, "status": line.status, "checks": results[line.id], "summary": checks.summary(results[line.id])}
            for line in lines]
    rows.extend({"id": pk, "status": None, "outcome": "not_found"} for pk in ids if pk not in found)
    register.publish([line.id for line in lines if line.status in OPEN_STATUSES], actor=actor)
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


def needs_two(line, policy) -> bool:
    """Four eyes: the policy for every line, or ``sian_rettifica_four_eyes`` for a revision of a
    line already sent (decision 7)."""
    if policy.sian_four_eyes:
        return True
    if policy.sian_rettifica_four_eyes and line.revision > 0:
        return SianOperation.objects.filter(source_key=line.source_key, revision__lt=line.revision,
                                            status__in=SENT_STATUSES).exists()
    return False


def _parse_acknowledge(value):
    if value in (None, ""):
        return set()
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise SianError(400, "invalid_acknowledge", "acknowledge: un elenco di codici di avviso.", field="acknowledge")
    return set(value)


def confirm(ids, *, actor, acknowledge=None, deadline_reason=None):
    """``POST /sian/operations/confirm/`` (§9.3 "Stati e conferma"): returns ``(results, status)``.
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
        _refresh(lines, actor=actor)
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
        confirmed = sorted(active.values(), key=lambda line: (line.operation_date, line.id))
        for line in confirmed:
            before = register.audit_data(line)
            warnings = [result["code"] for result in checks.failed(results[line.id], checks.WARN)]
            second = line.status == AWAITING_SECOND
            if second:
                line.status = CONFIRMED
                line.second_confirmed_by = _user(actor)
                line.second_confirmed_at = now
                event = "sian.second_confirmed"
            else:
                line.confirmed_by = _user(actor)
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
        for line in lines:
            if line.id in results and line.id not in active:
                _store(line, results[line.id])
        register.publish(list(outcomes), actor=actor)
    rows = [outcomes[pk] for pk in ids if pk in outcomes]
    if rows and all(row["outcome"] == "four_eyes_same_user" for row in rows):
        return rows, 409
    return rows, 200


# --- withdraw, discard, revision ---------------------------------------------------------------


def _immutable(line):
    return SianError(409, "line_immutable", "La riga è già stata inviata: si corregge con una rettifica.", operation_id=line.id,
                     current_status=line.status)


def unconfirm(pk, *, reason, actor):
    """A line ``confirmed`` or ``awaiting_second``, not exported yet, back to ``draft``."""
    reason = clean_reason(reason)
    with transaction.atomic():
        line = line_for_update(pk)
        if line.status in SENT_STATUSES:
            raise _immutable(line)
        if line.status not in (CONFIRMED, AWAITING_SECOND):
            raise SianError(409, "not_confirmed", "La riga non è confermata.", operation_id=line.id, current_status=line.status)
        before = register.audit_data(line)
        line.status = DRAFT
        register.clear_confirmation(line)
        line.save()
        audit("sian.unconfirmed", {**register.audit_data(line), "previous_status": before["status"], "reason": reason},
              actor=actor, target=line, before=before, after=register.audit_data(line))
        register.publish([line.id], actor=actor)
    return line


def discard(pk, *, reason, actor):
    """A draft ``cancelled`` with the marker of the discard: neither the hooks nor ``rebuild``
    bring it back (§9.3)."""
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
        line.content_snapshot = {"discarded": {"reason": reason, "user_id": getattr(_user(actor), "pk", None),
                                               "username": _user(actor).get_username() if _user(actor) else None,
                                               "at": timezone.localtime(_now()).isoformat()}}
        line.save()
        audit("sian.discarded", {**register.audit_data(line), "reason": reason}, actor=actor, target=line, before=before,
              after=register.audit_data(line))
        register.publish([line.id], actor=actor)
        _reconcile([line.ticket_id], actor=actor)
    return line


def rettifica(pk, *, reason, actor, action=UPDATE):
    """A revision of a line already sent (§9.3 "Immutabilità"): ``update`` (the derived fields of
    the source now; the office then edits document and notes) or ``cancel`` (the original's
    quantities). 409 ``rettifica_requires_sent``, ``rettifica_exists`` (a newer revision is open),
    ``source_missing`` (an update of a fact that is gone: cancel it), ``already_cancelled``."""
    reason = clean_reason(reason)
    if action not in (UPDATE, CANCEL):
        raise SianError(400, "invalid_action", "Azione della rettifica: update o cancel.", field="action")
    with transaction.atomic():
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
        spec = None
        if action == UPDATE:
            spec = sources.spec_for(line.source_key)
            if spec is None:
                raise SianError(409, "source_missing", "Il fatto non c'è più: la riga si annulla (action cancel).",
                                operation_id=line.id)
        revision = register._revision(head, spec, actor=actor, reason=reason, action=action, base=line)
        if revision is None:
            raise SianError(409, "rettifica_exists", "La riga ha già una revisione successiva.", operation_id=line.id)
        register.publish([revision.id], actor=actor)
    return revision


# --- manual entry ------------------------------------------------------------------------------


def record_manual(data, *, actor):
    """``POST /sian/operations/manual/``: a line already entered by hand on the SIAN portal
    (``manual_entry``, ``accepted``, its SIAN number), on the same source key: the open line of
    the key becomes it, or a new one (a new revision after a rejection or a cancellation). 400
    ``invalid_source_key``, ``source_unknown`` (no fact behind a key without lines),
    ``sian_number_required``; 409 ``already_sent``."""
    data = data if isinstance(data, dict) else {}
    key = data.get("source_key")
    if not isinstance(key, str) or not sources.valid_key(key):
        raise SianError(400, "invalid_source_key", "Chiave della sorgente non valida.", field="source_key")
    number = data.get("sian_operation_number")
    if not isinstance(number, str) or not number.strip() or len(number.strip()) > 40:
        raise SianError(400, "sian_number_required", "Indica il numero dell'operazione sul SIAN (al massimo 40 caratteri).",
                        field="sian_operation_number")
    day = parse_day(data.get("operation_date"), "operation_date")
    if day < timezone.localdate() - timedelta(days=366):
        raise SianError(400, "invalid_date", "operation_date: al massimo un anno fa.", field="operation_date")
    reason = clean_reason(data.get("reason"))
    policy = register.policy_now()
    with transaction.atomic():
        rows = register.lock_key(key)
        head = rows[-1] if rows else None
        if head is not None and head.status in SENT_STATUSES:
            raise SianError(409, "already_sent", "La registrazione è già inviata.", operation_id=head.id, current_status=head.status)
        spec = sources.spec_for(key, policy=policy)
        if head is not None and head.status in OPEN_STATUSES:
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
        line.operation_date = day
        line.campaign = Campaign.for_date(day)
        line.status = "accepted"
        line.manual_entry = True
        line.needs_review = False
        line.sian_operation_number = number.strip()
        line.outcome_message = f"Inserita a mano sul portale SIAN: {reason}"[:500]
        line.outcome_at = _now()
        if line.confirmed_by_id is None:
            line.confirmed_by = _user(actor)
            line.confirmed_at = _now()
        line.due_date = register.due_for(line)
        register.allocate_seq(line)
        line.content_snapshot = register.content(line)
        line.save()
        audit("sian.manual_recorded", {**register.audit_data(line), "sian_operation_number": line.sian_operation_number,
                                       "reason": reason}, actor=actor, target=line, before=before, after=register.audit_data(line))
        register.publish([line.id], actor=actor)
        _reconcile([line.ticket_id], actor=actor)
    return line


# --- edit a draft ------------------------------------------------------------------------------


def _derived_error(field):
    kind = DERIVED_FIELDS.get(field, "state")
    return SianError(400, "field_derived", f"{field}: campo derivato dalla sorgente. {DERIVED_HINTS[kind]}", field=field,
                     hint=kind)


def _bool(value, field):
    if not isinstance(value, bool):
        raise SianError(400, "invalid_value", f"{field}: vero o falso.", field=field)
    return value


def _edits(line, data):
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
            raise SianError(400, "unknown_field", f"{field}: campo sconosciuto.", field=field)
        if field == "document_type":
            if value not in DOCUMENT_TYPES:
                raise SianError(400, "invalid_document_type", f"Tipi ammessi: {', '.join(item for item in DOCUMENT_TYPES if item)}.",
                                field=field)
            changes[field] = value
        elif field == "document_number":
            if not isinstance(value, str) or len(value.strip()) > 40:
                raise SianError(400, "invalid_value", "document_number: al massimo 40 caratteri.", field=field)
            changes[field] = value.strip()
        elif field == "document_date":
            changes[field] = parse_day(value, field, required=False)
        elif field == "notes":
            if not isinstance(value, str) or len(value) > NOTES_MAX:
                raise SianError(400, "invalid_value", f"notes: al massimo {NOTES_MAX} caratteri.", field=field)
            changes[field] = value.strip()
        elif field in ("cold_extraction", "first_cold_pressing"):
            if code not in ("T0A", "T0B"):
                raise SianError(400, "field_derived", f"{field}: si indica solo sulla produzione (T0A, T0B).", field=field,
                                hint="state")
            changes[field] = _bool(value, field)
        elif field == "category":
            category = normalize_category(value if isinstance(value, str) else "")
            if category not in CATEGORIES:
                raise SianError(400, "invalid_category", f"Categorie ammesse: {', '.join(CATEGORIES)}.", field=field)
            # a load's category is the office's; an unload's derives from the stock, unless the
            # register knows none (only the base of the opening balances)
            unknown_stock = spec() is not None and spec()["category_mode"] == "derived" and not spec()["category"]
            if code not in CATEGORY_EDITABLE_CODES and not unknown_stock:
                raise SianError(400, "field_derived", f"category: {DERIVED_HINTS['category']}", field=field, hint="category")
            changes[field] = category
        elif field == "code":
            # chosen by hand only where the source does not say it (a mix: needs_code)
            if not line.needs_code and not (spec() is not None and spec()["needs_code"]):
                raise SianError(400, "field_derived", f"code: {DERIVED_HINTS['code']}", field=field, hint="code")
            row = register.code_row(value.strip(), line.operation_date) if isinstance(value, str) and value.strip() else None
            if row is None:
                raise SianError(400, "invalid_code", "Codice dell'operazione sconosciuto.", field=field)
            changes["code"] = row
        elif field == "operation_date":
            if code not in DATE_EDITABLE_CODES:
                raise SianError(400, "field_derived", f"operation_date: {DERIVED_HINTS['date']}", field=field, hint="date")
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
        elif isinstance(value, date):
            view[field] = value.isoformat()
        else:
            view[field] = value
    return view


def patch(pk, data, *, actor):
    """``PATCH /sian/operations/{id}/`` of a draft (§9.3 "Campi modificabili"), with a reason: the
    document, the notes, the category of a load (of an unload whose stock has none), the code of a
    line without one, the date of a T0A/T0B within its bounds, the cold flags of a production. 400
    ``reason_required``, ``field_derived`` (with ``hint``), ``unknown_field``, ``invalid_*``; 409
    ``draft_not_editable``, ``line_immutable``."""
    data = data if isinstance(data, dict) else {}
    reason = clean_reason(data.get("reason"))
    policy = register.policy_now()
    with transaction.atomic():
        line = line_for_update(pk)
        if line.status in SENT_STATUSES:
            raise _immutable(line)
        if line.status != DRAFT:
            raise SianError(409, "draft_not_editable", "Si modifica solo una bozza (ritira prima la conferma).", operation_id=line.id,
                            current_status=line.status)
        changes = _edits(line, data)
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
        if "category" in changes and changes["category"] != old_category and line.tank_id:
            touched.extend(item.id for item in _resync_unloads(line, actor=actor))
        register.publish(touched, actor=actor)
    return line


def _resync_unloads(line, *, actor):
    """The open unloads of the same (tank, owner) take the category of the stock again."""
    keys = list(SianOperation.objects.filter(tank_id=line.tank_id, customer_id=line.customer_id, status__in=OPEN_STATUSES)
                .exclude(source_key=line.source_key).values_list("source_key", flat=True))
    changed = []
    for key in dict.fromkeys(keys):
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
                raise SianError(400, "invalid_date", "valid_to: non prima di valid_from.", field="valid_to")
            code.valid_to = day
        for field in ("source", "description"):
            if field in data:
                value = data[field]
                if not isinstance(value, str) or len(value.strip()) > 200 or (field == "description" and not value.strip()):
                    raise SianError(400, "invalid_value", f"{field}: testo di al massimo 200 caratteri.", field=field)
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


def policy_body(policy=None) -> dict:
    from . import adapters

    policy = policy or AdminPolicy.get_current()
    data = {field: getattr(policy, field) for field in AdminPolicy.SECTIONS[SECTION]}
    data["sian_registry_start_date"] = policy.sian_registry_start_date.isoformat() if policy.sian_registry_start_date else None
    data["updated_at"] = policy.updated_at.isoformat() if policy.updated_at else None
    data["updated_by"] = policy.updated_by.username if policy.updated_by_id else None
    data["checks"] = checks.catalogue(policy, official=_official(policy))
    data["adapters"] = adapters.available()
    data["categories"] = [{"code": code, "label": label} for code, label in CATEGORIES.items()]
    data["origin_codes"] = list(ORIGIN_CODES)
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
        elif key in ("sian_four_eyes", "sian_rettifica_four_eyes") and not isinstance(value, bool):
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
    return errors


def _masked(values):
    """The policy as the audit keeps it: the operator's CUAA only as set or not."""
    masked = dict(values)
    if "sian_operator_cuaa" in masked:
        masked["sian_operator_cuaa"] = "[impostato]" if masked["sian_operator_cuaa"] else ""
    if masked.get("sian_registry_start_date") is not None and not isinstance(masked["sian_registry_start_date"], str):
        masked["sian_registry_start_date"] = masked["sian_registry_start_date"].isoformat()
    return masked


def update_policy(body, *, actor):
    """``PATCH /admin-policy/sian/`` (ADMINS): only the fields of the section (400
    ``invalid_policy`` with the errors per field), under the row's lock; audit ``policy.changed``
    with the operator's CUAA masked."""
    body = body if isinstance(body, dict) else {}
    errors = _policy_errors(body)
    if errors or not body:
        raise SianError(400, "invalid_policy", "Regole SIAN non valide.", errors=errors)
    with transaction.atomic():
        AdminPolicy.get_current()
        policy = AdminPolicy.objects.select_for_update().get(pk=1)
        fields = AdminPolicy.SECTIONS[SECTION]
        before = {field: getattr(policy, field) for field in fields}
        for key, value in body.items():
            if key == "sian_registry_start_date":
                value = parse_date(value) if value else None
            elif key in ("sian_establishment_code",):
                value = value.strip()
            elif key == "sian_operator_cuaa":
                value = value.strip().upper()
            setattr(policy, key, value)
        policy.updated_by = _user(actor)
        policy.save()
        after = {field: getattr(policy, field) for field in fields}
        changed = sorted(field for field in fields if after[field] != before[field])
        if changed:
            audit("policy.changed", {"section": SECTION, "fields": changed}, actor=actor, target=policy,
                  before=_masked(before), after=_masked(after))
    return policy


# --- deadlines ---------------------------------------------------------------------------------


def due_counts(day, policy=None) -> dict:
    """§9.3 "Scadenzario": ``due_soon`` the open lines due from ``day`` to ``day`` +
    ``sian_due_warning_days``; ``overdue`` those due before ``day`` that are still open, or
    exported in a file not yet uploaded (a line uploaded and waiting for its outcome is not late)."""
    from django.db.models import Q

    policy = policy or AdminPolicy.objects.filter(pk=1).first() or AdminPolicy()
    horizon = day + timedelta(days=policy.sian_due_warning_days or 0)
    open_lines = SianOperation.objects.filter(status__in=OPEN_STATUSES)
    due_soon = open_lines.filter(due_date__gte=day, due_date__lte=horizon).count()
    overdue = SianOperation.objects.filter(due_date__lt=day).filter(
        Q(status__in=OPEN_STATUSES) | Q(status="exported", submission__uploaded_at__isnull=True)
    ).count()
    return {"due_soon": due_soon, "overdue": overdue}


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
            results.append(result)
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
