"""Database setup shared by the backend tests.

- Under xdist one worker migrates a template database under a file lock and every worker clones it
  (``CREATE DATABASE ... TEMPLATE``) instead of running the migrations again.
- A ``transaction=True`` test ends with a flush that empties every table, the rows the migrations
  seed included: right after the flush they are loaded back from the snapshot taken when the
  database was set up, so the next test (and a ``--reuse-db`` run) finds them.
"""

import fcntl
from contextlib import contextmanager

import pytest
from django.conf import settings
from django.contrib.contenttypes.models import ContentType
from django.db import connections
from django.test import TransactionTestCase
from django.test.utils import setup_databases, teardown_databases
from pytest_django.fixtures import _disable_migrations, _get_databases_for_setup

from oilmill.models import RegulatoryThreshold

_seeds = {}  # alias -> the rows of the database right after the migrations (serialize_db_to_string)


@contextmanager
def _file_lock(path):
    with open(path, "w") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def _database_exists(connection, name) -> bool:
    with connection.creation._nodb_cursor() as cursor:
        cursor.execute("SELECT 1 FROM pg_database WHERE datname = %s", [name])
        return cursor.fetchone() is not None


def _clone_from_template(worker, *, verbosity, keepdb, lock_dir):
    """The worker's database cloned from ``test_<name>_template``, which the first worker to take
    the lock migrates (once per session; with ``keepdb`` the template is kept and migrated forward).
    Returns the configuration ``teardown_databases`` takes."""
    connection = connections["default"]
    old_name = connection.settings_dict["NAME"]
    worker_db = connection.settings_dict["TEST"]["NAME"]
    template = worker_db.removesuffix(f"_{worker}") + "_template"
    quote = connection.ops.quote_name
    with _file_lock(lock_dir / "oilmill-test-db.lock"):
        ready = lock_dir / "oilmill-test-db-template.ready"
        if not ready.exists():
            connection.settings_dict["TEST"]["NAME"] = template
            try:
                connection.creation.create_test_db(verbosity=verbosity, autoclobber=True, serialize=False, keepdb=keepdb)
            finally:
                connection.close()
                connection.settings_dict["TEST"]["NAME"] = worker_db
                connection.settings_dict["NAME"] = settings.DATABASES["default"]["NAME"] = old_name
            ready.touch()
        # CREATE DATABASE ... TEMPLATE refuses while anyone is connected to the template: the
        # clones run one at a time, under the lock
        with connection.creation._nodb_cursor() as cursor:
            cursor.execute(f"DROP DATABASE IF EXISTS {quote(worker_db)}")
            cursor.execute(f"CREATE DATABASE {quote(worker_db)} TEMPLATE {quote(template)}")
    connection.settings_dict["NAME"] = settings.DATABASES["default"]["NAME"] = worker_db
    return [(connection, old_name, True)]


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
                    django_db_createdb, django_db_modify_db_settings, tmp_path_factory):
    """pytest-django's ``django_db_setup`` with the template under xdist and the seeds' snapshot. A
    database kept by ``--reuse-db`` without its seeds (a run stopped after a flush) is made again."""
    verbosity = request.config.option.verbose
    worker = getattr(request.config, "workerinput", {}).get("workerid")
    aliases, serialized_aliases = _get_databases_for_setup(request.session.items)
    if not django_db_use_migrations:
        _disable_migrations()

    def setup(keepdb):
        connection = connections["default"]
        reuse = keepdb and _database_exists(connection, connection.creation._get_test_db_name())
        if worker and django_db_use_migrations and set(settings.DATABASES) == {"default"} and not reuse:
            return _clone_from_template(worker, verbosity=verbosity, keepdb=keepdb,
                                        lock_dir=tmp_path_factory.getbasetemp().parent)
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
