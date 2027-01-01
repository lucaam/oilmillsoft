"""The shared test infrastructure: conftest (the seeds after a flush)."""

import json
import re

import pytest
from django.db import connection
from django.test import TransactionTestCase

from oilmill.models import Cultivar


def _rows():
    """The rows as serialize_db_to_string writes them, the datetimes to the millisecond: its JSON
    keeps no more, so the seeds loaded back have no microseconds below it."""
    text = connection.creation.serialize_db_to_string()
    return json.loads(re.sub(r"(T\d\d:\d\d:\d\d)(?:\.(\d+))?Z", lambda m: f"{m[1]}.{(m[2] or '').ljust(3, '0')[:3]}Z", text))


# --- the seeds after a flush -------------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_the_flush_of_a_transactional_test_gives_back_the_rows_of_the_migrations():
    seeded = _rows()
    assert {"oilmill.cultivar", "oilmill.regulatorythreshold", "oilmill.sianoperationcode"} <= {row["model"] for row in seeded}
    Cultivar.objects.create(name="Cultivar di passaggio")
    Cultivar.objects.filter(name="Coratina").delete()

    TransactionTestCase(methodName="__init__")._fixture_teardown()  # the teardown of every transactional test

    assert _rows() == seeded
