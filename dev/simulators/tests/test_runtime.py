"""Retries while the backend restarts, the API session (login + CSRF) and the clean stop."""

import json
import os
import signal
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from random import Random

import pytest

from oilmill_sim.api import Backend
from oilmill_sim.runtime import PermanentError, Runtime, TransientError

SIMULATORS = Path(__file__).resolve().parents[1]


def _runtime(waits):
    def sleep(seconds):
        waits.append(seconds)
        return True

    return Runtime(sleep=sleep)


def test_transient_errors_are_retried_with_growing_backoff():
    waits, outcomes = [], [TransientError("down"), TransientError("down"), TransientError("down", retry_after=30), True]
    runtime = _runtime(waits)

    def perform():
        outcome = outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    assert runtime.retrying(perform) is True
    assert waits == [1.0, 2.0, 30.0]


def test_permanent_errors_and_exhausted_attempts_skip_the_event():
    runtime = _runtime([])

    def refused():
        raise PermanentError("400")

    def broken():
        raise TransientError("500", max_attempts=3)

    assert runtime.retrying(refused) is False
    assert runtime.retrying(broken) is False


def test_events_are_paced_and_counted():
    waits = []
    runtime = _runtime(waits)
    events = []
    assert runtime.run_paced(lambda: events.append(1) or True, rng=Random(1), min_interval=5, max_interval=9, count=3) == 3
    assert len(events) == 3 and len(waits) == 2 and all(5 <= wait <= 9 for wait in waits)


# --- the API session -------------------------------------------------------------------------


class FakeBackend(BaseHTTPRequestHandler):
    """auth/state sets the CSRF cookie, login checks the password and rotates the token, writes
    need the session and the current token, like Django's session + CSRF."""

    sessions = set()
    calls = []

    def log_message(self, *args):
        pass

    def _cookies(self):
        cookies = {}
        for part in (self.headers.get("Cookie") or "").split(";"):
            if "=" in part:
                key, value = part.strip().split("=", 1)
                cookies[key] = value
        return cookies

    def _answer(self, status, body=None, cookies=()):
        payload = json.dumps(body or {}).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        for cookie in cookies:
            self.send_header("Set-Cookie", f"{cookie}; Path=/")
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        self.calls.append(("GET", self.path))
        if self.path.startswith("/api/v1/auth/state/"):
            authenticated = self._cookies().get("sessionid") in self.sessions
            return self._answer(200, {"authenticated": authenticated}, cookies=[] if "csrftoken" in self._cookies() else ["csrftoken=t0"])
        if self._cookies().get("sessionid") not in self.sessions:
            return self._answer(403, {"detail": "Le credenziali di autenticazione non sono state fornite."})
        return self._answer(200, {"count": 1, "results": [{"id": 1}]})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        self.calls.append(("POST", self.path))
        if self.path == "/api/v1/auth/login/":
            if body.get("password") != "secret":
                return self._answer(401, {"detail": "Credenziali non valide."})
            session = f"s{len(self.sessions) + 1}"
            self.sessions.add(session)
            return self._answer(200, {"user": {}}, cookies=[f"sessionid={session}", "csrftoken=t1"])
        if self._cookies().get("sessionid") not in self.sessions:
            return self._answer(403, {"detail": "Le credenziali di autenticazione non sono state fornite."})
        if self.headers.get("X-CSRFToken") != self._cookies().get("csrftoken"):
            return self._answer(403, {"detail": "CSRF Failed: CSRF token incorrect."})
        if body.get("bad"):
            return self._answer(400, {"tax_code": ["Codice fiscale non valido"]})
        if body.get("guarded"):
            return self._answer(409, {"detail": "Fascicolo richiesto prima della molitura.", "code": "fascicolo_required",
                                      "overridable": True, "total_kg": "390.00"})
        return self._answer(201, {"id": 5})


@pytest.fixture
def fake_backend():
    FakeBackend.sessions, FakeBackend.calls = set(), []
    server = ThreadingHTTPServer(("127.0.0.1", 0), FakeBackend)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()
    server.server_close()


def test_the_session_logs_in_and_sends_the_csrf_token(fake_backend):
    backend = Backend(fake_backend, "simulatore", "secret")
    assert backend.post("/api/v1/customers/", {"x": 1}) == {"id": 5}
    assert backend.results("/api/v1/customers/") == [{"id": 1}]
    assert [call for call in FakeBackend.calls if call[0] == "POST"] == [("POST", "/api/v1/auth/login/"), ("POST", "/api/v1/customers/")]


def test_a_lost_session_means_one_new_login(fake_backend):
    backend = Backend(fake_backend, "simulatore", "secret")
    backend.post("/api/v1/customers/", {})
    FakeBackend.sessions.clear()  # e.g. the development database was reset
    assert backend.post("/api/v1/customers/", {}) == {"id": 5}
    assert [path for method, path in FakeBackend.calls if method == "POST"].count("/api/v1/auth/login/") == 2


def test_validation_errors_are_permanent_and_name_only_the_fields(fake_backend):
    backend = Backend(fake_backend, "simulatore", "secret")
    with pytest.raises(PermanentError) as refused:
        backend.post("/api/v1/customers/", {"bad": True})
    assert "tax_code" in str(refused.value) and "Codice fiscale non valido" not in str(refused.value)


def test_a_refusal_carries_the_status_code_and_data_of_the_backend(fake_backend):
    from oilmill_sim.api import ApiError

    backend = Backend(fake_backend, "simulatore", "secret")
    with pytest.raises(ApiError) as refused:
        backend.post("/api/v1/queue-tickets/3/set-status/", {"guarded": True})
    assert isinstance(refused.value, PermanentError)  # still skipped by the retry loop when nobody handles it
    assert (refused.value.status, refused.value.code, refused.value.data["overridable"]) == (409, "fascicolo_required", True)
    with pytest.raises(ApiError) as invalid:
        backend.post("/api/v1/customers/", {"bad": True})
    assert (invalid.value.status, invalid.value.code) == (400, "")


def test_a_wrong_password_waits_before_the_next_login(fake_backend):
    backend = Backend(fake_backend, "simulatore", "wrong")
    with pytest.raises(TransientError) as first:
        backend.get("/api/v1/customers/")
    assert first.value.retry_after >= 15  # never hammer the login: the backend locks the username
    with pytest.raises(TransientError):
        backend.get("/api/v1/customers/")
    assert [path for method, path in FakeBackend.calls if method == "POST"] == ["/api/v1/auth/login/"]


def test_an_unreachable_backend_is_transient():
    with pytest.raises(TransientError):
        Backend("http://127.0.0.1:9", "simulatore", "secret", timeout=1).get("/api/v1/customers/")


# --- the process -----------------------------------------------------------------------------


def test_sigterm_stops_a_simulator_cleanly_while_it_waits(tmp_path):
    log_path = tmp_path / "extrim.log"
    process = subprocess.Popen(  # noqa: S603 (the tests' interpreter on the simulator)
        [sys.executable, "-m", "oilmill_sim", "forklift", "--codes", "7,12", "--log", str(log_path),
         "--min-interval", "600", "--max-interval", "600", "--seed", "1"],
        cwd=SIMULATORS, env={**os.environ, "PYTHONPATH": str(SIMULATORS)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
    )
    try:
        deadline = time.monotonic() + 20
        while not (log_path.exists() and log_path.read_text()) and time.monotonic() < deadline:
            time.sleep(0.1)
        assert log_path.read_text().count("\n") == 1  # the first weighing at once, the next in 10 minutes
        started = time.monotonic()
        process.send_signal(signal.SIGTERM)
        output, _ = process.communicate(timeout=10)
    finally:
        process.kill()
    assert process.returncode == 0
    assert time.monotonic() - started < 5
    assert "arresto richiesto (SIGTERM)" in output.decode()
