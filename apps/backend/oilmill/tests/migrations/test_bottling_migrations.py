"""The migrations of the bottling fix round of wave F: 0086 (the DOP/IGP denomination of a lot, its
TL2, the default causale of a DDT) and 0087 (the categories of the lots to the shared
vocabulary), both reversible."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import BottlingRun
from oilmill.tests.factories import BottlingRunFactory

BEFORE = "0085_sian_fix_seed_code_o0"  # the migration before 0086 (after the SIAN fix round)

SCHEMA = "0086_bottling_fix_round_schema"

DATA = "0087_bottling_categories_vocabulary"

NEW_COLUMNS = {"certification_name", "labelled_at", "labelled_by_id"}


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


def _leaf():
    return MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]


def _columns(table):
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, table)}


def _reason_default():
    with connection.cursor() as cursor:
        cursor.execute("SELECT column_default FROM information_schema.columns WHERE table_name = 'oilmill_deliverynote' "
                       "AND column_name = 'reason'")
        return cursor.fetchone()[0]


@pytest.mark.django_db(transaction=True)
def test_the_categories_of_the_lots_go_to_the_codes_and_back():
    leaf = _leaf()
    runs = {category: BottlingRunFactory(category=category).pk for category in ("evo", "pending", "virgin", "olive_oil")}
    try:
        apps = _migrate(SCHEMA)  # 0087 backwards: the names ADM-3 wrote before
        Run = apps.get_model("oilmill", "BottlingRun")
        assert {pk: Run.objects.get(pk=pk).category for pk in runs.values()} == {
            runs["evo"]: "extra_virgin", runs["pending"]: "unclassified", runs["virgin"]: "virgin", runs["olive_oil"]: "olive_oil"}
        apps = _migrate(DATA)
        Run = apps.get_model("oilmill", "BottlingRun")
        assert {Run.objects.get(pk=pk).category for pk in runs.values()} == {"evo", "pending", "virgin", "olive_oil"}

        _migrate(BEFORE)  # 0086 backwards: the columns go, the old default comes back
        assert not _columns("oilmill_bottlingrun") & NEW_COLUMNS
        assert "Restituzione olio di proprietà in conto deposito" in _reason_default()
        _migrate(SCHEMA)
        assert NEW_COLUMNS <= _columns("oilmill_bottlingrun")
        assert "Restituzione olio ottenuto da lavorazione conto terzi in conto deposito" in _reason_default()
    finally:
        _migrate(leaf)
    stored = {run.pk: (run.category, run.certification_name, run.labelled_at) for run in BottlingRun.objects.all()}
    assert stored[runs["evo"]] == ("evo", "", None) and stored[runs["pending"]][0] == "pending"
