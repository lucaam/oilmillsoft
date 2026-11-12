from __future__ import annotations

import os

import requests

from ingestion.models import WeighingRecord


class BackendClient:
    def __init__(self, base_url: str, timeout_seconds: int = 10, device_token: str | None = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds
        # Device credential (Authorization: Device <key>); the ingest API rejects anonymous calls.
        self.device_token = (device_token if device_token is not None else os.getenv("INGEST_DEVICE_TOKEN", "")).strip()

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

        headers = {"Authorization": f"Device {self.device_token}"} if self.device_token else {}
        response = requests.post(
            f"{self.base_url}/api/v1/weighings/ingest/",
            json=payload,
            timeout=self.timeout_seconds,
            headers=headers,
        )
        response.raise_for_status()
        data = response.json()
        return int(data.get("created", 0)), int(data.get("ignored", 0))
