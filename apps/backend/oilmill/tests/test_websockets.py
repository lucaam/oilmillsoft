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
        communicator = WebsocketCommunicator(_application(), "/ws/staff/", headers=[ORIGIN, cookie])
        await communicator.connect()
        assert (await communicator.receive_output()) == {"type": "websocket.close", "code": 4403}

    _run(scenario)


def test_the_customers_socket_is_gone():
    """The customer events travel on /ws/operations/ only."""
    from oilmill.routing import websocket_urlpatterns

    assert sorted(str(route.pattern) for route in websocket_urlpatterns) == ["ws/operations/$", "ws/staff/$"]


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
    monkeypatch.setattr(signals, "queue_push_event", lambda payload: None)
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


def _session_cookie(client):
    return (b"cookie", f"sessionid={client.cookies['sessionid'].value}".encode())


async def _connected(cookie):
    communicator = WebsocketCommunicator(_application(), "/ws/operations/", headers=[ORIGIN, cookie])
    connected, _ = await communicator.connect()
    assert connected
    assert await communicator.receive_nothing(timeout=0.2)  # accepted and kept open
    return communicator


def test_logout_closes_only_the_sockets_of_that_session():
    # One "tablet" account open on two tablets: logging out of one must not silence the other.
    from channels.db import database_sync_to_async

    tablet = UserFactory(role=UserProfile.ROLE_TABLET)
    first, second = Client(), Client()
    first.force_login(tablet)
    second.force_login(tablet)

    async def scenario():
        mine = await _connected(_session_cookie(first))
        other = await _connected(_session_cookie(second))

        response = await database_sync_to_async(first.post)("/api/v1/auth/logout/")
        assert response.status_code == 200

        assert (await mine.receive_output()) == {"type": "websocket.close", "code": 4401}
        assert await other.receive_nothing(timeout=0.3)
        # events caused by this account still reach its other tablet (the client only skips the toast)
        await get_channel_layer().group_send(
            "operations", {"type": "event_message", "payload": {"event": "queue.updated", "id": 7, "actor_id": tablet.id}}
        )
        assert await other.receive_json_from() == {"event": "queue.updated", "id": 7, "actor_id": tablet.id}
        await other.disconnect()

    _run(scenario)


def test_rotating_the_secret_key_keeps_sockets_and_sessions(settings):
    # channels' get_user ignored SECRET_KEY_FALLBACKS and flushed the session: during a key
    # rotation the first socket logged the user out of the whole app.
    from django.contrib.sessions.models import Session

    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    settings.SECRET_KEY = "old-secret-key-for-the-rotation-test"
    client = Client()
    client.force_login(office)
    cookie = _session_cookie(client)
    settings.SECRET_KEY = "new-secret-key-for-the-rotation-test"
    settings.SECRET_KEY_FALLBACKS = ["old-secret-key-for-the-rotation-test"]

    async def scenario():
        communicator = await _connected(cookie)
        await communicator.disconnect()

    _run(scenario)
    assert Session.objects.filter(session_key=client.cookies["sessionid"].value).exists()


def test_a_session_signed_with_an_unknown_key_is_anonymous_but_not_flushed(settings):
    from django.contrib.sessions.models import Session

    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    client = Client()
    client.force_login(office)
    cookie = _session_cookie(client)
    User = type(office)
    User.objects.filter(pk=office.pk).update(password="changed")  # auth hash no longer matches

    async def scenario():
        communicator = WebsocketCommunicator(_application(), "/ws/operations/", headers=[ORIGIN, cookie])
        await communicator.connect()
        assert (await communicator.receive_output()) == {"type": "websocket.close", "code": 4401}

    _run(scenario)
    # the HTTP side owns the session lifecycle (it flushes it on the next request)
    assert Session.objects.filter(session_key=client.cookies["sessionid"].value).exists()


def test_a_logout_after_a_session_key_rotation_still_closes_the_sockets():
    # Security review: the group was keyed on session_key, which Django rotates (cycle_key,
    # fallback keys): sockets opened before the rotation survived the logout.
    from channels.db import database_sync_to_async

    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    client = Client()
    client.force_login(office)
    cookie = _session_cookie(client)

    async def scenario():
        socket = await _connected(cookie)

        def rotate_then_logout():
            session = client.session
            session.cycle_key()
            client.cookies["sessionid"] = session.session_key
            return client.post("/api/v1/auth/logout/")

        assert (await database_sync_to_async(rotate_then_logout)()).status_code == 200
        assert (await socket.receive_output()) == {"type": "websocket.close", "code": 4401}

    _run(scenario)


def test_the_django_admin_logout_closes_the_sockets_of_its_session():
    from channels.db import database_sync_to_async

    admin_user = UserFactory(role=UserProfile.ROLE_SUPERUSER)
    type(admin_user).objects.filter(pk=admin_user.pk).update(is_staff=True, is_superuser=True)
    client = Client()
    client.force_login(admin_user)

    async def scenario():
        socket = await _connected(_session_cookie(client))
        response = await database_sync_to_async(client.post)("/admin/logout/")
        assert response.status_code in (200, 302)
        assert (await socket.receive_output()) == {"type": "websocket.close", "code": 4401}

    _run(scenario)


def test_logging_in_again_in_the_same_session_keeps_its_socket_group():
    from oilmill.realtime import SOCKET_GROUP_SESSION_KEY

    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    client = Client()
    client.force_login(office)
    first = client.session[SOCKET_GROUP_SESSION_KEY]
    client.force_login(office)  # same user again: Django keeps the session data
    assert client.session[SOCKET_GROUP_SESSION_KEY] == first
