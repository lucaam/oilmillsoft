"""DomainError and the API's exception handler (oilmill.errors), with the helpers of views/common
that raise it."""

import re
import uuid

import psycopg
import pytest
from django.core.cache import cache
from django.db import OperationalError
from rest_framework.exceptions import NotFound, Throttled
from rest_framework.request import Request
from rest_framework.test import APIRequestFactory
from rest_framework.views import APIView

from oilmill.errors import DomainError
from oilmill.models import BottlingOrder, IdempotencyKey
from oilmill.services import bottling
from oilmill.services.bottling import BottlingError
from oilmill.services.queue import QueueError
from oilmill.tests import cooperative_helpers
from oilmill.tests.bottling_helpers import TL_ORDERS
from oilmill.tests.factories import CustomerFactory
from oilmill.tests.stock_helpers import R, login, post
from oilmill.views.common import flag, id_param, int_param

pytestmark = pytest.mark.django_db
factory = APIRequestFactory()


# --- the error ------------------------------------------------------------------------------------


def test_a_domain_error_is_its_status_code_detail_and_extra():
    error = DomainError(409, "stale_status", "Già cambiato.", status="queued", queue_ticket_id=7)
    assert error.status == 409 and error.code == "stale_status" and error.detail == str(error) == "Già cambiato."
    # a status keyword is data of the answer (a record's state), never the HTTP status
    assert error.as_dict() == {"detail": "Già cambiato.", "code": "stale_status", "status": "queued", "queue_ticket_id": 7}


def test_without_a_detail_the_default_of_the_class_is_given():
    assert BottlingError(400, "invalid").as_dict() == {"detail": "Operazione di confezionamento non consentita.",
                                                       "code": "invalid"}
    assert DomainError(400, "invalid").detail == "Operazione non consentita."


def test_the_errors_with_the_message_first_keep_their_signature():
    error = QueueError("Coda piena.", code="capacity_full", milling_capacity=3)
    assert isinstance(error, DomainError) and error.status == 409
    assert error.as_dict() == {"detail": "Coda piena.", "code": "capacity_full", "milling_capacity": 3}


# --- the handler ----------------------------------------------------------------------------------


class Refusing(APIView):
    authentication_classes = []
    permission_classes = []
    error = None

    def get(self, request):
        raise self.error


def test_the_handler_answers_a_raised_domain_error_and_leaves_the_rest_to_drf():
    refused = Refusing.as_view(error=DomainError(409, "has_oil", "La partita ha olio.", batch_id=5))(factory.get("/"))
    assert refused.status_code == 409
    assert refused.data == {"detail": "La partita ha olio.", "code": "has_oil", "batch_id": 5}
    missing = Refusing.as_view(error=NotFound("Non trovato."))(factory.get("/"))
    assert missing.status_code == 404 and missing.data == {"detail": "Non trovato.", "code": "not_found"}


def test_a_drf_error_raised_with_its_own_code_keeps_it():
    gone = Refusing.as_view(error=NotFound("Calendario non trovato.", code="calendar_missing"))(factory.get("/"))
    assert gone.data == {"detail": "Calendario non trovato.", "code": "calendar_missing"}


def test_every_standard_drf_error_of_the_api_carries_its_code(client, monkeypatch):
    from oilmill.throttling import LoginRateThrottle

    anonymous = client.get("/api/v1/customers/")
    assert (anonymous.status_code, anonymous.json()["code"]) == (403, "not_authenticated")
    login(client, R.ROLE_VIEWER)
    forbidden = post(client, "/api/v1/customers/", {"full_name": "Rossi"})
    assert (forbidden.status_code, forbidden.json()["code"]) == (403, "permission_denied")
    login(client, R.ROLE_OFFICE)
    missing = client.get("/api/v1/customers/999999/")
    assert (missing.status_code, missing.json()["code"]) == (404, "not_found")
    not_allowed = post(client, "/api/v1/audit-events/")
    assert (not_allowed.status_code, not_allowed.json()["code"]) == (405, "method_not_allowed")
    malformed = client.post("/api/v1/auth/login/", "{rotto", content_type="application/json")
    assert (malformed.status_code, malformed.json()["code"]) == (400, "parse_error")
    unsupported = client.post("/api/v1/auth/login/", "utente", content_type="text/plain")
    assert (unsupported.status_code, unsupported.json()["code"]) == (415, "unsupported_media_type")
    cache.clear()  # the requests above are in the login throttle's history
    monkeypatch.setattr(LoginRateThrottle, "rate", "1/min", raising=False)
    client.logout()
    post(client, "/api/v1/auth/login/", {"username": "nessuno", "password": "x"})
    throttled = post(client, "/api/v1/auth/login/", {"username": "nessuno", "password": "x"})
    assert (throttled.status_code, throttled.json()["code"]) == (429, "throttled")
    assert re.fullmatch(r"Troppe richieste: riprova tra \d+ secondi\.", throttled.json()["detail"])


def test_a_throttled_request_is_told_in_italian_when_to_retry():
    for error, detail in ((Throttled(wait=59.2), "Troppe richieste: riprova tra 60 secondi."),
                          (Throttled(wait=0.4), "Troppe richieste: riprova tra 1 secondo."),
                          (Throttled(), "Troppe richieste: riprova più tardi.")):
        response = Refusing.as_view(error=error)(factory.get("/"))
        assert (response.status_code, response.data) == (429, {"detail": detail, "code": "throttled"})


def _database_error(cause):
    error = OperationalError(str(cause))
    error.__cause__ = cause  # as Django's DatabaseErrorWrapper raises it
    return error


def test_a_deadlock_is_a_503_to_retry_and_any_other_database_error_stays_a_500(caplog):
    for cause in (psycopg.errors.DeadlockDetected("deadlock detected"),
                  psycopg.errors.SerializationFailure("could not serialize access")):
        response = Refusing.as_view(error=_database_error(cause))(factory.get("/"))
        assert (response.status_code, response.data, response.headers["Retry-After"]) == (
            503, {"detail": "Un'altra operazione ha appena cambiato gli stessi dati: riprova.", "code": "database_conflict"}, "1")
    assert [record.levelname for record in caplog.records if record.name == "oilmill.errors"] == ["WARNING", "WARNING"]
    with pytest.raises(OperationalError):
        Refusing.as_view(error=_database_error(psycopg.errors.AdminShutdown("terminating connection")))(factory.get("/"))


def test_a_deadlock_through_an_idempotent_write_is_never_stored_and_the_retry_runs(client, monkeypatch):
    login(client, R.ROLE_OFFICE)
    customer, key = CustomerFactory(), str(uuid.uuid4())
    body = {"customer_id": customer.id, "lines": []}

    def deadlocked(**_kwargs):
        raise _database_error(psycopg.errors.DeadlockDetected("deadlock detected"))

    monkeypatch.setattr(bottling, "create_order", deadlocked)
    first = post(client, TL_ORDERS, body, HTTP_IDEMPOTENCY_KEY=key)
    assert (first.status_code, first.json()["code"]) == (503, "database_conflict")
    assert not IdempotencyKey.objects.filter(key=key).exists()
    monkeypatch.undo()
    retried = post(client, TL_ORDERS, body, HTTP_IDEMPOTENCY_KEY=key)
    assert (retried.status_code, retried.json()["code"]) == (400, "lines_required")
    assert "Idempotent-Replayed" not in retried.headers


def test_the_field_errors_of_a_validation_stay_as_they_are(client):
    login(client, R.ROLE_OFFICE)
    response = post(client, "/api/v1/customers/", {"full_name": "Rossi", "tax_code": "abc"})
    assert response.status_code == 400
    body = response.json()
    assert "code" not in body and "detail" not in body
    assert isinstance(body["tax_code"], list)


def test_a_refusal_raised_through_an_idempotent_write_is_stored_and_replayed(client):
    login(client, R.ROLE_OFFICE)
    customer, key = CustomerFactory(), str(uuid.uuid4())
    body = {"customer_id": customer.id, "lines": []}
    first = post(client, TL_ORDERS, body, HTTP_IDEMPOTENCY_KEY=key)
    second = post(client, TL_ORDERS, body, HTTP_IDEMPOTENCY_KEY=key)
    assert first.status_code == second.status_code == 400
    assert first.json()["code"] == second.json()["code"] == "lines_required"
    assert "Idempotent-Replayed" not in first.headers and second.headers["Idempotent-Replayed"] == "true"
    stored = IdempotencyKey.objects.get(key=key)
    assert stored.response_status == 400 and stored.response_body["code"] == "lines_required"
    assert not BottlingOrder.objects.exists()


def test_a_domain_error_raised_by_a_view_outside_any_try_is_a_400_not_a_500(client):
    login(client, R.ROLE_OFFICE)
    response = client.get("/api/v1/finished-goods/stock/", {"article_id": "abc"})
    assert response.status_code == 400
    assert response.json() == {"detail": "article_id: un id.", "code": "invalid_parameter", "field": "article_id"}


def test_a_bad_campaign_of_the_member_statement_is_a_400_that_is_not_cached(client, monkeypatch):
    cooperative_helpers.setup(monkeypatch)
    joined = cooperative_helpers.member()
    login(client, R.ROLE_ADMIN)
    response = client.get(f"/api/v1/cooperative/members/{joined.id}/statement/", {"campaign_id": "abc"})
    assert response.status_code == 400 and response["Cache-Control"] == "no-store"
    assert response.json() == {"detail": "Parametro non valido: campaign_id.", "code": "invalid_parameter",
                               "field": "campaign_id"}


# --- the query parameters of views/common ---------------------------------------------------------


def _request(query):
    return Request(factory.get("/", query))


def test_int_param_and_id_param_refuse_what_is_not_a_number_with_a_400():
    assert int_param(_request({"page": "3"}), "page") == 3
    assert int_param(_request({}), "page") is None and int_param(_request({"page": ""}), "page") is None
    with pytest.raises(DomainError) as refused:
        int_param(_request({"page": "tre"}), "page")
    assert refused.value.status == 400
    assert refused.value.as_dict() == {"detail": "Parametro non valido: page.", "code": "invalid_parameter", "field": "page"}
    assert id_param(_request({"customer_id": " 12 "}), "customer_id") == 12
    assert id_param(_request({}), "customer_id") is None
    for raw in ("0", "-4", "abc"):
        with pytest.raises(DomainError) as refused:
            id_param(_request({"customer_id": raw}), "customer_id")
        assert refused.value.as_dict() == {"detail": "customer_id: un id.", "code": "invalid_parameter",
                                           "field": "customer_id"}


def test_flag_reads_the_usual_true_values_and_a_default():
    for raw in ("1", "true", "YES", " on "):
        assert flag(_request({"active": raw}), "active") is True
    for raw in ("0", "false", "no", "off", "x"):
        assert flag(_request({"active": raw}), "active") is False
    assert flag(_request({}), "active") is False
    assert flag(_request({"active": ""}), "active", default=True) is True


@pytest.mark.parametrize("url, name", [
    ("/api/v1/byproducts/sales/", "date_from"),
    ("/api/v1/byproducts/report/", "date_to"),
    ("/api/v1/einvoices/", "date_from"),
    ("/api/v1/einvoices/code-tables/", "date"),
    ("/api/v1/haccp/entries/", "date_to"),
    ("/api/v1/haccp/temperatures/", "date_from"),
    ("/api/v1/purchases/contracts/", "active_on"),
    ("/api/v1/purchases/intakes/", "date_to"),
    ("/api/v1/retail/sales/", "date"),
    ("/api/v1/retail/closes/", "date_from"),
    ("/api/v1/retail/day/", "date"),
    ("/api/v1/retail/s0/", "date_to"),
])
def test_a_date_query_parameter_that_is_not_iso_is_a_400_invalid_date_with_its_field(client, url, name):
    answer = login(client, R.ROLE_SUPERUSER).get(f"{url}?{name}=31/12/2026")
    assert (answer.status_code, answer.json()["code"], answer.json()["field"]) == (400, "invalid_date", name)
