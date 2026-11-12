from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field


class CustomerRecord(BaseModel):
    source: str
    customer_code: str
    full_name: str | None = None
    address: str | None = None
    tax_code: str | None = None
    vat_number: str | None = None
    raw: dict[str, Any] = Field(default_factory=dict)


class WeighingRecord(BaseModel):
    """One weighing for the backend ingest contract v2: gross - tare = net.

    ``tare_kg``: explicit tare (0 = no tare, as the Extrim K54 sends it); ``None`` lets the
    backend compute it from the crates (``box_count``, or crates derived from the gross).
    ``source_ref`` identifies the event at its producer: the backend stores it once.
    """

    source: str
    source_ref: str | None = None
    occurred_at: datetime
    customer_code: str | None = None
    gross_kg: Decimal
    tare_kg: Decimal | None = None
    net_kg: Decimal | None = None
    box_count: int | None = None
    movement_type: int = 1
    raw: dict[str, Any] = Field(default_factory=dict)


class ImportIssue(BaseModel):
    source: str
    line_number: int | None = None
    reason: str
    raw_line: str | None = None
