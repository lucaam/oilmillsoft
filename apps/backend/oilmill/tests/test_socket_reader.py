import json

import pytest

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
    reader = ScaleReader(cfg=cfg, backend_url="http://backend.invalid/api/v1", spool_path=str(tmp_path / "spool.jsonl"))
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


def test_a_half_written_spool_line_does_not_swallow_the_next_weighing(tmp_path, monkeypatch):
    reader, sent = _spooled_reader(tmp_path, monkeypatch, [_Response(201, {"created": 1})])
    (tmp_path / "spool.jsonl").write_text('{"source_ref": "scale:1:cut', encoding="utf-8")  # power cut
    _capture(reader, 412.5, "scale:1:next")
    reader.deliver_pending()
    assert [r["source_ref"] for r in sent[0]] == ["scale:1:next"]
