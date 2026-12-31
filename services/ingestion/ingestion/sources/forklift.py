from __future__ import annotations

import hashlib
import re
from datetime import datetime
from pathlib import Path

from ingestion.models import ImportIssue, WeighingRecord
from ingestion.normalize import parse_date_ddmmyyyy, parse_kg, parse_time_hhmmss

# the payload of a weighing: "RX", the 7-digit transmitter, then gross,tare whatever their values
WEIGHING_PAYLOAD = re.compile(r"RX\d{7}[^,]*,[^,]*")


def event_ref(occurred_at: datetime, gross_kg, tare_kg, customer_code) -> str:
    """Reference of a K54 weighing from its content (time to the second, weights, customer).

    The live log, the backup file and any re-import of either give the same reference, so
    the backend stores the event once; byte offsets (the old reference) changed when the log
    rotated and turned the same weighing into a new one.
    """
    key = f"{occurred_at.isoformat()}|{gross_kg}|{tare_kg}|{customer_code or ''}"
    # a weighing's identity, no security; another hash would change the references the backend
    # already stores
    return "k54:" + hashlib.sha1(key.encode("utf-8"), usedforsecurity=False).hexdigest()[:20]  # nosemgrep: python.lang.security.insecure-hash-algorithms.insecure-hash-algorithm-sha1


def _tokens(raw_line: str) -> list[str]:
    return [token for token in raw_line.split(" ") if token]


def has_weighing_form(raw_line: str) -> bool:
    """Whether a line that gives no record still has the form of a K54 weighing, so its values are wrong."""
    tokens = _tokens(raw_line)
    return len(tokens) >= 4 and WEIGHING_PAYLOAD.fullmatch(tokens[3]) is not None


def _extract_customer_code(tokens: list[str]) -> str | None:
    for idx in (4, 5, 12, 13):
        if idx < len(tokens):
            token = tokens[idx].strip()
            if token.isdigit() and len(token) != 6:
                return token
    return None


def parse_extrim_log_line(
    raw_line: str,
    line_number: int | None,
    source_ref: str | None = None,
) -> tuple[WeighingRecord | None, ImportIssue | None]:
    if "RX" not in raw_line:
        return None, None

    tokens = _tokens(raw_line)
    if len(tokens) < 4:
        return None, ImportIssue(source="forklift.log", line_number=line_number, reason="line_too_short", raw_line=raw_line)

    parsed_date = parse_date_ddmmyyyy(tokens[0])
    parsed_time = parse_time_hhmmss(tokens[1])
    if parsed_date is None or parsed_time is None:
        return None, ImportIssue(source="forklift.log", line_number=line_number, reason="invalid_date_or_time", raw_line=raw_line)

    payload = tokens[3]
    if len(payload) < 10:
        return None, ImportIssue(source="forklift.log", line_number=line_number, reason="invalid_payload", raw_line=raw_line)

    parts = payload[9:].split(",")
    # The K54 field the old code called "netto" is the GROSS weight; "tara" is the tare it
    # measured (0 = none). net = gross - tare is computed by the backend.
    gross = parse_kg(parts[0])
    tare_text = parts[1].strip() if len(parts) > 1 else ""
    tara = parse_kg(tare_text)

    if gross is None:
        return None, ImportIssue(source="forklift.log", line_number=line_number, reason="missing_gross_weight", raw_line=raw_line)
    # a tare written but unreadable is no "no tare": None would let the backend subtract the crates
    if tare_text and tara is None:
        return None, ImportIssue(source="forklift.log", line_number=line_number, reason="invalid_tare_weight", raw_line=raw_line)

    occurred_at = datetime.combine(parsed_date, parsed_time)
    customer_code = _extract_customer_code(tokens)
    record = WeighingRecord(
        source="forklift.log",
        source_ref=source_ref or event_ref(occurred_at, gross, tara, customer_code),
        occurred_at=occurred_at,
        customer_code=customer_code,
        gross_kg=gross,
        tare_kg=tara,
        raw={"line": raw_line},
    )
    return record, None


def parse_extrim_log(path: str) -> tuple[list[WeighingRecord], list[ImportIssue]]:
    records: list[WeighingRecord] = []
    issues: list[ImportIssue] = []

    for line_number, raw_line in enumerate(Path(path).read_text(encoding="utf-8", errors="ignore").splitlines(), start=1):
        record, issue = parse_extrim_log_line(raw_line, line_number=line_number)
        if issue is not None:
            issues.append(issue)
        elif record is not None:
            records.append(record)

    return records, issues


def parse_extrim_backup(path: str) -> tuple[list[WeighingRecord], list[ImportIssue]]:
    records: list[WeighingRecord] = []
    issues: list[ImportIssue] = []

    for line_number, raw_line in enumerate(Path(path).read_text(encoding="utf-8", errors="ignore").splitlines(), start=1):
        fields = raw_line.split("\t")
        if len(fields) < 14:
            issues.append(
                ImportIssue(source="forklift.backup", line_number=line_number, reason="invalid_backup_row", raw_line=raw_line)
            )
            continue

        parsed_date = parse_date_ddmmyyyy(fields[1])
        parsed_time = parse_time_hhmmss(fields[2])
        gross = parse_kg(fields[5])  # K54 "netto" = gross weight, as in the live log
        tara = parse_kg(fields[6])

        code = fields[13].strip() if fields[13].strip().isdigit() else fields[12].strip()
        customer_code = code if code.isdigit() else None

        if parsed_date is None or parsed_time is None or gross is None:
            issues.append(
                ImportIssue(source="forklift.backup", line_number=line_number, reason="missing_required_fields", raw_line=raw_line)
            )
            continue
        if fields[6].strip() and tara is None:
            issues.append(
                ImportIssue(source="forklift.backup", line_number=line_number, reason="invalid_tare_weight", raw_line=raw_line)
            )
            continue

        occurred_at = datetime.combine(parsed_date, parsed_time)
        records.append(
            WeighingRecord(
                # same source and reference as the live log: a backup re-import of an
                # event already received is a duplicate, not a second weighing
                source="forklift.log",
                source_ref=event_ref(occurred_at, gross, tara, customer_code),
                occurred_at=occurred_at,
                customer_code=customer_code,
                gross_kg=gross,
                tare_kg=tara,
                raw={"line": raw_line, "file": "backup"},
            )
        )

    return records, issues


def probe_forklift_support() -> str:
    return "ready: stream parser + parse_extrim_log + parse_extrim_backup"
