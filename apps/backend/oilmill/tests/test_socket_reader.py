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
