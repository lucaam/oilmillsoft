import json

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
    open_reader, _ = _reader(allowed_ips=set())
    assert open_reader.is_allowed_peer("192.168.1.50")
    locked, _ = _reader(allowed_ips={"192.168.1.20"})
    assert locked.is_allowed_peer("192.168.1.20")
    assert not locked.is_allowed_peer("192.168.1.50")


# --- references, contract v2 and the local spool (step D19c) ---------------------------------


class _Response:
    def __init__(self, status_code, body=None):
        self.status_code = status_code
        self.ok = 200 <= status_code < 300
        self.text = json.dumps(body or {})
        self._body = body or {}

    def json(self):
        return self._body


def test_scale_references_use_the_alibi_memory_when_the_scale_has_it():
    from oilmill.socket_reader_service import scale_ref

    with_alibi = {"ScaleNumber": "1", "Alibi": "000000004711"}
    assert scale_ref(with_alibi, "2026-11-12T09:00:00+00:00") == scale_ref(with_alibi, "2026-11-12T09:00:05+00:00") == "scale:1:alibi:000000004711"
    assert scale_ref({"ScaleNumber": "1", "Alibi": "000000000000"}, "2026-11-12T09:00:00+00:00") == "scale:1:2026-11-12T09:00:00+00:00"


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


def test_a_backend_outage_keeps_the_weighings_and_resends_them_in_order(tmp_path, monkeypatch):
    import requests

    reader, sent = _spooled_reader(tmp_path, monkeypatch, [requests.ConnectionError("down"), _Response(201, {"created": 2})])
    reader._ingest(412.5, None, "2026-11-12T09:00:00+00:00", "scale:1:a", "frame-1", {})
    assert [r["source_ref"] for r in reader._spool.load()] == ["scale:1:a"]  # kept

    reader._ingest(298.0, 11.0, "2026-11-12T09:05:00+00:00", "scale:1:b", "frame-2", {})

    assert [[r["source_ref"] for r in batch] for batch in sent] == [["scale:1:a"], ["scale:1:a", "scale:1:b"]]
    assert sent[1][1]["gross_kg"] == "298.000" and sent[1][1]["tare_kg"] == "11.000"  # contract v2
    assert reader._spool.load() == []


def test_a_refused_weighing_is_set_aside_without_blocking_the_others(tmp_path, monkeypatch):
    reader, sent = _spooled_reader(
        tmp_path, monkeypatch,
        [_Response(400, {"records": ["invalid"]}), _Response(400, {"detail": "bad"}), _Response(201, {"created": 1})],
    )
    reader._spool.save([{"source": "scale_device", "source_ref": "scale:1:bad", "gross_kg": "-1"}])
    reader._ingest(412.5, None, "2026-11-12T09:00:00+00:00", "scale:1:good", "frame", {})

    assert reader._spool.load() == []
    rejected = [json.loads(line) for line in (tmp_path / "scale-rejected.jsonl").read_text().splitlines()]
    assert [r["source_ref"] for r in rejected] == ["scale:1:bad"]
    assert [batch[0]["source_ref"] for batch in sent[1:]] == ["scale:1:bad", "scale:1:good"]  # one by one
