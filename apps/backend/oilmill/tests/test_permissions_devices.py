"""The endpoints open to a device token or to a session role: every role, every device and every
method, with the status, the body, the ``WWW-Authenticate`` header and what reached the database."""

import json

import pytest
from django.test import Client

from oilmill.device_auth import issue_device_token
from oilmill.models import AuditEvent, ScaleConfiguration, Weighing
from oilmill.tests import stock_helpers

pytestmark = pytest.mark.django_db

SCALE_CONFIG = "/api/v1/admin/scale-config/"
INGEST = "/api/v1/weighings/ingest/"
METHODS = ("get", "head", "options", "post", "put", "patch", "delete")
KEYS = {
    "scale_token": "scale-key-0123456789abcdefghij",  # ingest, scale_config
    "forklift_token": "forklift-key-0123456789abcdefgh",  # ingest
    "temperature_token": "temperature-key-0123456789abcdef",  # temperature
    "wrong_scale_key": "scale-key-0123456789abcdefXXXX",  # the scale's prefix, another key
    "unknown_key": "nobody-key-0123456789abcdefghij",
}
ROLES = {"superuser": "superuser", "admin": "admin", "office": "office", "tablet": "tablet", "forklift": "forklift",
         "viewer": "viewer", "anonymous": None}

OK = "ok"
NOT_ALLOWED = "405"
SUPERUSER_ONLY = (403, {"detail": "Solo un superuser gestisce la configurazione della bilancia.", "code": "permission_denied"})
DRF_DENIED = (403, {"detail": "Non hai l'autorizzazione per eseguire questa azione.", "code": "permission_denied"})
INGEST_DENIED = (403, {"detail": "Permessi insufficienti per acquisire pesate.", "code": "permission_denied"})
NO_CREDENTIALS = (401, {"detail": "Non sono state immesse le credenziali di autenticazione.", "code": "not_authenticated"})
BAD_TOKEN = (401, {"detail": "Token dispositivo non valido.", "code": "authentication_failed"})

# one outcome per method of METHODS: get, head, options, post, put, patch, delete
SCALE_CONFIG_MATRIX = {
    "superuser": (OK, OK, OK, NOT_ALLOWED, NOT_ALLOWED, OK, NOT_ALLOWED),
    "admin": (SUPERUSER_ONLY,) * 7,
    "office": (SUPERUSER_ONLY,) * 7,
    "tablet": (SUPERUSER_ONLY,) * 7,
    "forklift": (SUPERUSER_ONLY,) * 7,
    "viewer": (SUPERUSER_ONLY,) * 7,
    "anonymous": (NO_CREDENTIALS,) * 7,
    # the scale reads its configuration and never writes it
    "scale_token": (OK, OK, OK, SUPERUSER_ONLY, SUPERUSER_ONLY, SUPERUSER_ONLY, SUPERUSER_ONLY),
    # a device without scale_config: DRF's own text, whatever the method
    "forklift_token": (DRF_DENIED,) * 7,
    "temperature_token": (DRF_DENIED,) * 7,
    "wrong_scale_key": (BAD_TOKEN,) * 7,
    "unknown_key": (BAD_TOKEN,) * 7,
}
INTAKE_OUTCOMES = (NOT_ALLOWED, NOT_ALLOWED, OK, OK, NOT_ALLOWED, NOT_ALLOWED, NOT_ALLOWED)
INGEST_MATRIX = {
    "superuser": INTAKE_OUTCOMES,
    "admin": INTAKE_OUTCOMES,
    "office": INTAKE_OUTCOMES,
    "tablet": (INGEST_DENIED,) * 7,
    "forklift": INTAKE_OUTCOMES,
    "viewer": (INGEST_DENIED,) * 7,
    "anonymous": (NO_CREDENTIALS,) * 7,
    "scale_token": INTAKE_OUTCOMES,
    "forklift_token": INTAKE_OUTCOMES,
    # a device without the ingest scope: the permission's text, whatever the method
    "temperature_token": (INGEST_DENIED,) * 7,
    "wrong_scale_key": (BAD_TOKEN,) * 7,
    "unknown_key": (BAD_TOKEN,) * 7,
}
INGEST_EMPTY_BATCH = {"contract": 2, "created": 0, "duplicates": 0, "conflicts": 0, "invalid": 0, "ignored": 0, "results": []}


def _cases(matrix):
    return [pytest.param(who, method, outcome, id=f"{who}-{method}")
            for who, outcomes in matrix.items() for method, outcome in zip(METHODS, outcomes, strict=True)]


@pytest.fixture
def devices():
    issue_device_token("scale", KEYS["scale_token"], allowed_sources=["scale_device"], scopes=["ingest", "scale_config"])
    issue_device_token("forklift", KEYS["forklift_token"], allowed_sources=["forklift.log"], scopes=["ingest"])
    issue_device_token("temperature", KEYS["temperature_token"], scopes=["temperature"])


def _request(who, method, url, body):
    if who in ROLES:
        client, headers = stock_helpers.login(Client(), ROLES[who]), {}
    else:
        client, headers = Client(), {"HTTP_AUTHORIZATION": f"Device {KEYS[who]}"}
    data = "" if method in ("get", "head", "options") else json.dumps(body)
    return client.generic(method.upper(), url, data, content_type="application/json", **headers)


def _assert_refusal(response, method, outcome):
    if outcome == NOT_ALLOWED:
        status, body = 405, {"detail": f'Metodo "{method.upper()}" non consentito', "code": "method_not_allowed"}
    else:
        status, body = outcome
    assert response.status_code == status, response.content
    assert response.headers.get("WWW-Authenticate") == ("Device" if status == 401 else None)
    if method not in ("head", "options"):
        assert response.json() == body


@pytest.mark.parametrize(("who", "method", "outcome"), _cases(SCALE_CONFIG_MATRIX))
def test_the_scale_configuration_by_role_device_and_method(devices, who, method, outcome):
    ScaleConfiguration.get_current()
    audits = AuditEvent.objects.filter(event_type="scale_config.changed").count()

    response = _request(who, method, SCALE_CONFIG, {"scale_port": 4001})

    port = ScaleConfiguration.get_current().scale_port
    changes = AuditEvent.objects.filter(event_type="scale_config.changed").count() - audits
    if outcome != OK:
        _assert_refusal(response, method, outcome)
        assert (port, changes) == (9001, 0)
        return
    assert response.status_code == 200, response.content
    assert response.headers.get("WWW-Authenticate") is None
    if method == "patch":
        assert response.json()["scale_port"] == 4001
        assert (port, changes) == (4001, 1)
        return
    assert (port, changes) == (9001, 0)
    if method == "get":
        assert response.json()["scale_port"] == 9001
        assert sorted(response.json()) == ["baudrate", "data_bits", "id", "listen_host", "only_stable", "parity",
                                           "scale_host", "scale_port", "serial_port", "stop_bits", "transport_mode",
                                           "updated_at"]


@pytest.mark.parametrize(("who", "method", "outcome"), _cases(INGEST_MATRIX))
def test_the_weighing_ingest_by_role_device_and_method(devices, who, method, outcome):
    response = _request(who, method, INGEST, {"records": []})

    assert Weighing.objects.count() == 0
    if outcome != OK:
        _assert_refusal(response, method, outcome)
        return
    assert response.status_code == 200, response.content
    assert response.headers.get("WWW-Authenticate") is None
    if method == "post":
        assert response.json() == INGEST_EMPTY_BATCH


def test_a_refused_ingest_session_writes_no_weighing(devices):
    record = {"source": "manual", "source_ref": "m-1", "occurred_at": "2026-11-12T09:00:00+01:00", "net_kg": "412.500"}

    response = _request("tablet", "post", INGEST, {"records": [record]})

    assert (response.status_code, response.json()) == INGEST_DENIED
    assert Weighing.objects.count() == 0


def test_a_device_without_the_ingest_scope_writes_no_weighing(devices):
    record = {"source": "scale_device", "source_ref": "s-1", "occurred_at": "2026-11-12T09:00:00+01:00", "net_kg": "412.500"}

    refused = _request("temperature_token", "post", INGEST, {"records": [record]})
    admitted = _request("scale_token", "post", INGEST, {"records": [record]})

    assert (refused.status_code, refused.json()) == INGEST_DENIED
    assert (admitted.status_code, admitted.json()["created"]) == (201, 1)
    assert list(Weighing.objects.values_list("source", "source_ref")) == [("scale_device", "s-1")]
