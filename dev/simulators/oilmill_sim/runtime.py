"""What every simulator shares: a clean stop on SIGTERM/SIGINT, the random pace between
events, and the retries with backoff while the backend (or the socket reader) restarts.

Logs carry ids, numbers, codes and weights only: never names, tax codes or contacts.
"""

from __future__ import annotations

import logging
import signal
import threading
from collections.abc import Callable
from datetime import datetime
from random import Random
from zoneinfo import ZoneInfo

log = logging.getLogger("sim")


class TransientError(Exception):
    """Not possible right now (backend restarting, connection refused, 5xx, 429): the same
    event is retried with backoff. ``retry_after``: the earliest sensible retry, in seconds;
    ``max_attempts``: give the event up after that many failures (a 500 that is a bug would
    otherwise block the simulator forever)."""

    def __init__(self, message: str, retry_after: float | None = None, max_attempts: int | None = None):
        super().__init__(message)
        self.retry_after = retry_after
        self.max_attempts = max_attempts


class PermanentError(Exception):
    """This event cannot succeed as it is (e.g. 400, 409): logged and skipped."""


class Backoff:
    def __init__(self, first: float = 1.0, maximum: float = 60.0):
        self.first = first
        self.maximum = maximum
        self.current = first

    def next(self) -> float:
        value = self.current
        self.current = min(self.current * 2, self.maximum)
        return value

    def reset(self) -> None:
        self.current = self.first


class Runtime:
    """Stop flag, clock and waits of one simulator process."""

    def __init__(self, *, tz: str = "Europe/Rome", stop: threading.Event | None = None,
                 sleep: Callable[[float], bool] | None = None, max_backoff: float = 60.0):
        self.stop = stop or threading.Event()
        self.tz = ZoneInfo(tz)
        self.max_backoff = max_backoff
        self._sleep = sleep

    def install_signal_handlers(self) -> None:
        def _handler(signum, _frame):
            if not self.stop.is_set():
                log.info("arresto richiesto (%s): chiusura", signal.Signals(signum).name)
            self.stop.set()

        signal.signal(signal.SIGTERM, _handler)
        signal.signal(signal.SIGINT, _handler)

    @property
    def stopping(self) -> bool:
        return self.stop.is_set()

    def now(self) -> datetime:
        return datetime.now(self.tz)

    def wait(self, seconds: float) -> bool:
        """Sleep ``seconds`` (interrupted by a stop); False once the simulator is stopping."""
        if self._sleep is not None:
            return self._sleep(seconds) and not self.stop.is_set()
        return not self.stop.wait(max(0.0, seconds))

    def retrying(self, perform: Callable[[], bool], what: str = "evento") -> bool:
        """Run ``perform`` until it succeeds, retrying TransientError with exponential backoff
        (stopped by SIGTERM); a PermanentError skips the event. Returns what ``perform``
        returned (True: an event happened), False when skipped or stopped."""
        backoff = Backoff(maximum=self.max_backoff)
        attempts = 0
        while not self.stopping:
            attempts += 1
            try:
                return bool(perform())
            except TransientError as exc:
                if exc.max_attempts and attempts >= exc.max_attempts:
                    log.error("%s scartato dopo %d tentativi: %s", what, attempts, exc)
                    return False
                delay = max(backoff.next(), exc.retry_after or 0.0)
                log.warning("%s non riuscito (%s): nuovo tentativo tra %.0f s", what, exc, delay)
                if not self.wait(delay):
                    return False
            except PermanentError as exc:
                log.error("%s scartato: %s", what, exc)
                return False
        return False

    def run_paced(self, perform: Callable[[], bool], *, rng: Random, min_interval: float, max_interval: float,
                  count: int = 0, what: str = "evento") -> int:
        """One event now, then one every ``min_interval``-``max_interval`` seconds (uniform),
        until ``count`` events happened (0: no limit) or the process is stopped. Returns the
        number of events."""
        done = 0
        while not self.stopping:
            if self.retrying(perform, what):
                done += 1
                if count and done >= count:
                    log.info("%d eventi: fine", done)
                    break
            pause = rng.uniform(min_interval, max_interval)
            log.debug("prossimo %s tra %.0f s", what, pause)
            if not self.wait(pause):
                break
        return done
