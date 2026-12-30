"""The production settings as docker-compose.prod.yml loads them (config.settings, debug off), each
case in a fresh interpreter: the settings read the environment once, at import.
"""

import json
import os
import secrets
import socket
import subprocess
import sys
import textwrap
import threading

import pytest
from django.conf import settings

# the host list of .env.example: the public name only (the internal names are always accepted)
TEMPLATE_HOSTS = "frantoio.example.it"


def _run(snippet, **env_overrides):
    env = {
        **os.environ,
        "DJANGO_SETTINGS_MODULE": "config.settings",
        "OILMILL_DEBUG": "false",
        "OILMILL_SECRET_KEY": secrets.token_urlsafe(50),
        "OILMILL_ALLOWED_HOSTS": TEMPLATE_HOSTS,
        **env_overrides,
    }
    code = "import django\ndjango.setup()\n" + textwrap.dedent(snippet)
    result = subprocess.run(  # noqa: S603 (the tests' interpreter on the test's code)
        [sys.executable, "-c", code], cwd=settings.BASE_DIR, env=env, capture_output=True, text=True, timeout=120,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout.strip().splitlines()[-1])


def test_the_container_healthcheck_passes_whatever_the_allowed_hosts():
    # docker-compose.prod.yml calls http://127.0.0.1:8010/healthz from inside the container: with
    # only the public name in OILMILL_ALLOWED_HOSTS Django answered 400 (DisallowedHost) and web,
    # the scale reader and the forklift daemon, which wait for a healthy backend, never started.
    statuses = _run("""
        import json
        from django.test import Client
        client = Client()
        print(json.dumps({host: client.get("/healthz", HTTP_HOST=host).status_code
                          for host in ("127.0.0.1:8010", "localhost:8010", "backend:8010",
                                       "frantoio.example.it", "intruso.example.org")}))
    """)
    assert statuses == {
        "127.0.0.1:8010": 200, "localhost:8010": 200,
        "backend:8010": 200,  # the devices' address inside compose
        "frantoio.example.it": 200,
        "intruso.example.org": 400,  # any other name is still refused
    }


HEALTH = """
    import json
    from django.test import Client
    response = Client().get("/healthz", HTTP_HOST="127.0.0.1:8010")
    body = response.json()
    print(json.dumps([response.status_code, body["status"], body["database"]]))
"""


def _closed_port():
    probe = socket.socket()
    probe.bind(("127.0.0.1", 0))
    port = probe.getsockname()[1]
    probe.close()
    return port


def test_the_healthcheck_reports_postgres():
    assert _run(HEALTH) == [200, "ok", "ok"]
    # Postgres down: the container turns unhealthy instead of answering 200 to every probe
    unreachable = f"postgresql://oilmill:oilmill@127.0.0.1:{_closed_port()}/oilmill"
    assert _run(HEALTH, OILMILL_DATABASE_URL=unreachable) == [503, "unavailable", "down"]


def test_the_internal_hosts_are_added_once_and_a_wildcard_is_left_alone():
    hosts = _run("""
        import json
        from django.conf import settings
        print(json.dumps(settings.ALLOWED_HOSTS))
    """, OILMILL_ALLOWED_HOSTS="frantoio.example.it,backend")
    assert hosts == ["frantoio.example.it", "backend", "localhost", "127.0.0.1", "[::1]"]
    assert _run("""
        import json
        from django.conf import settings
        print(json.dumps(settings.ALLOWED_HOSTS))
    """, OILMILL_ALLOWED_HOSTS="*") == ["*"]



def test_the_api_renders_json_only_in_production():
    snippet = """
        import json
        from rest_framework.response import Response
        from rest_framework.test import APIRequestFactory
        from rest_framework.views import APIView

        class Probe(APIView):
            authentication_classes = permission_classes = throttle_classes = []

            def get(self, request):
                return Response({"ok": True})

        browser = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
        response = Probe.as_view()(APIRequestFactory().get("/api/v1/probe/", HTTP_ACCEPT=browser))
        response.render()
        print(json.dumps([response.status_code, response["Content-Type"]]))
    """
    assert _run(snippet) == [200, "application/json"]
    status, content_type = _run(snippet, OILMILL_DEBUG="true")
    assert (status, content_type.split(";")[0]) == (200, "text/html")  # the browsable API of development


# A Redis that cannot be used, three ways: a closed port (its container stopped: refused at once), a
# listener whose accept queue is full (an unreachable host: Linux drops the SYNs, the connection
# never completes) and a listener that accepts and never answers (a stalled Redis).
@pytest.fixture
def redis_down():
    opened = []

    def listener(backlog):
        server = socket.socket()
        server.bind(("127.0.0.1", 0))
        server.listen(backlog)
        opened.append(server)
        return server

    probe = socket.socket()
    probe.bind(("127.0.0.1", 0))
    refused = probe.getsockname()[1]
    probe.close()

    unreachable = listener(0).getsockname()[1]
    while True:  # fill the accept queue: the next connections hang
        filler = socket.socket()
        filler.settimeout(0.3)
        opened.append(filler)
        try:
            filler.connect(("127.0.0.1", unreachable))
        except OSError:
            break

    mute = listener(50)

    def accept_forever():
        while True:
            try:
                opened.append(mute.accept()[0])
            except OSError:
                return

    threading.Thread(target=accept_forever, daemon=True).start()
    yield {"refused": refused, "unreachable": unreachable, "stalled": mute.getsockname()[1]}
    for sock in opened:
        sock.close()


DISPATCH = """
    import json, time
    from asgiref.sync import async_to_sync
    from channels.layers import get_channel_layer
    from oilmill.services.notices import send_notification_task

    def timed(fn):
        start = time.monotonic()
        try:
            fn()
        except Exception as exc:
            return [round(time.monotonic() - start, 1), type(exc).__name__]
        return [round(time.monotonic() - start, 1), None]

    out = {"celery": timed(lambda: send_notification_task.apply_async((0,), retry=False))}
    if CHANNELS:
        out["channels"] = timed(lambda: async_to_sync(get_channel_layer().group_send)("operations", {"type": "x"}))
    print(json.dumps(out))
"""

PUBLISH = """
    import json, logging, time
    from oilmill import realtime

    failures = []

    class Collect(logging.Handler):
        def emit(self, record):
            failures.append(record.getMessage())

    logging.getLogger("oilmill.realtime").addHandler(Collect())
    start = time.monotonic()
    realtime.publish_after_commit("operations", {"event": "queue.updated", "id": 1})  # no transaction: sent now
    print(json.dumps([round(time.monotonic() - start, 1), failures]))
"""


def test_a_redis_that_cannot_be_used_holds_a_realtime_publish_a_few_seconds_at_most(redis_down):
    # the events of a request are published from its on_commit through the publish layer: a stalled
    # Redis held them up to 260 s (the websockets' 65 s socket timeout, retried)
    for case, port in redis_down.items():
        seconds, failures = _run(PUBLISH, OILMILL_REDIS_URL=f"redis://127.0.0.1:{port}/0")
        assert failures == ["Realtime publish to 'operations' failed for queue.updated"], case  # logged, never raised
        assert seconds < 6, (case, seconds)


def test_a_redis_that_cannot_be_used_never_holds_a_request(redis_down):
    # The tasks and the realtime events are queued in transaction.on_commit, inside the request.
    # Measured before the timeouts: closed port 19 s (each .delay() also subscribed to its result,
    # retried 20 times), unreachable host minutes for a task (system TCP timeout, kombu retries) and
    # 20 s per realtime group (10 s connect timeout, retried).
    for case, port in redis_down.items():
        # the websockets' layer keeps 65 s of socket timeout for their 55 s blocking pop: a stalled Redis
        # holds it (the requests publish through the publish layer instead, next test)
        channels = case != "stalled"
        out = _run(f"CHANNELS = {channels}\n" + textwrap.dedent(DISPATCH), OILMILL_REDIS_URL=f"redis://127.0.0.1:{port}/0")
        for what, (seconds, error) in out.items():
            assert error is not None, (case, what)  # an error the caller logs, never a hang
            assert seconds < 6, (case, what, seconds)
        if case == "refused":
            assert out["celery"][0] < 1, out


def test_the_outbound_switch_also_turns_the_web_push_off():
    probe = """
        import json, os
        from django.conf import settings
        from oilmill.push_notifications import _vapid
        print(json.dumps([settings.OUTBOUND_MESSAGES_ENABLED, _vapid()[0]]))
    """
    assert _run(probe, OILMILL_VAPID_PRIVATE_KEY="vapid-private") == [True, "vapid-private"]
    # send_push_event and send_staff_push send nothing without the private key
    assert _run(probe, OILMILL_VAPID_PRIVATE_KEY="vapid-private", OILMILL_OUTBOUND_MESSAGES_ENABLED="false") == [False, ""]
