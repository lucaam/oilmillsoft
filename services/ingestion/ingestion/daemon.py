from __future__ import annotations

import json
import os
import signal
import threading
import time
from pathlib import Path
from typing import Callable

import requests

from ingestion import health
from ingestion.api_client import BackendClient
from ingestion.models import WeighingRecord
from ingestion.sources.forklift import has_weighing_form, parse_extrim_log_line

# HTTP statuses worth retrying: the request may succeed later as-is.
# Only these mean "this record is wrong" (dead letter): anything else (401/403 token, 404
# wrong BACKEND_URL, 5xx, timeouts) is configuration or availability, so retry with backoff.
BAD_RECORD_STATUSES = {400, 422}
# the backend refuses a request above 500 records (too_many_records): a larger batch would go record by record
MAX_BATCH_SIZE = 500
# a K54 event is one short line: a longer one is corruption (a crash's zeros, a binary written into the
# log), read in pieces of this size, never whole
MAX_LINE = 64 * 1024
# the orchestrator's stop (a rollout, docker stop) and Ctrl+C
STOP_SIGNALS = (signal.SIGTERM, signal.SIGINT)
# a pause between two rounds looks at a stop this often
STOP_CHECK_SECONDS = 0.5


def _log(message: str) -> None:
    print(f"[ingestion-daemon] {message}", flush=True)


class ForkliftTailDaemon:
    """Tails the Extrim K54 log and pushes weighings to the backend.

    Guarantees:
    - never exits on network/HTTP errors: retries with exponential backoff;
    - the byte offset is persisted only after the lines up to it were delivered
      (or dead-lettered), so a crash or outage never skips data;
    - only complete lines (terminated by a newline) are consumed; a line over MAX_LINE bytes is
      dead-lettered and skipped, never held in memory;
    - a line with the form of a weighing that the parser cannot turn into a record is dead-lettered
      at once: unlike a delivery, reading it again would fail again. Any other line is only logged;
    - log rotation is detected by inode change or truncation;
    - a record the backend rejects (4xx) goes to a dead-letter file instead of
      blocking the whole stream;
    - a SIGTERM or SIGINT ends ``run_forever`` after the delivery in progress, with its offset saved.
    """

    def __init__(
        self,
        log_path: str,
        state_path: str,
        backend_url: str,
        poll_seconds: float = 2.0,
        batch_size: int = 100,
        max_backoff_seconds: float = 60.0,
        client: BackendClient | None = None,
        sleep: Callable[[float], None] | None = None,
        health_path: str | None = None,
    ) -> None:
        self.log_path = Path(log_path)
        self.state_path = Path(state_path)
        self.dead_letter_path = self.state_path.with_name(self.state_path.stem + ".deadletter.jsonl")
        self.poll_seconds = poll_seconds
        self.batch_size = max(1, min(batch_size, MAX_BATCH_SIZE))
        self.max_backoff_seconds = max_backoff_seconds
        self.client = client or BackendClient(backend_url)
        self._sleep = sleep or self._pause
        self._stopping = False
        self.health_path = health_path or health.health_path()
        state = self._load_state()
        self.offset = int(state.get("offset", 0))
        self.inode = state.get("inode")

    # ── state ────────────────────────────────────────────────────────────────
    def _load_state(self) -> dict:
        if not self.state_path.exists():
            return {"offset": 0, "inode": None}
        try:
            return json.loads(self.state_path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            return {"offset": 0, "inode": None}

    def _commit(self, offset: int) -> None:
        self.offset = offset
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.state_path.with_suffix(self.state_path.suffix + ".tmp")
        tmp.write_text(json.dumps({"offset": offset, "inode": self.inode}), encoding="utf-8")
        os.replace(tmp, self.state_path)  # atomic: a crash never leaves a torn state file

    # ── reading ──────────────────────────────────────────────────────────────
    def _read_new_lines(self) -> list[tuple[int, int, str | None]]:
        """Complete lines after the committed offset as (start, end, text); text None: over MAX_LINE."""
        if not self.log_path.exists():
            return []
        stat = self.log_path.stat()
        if self.inode is not None and stat.st_ino != self.inode:
            _log(f"log rotated (inode {self.inode} -> {stat.st_ino}), restarting from 0")
            self.inode = stat.st_ino
            self._commit(0)
        elif stat.st_size < self.offset:
            _log("log truncated, restarting from 0")
            self._commit(0)
        if self.inode is None:
            self.inode = stat.st_ino

        lines: list[tuple[int, int, str | None]] = []
        with self.log_path.open("rb") as handle:
            handle.seek(self.offset)
            while True:
                start = handle.tell()
                raw = handle.readline(MAX_LINE)
                if raw.endswith(b"\n"):
                    lines.append((start, handle.tell(), raw.rstrip(b"\r\n").decode("utf-8", errors="ignore")))
                elif len(raw) == MAX_LINE:
                    # to its newline, or to EOF when it still grows: what follows is read as a new line,
                    # so a garbage line never stops the stream nor is read again
                    while len(raw) == MAX_LINE and not raw.endswith(b"\n"):
                        raw = handle.readline(MAX_LINE)
                    lines.append((start, handle.tell(), None))
                else:
                    break  # EOF, or a line still being written
        return lines

    # ── delivery ─────────────────────────────────────────────────────────────
    def _dead_letter(self, entry: dict, label: str, reason: str) -> None:
        self.dead_letter_path.parent.mkdir(parents=True, exist_ok=True)
        with self.dead_letter_path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps({**entry, "reason": reason}, default=str) + "\n")
        _log(f"dead-lettered {label}: {reason}")

    def _push(self, batch: list[WeighingRecord]) -> None:
        try:
            created, ignored = self.client.post_weighings(batch)
            _log(f"pushed batch created={created} ignored={ignored}")
            return
        except requests.HTTPError as exc:
            status = exc.response.status_code if exc.response is not None else None
            if status not in BAD_RECORD_STATUSES:
                raise
        # A 4xx on the batch: isolate the bad records instead of retrying forever.
        for record in batch:
            try:
                self.client.post_weighings([record])
            except requests.HTTPError as exc:
                status = exc.response.status_code if exc.response is not None else None
                if status not in BAD_RECORD_STATUSES:
                    raise
                self._dead_letter(record.model_dump(mode="json"), record.source_ref, f"HTTP {status}: {exc.response.text[:300]}")

    @staticmethod
    def _parse(text: str) -> tuple[WeighingRecord | None, str | None]:
        """The line's record, or why the parser cannot build one."""
        try:
            # reference from the event content (parser default): stable across log rotations
            record, issue = parse_extrim_log_line(text, line_number=None)
        except Exception as exc:  # the parser reads the line alone: whatever it raises, it would raise again
            return None, f"{exc.__class__.__name__}: {exc}"[:300]
        return record, issue.reason if issue is not None else None

    def poll_once(self) -> None:
        batch: list[WeighingRecord] = []
        batch_end = self.offset
        lines = self._read_new_lines()
        for start, end, text in lines:
            if self._stopping:
                break  # the lines read so far are delivered and committed below
            if text is None:
                self._dead_letter({"line_start": start, "line_bytes": end - start}, f"line at {start}", "line_too_long")
                batch_end = end
                continue
            record, problem = self._parse(text)
            if record is not None:
                batch.append(record)
            elif problem is not None and has_weighing_form(text):
                entry = {"line_start": start, "line_bytes": end - start, "line": text, "detail": problem}
                self._dead_letter(entry, f"line at {start} ({problem})", "invalid_record")
            elif problem is not None:
                # no weighing by its form: the real log may hold many such lines, the dead letter is for weighings
                _log(f"skip line at {start}: {problem}")
            batch_end = end
            if len(batch) >= self.batch_size:
                self._push(batch)
                self._commit(batch_end)
                health.touch(self.health_path)  # a long backlog is progress too
                batch = []
        if batch:
            self._push(batch)
        if lines and batch_end != self.offset:
            self._commit(batch_end)

    HEARTBEAT_SECONDS = 300

    def _maybe_heartbeat(self) -> None:
        now = time.monotonic()
        if now - self._last_heartbeat >= self.HEARTBEAT_SECONDS and hasattr(self.client, "heartbeat"):
            self.client.heartbeat()
            self._last_heartbeat = now

    # ── stop ─────────────────────────────────────────────────────────────────
    def stop(self, *_signal) -> None:
        """Leave ``run_forever`` after the delivery in progress; also the signal handler."""
        # only a flag: a handler that took a lock could wait for the main thread it interrupted
        self._stopping = True

    def _pause(self, seconds: float) -> None:
        deadline = time.monotonic() + seconds
        while not self._stopping and (left := deadline - time.monotonic()) > 0:
            time.sleep(min(left, STOP_CHECK_SECONDS))

    def _handle_stop_signals(self) -> dict:
        """``{signal: previous handler}``; nothing outside the main thread, where Python refuses handlers."""
        if threading.current_thread() is not threading.main_thread():
            return {}
        return {signum: signal.signal(signum, self.stop) for signum in STOP_SIGNALS}

    def run_forever(self) -> None:
        _log(f"start log={self.log_path} offset={self.offset}")
        backoff = self.poll_seconds
        self._last_heartbeat = 0.0
        previous = self._handle_stop_signals()
        try:
            while not self._stopping:
                # every round, a failed one too: the backend being down is no reason for a restart
                health.touch(self.health_path)
                try:
                    self.poll_once()
                    self._maybe_heartbeat()
                    backoff = self.poll_seconds
                    self._sleep(self.poll_seconds)
                except Exception as exc:  # never die: the backend may be down or restarting
                    _log(f"delivery failed ({exc.__class__.__name__}: {exc}); retrying in {backoff:.0f}s")
                    self._sleep(backoff)
                    backoff = min(max(backoff, 1.0) * 2, self.max_backoff_seconds)
        finally:
            for signum, handler in previous.items():
                signal.signal(signum, handler)
        _log(f"stopped at offset={self.offset}")
