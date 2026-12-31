import json
import os
import signal
import threading
import time
from decimal import Decimal

import pytest
import requests

from ingestion import daemon as daemon_module
from ingestion.daemon import MAX_LINE, ForkliftTailDaemon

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


def _dead_letters(daemon):
    return [json.loads(line) for line in daemon.dead_letter_path.read_text().splitlines()]


@pytest.mark.parametrize(
    ("bad", "detail"),
    [
        (_line("nan"), "missing_gross_weight"),
        (_line("inf"), "missing_gross_weight"),
        (_line("412.5", tare="nan"), "invalid_tare_weight"),
        (_line("412.5", tare="inf"), "invalid_tare_weight"),
        (_line("412.5").replace("11/11/2026", "31/02/2026"), "invalid_date_or_time"),
        (_line(""), "missing_gross_weight"),
    ],
)
def test_a_line_with_no_finite_weight_is_dead_lettered_and_the_next_one_delivered(paths, bad, detail):
    log, _ = paths
    log.write_text(bad + _line("300.0"))
    client = FakeClient()
    daemon = _daemon(paths, client)

    daemon.poll_once()

    assert [(str(r.gross_kg), str(r.tare_kg)) for r in client.received] == [("300.000", "22.000")]
    assert _committed_offset(paths) == log.stat().st_size
    assert _dead_letters(daemon) == [
        {"line_start": 0, "line_bytes": len(bad), "line": bad.rstrip("\n"), "detail": detail, "reason": "invalid_record"}
    ]


def test_a_line_that_is_no_weighing_is_only_logged_and_a_weighing_with_nan_is_dead_lettered(paths, capsys):
    log, _ = paths
    # RX lines without the form of a weighing ("RX", 7-digit transmitter, gross,tare): the real log may
    # hold many of them, so they are skipped as before
    other = ["RX ready\n", "11/11/2026 09:15:02 01 RX\n", "11/11/2026 09:15:02 01 RX0000001STATUS 12345\n",
             "12/11/2026 09:00:00 RX ABCDEFGHInan,0\n"]
    poisoned = _line("nan")
    log.write_text("".join(other) + poisoned + _line("300.0"))
    client = FakeClient()
    daemon = _daemon(paths, client)

    daemon.poll_once()

    assert [str(r.gross_kg) for r in client.received] == ["300.000"]
    assert _committed_offset(paths) == log.stat().st_size
    start = len("".join(other).encode())
    assert _dead_letters(daemon) == [{"line_start": start, "line_bytes": len(poisoned), "line": poisoned.rstrip("\n"),
                                      "detail": "missing_gross_weight", "reason": "invalid_record"}]
    skipped = [line for line in capsys.readouterr().out.splitlines() if "skip line" in line]
    assert skipped == [
        "[ingestion-daemon] skip line at 0: line_too_short",
        "[ingestion-daemon] skip line at 9: invalid_payload",
        "[ingestion-daemon] skip line at 35: missing_gross_weight",
        "[ingestion-daemon] skip line at 80: missing_gross_weight",
    ]


def test_a_poisoned_line_does_not_hold_back_the_weighings_after_it(paths):
    log, state = paths
    log.write_text(_line("nan") + _line("300.0"))
    client = FakeClient()

    class Stop(Exception):
        pass

    def fake_sleep(_seconds):
        raise Stop()  # the end of the first round

    daemon = ForkliftTailDaemon(str(log), str(state), "http://x", client=client, sleep=fake_sleep, poll_seconds=2,
                                health_path=str(state.parent / "alive"))
    with pytest.raises(Stop):
        daemon.run_forever()

    # the first round delivers the next weighing: a line that cannot be read is not retried
    assert [str(r.gross_kg) for r in client.received] == ["300.000"]
    assert _committed_offset(paths) == log.stat().st_size


def test_a_line_the_parser_fails_on_is_dead_lettered_and_not_retried(paths, monkeypatch):
    log, _ = paths
    poisoned = _line("413.0")
    log.write_text(poisoned + _line("300.0"))
    parse = daemon_module.parse_extrim_log_line

    def failing_parse(text, line_number):
        if "413.0" in text:
            raise ValueError("unexpected token")
        return parse(text, line_number=line_number)

    monkeypatch.setattr(daemon_module, "parse_extrim_log_line", failing_parse)
    client = FakeClient()
    daemon = _daemon(paths, client)

    daemon.poll_once()

    assert [str(r.gross_kg) for r in client.received] == ["300.000"]
    assert _committed_offset(paths) == log.stat().st_size
    assert _dead_letters(daemon) == [{"line_start": 0, "line_bytes": len(poisoned), "line": poisoned.rstrip("\n"),
                                      "detail": "ValueError: unexpected token", "reason": "invalid_record"}]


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


class _ReadSpy:
    """The log's handle, keeping the size asked for and the bytes returned by every read."""

    def __init__(self, handle, reads):
        self._handle, self._reads = handle, reads

    def readline(self, size=-1):
        data = self._handle.readline(size)
        self._reads.append((size, len(data)))
        return data

    def __getattr__(self, name):
        return getattr(self._handle, name)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self._handle.close()


def _spy_reads(daemon):
    reads = []

    class SpiedPath(type(daemon.log_path)):
        def open(self, *args, **kwargs):
            return _ReadSpy(super().open(*args, **kwargs), reads)

    daemon.log_path = SpiedPath(daemon.log_path)
    return reads


def test_a_line_longer_than_the_limit_is_dead_lettered_in_bounded_reads(paths):
    log, _ = paths
    junk = b"x" * (1024 * 1024) + b"\n"  # a corrupted log: 1 MiB before the newline
    log.write_bytes(junk + _line("412.5").encode())
    client = FakeClient()
    daemon = _daemon(paths, client)
    reads = _spy_reads(daemon)

    daemon.poll_once()

    assert [float(r.gross_kg) for r in client.received] == [412.5]
    assert _committed_offset(paths) == log.stat().st_size
    assert reads and all(size == MAX_LINE for size, _length in reads)
    assert max(length for _size, length in reads) <= MAX_LINE
    dead = [json.loads(line) for line in daemon.dead_letter_path.read_text().splitlines()]
    assert dead == [{"line_start": 0, "line_bytes": len(junk), "reason": "line_too_long"}]


def test_a_long_line_still_growing_is_not_read_again(paths):
    log, _ = paths
    log.write_bytes(b"x" * (1024 * 1024))  # no newline yet
    client = FakeClient()
    daemon = _daemon(paths, client)
    reads = _spy_reads(daemon)
    daemon.poll_once()
    assert _committed_offset(paths) == 1024 * 1024

    with log.open("ab") as handle:
        handle.write(b"xxxx\n" + _line("300.0").encode())
    reads.clear()
    daemon.poll_once()

    assert [float(r.gross_kg) for r in client.received] == [300.0]
    assert _committed_offset(paths) == log.stat().st_size
    assert sum(length for _size, length in reads) == len(b"xxxx\n" + _line("300.0").encode())
    assert len(daemon.dead_letter_path.read_text().splitlines()) == 1


class Killed(BaseException):
    """What a SIGTERM does to a test without the daemon's own handler: it ends the test, not the run."""


@pytest.fixture
def sigterm_guard():
    def guard(_signum, _frame):
        raise Killed()

    previous = signal.signal(signal.SIGTERM, guard)
    yield guard
    signal.signal(signal.SIGTERM, previous)


def test_a_sigterm_while_waiting_for_new_lines_ends_the_daemon_at_once_with_its_offset(paths, sigterm_guard):
    log, state = paths
    log.write_text(_line("412.5"))
    client = FakeClient()
    daemon = ForkliftTailDaemon(str(log), str(state), "http://x", client=client, poll_seconds=30,
                                health_path=str(state.parent / "alive"))
    stop = threading.Timer(0.5, os.kill, (os.getpid(), signal.SIGTERM))
    started = time.monotonic()
    stop.start()
    try:
        daemon.run_forever()  # returns: the process exits with 0
    finally:
        stop.cancel()

    assert time.monotonic() - started < 5  # not the 30 s of the round
    assert [float(r.gross_kg) for r in client.received] == [412.5]
    assert _committed_offset(paths) == len(_line("412.5").encode())
    assert signal.getsignal(signal.SIGTERM) is sigterm_guard  # the handler of before, back


def test_a_sigterm_during_a_delivery_reads_no_further_line_and_keeps_the_offset_delivered(paths, sigterm_guard):
    log, _ = paths
    log.write_text(_line("412.5") + _line("300.0") + _line("150.0"))
    client = FakeClient()
    deliver = client.post_weighings

    def deliver_then_stop(records):
        created = deliver(records)
        os.kill(os.getpid(), signal.SIGTERM)  # the pod is stopped while the backend answers
        return created

    client.post_weighings = deliver_then_stop
    daemon = _daemon(paths, client, batch_size=1)

    daemon.run_forever()

    assert [float(r.gross_kg) for r in client.received] == [412.5]
    assert _committed_offset(paths) == len(_line("412.5").encode())
    restarted = FakeClient()
    _daemon(paths, restarted).poll_once()  # the next start goes on from there
    assert [float(r.gross_kg) for r in restarted.received] == [300.0, 150.0]
