"""Migrations: moved from test_spreading.py."""

import pytest
from django.db import connection

from oilmill.models import SpreadingEvent
from oilmill.tests import pomace_helpers as h

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def timeline(monkeypatch):
    h.setup(monkeypatch)
    h.three_phase_line()  # a continuous plant: 80 m³/ha of water


@pytest.mark.django_db(transaction=True)
def test_the_migration_of_the_live_event_per_exit_goes_back_and_forward():
    from django.db.migrations.executor import MigrationExecutor

    def constraints():
        with connection.cursor() as cursor:
            found = connection.introspection.get_constraints(cursor, SpreadingEvent._meta.db_table)
        unique = {name for name, spec in found.items() if spec["unique"] and spec["columns"] == ["pomace_movement_id"]}
        return "uq_spreading_event_live_pomace_movement" in unique, len(unique)

    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    assert constraints() == (True, 1)
    try:
        MigrationExecutor(connection).migrate([("oilmill", "0145_app_yield_warning_bounds")])
        assert constraints() == (False, 1)  # the one-to-one's own unique index
    finally:
        MigrationExecutor(connection).migrate([("oilmill", leaf)])
    assert constraints() == (True, 1)
