from __future__ import annotations

import csv
import hashlib
from datetime import datetime

from openpyxl import load_workbook

from ingestion.models import ImportIssue, WeighingRecord
from ingestion.normalize import parse_date_ddmmyyyy, parse_excel_datetime, parse_kg


def file_digest(path: str) -> str:
    """Short content hash: re-importing the same file gives the same references (duplicates
    for the backend), a corrected file gives new ones."""
    # a file's identity, no security; another hash would change the references of the files
    # already imported
    digest = hashlib.sha1(usedforsecurity=False)  # nosemgrep: python.lang.security.insecure-hash-algorithms.insecure-hash-algorithm-sha1
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 16), b""):
            digest.update(chunk)
    return digest.hexdigest()[:12]


def parse_lavoro_workbook(path: str, sheet_name: str = "LAVORO") -> tuple[list[WeighingRecord], list[ImportIssue]]:
    workbook = load_workbook(filename=path, data_only=True)
    sheet = workbook[sheet_name]
    digest = file_digest(path)

    records: list[WeighingRecord] = []
    issues: list[ImportIssue] = []

    for row_index in range(6, sheet.max_row + 1):
        # Legacy mapping from Java/Python tools:
        # B=date, C=movement, G=customer code, J=weight
        date_value = sheet.cell(row=row_index, column=2).value
        movement_value = sheet.cell(row=row_index, column=3).value
        customer_value = sheet.cell(row=row_index, column=7).value
        net_value = sheet.cell(row=row_index, column=10).value

        if date_value is None and movement_value is None and customer_value is None and net_value is None:
            continue

        occurred_at = parse_excel_datetime(date_value)
        if occurred_at is None:
            issues.append(
                ImportIssue(source="excel.lavoro", line_number=row_index, reason="invalid_date", raw_line=str(date_value))
            )
            continue

        net_kg = parse_kg(net_value)
        if net_kg is None:
            issues.append(
                ImportIssue(source="excel.lavoro", line_number=row_index, reason="invalid_net_weight", raw_line=str(net_value))
            )
            continue

        movement = 1
        try:
            if movement_value is not None:
                movement = int(float(movement_value))
        except (TypeError, ValueError, OverflowError):  # OverflowError: int() of an infinite float
            movement = 1

        customer_code = None
        if customer_value is not None and str(customer_value).strip():
            customer_code = str(customer_value).strip().split(".")[0]

        records.append(
            WeighingRecord(
                source="excel.lavoro",
                source_ref=f"xlsx:{digest}:row:{row_index}",
                occurred_at=occurred_at,
                customer_code=customer_code,
                # legacy registers hold the net weight: no tare to subtract again
                gross_kg=net_kg,
                tare_kg=0,
                movement_type=movement,
                raw={
                    "date": str(date_value),
                    "movement": str(movement_value),
                    "customer": str(customer_value),
                    "net": str(net_value),
                },
            )
        )

    workbook.close()
    return records, issues


def parse_pesate_csv(path: str) -> tuple[list[WeighingRecord], list[ImportIssue]]:
    records: list[WeighingRecord] = []
    issues: list[ImportIssue] = []

    digest = file_digest(path)
    with open(path, encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle, delimiter=";")
        for index, row in enumerate(reader, start=2):
            raw_payload = {
                str(key): ("" if value is None else str(value))
                for key, value in row.items()
                if key is not None
            }

            raw_weight = row.get("Dato 1", "")
            date_raw = row.get("Data", "")
            customer_raw = row.get("Dato 3", "")

            if "kg" not in raw_weight:
                issues.append(
                    ImportIssue(source="csv.pesate", line_number=index, reason="missing_kg_suffix", raw_line=str(row))
                )
                continue

            date_value = parse_date_ddmmyyyy(date_raw)
            if date_value is None:
                issues.append(
                    ImportIssue(source="csv.pesate", line_number=index, reason="invalid_date", raw_line=str(row))
                )
                continue

            net_token = raw_weight.split(" ")[0]
            net_kg = parse_kg(net_token)
            if net_kg is None:
                issues.append(
                    ImportIssue(source="csv.pesate", line_number=index, reason="invalid_weight", raw_line=str(row))
                )
                continue

            customer_code = customer_raw.strip() if customer_raw and customer_raw.strip().isdigit() else None

            records.append(
                WeighingRecord(
                    source="csv.pesate",
                    source_ref=f"csv:{digest}:line:{index}",
                    occurred_at=datetime.combine(date_value, datetime.min.time()),
                    customer_code=customer_code,
                    gross_kg=net_kg,  # net weights in the legacy export: no tare to subtract
                    tare_kg=0,
                    movement_type=1,
                    raw=raw_payload,
                )
            )

    return records, issues


def probe_excel_support() -> str:
    return "ready: parse_lavoro_workbook + parse_pesate_csv"
