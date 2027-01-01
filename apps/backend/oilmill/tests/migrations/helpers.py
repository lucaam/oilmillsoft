"""Helpers of the migration tests: they move the ``oilmill`` schema to a migration and read it."""

from django.db import connection
from django.db.migrations.executor import MigrationExecutor


def migrate(target):
    """Migrate ``oilmill`` to the migration named ``target``; the historical apps of that state."""
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


def leaf_migration():
    """The name of the latest ``oilmill`` migration, where the rest of the suite runs."""
    return MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]


def table_columns(table):
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, table)}
