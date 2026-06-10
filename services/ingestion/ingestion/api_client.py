from __future__ import annotations

import requests

from ingestion.models import WeighingRecord


class BackendClient:
    def __init__(self, base_url: str, timeout_seconds: int = 10) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds

    def post_weighings(self, records: list[WeighingRecord]) -> tuple[int, int]:
        if not records:
            return 0, 0

        payload = {
            "records": [
                {
                    "source": row.source,
                    "source_ref": row.source_ref,
                    "occurred_at": row.occurred_at.isoformat(),
                    "customer_code": row.customer_code,
                    "net_kg": row.net_kg,
                    "tare_kg": row.tare_kg,
                    "movement_type": row.movement_type,
                    "raw": row.raw,
                }
                for row in records
            ]
        }

        response = requests.post(
            f"{self.base_url}/api/v1/weighings/ingest/",
            json=payload,
            timeout=self.timeout_seconds,
        )
        response.raise_for_status()
        data = response.json()
        return int(data.get("created", 0)), int(data.get("ignored", 0))
