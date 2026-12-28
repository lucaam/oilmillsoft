"""The file of the confirmed SIAN lines and its outcome (docs/specs/amministrazione-sian-
pacchetti.md §9.3 "Invio in due passi"; amministrazione-parere-ondata-f.md §2 decision 8 and the
deadlines).

1. ``export(ids)``: lines ``confirmed`` only (409 ``not_confirmed``), checked again at the export
   (``source_unchanged``, the register's stock of the lines sent plus those of the file: 409
   ``export_check_failed``), rendered by the adapter of the policy into ``SianSubmission.content``
   with its sha256 (never under MEDIA); the lines become ``exported``. Audit ``sian.exported``
   without the content.
2. ``download`` (audit ``sian.file_downloaded``), ``mark_uploaded`` (the file was loaded on the
   portal by hand: ``uploaded_at`` is what the lateness is measured on).
3. ``import_outcome``: the adapter's outcome file, or the lines in JSON ``[{operation_id, outcome,
   sian_operation_number?, message?}]`` with ``outcome`` ``accepted``, ``accepted_with_errors``,
   ``rejected`` or ``processing`` (nothing changes). Atomic: a line that is not in the file is a
   400 ``outcome_line_unknown`` and nothing changes. A rejected line gets a new revision in draft
   (``register.sync``). The file's own outcome (``outcome_status``): ``acquired``,
   ``acquired_with_errors``, ``rejected``, ``processing``.
"""

import hashlib
import json

from django.db import transaction
from django.utils import timezone

from ...models import SianOperation, SianSubmission
from ..audit import record as audit
from ..common import user_or_none
from . import (
    ACCEPTED,
    ACCEPTED_WITH_ERRORS,
    CONFIRMED,
    EXPORTED,
    REJECTED,
    SianError,
    adapters,
    checks,
    names_subject,
    register,
)
from .adapters import OutcomeFileInvalid, OutcomeLine
from .review import _reconcile, lines_for_update, parse_ids

FILE_OUTCOMES = tuple(value for value, _label in SianSubmission.OUTCOME_CHOICES if value)
LINE_OUTCOMES = ("accepted", "accepted_with_errors", "rejected", "processing")


def _original_numbers(lines):
    """``{line_id: SIAN number}`` of the line each revision corrects (the latest one registered
    before it, with its number)."""
    keys = {line.source_key for line in lines if line.revision > 0}
    if not keys:
        return {}
    rows = list(
        SianOperation.objects.filter(source_key__in=keys, status__in=(ACCEPTED, ACCEPTED_WITH_ERRORS))
        .exclude(sian_operation_number="").values_list("source_key", "revision", "sian_operation_number")
    )
    numbers = {}
    for line in lines:
        earlier = [(revision, number) for key, revision, number in rows if key == line.source_key and revision < line.revision]
        if earlier:
            numbers[line.id] = max(earlier)[1]
    return numbers


def subjects_of(lines) -> list:
    """The customers the file names (``soggetti.csv``), by customer number."""
    named = {line.customer.pk: line.customer for line in lines if line.customer_id and names_subject(line)}
    named.update({line.principal_customer.pk: line.principal_customer for line in lines if line.principal_customer_id})
    return sorted(named.values(), key=lambda customer: customer.customer_number)


def export(ids, *, actor):
    """``POST /sian/submissions/``: the file of the confirmed lines ``ids`` (module doc). Returns
    the SianSubmission."""
    ids = parse_ids(ids)
    policy = register.policy_now()
    adapter = adapters.get(policy.sian_export_adapter)
    if adapter is None:
        raise SianError(409, "adapter_unavailable", "L'adattatore di esportazione delle regole non è disponibile.",
                        adapter=policy.sian_export_adapter)
    with transaction.atomic():
        lines = lines_for_update(ids)
        missing = sorted(set(ids) - {line.id for line in lines})
        if missing:
            raise SianError(400, "invalid_ids", "Righe non trovate.", operation_ids=missing)
        not_confirmed = [line.id for line in lines if line.status != CONFIRMED]
        if not_confirmed:
            raise SianError(409, "not_confirmed", "Si esportano solo righe confermate.", operation_ids=not_confirmed)
        failures = checks.export_checks(lines, policy=policy, official=adapter.official)
        failed = [{"id": line_id, "checks": results} for line_id, results in sorted(failures.items()) if results]
        if failed:
            raise SianError(409, "export_check_failed", "Alcune righe non superano i controlli dell'esportazione.", failures=failed)
        ordered = sorted(lines, key=lambda line: (line.operation_date, line.registration_seq or 0, line.id))
        numbers = _original_numbers(ordered)
        for line in ordered:
            line.original_sian_number = numbers.get(line.id, "")
        subjects = subjects_of(ordered)
        tanks = sorted({tank.pk: tank for line in ordered for tank in (line.tank, line.tank_to) if tank is not None}.values(),
                       key=lambda tank: tank.code)
        submission = SianSubmission.objects.create(
            adapter=adapter.code, adapter_version=adapter.version, content=b"", filename="", sha256="", line_count=len(ordered),
            created_by=user_or_none(actor),
        )
        filename, data, _content_type = adapter.render(submission, ordered, subjects, tanks, policy=policy)
        submission.content = data
        submission.filename = filename[:120]
        submission.sha256 = hashlib.sha256(data).hexdigest()
        submission.save(update_fields=["content", "filename", "sha256"])
        for line in ordered:
            line.status = EXPORTED
            line.submission = submission
            line.save(update_fields=["status", "submission", "updated_at"])
        audit("sian.exported", {"submission_id": submission.id, "operation_ids": [line.id for line in ordered],
                                "line_count": len(ordered), "sha256": submission.sha256, "adapter": adapter.code,
                                "adapter_version": adapter.version, "filename": submission.filename},
              actor=actor, target=submission)
        register.publish([line.id for line in ordered], actor=actor)
        _reconcile({line.ticket_id for line in ordered}, actor=actor)
    return submission


def content_type_of(submission) -> str:
    return "application/zip" if submission.filename.endswith(".zip") else "application/octet-stream"


def download(pk, *, actor):
    """``(filename, bytes, content_type)`` of a submission's file, audited without the content."""
    submission = SianSubmission.objects.filter(pk=pk).first()
    if submission is None:
        raise SianError(404, "not_found", "Invio non trovato.")
    audit("sian.file_downloaded", {"submission_id": submission.id, "sha256": submission.sha256, "filename": submission.filename},
          actor=actor, target=submission)
    return submission.filename, bytes(submission.content), content_type_of(submission)


def _locked(pk):
    submission = SianSubmission.objects.select_for_update().filter(pk=pk).first()
    if submission is None:
        raise SianError(404, "not_found", "Invio non trovato.")
    return submission


def mark_uploaded(pk, *, actor):
    """The file loaded by hand on the SIAN portal: ``uploaded`` (409 ``already_uploaded``)."""
    with transaction.atomic():
        submission = _locked(pk)
        if submission.status != SianSubmission.STATUS_GENERATED:
            raise SianError(409, "already_uploaded", "L'invio è già segnato come caricato.", submission_id=submission.id,
                            current_status=submission.status)
        submission.status = SianSubmission.STATUS_UPLOADED
        submission.uploaded_at = timezone.now()
        submission.uploaded_by = user_or_none(actor)
        submission.save(update_fields=["status", "uploaded_at", "uploaded_by"])
        operation_ids = list(submission.operations.values_list("id", flat=True))
        audit("sian.uploaded", {"submission_id": submission.id, "line_count": submission.line_count}, actor=actor, target=submission)
        register.publish(operation_ids, actor=actor)
    return submission


def parse_json_lines(value):
    """The lines of a JSON outcome (400 ``invalid_outcome``)."""
    if not isinstance(value, list) or not value:
        raise SianError(400, "invalid_outcome", "lines: un elenco di esiti per riga.", field="lines")
    lines = []
    for index, item in enumerate(value):
        if not isinstance(item, dict):
            raise SianError(400, "invalid_outcome", f"lines[{index}]: un oggetto.", field="lines")
        operation_id = item.get("operation_id")
        outcome = item.get("outcome")
        if isinstance(operation_id, bool) or not isinstance(operation_id, int) or outcome not in LINE_OUTCOMES:
            raise SianError(400, "invalid_outcome", f"lines[{index}]: operation_id e outcome ({', '.join(LINE_OUTCOMES)}).",
                            field="lines")
        number = item.get("sian_operation_number") or ""
        message = item.get("message") or ""
        if not isinstance(number, str) or len(number.strip()) > 40 or not isinstance(message, str) or len(message) > 500:
            raise SianError(400, "invalid_outcome", f"lines[{index}]: numero (40) o messaggio (500) troppo lunghi.", field="lines")
        if "\x00" in number or "\x00" in message:  # Postgres refuses the NUL in a text: a 400, never a 500
            raise SianError(400, "invalid_outcome", f"lines[{index}]: caratteri non validi nel numero o nel messaggio.",
                            field="lines")
        lines.append(OutcomeLine(operation_id=operation_id, revision=None, outcome=outcome,
                                 sian_operation_number=number.strip(), message=message.strip()))
    return lines


def _file_status(operations):
    statuses = [operation.status for operation in operations]
    if any(status == EXPORTED for status in statuses):
        return SianSubmission.OUTCOME_PROCESSING
    if all(status == ACCEPTED for status in statuses):
        return SianSubmission.OUTCOME_ACQUIRED
    if all(status == REJECTED for status in statuses):
        return SianSubmission.OUTCOME_REJECTED
    return SianSubmission.OUTCOME_ACQUIRED_WITH_ERRORS


def import_outcome(pk, *, actor, lines=None, data=None, file_status=None):
    """The outcome of a submission (module doc): ``data`` the bytes of the adapter's outcome file,
    or ``lines`` the JSON lines. Returns ``(submission, counts, new_revision_ids)``."""
    if data is not None:
        submission = SianSubmission.objects.filter(pk=pk).first()
        if submission is None:
            raise SianError(404, "not_found", "Invio non trovato.")
        adapter = adapters.get(submission.adapter)
        if adapter is None:
            raise SianError(409, "adapter_unavailable", "L'adattatore di questo invio non è disponibile.", adapter=submission.adapter)
        try:
            parsed = adapter.parse_outcome(data)
        except OutcomeFileInvalid as exc:
            raise SianError(400, "invalid_outcome_file", str(exc)) from None
        outcome_sha = hashlib.sha256(data).hexdigest()
    else:
        parsed = parse_json_lines(lines)
        canonical = json.dumps([vars(line) for line in parsed], sort_keys=True, separators=(",", ":"))
        outcome_sha = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    if file_status not in (None, "") and file_status not in FILE_OUTCOMES:
        raise SianError(400, "invalid_outcome", f"file_status: uno di {', '.join(FILE_OUTCOMES)}.", field="file_status")
    seen = [line.operation_id for line in parsed]
    if len(seen) != len(set(seen)):
        raise SianError(400, "invalid_outcome_file", "Una riga compare più di una volta negli esiti.")
    counts = {outcome: 0 for outcome in LINE_OUTCOMES}
    revisions = []
    with transaction.atomic():
        submission = _locked(pk)
        if submission.status == SianSubmission.STATUS_GENERATED:
            raise SianError(409, "not_uploaded", "Segna prima l'invio come caricato sul portale.", submission_id=submission.id)
        operations = lines_for_update(list(submission.operations.values_list("id", flat=True)))
        by_id = {operation.id: operation for operation in operations}
        to_apply = []
        for item in parsed:
            operation = by_id.get(item.operation_id)
            if operation is None or (item.revision is not None and item.revision != operation.revision):
                raise SianError(400, "outcome_line_unknown", "Una riga degli esiti non appartiene all'invio.",
                                operation_id=item.operation_id)
            if item.outcome in ("accepted", "accepted_with_errors") and not item.sian_operation_number:
                raise SianError(400, "outcome_number_required", "Una riga acquisita ha il numero dell'operazione SIAN.",
                                operation_id=item.operation_id)
            counts[item.outcome] += 1
            if item.outcome == "processing":
                continue
            if operation.status == EXPORTED:
                to_apply.append((operation, item))
            elif operation.status != item.outcome or (item.sian_operation_number and operation.sian_operation_number
                                                      and operation.sian_operation_number != item.sian_operation_number):
                raise SianError(409, "outcome_conflict", "La riga ha già un esito diverso.", operation_id=operation.id,
                                current_status=operation.status)
        now = timezone.now()
        for operation, item in to_apply:
            before = register.audit_data(operation)
            operation.status = item.outcome
            operation.sian_operation_number = item.sian_operation_number[:40]
            operation.outcome_message = item.message[:500]
            operation.outcome_at = now
            operation.save(update_fields=["status", "sian_operation_number", "outcome_message", "outcome_at", "updated_at"])
            audit("sian.outcome_recorded", {**register.audit_data(operation), "outcome": item.outcome,
                                            "sian_operation_number": operation.sian_operation_number},
                  actor=actor, target=operation, before=before, after=register.audit_data(operation))
            if item.outcome == REJECTED:
                reason = f"Respinta dal SIAN: {item.message}" if item.message else "Respinta dal SIAN"
                revisions.extend(line.id for line in register.sync(operation.source_key, actor=actor, reason=reason[:300]))
        submission.status = SianSubmission.STATUS_OUTCOME_IMPORTED
        submission.outcome_imported_at = now
        submission.outcome_imported_by = user_or_none(actor)
        submission.outcome_sha256 = outcome_sha
        submission.outcome_status = file_status or _file_status(operations)
        submission.save(update_fields=["status", "outcome_imported_at", "outcome_imported_by", "outcome_sha256", "outcome_status"])
        audit("sian.outcome_imported", {"submission_id": submission.id, "counts": counts, "outcome_sha256": outcome_sha,
                                        "outcome_status": submission.outcome_status, "revision_ids": revisions},
              actor=actor, target=submission)
        register.publish([operation.id for operation in operations] + revisions, actor=actor)
        _reconcile({operation.ticket_id for operation in operations}, actor=actor)
    return submission, counts, revisions
