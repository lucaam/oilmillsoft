"""K54 lines go through the real ingestion parser and daemon with the expected gross and tare."""

from datetime import datetime
from decimal import Decimal
from random import Random
from zoneinfo import ZoneInfo

import pytest
from ingestion.daemon import ForkliftTailDaemon
from ingestion.sources.forklift import parse_extrim_log_line

from oilmill_sim import k54
from oilmill_sim.forklift import CodeBook, append_line

WHEN = datetime(2026, 11, 12, 9, 15, 2, tzinfo=ZoneInfo("Europe/Rome"))


def test_a_line_has_the_shape_of_the_device_log():
    line = k54.k54_line(WHEN, Decimal("412.5"), Decimal("22.0"), "12345")
    # the fixture of the ingestion tests (services/ingestion/tests/test_contract_v2.py)
    assert line == "12/11/2026 09:15:02 01 RX0000001412.5,22.0 12345"


@pytest.mark.parametrize("seed", range(40))
def test_generated_lines_parse_to_the_same_gross_tare_code_and_time(seed):
    rng = Random(seed)
    gross, tare = k54.random_load(rng)
    code, _known = k54.pick_code(rng, ["7", "42", "1234"], unknown_share=0.3)
    record, issue = parse_extrim_log_line(k54.k54_line(WHEN, gross, tare, code), line_number=None)

    assert issue is None
    # the field the parser once called "netto" is the gross weight
    assert (record.gross_kg, record.tare_kg, record.net_kg) == (gross.quantize(Decimal("0.001")), tare.quantize(Decimal("0.001")), None)
    assert record.gross_kg > record.tare_kg >= 0
    assert record.customer_code == code
    assert record.occurred_at == WHEN.replace(tzinfo=None)  # local time of the forklift's PC
    assert record.source == "forklift.log" and record.source_ref.startswith("k54:")


def test_weights_are_plausible_for_a_forklift_on_half_kilo_steps():
    rng = Random(1)
    loads = [k54.random_load(rng) for _ in range(500)]
    assert all(Decimal("150") <= gross <= Decimal("720") and gross % Decimal("0.5") == 0 for gross, _ in loads)
    tares = [tare for _, tare in loads]
    assert Decimal("0.0") in tares and any(tare > 0 for tare in tares)  # with and without a measured tare


def test_unknown_codes_never_belong_to_a_customer_and_the_parser_reads_them():
    rng = Random(2)
    known = ["90001", "90002", "15"]
    picks = [k54.pick_code(rng, known, unknown_share=0.5) for _ in range(300)]
    unknown = [code for code, is_known in picks if not is_known]
    assert unknown and not set(unknown) & set(known)
    assert all(k54.usable_code(code) for code, _ in picks)
    assert {code for code, is_known in picks if is_known} <= set(known)


def test_without_known_customers_every_weighing_is_to_be_assigned():
    rng = Random(3)
    assert all(not known for _code, known in (k54.pick_code(rng, [], unknown_share=0.0) for _ in range(20)))


@pytest.mark.parametrize("code", ["123456", "C001", "12-3", ""])
def test_codes_the_parser_cannot_read_are_refused(code):
    # six digits: the parser skips them as another field of the device; letters: not a code
    assert not k54.usable_code(code)
    if code:
        with pytest.raises(ValueError):
            k54.k54_line(WHEN, Decimal("300"), Decimal("0"), code)


def test_the_codebook_keeps_only_codes_the_forklift_can_type():
    class FakeBackend:
        def results(self, path, **params):
            assert path == "/api/v1/customers/" and params["ordering"] == "-created_at"
            return [{"customer_number": number} for number in ("12", "C001", "123456", "0042", "", None)]

    assert CodeBook(FakeBackend()).codes() == ["12", "0042"]
    assert CodeBook(None, static=["5", "6"]).codes() == ["5", "6"]


class FakeClient:
    def __init__(self):
        self.received = []

    def post_weighings(self, records):
        self.received.extend(records)
        return len(records), 0


def test_appended_lines_travel_through_the_real_daemon(tmp_path):
    log_path = tmp_path / "forklift" / "extrim.log"
    client = FakeClient()
    daemon = ForkliftTailDaemon(str(log_path), str(tmp_path / "state.json"), "http://backend.invalid",
                                client=client, sleep=lambda _s: None)
    rng = Random(4)
    expected = []
    for second in range(5):
        gross, tare = k54.random_load(rng)
        code, _ = k54.pick_code(rng, ["7"], unknown_share=0.4)
        append_line(log_path, k54.k54_line(WHEN.replace(second=second), gross, tare, code))
        expected.append((gross, tare, code))
        daemon.poll_once()  # the daemon reads while the simulator writes

    assert [(r.gross_kg, r.tare_kg, r.customer_code) for r in client.received] == [
        (gross.quantize(Decimal("0.001")), tare.quantize(Decimal("0.001")), code) for gross, tare, code in expected
    ]
    assert len({r.source_ref for r in client.received}) == 5  # five distinct events for the backend
