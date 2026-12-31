"""The Celery worker's liveness file, touched by its event heartbeat (oilmill/worker_liveness.py)."""

import os
import time

import pytest
from celery.signals import heartbeat_sent
from celery.worker.heartbeat import Heart

from oilmill import worker_liveness


@pytest.fixture
def alive(tmp_path, monkeypatch):
    path = tmp_path / "celery-worker.alive"
    monkeypatch.setattr(worker_liveness, "HEALTH_FILE", str(path))
    return path


class _Eventer:
    """The part of celery.events.EventDispatcher that Heart uses."""

    enabled = True

    def __init__(self):
        self.on_enabled, self.on_disabled, self.sent = set(), set(), []

    def send(self, event, **fields):
        self.sent.append(event)


class _Timer:
    def call_repeatedly(self, interval, fun, args):
        return (interval, fun, args)

    def cancel(self, tref):
        pass


def test_config_celery_connects_the_receiver_before_any_worker_starts():
    import config.celery  # noqa: F401 (what `celery -A config worker` imports first)

    # a strong reference, once (connecting again is a no-op)
    receivers = [receiver for _, receiver in heartbeat_sent.receivers]
    assert receivers.count(worker_liveness.mark_alive) == 1


def test_every_heartbeat_of_the_worker_touches_the_file(alive):
    import config.celery  # noqa: F401

    # Celery's own heartbeat: the worker-online event at start, then one every 2 seconds
    heart = Heart(_Timer(), _Eventer(), interval=2)
    heart.start()
    assert heart.eventer.sent == ["worker-online"]
    assert alive.exists()
    stale = time.time() - 600
    os.utime(alive, (stale, stale))

    heart._send("worker-heartbeat")

    assert os.path.getmtime(alive) > stale + 590
    assert worker_liveness.is_alive(str(alive))


def test_the_worker_is_alive_until_its_file_is_older_than_five_minutes(alive):
    assert not worker_liveness.is_alive(str(alive))  # never marked
    worker_liveness.mark_alive()
    touched = os.path.getmtime(alive)

    assert worker_liveness.is_alive(str(alive), now=touched + 299)
    assert not worker_liveness.is_alive(str(alive), now=touched + 300)


@pytest.mark.parametrize("age, code", [(10, 0), (600, 1)])
def test_the_probe_reads_the_file_the_heartbeat_writes(alive, age, code):
    heartbeat_sent.send(sender=None)
    os.utime(alive, (time.time() - age, time.time() - age))

    with pytest.raises(SystemExit) as exit_info:
        worker_liveness.health_check()

    assert exit_info.value.code == code


def test_the_probe_fails_without_a_heartbeat(alive):
    with pytest.raises(SystemExit) as exit_info:
        worker_liveness.health_check()

    assert exit_info.value.code == 1


def test_a_file_that_cannot_be_written_never_fails_the_worker(tmp_path, monkeypatch):
    monkeypatch.setattr(worker_liveness, "HEALTH_FILE", str(tmp_path / "missing" / "alive"))

    worker_liveness.mark_alive()  # no exception

    assert not (tmp_path / "missing").exists()
