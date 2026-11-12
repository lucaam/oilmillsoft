"""Forklift Extrim K54: appends log lines to the file the ingestion daemon tails
(services/ingestion, ``daemon --forklift-log /data/forklift/extrim.log``), so every weighing
travels the real path: log line -> daemon -> POST /api/v1/weighings/ingest/ with the forklift's
device key -> weighing "forklift.log".

Customer codes are the numeric customer numbers of existing customers, read through the API
(the most recently created first, refreshed every ``codes_refresh`` seconds), plus a share of
codes nobody has: those weighings arrive without a customer, "da assegnare".
"""

from __future__ import annotations

import logging
import time
from pathlib import Path
from random import Random

from . import k54
from .api import Backend
from .runtime import PermanentError, Runtime, TransientError

log = logging.getLogger("sim.forklift")


class CodeBook:
    """Customer codes the forklift operator can type. ``static``: a fixed list, no API."""

    def __init__(self, backend: Backend | None, *, refresh_seconds: float = 300.0, static: list[str] | None = None):
        self.backend = backend
        self.refresh_seconds = refresh_seconds
        self._codes: list[str] | None = list(static) if static is not None else None
        self._static = static is not None
        self._loaded_at = 0.0

    def _load(self) -> list[str]:
        rows = self.backend.results("/api/v1/customers/", page_size=200, ordering="-created_at")
        numbers = [str(row.get("customer_number") or "") for row in rows]
        return [code for code in numbers if k54.usable_code(code)]

    def codes(self) -> list[str]:
        if self._static:
            return self._codes
        if self._codes is not None and time.monotonic() - self._loaded_at < self.refresh_seconds:
            return self._codes
        try:
            codes = self._load()
        except TransientError:
            if self._codes is None:
                raise  # nothing cached yet: wait for the backend
            log.warning("codici clienti non aggiornati (backend non raggiungibile): uso gli ultimi %d", len(self._codes))
            self._loaded_at = time.monotonic()
            return self._codes
        if self._codes is None or len(codes) != len(self._codes):
            log.info("%d codici clienti utilizzabili dal muletto", len(codes))
        if not codes:
            log.warning("nessun cliente con numero numerico (non di 6 cifre): solo pesate da assegnare")
        self._codes, self._loaded_at = codes, time.monotonic()
        return codes


def append_line(path: Path, line: str) -> None:
    """One complete line per write: the daemon consumes only lines ending with a newline."""
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="ascii", newline="") as handle:
            handle.write(line + "\n")
            handle.flush()
    except OSError as exc:
        raise PermanentError(f"scrittura di {path} non riuscita: {exc.strerror or exc}") from exc


def run(runtime: Runtime, rng: Random, codebook: CodeBook, *, log_path: Path, unknown_share: float,
        min_interval: float, max_interval: float, count: int, dry_run: bool) -> int:
    log.info("muletto K54: righe in %s%s, codici sconosciuti %.0f%%", log_path, " (dry run: non scritte)" if dry_run else "",
             unknown_share * 100)
    def perform() -> bool:
        codes = codebook.codes()  # the only step that can wait for the backend
        gross, tare = k54.random_load(rng)
        code, known = k54.pick_code(rng, codes, unknown_share)
        line = k54.k54_line(runtime.now(), gross, tare, code)
        if dry_run:
            print(line, flush=True)
        else:
            append_line(log_path, line)
        log.info("pesata muletto: lordo %s kg, tara %s kg, codice %s (%s)", gross, tare, code,
                 "cliente esistente" if known else "sconosciuto: da assegnare")
        return True

    return runtime.run_paced(perform, rng=rng, min_interval=min_interval, max_interval=max_interval, count=count,
                             what="pesata del muletto")
