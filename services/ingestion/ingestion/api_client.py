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
        """Send records with the ingest contract v2; returns (created, not created).

        Not created = duplicates (a retry of what the backend already stored) and conflicts
        (same reference, different data: the backend keeps its copy and audits it)."""
        if not records:
            return 0, 0

        def kg(value):
            return None if value is None else str(value)

        payload = {
            "records": [
                {
                    "source": row.source,
                    "source_ref": row.source_ref,
                    "occurred_at": row.occurred_at.isoformat(),
                    "customer_code": row.customer_code,
                    "gross_kg": kg(row.gross_kg),
                    "tare_kg": kg(row.tare_kg),
                    "net_kg": kg(row.net_kg),
                    "box_count": row.box_count,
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
        for item in data.get("results", []):
            if item.get("status") in ("conflict", "invalid"):  # both stored server-side in the logs/audit
                print(f"[ingestion] {item['status']} on {item.get('source_ref')}: {item.get('detail')}", flush=True)
        return int(data.get("created", 0)), int(data.get("ignored", 0))

    def heartbeat(self) -> None:
        """Liveness ping (the dashboard shows when each device was last seen)."""
        headers = {"Authorization": f"Device {self.device_token}"} if self.device_token else {}
        try:
            requests.post(f"{self.base_url}/api/v1/devices/heartbeat/", timeout=self.timeout_seconds, headers=headers)
        except requests.RequestException:
            pass

