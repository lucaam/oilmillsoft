import os
import time

import pytest
import requests

from ingestion import health
from ingestion.daemon import ForkliftTailDaemon


def test_a_missing_file_is_not_alive(tmp_path):
    assert not health.is_alive(tmp_path / "alive")


def test_the_file_is_alive_until_it_is_older_than_the_limit(tmp_path):
    path = tmp_path / "alive"
    health.touch(path)
    touched = os.path.getmtime(path)
    assert health.is_alive(path, max_age_seconds=300, now=touched + 299)
    assert not health.is_alive(path, max_age_seconds=300, now=touched + 300)


def test_a_file_that_cannot_be_written_never_stops_the_daemon(tmp_path):
    health.touch(tmp_path / "missing-dir" / "alive")  # no exception
    assert not health.is_alive(tmp_path / "missing-dir" / "alive")


@pytest.mark.parametrize("age, code", [(10, 0), (600, 1)])
def test_the_check_reads_the_file_of_the_environment(tmp_path, monkeypatch, age, code):
    path = tmp_path / "alive"
    health.touch(path)
    os.utime(path, (time.time() - age, time.time() - age))
    monkeypatch.setenv("INGEST_HEALTH_FILE", str(path))
    with pytest.raises(SystemExit) as exit_info:
        health.main()
    assert exit_info.value.code == code


def test_the_daemon_stays_alive_while_the_backend_is_down(tmp_path):
    log = tmp_path / "extrim.log"
    log.write_text("11/11/2026 09:15:02 01 RX0000001412.5,22.0 12345\n")
    alive = tmp_path / "alive"

    class DownClient:
        def post_weighings(self, records):
            raise requests.ConnectionError("backend down")

    class Stop(Exception):
        pass

    rounds = []

    def fake_sleep(_seconds):
        # every round touched the file, the failed ones too
        rounds.append(os.path.getmtime(alive))
        os.utime(alive, (0, 0))
        if len(rounds) >= 3:
            raise Stop()

    daemon = ForkliftTailDaemon(
        str(log), str(tmp_path / "state" / "offset.json"), "http://x",
        client=DownClient(), sleep=fake_sleep, health_path=str(alive),
    )
    with pytest.raises(Stop):
        daemon.run_forever()
    assert len(rounds) == 3 and all(touched > 0 for touched in rounds)


def test_a_long_backlog_keeps_the_daemon_alive_between_batches(tmp_path):
    log = tmp_path / "extrim.log"
    log.write_text("".join(f"11/11/2026 09:15:02 01 RX0000001{100 + i}.0,22.0 12345\n" for i in range(3)))
    alive = tmp_path / "alive"
    touched_before_batch = []

    class Client:
        def post_weighings(self, records):
            touched_before_batch.append(alive.exists())
            return len(records), 0

    daemon = ForkliftTailDaemon(
        str(log), str(tmp_path / "state" / "offset.json"), "http://x",
        client=Client(), batch_size=1, health_path=str(alive),
    )
    daemon.poll_once()
    # the first batch comes before any touch, every later one after the touch of the previous
    assert touched_before_batch == [False, True, True]
