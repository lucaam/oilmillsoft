import json
import os
import signal
import socket
import sys
import threading
import time
import tracemalloc
from types import SimpleNamespace

import pytest

from oilmill import socket_reader_service
from oilmill.socket_reader_service import ScaleReader, WeightCapture, _build_config, _parse_frame


def _read_frame(weight_kg, stable=True):
    # READ profile: 17 chars -> Stability(0,2) Weight_Type(3,2) Weight(6,8) Weight_UM(15,2)
    frame = f"{'ST' if stable else 'US'},GS,{weight_kg:8.1f},kg"
    assert len(frame) == 17
    return frame


def test_weight_capture_emits_one_reading_per_load():
    capture = WeightCapture(zero_band_kg=2.0)
    stream = [(0.0, True), (180.0, False), (412.5, True), (412.5, True), (412.5, True), (0.4, True), (305.0, True)]
    captured = [capture.feed(weight, stable) for weight, stable in stream]
    assert [value for value in captured if value is not None] == [412.5, 305.0]


def test_weight_capture_does_not_rearm_on_unstable_low_readings():
    capture = WeightCapture(zero_band_kg=2.0)
    assert capture.feed(400.0, True) == 400.0
    assert capture.feed(0.5, False) is None  # transient while moving the pallet
    assert capture.feed(400.0, True) is None  # still the same load


def _reader(**cfg_overrides):
    cfg = {**_build_config({}), **cfg_overrides}
    reader = ScaleReader(cfg=cfg, backend_url="http://backend.invalid/api/v1")
    sent = []
    reader._ingest = lambda gross, tare, occurred_at, source_ref, raw, parsed: sent.append(gross)
    return reader, sent


def test_streamed_stable_frames_produce_a_single_weighing(monkeypatch):
    # Audit H2: the old time-window dedupe re-ingested the same load every 3 seconds.
    clock = iter(range(0, 1000))
    monkeypatch.setattr("oilmill.socket_reader_service.time.monotonic", lambda: float(next(clock)))
    reader, sent = _reader()
    for _ in range(20):  # same stable weight streamed for 20 seconds while the pallet stays on
        reader._on_frame(_read_frame(412.5))
    reader._on_frame(_read_frame(0.0))
    reader._on_frame(_read_frame(298.0))
    assert sent == [412.5, 298.0]


def test_frame_parser_recognises_read_profile():
    parsed = _parse_frame(_read_frame(123.4))
    assert parsed["command"] == "READ"
    assert parsed["Weight"].strip() == "123.4"


def test_peer_allow_list():
    open_reader, _ = _reader(allowed_ips=set(), allow_any_peer=True)
    assert open_reader.is_allowed_peer("192.168.1.50")
    locked, _ = _reader(allowed_ips={"192.168.1.20"}, allow_any_peer=False)
    assert locked.is_allowed_peer("192.168.1.20")
    assert not locked.is_allowed_peer("192.168.1.50")


@pytest.mark.parametrize(
    "value, debug, allowed, any_peer",
    [
        ("", "true", set(), True),  # development: open, with a warning
        ("", "false", set(), False),  # production without a list: nobody (the port is published)
        ("", "", set(), False),  # OILMILL_DEBUG unset = production
        ("*", "false", set(), True),  # explicitly any host
        ("192.168.1.20, 192.168.1.21", "true", {"192.168.1.20", "192.168.1.21"}, False),
    ],
)
def test_scale_allow_list_configuration(monkeypatch, value, debug, allowed, any_peer):
    monkeypatch.setenv("SCALE_ALLOWED_IPS", value)
    monkeypatch.setenv("OILMILL_DEBUG", debug)
    cfg = _build_config({})
    assert cfg["allowed_ips"] == allowed
    assert cfg["allow_any_peer"] is any_peer
    reader = ScaleReader(cfg=cfg, backend_url="http://backend.invalid/api/v1")
    assert reader.is_allowed_peer("192.168.1.20") is (any_peer or "192.168.1.20" in allowed)
    assert reader.is_allowed_peer("10.0.0.9") is any_peer


# --- references, contract v2 and the local spool (step D19c) ---------------------------------


class _Response:
    def __init__(self, status_code, body=None):
        self.status_code = status_code
        self.ok = 200 <= status_code < 300
        self.text = json.dumps(body or {})
        self._body = body or {}

    def json(self):
        return self._body


def test_scale_references_are_the_capture_time_not_the_alibi():
    # D19 review: in RALL frames the alibi is the LAST stored record, shared by consecutive
    # loads: the second one was refused as a conflict and lost.
    from oilmill.socket_reader_service import scale_ref

    frame = {"ScaleNumber": "1", "Alibi": "000000004711"}
    first = scale_ref(frame, "2026-11-12T09:00:00+00:00")
    second = scale_ref(frame, "2026-11-12T09:04:00+00:00")
    assert first == "scale:1:2026-11-12T09:00:00+00:00" and first != second


def _spooled_reader(tmp_path, monkeypatch, responses):
    sent = []

    def fake_post(url, json, timeout, headers):
        sent.append(json["records"])
        outcome = responses.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    monkeypatch.setattr("oilmill.socket_reader_service.requests.post", fake_post)
    cfg = {**_build_config({})}
    reader = ScaleReader(
        cfg=cfg, backend_url="http://backend.invalid/api/v1", spool_path=str(tmp_path / "spool.jsonl"),
        health_path=str(tmp_path / "alive"),
    )
    return reader, sent


def _capture(reader, gross, ref, tare=None):
    reader._ingest(gross, tare, "2026-11-12T09:00:00+00:00", ref, "frame", {})


def test_a_backend_outage_keeps_the_weighings_and_resends_them_in_order(tmp_path, monkeypatch):
    import requests

    reader, sent = _spooled_reader(tmp_path, monkeypatch, [requests.ConnectionError("down"), _Response(201, {"created": 2})])
    _capture(reader, 412.5, "scale:1:a")
    reader.deliver_pending()
    assert [r["source_ref"] for r in reader._spool.load()] == ["scale:1:a"]  # kept

    _capture(reader, 298.0, "scale:1:b", tare=11.0)
    reader.deliver_pending()

    assert [[r["source_ref"] for r in batch] for batch in sent] == [["scale:1:a"], ["scale:1:a", "scale:1:b"]]
    assert sent[1][1]["gross_kg"] == "298.000" and sent[1][1]["tare_kg"] == "11.000"  # contract v2
    assert reader._spool.load() == []


def test_a_refused_weighing_is_set_aside_without_blocking_the_others(tmp_path, monkeypatch):
    reader, sent = _spooled_reader(
        tmp_path, monkeypatch,
        [_Response(400, {"records": ["invalid"]}), _Response(400, {"detail": "bad"}), _Response(201, {"created": 1})],
    )
    reader._spool.save([{"source": "scale_device", "source_ref": "scale:1:bad", "gross_kg": "-1"}])
    _capture(reader, 412.5, "scale:1:good")
    reader.deliver_pending()

    assert reader._spool.load() == []
    rejected = [json.loads(line) for line in (tmp_path / "scale-rejected.jsonl").read_text().splitlines()]
    assert [r["source_ref"] for r in rejected] == ["scale:1:bad"]
    assert [batch[0]["source_ref"] for batch in sent[1:]] == ["scale:1:bad", "scale:1:good"]  # one by one


@pytest.mark.parametrize("status", [401, 403, 404, 503])
def test_configuration_errors_never_throw_weighings_away(tmp_path, monkeypatch, status):
    # D19 review: a rotated token (401) dead-lettered the whole spool.
    reader, sent = _spooled_reader(tmp_path, monkeypatch, [_Response(status, {"detail": "no"})])
    _capture(reader, 412.5, "scale:1:a")
    reader.deliver_pending()
    assert [r["source_ref"] for r in reader._spool.load()] == ["scale:1:a"]
    assert not (tmp_path / "scale-rejected.jsonl").exists()


def test_an_unreadable_spool_line_does_not_stop_the_others(tmp_path, monkeypatch):
    reader, sent = _spooled_reader(tmp_path, monkeypatch, [_Response(201, {"created": 1})])
    (tmp_path / "spool.jsonl").write_text('{"source_ref": "scale:1:ok", "source": "scale_device"}\n{broken\n', encoding="utf-8")
    reader.deliver_pending()
    assert [r["source_ref"] for r in sent[0]] == ["scale:1:ok"]
    assert (tmp_path / "spool.jsonl.corrupt").read_text() == "{broken\n"


def test_a_big_backlog_is_sent_in_chunks(tmp_path, monkeypatch):
    from oilmill import socket_reader_service

    monkeypatch.setattr(socket_reader_service, "SEND_CHUNK", 2)
    reader, sent = _spooled_reader(tmp_path, monkeypatch, [_Response(201, {"created": 2}), _Response(201, {"created": 1})])
    for ref in ("a", "b", "c"):
        _capture(reader, 100.0, f"scale:1:{ref}")
    reader.deliver_pending()
    assert [len(batch) for batch in sent] == [2, 1]
    assert reader._spool.load() == []


def test_the_sender_marks_the_reader_alive_at_every_round_while_the_backend_is_down(tmp_path, monkeypatch):
    import os

    import requests

    reader, sent = _spooled_reader(tmp_path, monkeypatch, [requests.ConnectionError("down")] * 3)
    monkeypatch.setattr(reader, "_heartbeat", lambda: None)
    _capture(reader, 412.5, "scale:1:a")
    alive = tmp_path / "alive"
    rounds = []

    def deliver_and_count():
        ScaleReader.deliver_pending(reader)
        # every round touched the file before trying, the failed ones too
        rounds.append(os.path.getmtime(alive))
        os.utime(alive, (0, 0))
        if len(rounds) == 3:
            reader._stop.set()

    monkeypatch.setattr(reader, "deliver_pending", deliver_and_count)
    reader._send_forever(every_seconds=0)
    assert len(rounds) == 3 and all(touched > 0 for touched in rounds)
    assert len(sent) == 3  # the backend was down at every round


def test_a_long_backlog_keeps_the_reader_alive_between_chunks(tmp_path, monkeypatch):
    from oilmill import socket_reader_service

    monkeypatch.setattr(socket_reader_service, "SEND_CHUNK", 1)
    alive = tmp_path / "alive"
    alive_before_chunk = []
    reader, sent = _spooled_reader(tmp_path, monkeypatch, [_Response(201, {"created": 1})] * 3)
    for ref in ("a", "b", "c"):
        _capture(reader, 100.0, f"scale:1:{ref}")
    original_post = reader._post
    monkeypatch.setattr(reader, "_post", lambda records: alive_before_chunk.append(alive.exists()) or original_post(records))
    reader.deliver_pending()
    # the first chunk comes before any mark, every later one after the mark of the previous
    assert alive_before_chunk == [False, True, True]


def test_the_reader_is_alive_until_its_file_is_older_than_five_minutes(tmp_path):
    import os

    from oilmill.socket_reader_service import is_alive

    alive = tmp_path / "alive"
    assert not is_alive(str(alive))  # never marked
    alive.touch()
    touched = os.path.getmtime(alive)
    assert is_alive(str(alive), now=touched + 299)
    assert not is_alive(str(alive), now=touched + 300)


@pytest.mark.parametrize("age, code", [(10, 0), (600, 1)])
def test_the_healthcheck_reads_the_file_the_sender_writes(tmp_path, monkeypatch, age, code):
    import os
    import time

    from oilmill import socket_reader_service

    alive = tmp_path / "alive"
    monkeypatch.setattr(socket_reader_service, "HEALTH_FILE", str(alive))
    reader = ScaleReader(cfg={**_build_config({})}, backend_url="http://backend.invalid/api/v1",
                         spool_path=str(tmp_path / "spool.jsonl"), health_path=socket_reader_service.HEALTH_FILE)
    reader._mark_alive()
    os.utime(alive, (time.time() - age, time.time() - age))
    with pytest.raises(SystemExit) as exit_info:
        socket_reader_service.health_check()
    assert exit_info.value.code == code


def test_a_half_written_spool_line_does_not_swallow_the_next_weighing(tmp_path, monkeypatch):
    reader, sent = _spooled_reader(tmp_path, monkeypatch, [_Response(201, {"created": 1})])
    (tmp_path / "spool.jsonl").write_text('{"source_ref": "scale:1:cut', encoding="utf-8")  # power cut
    _capture(reader, 412.5, "scale:1:next")
    reader.deliver_pending()
    assert [r["source_ref"] for r in sent[0]] == ["scale:1:next"]


def test_unrecognized_frames_warn_at_most_once_a_minute(monkeypatch, caplog):
    # an indicator set to another format: only a debug line used to say no weighing was captured
    now = [1000.0]
    monkeypatch.setattr("oilmill.socket_reader_service.time.monotonic", lambda: now[0])
    reader, sent = _reader()
    with caplog.at_level("WARNING", logger="scale-reader"):
        for second in range(5):
            now[0] = 1000.0 + second
            reader._on_frame("garbage-frame-from-the-indicator")
        now[0] = 1061.0
        reader._on_frame("garbage-frame-from-the-indicator")
    warnings = [record.getMessage() for record in caplog.records if "Unrecognized frame" in record.getMessage()]
    assert len(warnings) == 2
    assert "1 since the last warning" in warnings[0] and "5 since the last warning" in warnings[1]
    assert sent == []


def test_in_listen_mode_the_container_port_wins_over_the_settings_page(monkeypatch):
    # docker-compose.prod.yml publishes OILMILL_SCALE_PORT on the container's 9001: the settings
    # page's port (here 5000) would listen where nothing is published
    monkeypatch.setenv("SCALE_LISTEN_PORT", "9001")
    cfg = _build_config({"transport_mode": "tcp_listen", "scale_port": 5000})
    assert (cfg["listen_port"], cfg["scale_port"]) == (9001, 5000)  # scale_port stays the tcp_connect one
    monkeypatch.delenv("SCALE_LISTEN_PORT")
    assert _build_config({"scale_port": 5000})["listen_port"] == 5000  # outside a container: as before


def test_without_a_scale_address_the_client_mode_connects_nowhere(monkeypatch):
    # the production compose used to set SCALE_HOST=0.0.0.0, read here as the scale's address
    monkeypatch.delenv("SCALE_HOST", raising=False)
    cfg = _build_config({"transport_mode": "tcp_connect"})
    assert cfg["scale_host"] == ""
    reader, _ = _reader(**cfg)
    monkeypatch.setattr("oilmill.socket_reader_service.socket.socket", lambda *a, **k: pytest.fail("connected"))
    reader._tcp_connect()  # logs "scale_host not configured" and returns


class Killed(BaseException):
    """What a SIGTERM does to a test without the reader's own handler: it ends the test, not the run."""


@pytest.fixture
def sigterm_guard():
    def guard(_signum, _frame):
        raise Killed()

    previous = {signum: signal.signal(signum, guard) for signum in (signal.SIGTERM, signal.SIGINT)}
    yield guard
    for signum, handler in previous.items():
        signal.signal(signum, handler)


def _free_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def _connect(port, timeout=10.0):
    deadline = time.monotonic() + timeout
    while True:
        try:
            return socket.create_connection(("127.0.0.1", port), timeout=timeout)
        except ConnectionRefusedError:
            if time.monotonic() > deadline:
                raise
            time.sleep(0.05)


def test_a_sigterm_closes_the_scale_connection_and_the_port_and_main_returns(tmp_path, monkeypatch, sigterm_guard):
    port = _free_port()
    for name, value in {"SCALE_TRANSPORT": "tcp_listen", "SCALE_LISTEN_HOST": "127.0.0.1", "SCALE_LISTEN_PORT": str(port),
                        "SCALE_ALLOWED_IPS": "127.0.0.1", "SCALE_SPOOL_PATH": str(tmp_path / "spool.jsonl"),
                        "BACKEND_URL": "http://127.0.0.1:9/api/v1"}.items():  # a backend that refuses at once
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(socket_reader_service, "_fetch_remote_config", lambda backend_url: {})
    spool = tmp_path / "spool.jsonl"
    before = set(threading.enumerate())
    scale = {}

    def connect_then_stop():
        scale["connection"] = _connect(port)
        scale["connection"].sendall(f"{_read_frame(412.5)}\r\n".encode())
        deadline = time.monotonic() + 10
        while not (spool.exists() and spool.read_text().strip()) and time.monotonic() < deadline:
            time.sleep(0.02)  # until the reader has captured the weighing
        os.kill(os.getpid(), signal.SIGTERM)

    threading.Thread(target=connect_then_stop, daemon=True).start()
    started = time.monotonic()
    socket_reader_service.main()  # returns: the process exits with 0

    assert time.monotonic() - started < 10  # not the 30 s of the grace period
    scale["connection"].settimeout(5)
    assert scale["connection"].recv(1) == b""  # the reader closed the scale's connection
    with pytest.raises(ConnectionRefusedError):
        socket.create_connection(("127.0.0.1", port), timeout=1)
    assert [thread.name for thread in threading.enumerate() if thread not in before and thread.is_alive()] == []
    # the weighing read before the stop waits in the spool for the next start
    assert [record["gross_kg"] for record in socket_reader_service.Spool(str(spool)).load()] == ["412.500"]


def test_a_sigterm_while_the_reader_waits_for_its_configuration_exits_with_0(monkeypatch, sigterm_guard):
    def configuration_never_answers(backend_url):
        os.kill(os.getpid(), signal.SIGTERM)
        time.sleep(5)
        pytest.fail("the stop did not end the wait")

    monkeypatch.setattr(socket_reader_service, "_fetch_remote_config", configuration_never_answers)
    with pytest.raises(SystemExit) as stopped:
        socket_reader_service.main()
    assert stopped.value.code == 0


# --- what a host of the network can make the reader hold ---------------------------------------------


def _serve(reader, connection):
    """``reader`` reading ``connection`` in its own thread, as an accepted scale."""
    connection.settimeout(0.05)
    thread = threading.Thread(target=reader._handle_conn, args=(connection,), daemon=True)
    thread.start()
    return thread


def _until(condition, seconds=10.0):
    deadline = time.monotonic() + seconds
    while not condition():
        if time.monotonic() > deadline:
            return False
        time.sleep(0.02)
    return True


def _is_open(connection, seconds=0.3):
    connection.settimeout(seconds)
    try:
        return connection.recv(1) != b""
    except socket.timeout:
        return True
    except ConnectionResetError:
        return False


def test_a_peer_without_newlines_never_holds_more_than_max_frame(caplog):
    reader, sent = _reader()
    scale, peer = socket.socketpair()
    garbage = b"A" * (1024 * 1024)  # a megabyte without a line end, allocated before the measure
    frame = f"\r\n{_read_frame(412.5)}\r\n".encode()
    started_tracing = not tracemalloc.is_tracing()
    tracemalloc.start()
    try:
        tracemalloc.reset_peak()
        baseline = tracemalloc.get_traced_memory()[0]
        thread = _serve(reader, scale)
        with caplog.at_level("WARNING", logger="scale-reader"):
            peer.sendall(garbage)
            peer.sendall(frame)
            assert _until(lambda: sent)
            peer.close()
            thread.join(timeout=5)
        peak = tracemalloc.get_traced_memory()[1] - baseline
    finally:
        if started_tracing:
            tracemalloc.stop()
    assert sent == [412.5]  # the frame after the long line is read
    assert peak < 64 * 1024, f"the reader held {peak} bytes"
    warnings = [record.getMessage() for record in caplog.records if record.levelname == "WARNING"]
    assert len(warnings) == 1 and "AAAA" not in warnings[0]  # one line dropped, none of its data in the log


def _listening(monkeypatch, **cfg):
    monkeypatch.setattr(socket_reader_service, "READ_TIMEOUT_SECONDS", 0.05)
    port = _free_port()
    reader, sent = _reader(listen_host="127.0.0.1", listen_port=port, scale_port=port,
                           allowed_ips={"127.0.0.1"}, allow_any_peer=False, **cfg)
    thread = threading.Thread(target=reader._tcp_listen, daemon=True)
    thread.start()
    return reader, port, thread


def test_connections_beyond_the_limit_are_closed(monkeypatch):
    reader, port, thread = _listening(monkeypatch, max_connections=2)
    held = []
    try:
        held += [_connect(port), _connect(port)]
        extra = _connect(port)
        extra.settimeout(5)
        assert extra.recv(1) == b""  # closed right after the accept
        extra.close()
        assert _is_open(held[0]) and _is_open(held[1])

        held.pop(0).close()  # a scale that goes away frees its place

        def a_place_is_free():
            connection = _connect(port)
            if _is_open(connection, 0.2):
                held.append(connection)
                return True
            connection.close()
            return False

        assert _until(a_place_is_free, 5)
    finally:
        reader.stop()
        thread.join(timeout=5)
        for connection in held:
            connection.close()
    assert not thread.is_alive()


def test_a_connection_silent_for_the_idle_timeout_is_closed():
    reader, sent = _reader(idle_timeout_seconds=1.0)
    scale, peer = socket.socketpair()
    thread = _serve(reader, scale)
    for _ in range(15):  # 1.5 s of frames, one every 0.1 s: longer than the timeout
        peer.sendall(f"{_read_frame(412.5)}\r\n".encode())
        time.sleep(0.1)
    assert thread.is_alive()  # the timeout counts from the last data, not from the connection
    last = time.monotonic()
    peer.settimeout(5)
    assert peer.recv(1) == b""
    assert time.monotonic() - last >= 0.9
    peer.close()
    thread.join(timeout=1)
    assert not thread.is_alive() and sent == [412.5]


def test_an_idle_timeout_of_zero_never_closes_the_connection():
    reader, _ = _reader(idle_timeout_seconds=0)
    scale, peer = socket.socketpair()
    thread = _serve(reader, scale)
    try:
        assert _is_open(peer, 0.5) and thread.is_alive()
    finally:
        peer.close()
        thread.join(timeout=1)


def test_the_connection_limits_come_from_the_environment(monkeypatch):
    monkeypatch.delenv("SCALE_MAX_CONNECTIONS", raising=False)
    monkeypatch.delenv("SCALE_IDLE_TIMEOUT_SECONDS", raising=False)
    cfg = _build_config({})
    assert (cfg["max_connections"], cfg["idle_timeout_seconds"]) == (4, 300.0)
    monkeypatch.setenv("SCALE_MAX_CONNECTIONS", "2")
    monkeypatch.setenv("SCALE_IDLE_TIMEOUT_SECONDS", "0")
    cfg = _build_config({})
    assert (cfg["max_connections"], cfg["idle_timeout_seconds"]) == (2, 0.0)


def test_serial_noise_without_line_ends_is_dropped_too(monkeypatch, caplog):
    # a wrong baud rate: the same bound as a connection
    reader, sent = _reader(transport_mode="serial", serial_port="/dev/ttyUSB0")
    chunks = [b"A" * 256] * 64 + [f"\r\n{_read_frame(412.5)}\r\n".encode()]

    class Serial:
        def __init__(self, **settings):
            pass

        def read(self, size):
            if chunks:
                return chunks.pop(0)
            reader.stop()
            return b""

    monkeypatch.setitem(sys.modules, "serial", SimpleNamespace(Serial=Serial))
    with caplog.at_level("WARNING", logger="scale-reader"):
        reader._serial()
    assert sent == [412.5]
    warnings = [record.getMessage() for record in caplog.records if record.levelname == "WARNING"]
    assert warnings == ["Line over 4096 characters dropped (1 since the last warning): not a scale frame"]
