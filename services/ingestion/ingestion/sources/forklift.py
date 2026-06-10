from __future__ import annotations

from datetime import datetime
from pathlib import Path

from ingestion.models import ImportIssue, WeighingRecord
from ingestion.normalize import parse_date_ddmmyyyy, parse_decimal, parse_time_hhmmss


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

    tokens = [token for token in raw_line.split(" ") if token]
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
    netto = parse_decimal(parts[0] if parts else None)
    tara = parse_decimal(parts[1] if len(parts) > 1 else None)

    if netto is None:
        return None, ImportIssue(source="forklift.log", line_number=line_number, reason="missing_net_weight", raw_line=raw_line)

    ref = source_ref if source_ref else (f"line:{line_number}" if line_number is not None else "")
    record = WeighingRecord(
        source="forklift.log",
        source_ref=ref,
        occurred_at=datetime.combine(parsed_date, parsed_time),
        customer_code=_extract_customer_code(tokens),
        net_kg=netto,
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
        netto = parse_decimal(fields[5])
        tara = parse_decimal(fields[6])

        code = fields[13].strip() if fields[13].strip().isdigit() else fields[12].strip()
        customer_code = code if code.isdigit() else None

        if parsed_date is None or parsed_time is None or netto is None:
            issues.append(
                ImportIssue(source="forklift.backup", line_number=line_number, reason="missing_required_fields", raw_line=raw_line)
            )
            continue

        records.append(
            WeighingRecord(
                source="forklift.backup",
                source_ref=f"line:{line_number}",
                occurred_at=datetime.combine(parsed_date, parsed_time),
                customer_code=customer_code,
                net_kg=netto,
                tare_kg=tara,
                raw={"line": raw_line},
            )
        )

    return records, issues


def probe_forklift_support() -> str:
    return "ready: stream parser + parse_extrim_log + parse_extrim_backup"
