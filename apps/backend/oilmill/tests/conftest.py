"""Database setup shared by the backend tests.

- A ``transaction=True`` test ends with a flush that empties every table, the rows the migrations
  seed included: right after the flush they are loaded back from the snapshot taken when the
  database was set up, so the next test (and a ``--reuse-db`` run) finds them.
"""

import pytest
from django.contrib.contenttypes.models import ContentType
from django.db import connections
from django.test import TransactionTestCase
from django.test.utils import setup_databases, teardown_databases
from pytest_django.fixtures import _disable_migrations, _get_databases_for_setup

from oilmill.models import RegulatoryThreshold

_seeds = {}  # alias -> the rows of the database right after the migrations (serialize_db_to_string)


def _restore_seeds(connection):
    """After a flush: the content types and permissions the flush re-created go (and their cache),
    the rows of the snapshot (those included) come back with their ids."""
    ContentType.objects.using(connection.alias).all().delete()  # its permissions with it
    connection.creation.deserialize_db_from_string(_seeds[connection.alias])
    ContentType.objects.clear_cache()


def _flush_then_restore(original):
    def _fixture_teardown(self):
        original(self)
        for alias in self._databases_names(include_mirrors=False):
            if alias in _seeds:
                _restore_seeds(connections[alias])

    return _fixture_teardown


@pytest.fixture(scope="session")
def django_db_setup(request, django_test_environment, django_db_blocker, django_db_use_migrations, django_db_keepdb,
                    django_db_createdb, django_db_modify_db_settings):
    """pytest-django's ``django_db_setup`` with the seeds' snapshot. A database kept by
    ``--reuse-db`` without its seeds (a run stopped after a flush) is made again."""
    verbosity = request.config.option.verbose
    aliases, serialized_aliases = _get_databases_for_setup(request.session.items)
    if not django_db_use_migrations:
        _disable_migrations()

    def setup(keepdb):
        return setup_databases(verbosity=verbosity, interactive=False, aliases=aliases,
                               serialized_aliases=serialized_aliases, keepdb=keepdb)

    with django_db_blocker.unblock():
        keepdb = django_db_keepdb and not django_db_createdb
        db_cfg = setup(keepdb)
        if keepdb and django_db_use_migrations and "default" in aliases and not RegulatoryThreshold.objects.exists():
            teardown_databases(db_cfg, verbosity=verbosity)
            db_cfg = setup(keepdb=False)
        for alias in aliases:
            _seeds[alias] = connections[alias].creation.serialize_db_to_string()
            if alias in serialized_aliases:
                connections[alias]._test_serialized_contents = _seeds[alias]
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(TransactionTestCase, "_fixture_teardown", _flush_then_restore(TransactionTestCase._fixture_teardown))
        yield
    if not django_db_keepdb:
        with django_db_blocker.unblock():
            try:
                teardown_databases(db_cfg, verbosity=verbosity)
            except Exception as exc:  # noqa: BLE001 - as pytest-django: a warning, not an error of the last test
                request.node.warn(pytest.PytestWarning(f"Error when trying to teardown test databases: {exc!r}"))
