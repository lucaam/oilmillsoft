from __future__ import annotations

from datetime import datetime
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
    source: str
    source_ref: str | None = None
    occurred_at: datetime
    customer_code: str | None = None
    net_kg: float
    tare_kg: float | None = None
    movement_type: int = 1
    raw: dict[str, Any] = Field(default_factory=dict)


class ImportIssue(BaseModel):
    source: str
    line_number: int | None = None
    reason: str
    raw_line: str | None = None
