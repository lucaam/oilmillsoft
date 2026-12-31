"""Numbers of the logs and of the legacy registers as Decimal: kilograms to the gram, never through a float."""

from decimal import Decimal

import pytest

from ingestion.normalize import parse_decimal, parse_kg


@pytest.mark.parametrize(
    ("value", "kg"),
    [
        ("412,5", "412.500"),
        ("412.5", "412.500"),
        (" 1 234,5 ", "1234.500"),
        (300, "300.000"),
        (412.5, "412.500"),
        ("0,0005", "0.001"),  # half up, to the gram
        # a float would round these: 1.0005 (then 1.001) and 9007199254740992
        ("1.00049999999999999", "1.000"),
        ("9007199254740993", "9007199254740993.000"),
    ],
)
def test_a_weight_keeps_its_digits_to_the_gram(value, kg):
    assert str(parse_kg(value)) == kg


def test_a_number_is_read_as_written_not_as_a_float():
    assert parse_decimal("0,1") == Decimal("0.1")
    assert str(parse_decimal("123456789,123456789")) == "123456789.123456789"


@pytest.mark.parametrize("value", ["nan", "NaN", "sNaN", "inf", "-inf", "Infinity", float("nan"), float("inf")])
def test_a_value_that_is_no_finite_number_is_no_weight(value):
    assert (parse_decimal(value), parse_kg(value)) == (None, None)


@pytest.mark.parametrize("value", [None, "", "  ", "abc", "1.2.3", "1e30"])
def test_an_empty_or_unreadable_value_is_no_weight(value):
    assert parse_kg(value) is None
