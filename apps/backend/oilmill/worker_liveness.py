"""Liveness of the Celery worker: a file its event heartbeat touches (``heartbeat_sent``, connected by
config/celery.py). ``health_check()``, the probe of the chart and of docker-compose.prod.yml, fails when the
file is older than 5 minutes: unlike ``celery inspect ping`` it asks the broker nothing. Standard library
only: config/celery.py imports it before Django is set up."""

from __future__ import annotations

import os
import time

HEALTH_FILE = "/tmp/celery-worker.alive"  # noqa: S108 (the container's own /tmp, an emptyDir in the chart)
HEALTH_MAX_AGE_SECONDS = 300.0


def mark_alive(sender=None, **kwargs) -> None:
    """Receiver of ``celery.signals.heartbeat_sent``: touch the file."""
    # a file that cannot be written fails the probe, never the worker
    try:
        with open(HEALTH_FILE, "a"):
            os.utime(HEALTH_FILE)
    except OSError:
        pass


def is_alive(path: str, max_age_seconds: float = HEALTH_MAX_AGE_SECONDS, now: float | None = None) -> bool:
    try:
        touched = os.path.getmtime(path)
    except OSError:
        return False
    return (time.time() if now is None else now) - touched < max_age_seconds


def health_check() -> None:
    """Exit 0 when the worker is alive: the command of the probes."""
    raise SystemExit(0 if is_alive(HEALTH_FILE) else 1)
