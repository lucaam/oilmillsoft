import json
from decimal import Decimal

import pytest
import requests

from ingestion.daemon import ForkliftTailDaemon

# Extrim K54 "RX" line: date, time, ?, payload ("<9 chars>gross,tare")
LINE = "11/11/2026 09:15:02 01 RX0000001412.5,22.0 12345\n"


def _line(gross, tare="22.0"):
    return f"11/11/2026 09:15:02 01 RX0000001{gross},{tare} 12345\n"


class FakeClient:
    def __init__(self, fail_times=0, reject=None):
        self.fail_times = fail_times
        self.reject = reject or set()
        self.received = []

    def post_weighings(self, records):
        if self.fail_times:
            self.fail_times -= 1
            raise requests.ConnectionError("backend down")
        bad = [r for r in records if r.gross_kg in self.reject]
        if bad:
            response = requests.Response()
            response.status_code = 400
            response._content = b'{"records": ["invalid"]}'
            raise requests.HTTPError("400", response=response)
        self.received.extend(records)
        return len(records), 0


@pytest.fixture
def paths(tmp_path):
    return tmp_path / "extrim.log", tmp_path / "state" / "offset.json"


def _daemon(paths, client, **kwargs):
    log, state = paths
    kwargs.setdefault("health_path", str(state.parent / "alive"))
    return ForkliftTailDaemon(str(log), str(state), "http://backend.invalid", client=client, sleep=lambda _s: None, **kwargs)


def _committed_offset(paths):
    return json.loads(paths[1].read_text())["offset"]


def test_partial_line_is_consumed_only_once_complete(paths):
    log, _ = paths
    client = FakeClient()
    daemon = _daemon(paths, client)
    log.write_text(_line("412.5") + "11/11/2026 09:16:00 01 RX0000001300.0,2")  # second line still being written
    daemon.poll_once()
    assert [float(r.gross_kg) for r in client.received] == [412.5]

    with log.open("a") as handle:
        handle.write("2.0 12345\n")
    daemon.poll_once()
    assert [float(r.gross_kg) for r in client.received] == [412.5, 300.0]


def test_offset_is_kept_when_the_backend_is_down_and_data_is_retried(paths):
    log, _ = paths
    log.write_text(_line("412.5"))
    client = FakeClient(fail_times=1)
    daemon = _daemon(paths, client)

    with pytest.raises(requests.ConnectionError):
        daemon.poll_once()
    assert daemon.offset == 0  # nothing acknowledged

    daemon.poll_once()  # backend is back
    assert [float(r.gross_kg) for r in client.received] == [412.5]
    assert _committed_offset(paths) == len(_line("412.5").encode())


def test_run_forever_survives_errors_with_backoff(paths):
    log, _ = paths
    log.write_text(_line("412.5"))
    client = FakeClient(fail_times=2)
    sleeps = []

    class Stop(Exception):
        pass

    def fake_sleep(seconds):
        sleeps.append(seconds)
        if len(sleeps) >= 3:
            raise Stop()

    log_path, state_path = paths
    daemon = ForkliftTailDaemon(
        str(log_path), str(state_path), "http://x", client=client, sleep=fake_sleep, poll_seconds=2,
        health_path=str(log_path.parent / "alive"),
    )
    with pytest.raises(Stop):
        daemon.run_forever()
    assert sleeps[:2] == [2, 4]  # exponential backoff while the backend is down
    assert [float(r.gross_kg) for r in client.received] == [412.5]


def test_rejected_record_is_dead_lettered_and_does_not_block_the_stream(paths):
    log, state = paths
    log.write_text(_line("412.5") + _line("999.0") + _line("300.0"))
    client = FakeClient(reject={Decimal("999.000")})
    daemon = _daemon(paths, client)

    daemon.poll_once()

    assert [float(r.gross_kg) for r in client.received] == [412.5, 300.0]
    dead = [json.loads(line) for line in daemon.dead_letter_path.read_text().splitlines()]
    assert [entry["gross_kg"] for entry in dead] == ["999.000"]
    assert _committed_offset(paths) == log.stat().st_size


def test_truncated_or_rotated_log_restarts_from_the_beginning(paths):
    log, _ = paths
    log.write_text(_line("412.5") + _line("300.0"))
    client = FakeClient()
    daemon = _daemon(paths, client)
    daemon.poll_once()

    log.unlink()
    log.write_text(_line("150.0"))  # new file (rotation): new inode, shorter
    daemon.poll_once()
    assert [float(r.gross_kg) for r in client.received] == [412.5, 300.0, 150.0]


def test_a_batch_never_exceeds_the_records_the_backend_accepts(paths):
    log, _ = paths
    log.write_text("".join(_line(f"{100 + index}.0") for index in range(501)))
    client = FakeClient()
    sizes = []
    original = client.post_weighings
    client.post_weighings = lambda records: sizes.append(len(records)) or original(records)
    _daemon(paths, client, batch_size=2000).poll_once()
    assert sizes == [500, 1]
    assert len(client.received) == 501
