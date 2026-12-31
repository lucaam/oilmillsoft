"""GET/PATCH /weighing-settings/: the crate tare and the weight limit of a crate."""

import threading
import time

import pytest
from django.db import close_old_connections, connection, transaction

from oilmill.models import AppConfiguration, AuditEvent, ScaleConfiguration, UserProfile, WeighingConfiguration
from oilmill.tests import lock_helpers
from oilmill.tests.stock_helpers import login, patch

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


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("model", [WeighingConfiguration, AppConfiguration, ScaleConfiguration])
def test_two_first_reads_of_a_configuration_on_an_empty_database_make_one_row(model):
    """The leader creates the row and holds its transaction open until the follower has read too, or waits for the
    leader's row: then it commits. One row, the same for both."""
    model.objects.all().delete()
    ready, created, pks, errors, state = threading.Event(), threading.Event(), {}, [], {}

    def leader():
        close_old_connections()
        try:
            assert ready.wait(lock_helpers.TIMEOUT)
            with transaction.atomic():
                pks["leader"] = model.get_current().pk
                created.set()
                deadline = time.monotonic() + lock_helpers.TIMEOUT
                while "follower" not in pks and not lock_helpers.is_blocked(state["follower_pid"]):
                    assert time.monotonic() < deadline, "the follower neither read nor waited"
                    time.sleep(0.005)
        except Exception as exc:
            errors.append(exc)
        finally:
            connection.close()

    def follower():
        close_old_connections()
        try:
            state["follower_pid"] = lock_helpers.backend_pid()
            ready.set()
            assert created.wait(lock_helpers.TIMEOUT)
            with transaction.atomic():
                pks["follower"] = model.get_current().pk
        except Exception as exc:
            errors.append(exc)
        finally:
            connection.close()

    threads = [threading.Thread(target=leader), threading.Thread(target=follower)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(lock_helpers.TIMEOUT * 2)
    assert errors == []
    assert model.objects.count() == 1
    assert pks["leader"] == pks["follower"] == model.objects.get().pk


@pytest.mark.parametrize("model", [WeighingConfiguration, AppConfiguration, ScaleConfiguration])
def test_the_current_configuration_is_the_existing_row_or_a_new_one_with_pk_1(model):
    model.objects.all().delete()
    assert model.get_current().pk == 1
    model.objects.all().delete()
    model.objects.create(pk=7)
    assert model.get_current().pk == 7
    assert list(model.objects.values_list("pk", flat=True)) == [7]
