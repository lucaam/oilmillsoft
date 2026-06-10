from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path

from ingestion.api_client import BackendClient
from ingestion.models import WeighingRecord
from ingestion.sources.forklift import parse_extrim_log_line


class ForkliftTailDaemon:
    def __init__(
        self,
        log_path: str,
        state_path: str,
        backend_url: str,
        poll_seconds: float = 2.0,
        batch_size: int = 100,
    ) -> None:
        self.log_path = Path(log_path)
        self.state_path = Path(state_path)
        self.poll_seconds = poll_seconds
        self.batch_size = batch_size
        self.client = BackendClient(backend_url)

    def _load_state(self) -> dict:
        if not self.state_path.exists():
            return {"offset": 0}
        try:
            return json.loads(self.state_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            return {"offset": 0}

    def _save_state(self, offset: int) -> None:
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        self.state_path.write_text(json.dumps({"offset": offset}), encoding="utf-8")

    def _source_ref(self, raw_line: str, offset: int) -> str:
        digest = hashlib.sha1(raw_line.encode("utf-8", errors="ignore")).hexdigest()[:12]
        return f"offset:{offset}:{digest}"

    def _read_new_lines(self, offset: int) -> tuple[list[tuple[int, str]], int]:
        if not self.log_path.exists():
            return [], offset

        current_size = self.log_path.stat().st_size
        if current_size < offset:
            offset = 0

        lines: list[tuple[int, str]] = []
        with self.log_path.open("r", encoding="utf-8", errors="ignore") as handle:
            handle.seek(offset)
            while True:
                position = handle.tell()
                line = handle.readline()
                if not line:
                    return lines, position
                lines.append((position, line.rstrip("\n")))

    def run_forever(self) -> None:
        state = self._load_state()
        offset = int(state.get("offset", 0))

        print(f"[ingestion-daemon] start log={self.log_path} offset={offset}")

        while True:
            buffered: list[WeighingRecord] = []
            lines, next_offset = self._read_new_lines(offset)

            for line_offset, raw_line in lines:
                record, issue = parse_extrim_log_line(raw_line, line_number=None, source_ref=self._source_ref(raw_line, line_offset))
                if issue is not None:
                    print(f"[ingestion-daemon] skip issue reason={issue.reason}")
                    continue
                if record is not None:
                    buffered.append(record)

                if len(buffered) >= self.batch_size:
                    created, ignored = self.client.post_weighings(buffered)
                    print(f"[ingestion-daemon] pushed batch created={created} ignored={ignored}")
                    buffered.clear()

            if buffered:
                created, ignored = self.client.post_weighings(buffered)
                print(f"[ingestion-daemon] pushed batch created={created} ignored={ignored}")

            if next_offset != offset:
                self._save_state(next_offset)
                offset = next_offset

            time.sleep(self.poll_seconds)
