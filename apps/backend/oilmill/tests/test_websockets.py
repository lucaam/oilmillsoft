import pytest
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from channels.testing import WebsocketCommunicator
from django.test import Client

from oilmill.consumers import user_group
from oilmill.models import UserProfile
from oilmill.tests.factories import CustomerFactory, UserFactory

pytestmark = pytest.mark.django_db(transaction=True)
ORIGIN = (b"origin", b"http://localhost:5176")


def _application():
    from config.asgi import application

    return application


def _session_header(user):
    client = Client()
    client.force_login(user)
    return (b"cookie", f"sessionid={client.cookies['sessionid'].value}".encode())


def _run(coroutine_factory):
    return async_to_sync(coroutine_factory)()


def test_anonymous_socket_is_closed_with_4401():
    async def scenario():
        communicator = WebsocketCommunicator(_application(), "/ws/operations/", headers=[ORIGIN])
        connected, _ = await communicator.connect()
        assert connected  # accepted so that the close code reaches the browser
        message = await communicator.receive_output()
        assert message == {"type": "websocket.close", "code": 4401}

    _run(scenario)


def test_role_without_access_is_closed_with_4403():
    viewer = UserFactory(role=UserProfile.ROLE_VIEWER)
    cookie = _session_header(viewer)

    async def scenario():
        communicator = WebsocketCommunicator(_application(), "/ws/customers/", headers=[ORIGIN, cookie])
        await communicator.connect()
        assert (await communicator.receive_output()) == {"type": "websocket.close", "code": 4403}

    _run(scenario)


def test_foreign_origin_is_rejected():
    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    cookie = _session_header(office)

    async def scenario():
        communicator = WebsocketCommunicator(_application(), "/ws/operations/", headers=[(b"origin", b"http://evil.example"), cookie])
        connected, _ = await communicator.connect()
        assert not connected

    _run(scenario)


def test_authenticated_user_receives_events_and_can_be_force_disconnected():
    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    cookie = _session_header(office)

    async def scenario():
        communicator = WebsocketCommunicator(_application(), "/ws/operations/", headers=[ORIGIN, cookie])
        connected, _ = await communicator.connect()
        assert connected
        assert await communicator.receive_nothing(timeout=0.2)  # still open

        layer = get_channel_layer()
        await layer.group_send("operations", {"type": "event_message", "payload": {"event": "queue.updated", "id": 5}})
        assert await communicator.receive_json_from() == {"event": "queue.updated", "id": 5}

        await layer.group_send(user_group(office.id), {"type": "force.disconnect", "code": 4401})
        assert (await communicator.receive_output()) == {"type": "websocket.close", "code": 4401}

    _run(scenario)


def test_customer_event_payload_has_no_personal_data(monkeypatch, django_capture_on_commit_callbacks):
    from oilmill import signals

    sent = []
    monkeypatch.setattr(signals, "_publish", lambda group, payload: sent.append(payload))
    monkeypatch.setattr(signals, "send_push_event", lambda payload: None)
    with django_capture_on_commit_callbacks(execute=True):
        CustomerFactory(full_name="Mario Rossi", tax_code="RSSMRA80A01H501U", phone="080123456", address="Via Roma 1")

    assert sent
    for payload in sent:
        assert set(payload) <= {"event", "id", "customer_number", "created_at", "actor_id"}


def test_asgi_application_imports_in_a_fresh_process():
    # Regression: daphne imports config.asgi before Django is set up; importing models too
    # early made the backend crash at boot (AppRegistryNotReady) while tests still passed.
    import os
    import subprocess
    import sys

    env = {**os.environ, "DJANGO_SETTINGS_MODULE": "config.settings_test"}
    result = subprocess.run([sys.executable, "-c", "import config.asgi"], env=env, capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr[-2000:]
