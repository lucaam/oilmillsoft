"""The parsers of sources/ on values that are no weight: an issue for the line, never an exception or a guessed tare."""

from decimal import Decimal

import pytest
from openpyxl import Workbook

from ingestion.sources.excel import parse_lavoro_workbook, parse_pesate_csv
from ingestion.sources.forklift import has_weighing_form, parse_extrim_backup, parse_extrim_log_line


def _backup_row(gross, tare):
    # tab separated: [1] date, [2] time, [5] K54 "netto" (gross), [6] tare, [13] customer code
    return "\t".join(["1", "11/11/2026", "09:15:02", "x", "x", gross, tare, "x", "x", "x", "x", "x", "x", "12345"])


@pytest.mark.parametrize(
    ("line", "reason"),
    [
        ("12/11/2026 09:00:00 RX ABCDEFGHInan,0", "missing_gross_weight"),
        ("12/11/2026 09:00:00 01 RX0000001inf,22.0 12345", "missing_gross_weight"),
        ("12/11/2026 09:00:00 01 RX0000001412.5,nan 12345", "invalid_tare_weight"),
        ("12/11/2026 09:00:00 01 RX0000001412.5,inf 12345", "invalid_tare_weight"),
        ("12/11/2026 09:00:00 01 RX0000001412.5,abc 12345", "invalid_tare_weight"),
    ],
)
def test_a_log_line_with_no_finite_weight_is_an_issue(line, reason):
    record, issue = parse_extrim_log_line(line, line_number=3)
    assert (record, issue.reason, issue.line_number) == (None, reason, 3)


@pytest.mark.parametrize(
    ("line", "weighing"),
    [
        ("12/11/2026 09:00:00 01 RX0000001nan,22.0 12345", True),
        ("31/02/2026 09:00:00 01 RX0000001412.5,22.0 12345", True),  # its date is wrong, its form is right
        ("12/11/2026 09:00:00 01 RX0000001,22.0", True),
        ("RX ready", False),
        ("12/11/2026 09:00:00 01 RX", False),
        ("12/11/2026 09:00:00 01 RX0000001STATUS 12345", False),  # no gross,tare
        ("12/11/2026 09:00:00 RX ABCDEFGHInan,0", False),  # no transmitter after RX
    ],
)
def test_the_form_of_a_weighing_is_rx_the_transmitter_and_gross_comma_tare(line, weighing):
    assert has_weighing_form(line) is weighing


def test_a_log_line_without_a_tare_leaves_it_to_the_backend():
    record, issue = parse_extrim_log_line("12/11/2026 09:00:00 01 RX0000001412.5 12345", line_number=None)
    assert issue is None and (str(record.gross_kg), record.tare_kg) == ("412.500", None)


@pytest.mark.parametrize(
    ("gross", "tare", "reason"),
    [
        ("nan", "22,0", "missing_required_fields"),
        ("412,5", "nan", "invalid_tare_weight"),
        ("412,5", "inf", "invalid_tare_weight"),
    ],
)
def test_a_backup_row_with_no_finite_weight_is_an_issue_and_the_next_row_is_read(tmp_path, gross, tare, reason):
    backup = tmp_path / "backup.txt"
    backup.write_text(_backup_row(gross, tare) + "\n" + _backup_row("300,0", "0") + "\n", encoding="utf-8")
    records, issues = parse_extrim_backup(str(backup))
    assert [(str(r.gross_kg), str(r.tare_kg)) for r in records] == [("300.000", "0.000")]
    assert [(i.reason, i.line_number) for i in issues] == [(reason, 1)]


def test_a_csv_weight_that_is_no_number_is_an_issue(tmp_path):
    source = tmp_path / "pesate.csv"
    source.write_text("Data;Dato 1;Dato 3\n01/11/2025;nan kg;12\n01/11/2025;300 kg;12\n", encoding="utf-8")
    records, issues = parse_pesate_csv(str(source))
    assert [r.gross_kg for r in records] == [Decimal("300.000")]
    assert [(i.reason, i.line_number) for i in issues] == [("invalid_weight", 2)]


def _lavoro(tmp_path, *rows):
    """A LAVORO sheet with ``rows`` of (date, movement, customer, net) from row 6, as the legacy register."""
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "LAVORO"
    for index, (day, movement, customer, net) in enumerate(rows, start=6):
        for column, value in ((2, day), (3, movement), (7, customer), (10, net)):
            sheet.cell(row=index, column=column, value=value)
    path = tmp_path / "lavoro.xlsx"
    workbook.save(path)
    return str(path)


def test_a_workbook_weight_or_movement_that_is_no_finite_number_does_not_stop_the_import(tmp_path):
    path = _lavoro(tmp_path, ("01/11/2025", 1, 12, "nan"), ("01/11/2025", "inf", 12, 300), ("01/11/2025", 2, 12, 412.5))
    records, issues = parse_lavoro_workbook(path)
    # an unreadable movement is the default 1, as before
    assert [(str(r.gross_kg), r.movement_type) for r in records] == [("300.000", 1), ("412.500", 2)]
    assert [(i.reason, i.line_number) for i in issues] == [("invalid_net_weight", 6)]
