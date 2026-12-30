"""Liveness of the forklift daemon. Its loop touches a file at every round, also while the
backend is down (it waits at most a minute between two rounds); the check, the image's
HEALTHCHECK and the Helm chart's probe, fails when the file is older than MAX_AGE_SECONDS: a
loop stuck on the log folder (an NFS mount that stopped answering) or on a request.

    python -m ingestion.health        exit 0 when the daemon is alive

Standard library only: the check runs every 30 seconds.
"""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

DEFAULT_PATH = "/tmp/ingestion-daemon.alive"  # noqa: S108 (the container's own /tmp, an emptyDir in the chart)
MAX_AGE_SECONDS = 300.0


def health_path() -> str:
    return os.getenv("INGEST_HEALTH_FILE") or DEFAULT_PATH


def touch(path: str | os.PathLike[str]) -> None:
    """Mark the daemon alive; a file that cannot be written fails the check, never the daemon."""
    try:
        Path(path).touch()
    except OSError:
        pass


def is_alive(path: str | os.PathLike[str], max_age_seconds: float = MAX_AGE_SECONDS, now: float | None = None) -> bool:
    try:
        touched = os.path.getmtime(path)
    except OSError:
        return False
    return (time.time() if now is None else now) - touched < max_age_seconds


def main() -> None:
    sys.exit(0 if is_alive(health_path()) else 1)


if __name__ == "__main__":
    main()
