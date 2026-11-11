from datetime import timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone

from oilmill.audit_retention import purge_expired_audit_events
from oilmill.models import AppConfiguration, AuditEvent, UserProfile
from oilmill.tests.factories import UserFactory

pytestmark = pytest.mark.django_db


def _event(days_ago, event_type="queue.updated"):
    event = AuditEvent.objects.create(event_type=event_type, payload={})
    AuditEvent.objects.filter(pk=event.pk).update(created_at=timezone.now() - timedelta(days=days_ago))
    return event


def _retention(days):
    config = AppConfiguration.get_current()
    config.audit_history_days = days
    config.save()


def test_purge_deletes_only_events_older_than_the_retention():
    _retention(30)
    old, recent = _event(45), _event(5)
    assert purge_expired_audit_events() == 1
    assert not AuditEvent.objects.filter(pk=old.pk).exists()
    assert AuditEvent.objects.filter(pk=recent.pk).exists()


def test_zero_retention_means_keep_everything_and_show_everything(client):
    _retention(0)
    old = _event(400)
    assert purge_expired_audit_events() == 0
    call_command("purge_audit_events")
    assert AuditEvent.objects.filter(pk=old.pk).exists()

    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    ids = [event["id"] for event in client.get("/api/v1/audit-events/").json()]
    assert old.pk in ids  # 0 used to filter out every event


def test_purge_task_is_scheduled_daily():
    import config.settings as base_settings  # settings_test empties the beat schedule

    assert base_settings.CELERY_BEAT_SCHEDULE["purge-audit-events"]["task"] == "oilmill.tasks.purge_audit_events"
