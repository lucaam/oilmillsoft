"""PATCH /app-settings/ writes the audit ``settings.changed`` with the names of the fields it changed
only: never a value (the mill's legal data, addresses, the credentials). Security review of wave
F, BASSO 8."""

import json

import pytest

from oilmill.models import AppConfiguration, AuditEvent
from oilmill.tests.stock_helpers import R, login, patch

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


@pytest.mark.parametrize("body", [["mill_name", "Frantoio nuovo"], "Frantoio nuovo", 7])
def test_a_body_that_is_not_an_object_is_a_400_and_changes_nothing(client, body):
    login(client, R.ROLE_ADMIN)
    name = AppConfiguration.get_current().mill_name
    answer = patch(client, URL, body)
    assert answer.status_code == 400
    assert answer.json()["code"] == "invalid_body"
    assert AppConfiguration.get_current().mill_name == name and _events() == []


def test_a_credential_is_audited_by_its_name_never_its_value(client):
    login(client, R.ROLE_SUPERUSER)
    answer = patch(client, URL, {"notification_smtp_password": "Segreto-SMTP-2026"})
    assert answer.status_code == 200, answer.content
    (event,) = _events()
    assert event.payload == {"fields": ["notification_smtp_password"]}
    assert "Segreto-SMTP-2026" not in json.dumps([event.payload, event.before, event.after])


# --- who reads and who writes ------------------------------------------------------------------------


@pytest.mark.parametrize(("role", "form"), [
    (R.ROLE_SUPERUSER, "full"), (R.ROLE_ADMIN, "full"), (R.ROLE_OFFICE, "full"),
    (R.ROLE_TABLET, "operators"), (R.ROLE_FORKLIFT, "intake"), (R.ROLE_VIEWER, "public"), (None, "public"),
])
def test_the_settings_each_role_reads(client, role, form):
    login(client, role)
    body = client.get(URL).json()
    public = {"mill_name", "mill_logo_url", "brand_colors", "oidc_enabled", "public_queue_carousel_enabled",
              "public_queue_max_cards_per_page", "public_queue_carousel_seconds"}
    if form == "full":
        assert {"vat_number", "member_price_per_kg", "oidc_client_secret_is_set", "audit_history_days"} <= set(body)
        assert "oidc_client_secret" not in body and "notification_smtp_password" not in body
    elif form == "operators":
        assert set(body) == public | {"oil_density_kg_per_l", "expected_yield_percent", "partita_join_mode"}
    elif form == "intake":
        assert set(body) == public | {"partita_join_mode"}
    else:
        assert set(body) == public


@pytest.mark.parametrize("field", ["oidc_default_role", "notification_email_enabled", "notification_smtp_host"])
def test_the_sso_and_notification_channel_settings_are_for_a_superuser_only(client, field):
    value = {"oidc_default_role": "tablet", "notification_email_enabled": True, "notification_smtp_host": "smtp.example"}[field]
    config = AppConfiguration.get_current()
    before, name = getattr(config, field), config.mill_name
    login(client, R.ROLE_ADMIN)
    refused = patch(client, URL, {"mill_name": "Frantoio nuovo", field: value})
    assert refused.status_code == 403
    config = AppConfiguration.get_current()
    assert (getattr(config, field), config.mill_name) == (before, name)
    assert _events() == []

    login(client, R.ROLE_SUPERUSER)
    assert patch(client, URL, {field: value}).status_code == 200
    assert getattr(AppConfiguration.get_current(), field) == value
    assert [event.payload for event in _events()] == [{"fields": [field]}]
