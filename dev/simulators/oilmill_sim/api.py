"""Session of the simulators' staff account on the backend API.

Session login (POST /api/v1/auth/login/) and Django's CSRF token on every write, like the web
UI. Errors are sorted for the retry loop: backend unreachable, 5xx and 429 are transient
(retried with backoff); 401/403 lead to one new login; other 4xx are permanent for the event.

A failed login waits at least 15 s, doubling up to 5 minutes, before the next attempt: the
backend locks a username after repeated failures (oilmill.throttling) and limits logins per
IP, which with host networking is the IP of everyone on this machine. The waits are per
process: with a wrong password the three API simulators add up their failures, and the
account stays locked up to 15 minutes after the fix (``manage.py unlock_login`` clears the
any-IP counter).
"""

from __future__ import annotations

import logging
import time

import requests

from .runtime import Backoff, PermanentError, TransientError

log = logging.getLogger("sim.api")

UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


class ApiError(PermanentError):
    """A refused call (4xx other than 401/403/429): the HTTP ``status``, the backend's stable
    ``code`` and its ``data`` (the error body: ids, codes and amounts, never logged whole), so a
    simulator can react to a known refusal (e.g. ``fascicolo_required``) instead of skipping."""

    def __init__(self, message: str, *, status: int, code: str = "", data: dict | None = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.data = data or {}


def _body(response: requests.Response) -> dict:
    try:
        body = response.json()
    except ValueError:
        return {}
    return body if isinstance(body, dict) else {}


def _detail(response: requests.Response) -> str:
    """What an error says, without echoing values: ``detail`` (server-written messages) or
    the names of the fields that were refused."""
    try:
        body = response.json()
    except ValueError:
        return ""
    if isinstance(body, dict):
        if isinstance(body.get("detail"), str):
            return body["detail"][:200]
        return "campi: " + ", ".join(sorted(str(key) for key in body))
    return ""


class Backend:
    def __init__(self, base_url: str, username: str, password: str, *, timeout: float = 10.0):
        self.base_url = base_url.rstrip("/")
        self.username = username
        self.password = password
        self.timeout = timeout
        self.http = requests.Session()
        self.logged_in = False
        self._login_backoff = Backoff(first=15.0, maximum=300.0)
        self._next_login = 0.0

    def _url(self, path: str) -> str:
        return f"{self.base_url}{path}"

    def _csrf_headers(self) -> dict:
        token = None
        for cookie in self.http.cookies:  # .get() raises if two domains set the cookie
            if cookie.name == "csrftoken":
                token = cookie.value
        return {"X-CSRFToken": token} if token else {}

    def _send(self, method: str, path: str, **kwargs) -> requests.Response:
        headers = self._csrf_headers() if method in UNSAFE_METHODS else {}
        try:
            return self.http.request(method, self._url(path), headers=headers, timeout=self.timeout, **kwargs)
        except requests.RequestException as exc:
            raise TransientError(f"backend non raggiungibile ({exc.__class__.__name__})") from exc

    def login(self) -> None:
        wait = self._next_login - time.monotonic()
        if wait > 0:
            raise TransientError("login in attesa dopo un rifiuto", retry_after=wait)
        self._send("GET", "/api/v1/auth/state/")  # sets the CSRF cookie
        response = self._send("POST", "/api/v1/auth/login/", json={"username": self.username, "password": self.password})
        if response.status_code == 200:
            self.logged_in = True
            self._login_backoff.reset()
            log.info("login come '%s'", self.username)
            return
        delay = self._login_backoff.next()
        self._next_login = time.monotonic() + delay
        if response.status_code >= 500:
            raise TransientError(f"login: HTTP {response.status_code}", retry_after=delay)
        hint = " (controlla SIM_USERNAME e SIM_PASSWORD, e che il servizio sim-account sia terminato)" if response.status_code in (400, 401, 403) else ""
        raise TransientError(f"login rifiutato: HTTP {response.status_code} {_detail(response)}{hint}", retry_after=delay)

    def _authenticated(self) -> bool:
        response = self._send("GET", "/api/v1/auth/state/")  # also refreshes the CSRF cookie
        try:
            return bool(response.ok and response.json().get("authenticated"))
        except ValueError:
            return False

    def request(self, method: str, path: str, *, json=None, params=None, expected=(200, 201)):
        """The decoded JSON body (None when empty) of a successful call."""
        if not self.logged_in:
            self.login()
        response = self._send(method, path, json=json, params=params)
        if response.status_code in (401, 403):
            # session gone (expired, logged out, database reset) or a stale CSRF token: check,
            # log in again if needed and try once more; a second refusal is a real one
            if not self._authenticated():
                self.logged_in = False
                self.login()
            response = self._send(method, path, json=json, params=params)
        if response.status_code in expected:
            return response.json() if response.content else None
        if response.status_code == 429:
            retry_after = response.headers.get("Retry-After")
            raise TransientError("troppe richieste (429)", retry_after=float(retry_after) if retry_after else 30.0)
        if response.status_code in (502, 503, 504):  # a proxy in front of a restarting backend
            raise TransientError(f"{method} {path}: HTTP {response.status_code}")
        if response.status_code >= 500:
            raise TransientError(f"{method} {path}: HTTP {response.status_code}", max_attempts=3)
        body = _body(response)
        code = body.get("code") if isinstance(body.get("code"), str) else ""
        raise ApiError(f"{method} {path}: HTTP {response.status_code} {_detail(response)}".rstrip(),
                       status=response.status_code, code=code, data=body)

    def get(self, path: str, **params):
        return self.request("GET", path, params=params or None)

    def post(self, path: str, body: dict | None = None):
        return self.request("POST", path, json=body or {})

    def patch(self, path: str, body: dict):
        return self.request("PATCH", path, json=body)

    def results(self, path: str, **params) -> list:
        """The rows of a list endpoint, paginated (``results``) or not (a plain list)."""
        data = self.get(path, **params)
        if isinstance(data, dict):
            return list(data.get("results") or [])
        return list(data or [])
