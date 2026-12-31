"""Liveness of the Celery worker: a file that its event heartbeat touches.

Celery's consumer sends a ``worker-heartbeat`` event every 2 seconds from the worker's main
loop, and the signal ``heartbeat_sent`` comes with each one (config/celery.py connects
``mark_alive``). The file goes stale when that loop is stuck, or while the worker has lost its
broker connection (the consumer stops its heartbeat until it reconnects). ``health_check()``,
the probe of the Helm chart and the healthcheck of docker-compose.prod.yml, fails when the file
is older than 5 minutes: unlike ``celery inspect ping`` it starts no Celery or Django process
and asks the broker nothing, so a slow broker does not restart a healthy worker.

The same scheme as the scale reader (oilmill/socket_reader_service.py). Standard library only:
config/celery.py imports it before Django is set up.
"""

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
