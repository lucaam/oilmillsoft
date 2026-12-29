"""GET/PATCH /weighing-settings/: the crate tare and the weight limit of a crate."""

import pytest

from oilmill.models import AuditEvent, UserProfile, WeighingConfiguration
from oilmill.tests.adm2_helpers import login, patch

pytestmark = pytest.mark.django_db
URL = "/api/v1/weighing-settings/"


def test_a_change_of_the_tare_is_audited_with_the_values_before_and_after(client):
    WeighingConfiguration.get_current()
    admin = login(client, UserProfile.ROLE_ADMIN)

    response = patch(admin, URL, {"box_tare_kg": "6.250", "single_box_weight_limit_kg": "150.000"})

    assert response.status_code == 200 and response.json()["box_tare_kg"] == "6.250"
    event = AuditEvent.objects.get(event_type="settings.weighing_changed")
    assert (event.actor, event.payload) == (admin.user, {"fields": ["box_tare_kg"]})
    assert (event.before, event.after) == ({"box_tare_kg": "5.500"}, {"box_tare_kg": "6.250"})


def test_a_save_without_changes_writes_no_event(client):
    WeighingConfiguration.get_current()

    assert patch(login(client, UserProfile.ROLE_ADMIN), URL, {"box_tare_kg": "5.500"}).status_code == 200

    assert not AuditEvent.objects.filter(event_type="settings.weighing_changed").exists()


@pytest.mark.parametrize("role", [UserProfile.ROLE_OFFICE, UserProfile.ROLE_FORKLIFT, UserProfile.ROLE_TABLET])
def test_only_the_administrators_change_the_tare(client, role):
    WeighingConfiguration.get_current()

    assert patch(login(client, role), URL, {"box_tare_kg": "9.000"}).status_code == 403

    assert WeighingConfiguration.get_current().box_tare_kg == pytest.approx(5.5)
    assert not AuditEvent.objects.filter(event_type="settings.weighing_changed").exists()
