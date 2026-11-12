"""Ingest contract v2 on the producer side: gross weights, explicit tares, stable references."""

from decimal import Decimal

from ingestion.api_client import BackendClient
from ingestion.sources.excel import parse_pesate_csv
from ingestion.sources.forklift import parse_extrim_backup, parse_extrim_log_line

LOG_LINE = "11/11/2026 09:15:02 01 RX0000001412.5,22.0 12345"
# backup row (tab separated): [1] date, [2] time, [5] K54 "netto" (gross), [6] tare, [13] customer code
BACKUP_ROW = "\t".join(["1", "11/11/2026", "09:15:02", "x", "x", "412,5", "22,0", "x", "x", "x", "x", "x", "x", "12345"])


def test_the_k54_netto_field_is_sent_as_the_gross_weight():
    record, issue = parse_extrim_log_line(LOG_LINE, line_number=None)
    assert issue is None
    assert (record.gross_kg, record.tare_kg, record.net_kg) == (Decimal("412.500"), Decimal("22.000"), None)


def test_references_come_from_the_event_not_from_the_file_position():
    # the old daemon reference contained the byte offset: a log rotation made every line new
    first, _ = parse_extrim_log_line(LOG_LINE, line_number=7)
    again, _ = parse_extrim_log_line(LOG_LINE, line_number=None)
    other, _ = parse_extrim_log_line(LOG_LINE.replace("412.5", "413.0"), line_number=7)
    assert first.source_ref == again.source_ref != other.source_ref
    assert first.source_ref.startswith("k54:")


def test_the_backup_file_and_the_live_log_name_the_same_event_alike(tmp_path):
    backup = tmp_path / "backup.txt"
    backup.write_text(BACKUP_ROW + "\n", encoding="utf-8")
    (from_backup,), issues = parse_extrim_backup(str(backup))
    from_log, _ = parse_extrim_log_line(LOG_LINE, line_number=None)
    assert not issues
    assert (from_backup.source, from_backup.source_ref) == (from_log.source, from_log.source_ref)


def test_legacy_csv_weights_are_net_and_references_follow_the_file_content(tmp_path):
    rows = "Data;Dato 1;Dato 3\n01/11/2025;300 kg;12\n"
    first, second, changed = tmp_path / "a.csv", tmp_path / "b.csv", tmp_path / "c.csv"
    first.write_text(rows, encoding="utf-8")
    second.write_text(rows, encoding="utf-8")
    changed.write_text(rows.replace("300", "301"), encoding="utf-8")

    (record,), _ = parse_pesate_csv(str(first))
    (same,), _ = parse_pesate_csv(str(second))
    (other,), _ = parse_pesate_csv(str(changed))

    # net weights: an explicit 0 tare, or the backend would subtract the crates again
    assert (record.gross_kg, record.tare_kg) == (Decimal("300.000"), Decimal("0"))
    assert record.source_ref == same.source_ref != other.source_ref


def test_the_client_sends_contract_v2_with_decimal_strings(monkeypatch):
    sent = {}

    class Response:
        status_code = 201

        def raise_for_status(self):
            return None

        def json(self):
            return {"created": 1, "ignored": 0, "results": [{"status": "created"}]}

    def fake_post(url, json, timeout, headers):
        sent.update(url=url, payload=json, headers=headers)
        return Response()

    monkeypatch.setattr("ingestion.api_client.requests.post", fake_post)
    record, _ = parse_extrim_log_line(LOG_LINE, line_number=None)

    assert BackendClient("http://backend:8010", device_token="k" * 30).post_weighings([record]) == (1, 0)
    item = sent["payload"]["records"][0]
    assert (item["gross_kg"], item["tare_kg"], item["net_kg"]) == ("412.500", "22.000", None)
    assert item["source_ref"] == record.source_ref
    assert sent["headers"] == {"Authorization": f"Device {'k' * 30}"}
