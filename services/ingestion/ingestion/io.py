from __future__ import annotations

import json
from pathlib import Path
from typing import Iterable

from ingestion.models import CustomerRecord, ImportIssue, WeighingRecord


def write_jsonl(path: str, rows: Iterable[dict]) -> None:
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=True) + "\n")


def serialize_records(
    customers: list[CustomerRecord],
    weighings: list[WeighingRecord],
    issues: list[ImportIssue],
) -> dict[str, list[dict]]:
    return {
        "customers": [c.model_dump(mode="json") for c in customers],
        "weighings": [w.model_dump(mode="json") for w in weighings],
        "issues": [i.model_dump(mode="json") for i in issues],
    }
