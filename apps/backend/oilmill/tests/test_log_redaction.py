"""The tokens of the public links never reach the backend's log: Django logs every 4xx/5xx with its path."""

import io
import logging

import pytest

from oilmill.models import PublicLink
from oilmill.tests.factories import WeighingFactory

pytestmark = pytest.mark.django_db


@pytest.fixture
def console(monkeypatch):
    """What the console handler of ``django.request`` writes (``LOGGING``)."""
    stream = io.StringIO()
    (handler,) = [handler for handler in logging.getLogger("django.request").handlers if type(handler) is logging.StreamHandler]
    monkeypatch.setattr(handler, "stream", stream)
    return stream


def test_a_refused_public_link_is_logged_without_its_token(client, console):
    token = PublicLink.for_weighing(WeighingFactory()).token
    assert client.get(f"/api/v1/public/links/{token}/portal/").status_code == 401  # no portal key
    assert client.get("/api/v1/public/links/a-token-nobody-issued-1234/").status_code == 404
    assert client.get("/api/v1/public/booking/a-management-token-1234/").status_code == 404
    written = console.getvalue()
    assert "Unauthorized: /api/v1/public/links/***/portal/" in written
    assert "Not Found: /api/v1/public/links/***/" in written
    assert "Not Found: /api/v1/public/booking/***/" in written
    assert token not in written and "a-token-nobody-issued-1234" not in written and "a-management-token" not in written


def test_the_query_tokens_and_the_fixed_paths_of_the_log():
    from oilmill.log_redaction import redact

    assert redact("GET /public/partita?t=12:abc&lang=it HTTP/1.1") == "GET /public/partita?t=***&lang=it HTTP/1.1"
    assert redact("/api/v1/public/unlock?token=secret") == "/api/v1/public/unlock?token=***"
    assert redact("Not Found: /api/v1/public/partite/12:abc/qr/") == "Not Found: /api/v1/public/partite/***/qr/"
    # what is not a token stays readable
    assert redact("Bad Request: /api/v1/public/booking/availability/") == "Bad Request: /api/v1/public/booking/availability/"
    assert redact("Not Found: /api/v1/weighings/12/") == "Not Found: /api/v1/weighings/12/"
