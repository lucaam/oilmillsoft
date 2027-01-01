"""Migrations: moved from test_haccp.py."""

import pytest
from django.apps import apps as django_apps
from django.utils import timezone

from oilmill.tests.test_haccp import SEED

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def seeded_registers():
    """The registers of migration 0095 (a transactional test elsewhere may have flushed them)."""
    SEED.seed(django_apps, None)


@pytest.mark.django_db(transaction=True)
def test_migration_0105_turns_the_voids_by_supersession_into_superseded_and_back():
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor

    def migrate(target):
        MigrationExecutor(connection).migrate([("oilmill", target)])
        return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps

    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    try:
        apps = migrate("0104_wg_fix_quality_haccp")
        Document = apps.get_model("oilmill", "ComplianceDocument")
        author = apps.get_model("auth", "User").objects.create(username="h1-author")
        newer = Document.objects.create(kind="self_control_plan", title="Piano v4", created_by_id=author.id)
        older = Document.objects.create(kind="self_control_plan", title="Piano v3", voided_at=timezone.now(),
                                        voided_by_id=author.id, void_reason=f"Sostituito dal documento {newer.id}.")
        mistaken = Document.objects.create(kind="other", title="Planimetria", voided_at=timezone.now(), void_reason="Errata")
        nc = apps.get_model("oilmill", "NonConformity").objects.create(
            year=2026, number=9001, opened_at=timezone.now(), description="Olio torbido", cause="Filtro")

        apps = migrate("0105_wg_fix_quality_haccp_data")
        Document = apps.get_model("oilmill", "ComplianceDocument")
        converted = Document.objects.get(pk=older.pk)
        assert (converted.voided_at, converted.void_reason, converted.superseded_by_id) == (None, "", newer.id)
        assert converted.superseded_at is not None
        assert Document.objects.get(pk=mistaken.pk).void_reason == "Errata"  # a real void stays one
        versions = list(apps.get_model("oilmill", "NonConformityVersion").objects.filter(non_conformity_id=nc.pk)
                        .values_list("version", "event", "description", "cause"))
        assert versions == [(1, "baseline", "Olio torbido", "Filtro")]

        apps = migrate("0104_wg_fix_quality_haccp")
        restored = apps.get_model("oilmill", "ComplianceDocument").objects.get(pk=older.pk)
        assert (restored.superseded_at, restored.void_reason, restored.voided_by_id) == (
            None, f"Sostituito dal documento {newer.id}.", author.id)
        assert not apps.get_model("oilmill", "NonConformityVersion").objects.exists()
    finally:
        migrate(leaf)
