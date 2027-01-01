"""Migrations: moved from test_brand_colors.py."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.tests.test_brand_colors import FIELDS


def _columns(table):
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, table)}


@pytest.mark.django_db(transaction=True)
def test_0134_goes_back_to_0133_and_gives_the_existing_row_empty_colours():
    executor = MigrationExecutor(connection)
    leaf = executor.loader.graph.leaf_nodes("oilmill")
    try:
        executor.migrate([("oilmill", "0133_hfd_reseed_codes_references")])
        assert not set(FIELDS) & _columns("oilmill_appconfiguration")
        old = executor.loader.project_state([("oilmill", "0133_hfd_reseed_codes_references")]).apps
        row = old.get_model("oilmill", "AppConfiguration").objects.create(mill_name="Frantoio storico")

        executor = MigrationExecutor(connection)
        executor.migrate([("oilmill", "0134_app_brand_colors")])
        assert set(FIELDS) <= _columns("oilmill_appconfiguration")
        new = executor.loader.project_state([("oilmill", "0134_app_brand_colors")]).apps
        migrated = new.get_model("oilmill", "AppConfiguration").objects.get(pk=row.pk)
        assert {field: getattr(migrated, field) for field in FIELDS} == dict.fromkeys(FIELDS, "")
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(leaf)  # the rest of the suite runs on the latest schema
