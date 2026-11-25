"""PATCH /app-settings/ writes the audit ``settings.changed`` with the names of the fields it changed
only: never a value (the mill's legal data, addresses, the credentials). Security review of wave
F, BASSO 8."""

import json

import pytest

from oilmill.models import AppConfiguration, AuditEvent
from oilmill.tests.adm2_helpers import R, login, patch

pytestmark = pytest.mark.django_db
URL = "/api/v1/app-settings/"


def _events():
    return list(AuditEvent.objects.filter(event_type="settings.changed").order_by("id"))


def test_a_change_of_the_settings_is_audited_by_field_name_only(client):
    login(client, R.ROLE_ADMIN)
    config = AppConfiguration.get_current()
    config.registered_office = "Via degli Ulivi 1, 70033 Corato (BA)"
    config.save()
    answer = patch(client, URL, {"plant_address": "Contrada Lama 7, 70033 Corato (BA)", "vat_number": "01234567897",
                                 "registered_office": "Via degli Ulivi 1, 70033 Corato (BA)"})
    assert answer.status_code == 200, answer.content
    (event,) = _events()
    assert event.payload == {"fields": ["plant_address", "vat_number"]}  # the office unchanged: not listed
    assert event.actor == client.user and (event.target_type, event.target_id) == ("appconfiguration", str(config.pk))
    dump = json.dumps([event.payload, event.before, event.after])
    assert "01234567897" not in dump and "Contrada" not in dump and "Ulivi" not in dump


def test_a_patch_that_changes_nothing_or_is_refused_writes_no_event(client):
    login(client, R.ROLE_ADMIN)
    name = AppConfiguration.get_current().mill_name
    assert patch(client, URL, {"mill_name": name}).status_code == 200
    refused = patch(client, URL, {"vat_number": "123"})
    assert refused.status_code == 400
    assert _events() == []
    login(client, R.ROLE_OFFICE)
    assert patch(client, URL, {"mill_name": "Frantoio dell'ufficio"}).status_code == 403
    assert _events() == [] and AppConfiguration.get_current().mill_name == name


def test_a_credential_is_audited_by_its_name_never_its_value(client):
    login(client, R.ROLE_SUPERUSER)
    answer = patch(client, URL, {"notification_smtp_password": "Segreto-SMTP-2026"})
    assert answer.status_code == 200, answer.content
    (event,) = _events()
    assert event.payload == {"fields": ["notification_smtp_password"]}
    assert "Segreto-SMTP-2026" not in json.dumps([event.payload, event.before, event.after])
