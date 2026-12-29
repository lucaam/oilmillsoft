"""Audit retention by class (oilmill.audit_retention): the technical events expire after
``audit_history_days`` (default 400), the regulatory ones are never purged automatically; an
account named by regulatory history is deactivated, not deleted."""

import importlib
from datetime import datetime, timedelta
from io import StringIO

import pytest
from django.apps import apps as django_apps
from django.core.management import CommandError, call_command
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone

from oilmill import tasks
from oilmill.audit_retention import purge_expired_audit_events
from oilmill.models import AppConfiguration, AuditEvent, SianOperation, UserProfile
from oilmill.services import audit
from oilmill.tests.factories import SianOperationFactory, UserFactory
from oilmill.tests.stock_helpers import R, login

pytestmark = pytest.mark.django_db


def _event(days_ago, event_type="queue.status_changed", **kwargs):
    event = audit.record(event_type, {}, actor=None, **kwargs)
    AuditEvent.objects.filter(pk=event.pk).update(created_at=timezone.now() - timedelta(days=days_ago))
    return event


def _retention(days):
    config = AppConfiguration.get_current()
    config.audit_history_days = days
    config.save()


def _kept(*events):
    return set(AuditEvent.objects.filter(pk__in=[event.pk for event in events]).values_list("event_type", flat=True))


def test_the_technical_event_types_are_a_closed_list():
    from oilmill.audit_retention import TECHNICAL_EVENT_TYPES

    # adding a type here lets the nightly purge delete it: it must be one no obligation needs
    assert TECHNICAL_EVENT_TYPES == {
        "queue.created", "queue.updated", "queue.enqueued", "queue.removed", "queue.status_changed",
        "queue.advance", "queue.advanced", "queue.undo.enqueued", "queue.undo.removed", "queue.undo.status_changed",
        "public_link.reissued", "public_link.revoked", "public.unlock", "public.portal_locked",
        "public.portal_unlocked",
        "booking.created", "booking.verified", "booking.verification_failed", "booking.verification_capped",
        "booking.code_resent", "booking.link_reissued", "booking.confirmed", "booking.cancelled",
        "booking.checked_in", "booking.converted", "booking.reverted", "booking.no_show", "booking.anonymized",
        "customer.notification_requested", "staff.digest_sent",
    }


def test_the_queue_events_that_write_the_oil_are_regulatory(monkeypatch):
    from oilmill.tests import sian_helpers

    sian_helpers.setup_time(monkeypatch)
    ticket, _batch = sian_helpers.complete(kg="48.00")
    completed = AuditEvent.objects.filter(event_type="queue.status_changed", target_id=str(ticket.id)).latest("id")
    assert (completed.payload["oil_kg"], completed.retention_class) == ("48.00", "regulatory")
    moved = audit.record("queue.status_changed", {"ticket_id": ticket.id, "oil_kg": None, "oil_liters": None}, actor=None)
    assert moved.retention_class == "technical"
    assert audit.record("queue.advanced", {"ticket_id": ticket.id, "oil_liters": "52.40"}, actor=None).retention_class == "regulatory"


def test_the_data_migration_keeps_the_oil_written_in_the_queue_events():
    migration = importlib.import_module("oilmill.migrations.0148_audit_queue_oil_regulatory")
    oil = AuditEvent.objects.create(event_type="queue.advanced", payload={"oil_kg": "48.00", "oil_liters": None},
                                    retention_class="technical")
    plain = AuditEvent.objects.create(event_type="queue.status_changed", payload={"oil_kg": None, "oil_liters": None},
                                      retention_class="technical")
    migration.forward(django_apps, None)
    assert set(AuditEvent.objects.filter(pk__in=[oil.pk, plain.pk]).values_list("pk", "retention_class")) == {
        (oil.pk, "regulatory"), (plain.pk, "technical")}
    migration.backward(django_apps, None)
    assert AuditEvent.objects.get(pk=oil.pk).retention_class == "technical"


def test_the_data_migration_keeps_the_oil_written_by_an_advance():
    migration = importlib.import_module("oilmill.migrations.0153_audit_queue_advance_oil_regulatory")
    oil = AuditEvent.objects.create(event_type="queue.advance", payload={"completed_id": 7, "oil_kg": "48.00",
                                                                         "oil_liters": "52.40"}, retention_class="technical")
    plain = AuditEvent.objects.create(event_type="queue.advance", payload={"completed_id": None, "oil_kg": None,
                                                                           "oil_liters": None}, retention_class="technical")
    migration.forward(django_apps, None)
    assert set(AuditEvent.objects.filter(pk__in=[oil.pk, plain.pk]).values_list("pk", "retention_class")) == {
        (oil.pk, "regulatory"), (plain.pk, "technical")}
    migration.backward(django_apps, None)
    assert AuditEvent.objects.get(pk=oil.pk).retention_class == "technical"


def test_the_class_is_decided_by_the_event_type_when_the_event_is_written():
    assert audit.record("queue.status_changed", {}, actor=None).retention_class == "technical"
    for regulatory in ("sian.confirmed", "weighing.deleted", "policy.changed", "threshold.changed",
                       "queue.delivered", "queue.edited", "a.type.nobody.classified"):
        assert audit.record(regulatory, {}, actor=None).retention_class == "regulatory"
    # a row written without the class (a data migration, the shell) is regulatory
    assert AuditEvent.objects.create(event_type="queue.updated").retention_class == "regulatory"


def test_the_nightly_purge_deletes_only_the_expired_technical_events():
    _retention(30)
    sian_confirmation, deleted_weighing, rule_change = (
        _event(40, "sian.confirmed"), _event(40, "weighing.deleted"), _event(40, "threshold.changed"))
    unknown = _event(4000, "a.type.nobody.classified")
    old_move, recent_move = _event(40), _event(5)
    assert tasks.purge_audit_events() == 1
    assert _kept(sian_confirmation, deleted_weighing, rule_change, unknown, old_move, recent_move) == {
        "sian.confirmed", "weighing.deleted", "threshold.changed", "a.type.nobody.classified", "queue.status_changed"}
    assert not AuditEvent.objects.filter(pk=old_move.pk).exists()
    assert AuditEvent.objects.filter(pk=recent_move.pk).exists()


def test_the_purge_command_keeps_the_regulatory_events_too():
    _retention(30)
    confirmation, old_move = _event(40, "sian.confirmed"), _event(40)
    call_command("purge_audit_events")
    assert _kept(confirmation, old_move) == {"sian.confirmed"}


def _regulatory_at(year, month, day, hour=12):
    event = audit.record("sian.confirmed", {"operation_id": 1}, actor=None)
    moment = timezone.make_aware(datetime(year, month, day, hour), timezone.get_current_timezone())
    AuditEvent.objects.filter(pk=event.pk).update(created_at=moment)
    return event


def test_the_manual_purge_of_the_regulatory_events_keeps_n_whole_calendar_years(monkeypatch):
    monkeypatch.setattr(timezone, "now", lambda: timezone.make_aware(datetime(2026, 12, 29, 10), timezone.get_current_timezone()))
    old = _regulatory_at(2015, 12, 31, 23)  # its ten calendar years, 2016-2025, are over
    kept = [_regulatory_at(2016, 1, 1, 0), _regulatory_at(2026, 6, 1)]
    technical = _event(4500)  # of 2014: the technical ones are the nightly purge's
    out = StringIO()
    call_command("purge_regulatory_audit", "--older-than-years", "10", stdout=out)
    assert out.getvalue() == "1 regulatory audit events before 2016-01-01: none deleted (add --yes to delete them).\n"
    assert AuditEvent.objects.filter(pk=old.pk).exists()  # without --yes it only counts
    assert not AuditEvent.objects.filter(event_type="audit.regulatory_purged").exists()
    out = StringIO()
    call_command("purge_regulatory_audit", "--older-than-years", "10", "--yes", stdout=out)
    assert out.getvalue() == "Deleted 1 regulatory audit events before 2016-01-01.\n"
    assert not AuditEvent.objects.filter(pk=old.pk).exists()
    assert AuditEvent.objects.filter(pk__in=[event.pk for event in [*kept, technical]]).count() == 3
    purge = AuditEvent.objects.get(event_type="audit.regulatory_purged")
    assert (purge.payload, purge.actor_type, purge.retention_class) == (
        {"deleted": 1, "older_than_years": 10, "before": "2016-01-01"}, AuditEvent.ACTOR_SYSTEM, "regulatory")


def test_the_manual_purge_of_the_regulatory_events_never_goes_below_ten_years():
    old = _regulatory_at(2000, 1, 1)
    with pytest.raises(CommandError, match="10"):
        call_command("purge_regulatory_audit", "--older-than-years", "9", "--yes", stdout=StringIO())
    assert AuditEvent.objects.filter(pk=old.pk).exists()
    assert not AuditEvent.objects.filter(event_type="audit.regulatory_purged").exists()


def test_zero_retention_means_keep_everything_and_show_everything(client):
    _retention(0)
    old = _event(400)
    assert purge_expired_audit_events() == 0
    call_command("purge_audit_events")
    assert AuditEvent.objects.filter(pk=old.pk).exists()

    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    ids = [event["id"] for event in client.get("/api/v1/audit-events/").json()]
    assert old.pk in ids  # 0 used to filter out every event


def test_the_history_hides_only_the_technical_events_past_the_retention(client):
    _retention(30)
    old_confirmation, old_move, recent_move = _event(40, "sian.confirmed"), _event(40), _event(5)
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    ids = {event["id"] for event in client.get("/api/v1/audit-events/").json()}
    assert {old_confirmation.pk, recent_move.pk} <= ids
    assert old_move.pk not in ids  # not purged yet, but past its retention


def test_a_sian_line_confirmed_two_years_ago_keeps_its_whole_history(client):
    _retention(30)
    line = SianOperationFactory(status=SianOperation.STATUS_CONFIRMED)
    drafted = _event(731, "sian.draft_created", target=line)
    confirmed = _event(730, "sian.confirmed", target=line)
    tasks.purge_audit_events()
    login(client, R.ROLE_OFFICE)
    history = client.get(f"/api/v1/sian/operations/{line.id}/").json()["history"]
    assert [item["event_type"] for item in history] == ["sian.draft_created", "sian.confirmed"]
    assert AuditEvent.objects.filter(pk__in=[drafted.pk, confirmed.pk]).count() == 2


def test_a_new_installation_keeps_the_technical_events_for_400_days():
    AppConfiguration.objects.all().delete()
    assert AppConfiguration.get_current().audit_history_days == 400


def test_the_purge_task_is_scheduled_daily():
    import config.settings as base_settings  # settings_test empties the beat schedule

    assert base_settings.CELERY_BEAT_SCHEDULE["purge-audit-events"]["task"] == "oilmill.tasks.purge_audit_events"


# --- an account with regulatory history ------------------------------------------------------------


def _delete(client, user):
    return client.delete(f"/api/v1/users/{user.profile.id}/delete/")


def test_an_account_that_confirmed_a_sian_line_is_deactivated_not_deleted(client):
    login(client, R.ROLE_ADMIN)
    confirmer = UserFactory(role=R.ROLE_OFFICE)
    SianOperationFactory(status=SianOperation.STATUS_CONFIRMED, confirmed_by=confirmer)
    response = _delete(client, confirmer)
    assert response.status_code == 409
    assert response.json()["code"] == "user_has_regulatory_history"
    assert response.json()["suggested_action"] == "deactivate"
    assert UserProfile.objects.filter(user=confirmer).exists()
    assert not AuditEvent.objects.filter(event_type="user.deleted").exists()


def test_an_account_named_by_a_regulatory_event_is_not_deleted(client):
    login(client, R.ROLE_ADMIN)
    clerk = UserFactory(role=R.ROLE_OFFICE)
    audit.record("weighing.deleted", {"weighing_id": 1}, actor=clerk)
    response = _delete(client, clerk)
    assert (response.status_code, response.json()["code"]) == (409, "user_has_regulatory_history")
    assert UserProfile.objects.filter(user=clerk).exists()


def test_the_django_admin_does_not_delete_an_account_with_regulatory_history(client, django_user_model):
    root = django_user_model.objects.create_superuser("root", password="pw-root-1234")
    client.force_login(root)
    clerk = UserFactory(role=R.ROLE_OFFICE)
    audit.record("sian.confirmed", {"line_id": 1}, actor=clerk)
    assert client.post(f"/admin/auth/user/{clerk.pk}/delete/", {"post": "yes"}).status_code == 403
    listing = client.get("/admin/auth/user/")
    assert "delete_selected" not in listing.content.decode()
    assert django_user_model.objects.filter(pk=clerk.pk).exists()


def test_an_account_with_technical_events_only_is_still_deleted(client):
    login(client, R.ROLE_ADMIN)
    tablet = UserFactory(role=R.ROLE_TABLET)
    audit.record("queue.status_changed", {"ticket_id": 1}, actor=tablet)
    assert _delete(client, tablet).status_code == 204
    assert not UserProfile.objects.filter(user=tablet).exists()
    assert AuditEvent.objects.filter(event_type="user.deleted").count() == 1


# --- migrations -------------------------------------------------------------------------------------

SCHEMA = [("oilmill", "0137_audit_retention_class")]
DATA = [("oilmill", "0138_audit_retention_data")]
ORIGIN = [("oilmill", "0134_app_brand_colors")]


def _migrate(targets):
    MigrationExecutor(connection).migrate(targets)
    return MigrationExecutor(connection).loader.project_state(targets).apps


@pytest.mark.django_db(transaction=True)
def test_the_data_migration_brings_30_days_to_400_and_classifies_the_existing_events():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")
    try:
        apps = _migrate(SCHEMA)
        config_model, event_model = apps.get_model("oilmill", "AppConfiguration"), apps.get_model("oilmill", "AuditEvent")
        config_model.objects.all().delete()
        config_model.objects.create(audit_history_days=30)
        move = event_model.objects.create(event_type="queue.updated", payload={})
        confirmation = event_model.objects.create(event_type="sian.confirmed", payload={})

        apps = _migrate(DATA)
        assert apps.get_model("oilmill", "AppConfiguration").objects.get().audit_history_days == 400
        classes = dict(apps.get_model("oilmill", "AuditEvent").objects.values_list("id", "retention_class"))
        assert (classes[move.pk], classes[confirmation.pk]) == ("technical", "regulatory")

        apps = _migrate(ORIGIN)  # reversible down to the schema before
        assert apps.get_model("oilmill", "AppConfiguration").objects.get().audit_history_days == 400
    finally:
        _migrate(leaf)


@pytest.mark.django_db(transaction=True)
def test_a_retention_chosen_by_the_owner_is_left_as_it_is():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")
    try:
        apps = _migrate(SCHEMA)
        config_model = apps.get_model("oilmill", "AppConfiguration")
        config_model.objects.all().delete()
        config_model.objects.create(audit_history_days=90)
        apps = _migrate(DATA)
        assert apps.get_model("oilmill", "AppConfiguration").objects.get().audit_history_days == 90
    finally:
        _migrate(leaf)
