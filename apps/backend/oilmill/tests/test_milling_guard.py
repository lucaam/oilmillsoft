"""ADM-1 guard at the start of a milling (docs/specs/amministrazione-sian-pacchetti.md §3.3
"Guardia all'avvio della molitura", ADM1-P09…P11): the only point that stops anything. With
FASCICOLO_REQUIRED the policy decides: ``warn`` (start with a warning), ``confirm`` (409
``fascicolo_required`` until a reason of 10-200 characters), ``block`` (409, not overridable).
``advance-queue`` leaves a refused partita queued in ``skipped``. A replayed 409 (Idempotency-Key)
keeps the guard's data (idempotency.ERROR_KEYS)."""

import importlib
import json
import uuid
from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.apps import apps as django_apps
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AppConfiguration,
    AuditEvent,
    CustomerCampaignProfile,
    MillingBatch,
    QueueTicket,
    UserProfile,
)
from oilmill.services import compliance
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerCampaignProfileFactory,
    CustomerFactory,
    MillingBatchFactory,
    QueueTicketFactory,
    UserFactory,
)

pytestmark = pytest.mark.django_db
ROME = ZoneInfo("Europe/Rome")
D = Decimal
Q = QueueTicket
P = CustomerCampaignProfile
SEED = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")
NOW = datetime(2026, 11, 18, 10, 0, tzinfo=ROME)
TAX_CODE = "VRDLGU70B02A662X"
NAME = "Luigi Verdi"
REASON = "Fascicolo in corso"  # 18 characters


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    SEED.seed_thresholds(django_apps, None)
    monkeypatch.setattr(timezone, "now", lambda: NOW)
    config = AppConfiguration.get_current()
    config.milling_capacity = 1
    config.save()


@pytest.fixture
def events(monkeypatch):
    sent = []
    # (event, ids): the author goes as actor_id (staff_alerts.publish), checked where it matters
    monkeypatch.setattr(compliance.staff_alerts, "publish", lambda event, actor=None, **ids: sent.append((event, ids)))
    return sent


@pytest.fixture
def tablet(client):
    user = UserFactory(role=UserProfile.ROLE_TABLET)
    client.force_login(user)
    client.user = user
    return client


def p09_partita():
    """ADM1-P09: no fascicolo, 300.00 kg loaded, a partita of 500.00 kg queued with the customer's
    yield 18.00 (forecast 90.00, total 390.00)."""
    customer = CustomerFactory(first_name="Luigi", last_name="Verdi", full_name=NAME, tax_code=TAX_CODE)
    CustomerCampaignProfileFactory(customer=customer, oil_destination=P.DESTINATION_SELF_USE,
                                   fascicolo_status=P.FASCICOLO_ABSENT, forecast_yield_percent=D("18.00"))
    done = QueueTicketFactory(customer=customer, status=Q.STATUS_COLLECTED, olives_kg=D("1800.00"))
    MillingBatchFactory(ticket=done, completed_at=NOW, oil_kg=D("300.00"), oil_liters=D("327.51"),
                        oil_density_kg_per_l=D("0.9160"), oil_measured_unit="kg")
    return QueueTicketFactory(customer=customer, status=Q.STATUS_QUEUED, olives_kg=D("500.00"))


def start(client, ticket, headers=None, **extra):
    return client.post(f"/api/v1/queue-tickets/{ticket.id}/set-status/", json.dumps({"status": "milling", **extra}),
                       content_type="application/json", **(headers or {}))


# --- ADM1-P09 confirm ---------------------------------------------------------------------------


def test_p09_without_a_reason_the_start_is_refused_and_the_partita_stays_queued(tablet, events):
    ticket = p09_partita()
    response = start(tablet, ticket, expect_status="queued")
    assert response.status_code == 409
    body = response.json()
    assert body["code"] == "fascicolo_required" and body["detail"].startswith("Fascicolo richiesto prima della molitura")
    assert {key: body[key] for key in ("reason_required", "overridable", "reason_invalid", "total_kg", "forecast_kg",
                                       "loaded_kg", "external_kg", "threshold_kg", "policy", "reason_code", "ticket_id")} == {
        "reason_required": True, "overridable": True, "reason_invalid": False, "total_kg": "390.00", "forecast_kg": "90.00",
        "loaded_kg": "300.00", "external_kg": "0.00", "threshold_kg": "350.00", "policy": "confirm",
        "reason_code": "threshold", "ticket_id": ticket.id,
    }
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_QUEUED and not MillingBatch.objects.filter(ticket=ticket).exists()
    assert not AuditEvent.objects.filter(event_type__in=["compliance.override", "queue.status_changed"]).exists()
    assert events == []


def test_p09_a_short_reason_is_refused_as_invalid(tablet):
    ticket = p09_partita()
    response = start(tablet, ticket, override_reason="  troppo  ")
    assert response.status_code == 409 and response.json()["reason_invalid"] is True
    assert start(tablet, ticket, override_reason="x" * 201).status_code == 409


def test_p09_with_a_reason_the_milling_starts_with_the_audit_and_the_staff_event(tablet, events):
    ticket = p09_partita()
    response = start(tablet, ticket, expect_status="queued", override_reason=f"  {REASON}  ")
    assert response.status_code == 200
    assert response.json()["warnings"] == [{"code": "FASCICOLO_REQUIRED", "reason": "threshold", "total_kg": "390.00",
                                            "threshold_kg": "350.00", "overridden": True}]
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_MILLING
    event = AuditEvent.objects.get(event_type="compliance.override")
    assert (event.actor, event.target_id) == (tablet.user, str(ticket.id))
    assert event.payload["reason"] == REASON
    assert {key: event.payload[key] for key in ("ticket_id", "customer_number", "codes", "total_kg", "threshold_kg", "policy")} == {
        "ticket_id": ticket.id, "customer_number": ticket.customer.customer_number, "codes": ["FASCICOLO_REQUIRED"],
        "total_kg": "390.00", "threshold_kg": "350.00", "policy": "confirm",
    }
    dumped = json.dumps([event.payload, event.before, event.after])
    assert NAME not in dumped and "Verdi" not in dumped and TAX_CODE not in dumped
    assert events == [("compliance.override", {"ticket_id": ticket.id})]


def test_the_guard_counts_the_destination_too(tablet):
    customer = CustomerFactory()
    CustomerCampaignProfileFactory(customer=customer, oil_destination=P.DESTINATION_SALE_OWN)
    ticket = QueueTicketFactory(customer=customer, status=Q.STATUS_QUEUED, olives_kg=D("50.00"))
    response = start(tablet, ticket)
    assert (response.status_code, response.json()["reason_code"]) == (409, "destination")


def test_a_customer_with_the_fascicolo_or_under_the_threshold_starts_as_before(tablet):
    ticket = p09_partita()
    P.objects.filter(customer=ticket.customer).update(fascicolo_status=P.FASCICOLO_PRESENT)
    response = start(tablet, ticket)
    assert response.status_code == 200 and "warnings" not in response.json()
    small = QueueTicketFactory(status=Q.STATUS_QUEUED, olives_kg=D("100.00"))
    QueueTicket.objects.filter(pk=ticket.pk).update(status=Q.STATUS_COMPLETED)
    assert start(tablet, small).status_code == 200
    assert not AuditEvent.objects.filter(event_type__startswith="compliance.").exists()


# --- ADM1-P10 block and warn ----------------------------------------------------------------------


def test_p10_with_block_a_reason_is_not_enough(tablet, events):
    AdminPolicyFactory(self_use_policy=AdminPolicy.SELF_USE_BLOCK)
    ticket = p09_partita()
    response = start(tablet, ticket, override_reason=REASON)
    assert response.status_code == 409
    body = response.json()
    assert (body["code"], body["overridable"], body["reason_required"], body["policy"]) == (
        "fascicolo_required", False, False, "block")
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_QUEUED and events == []
    # only the profile unblocks it
    P.objects.filter(customer=ticket.customer).update(fascicolo_status=P.FASCICOLO_VERIFIED)
    assert start(tablet, ticket).status_code == 200


def test_p10_with_warn_the_milling_starts_with_the_warning_and_its_audit(tablet, events):
    AdminPolicyFactory(self_use_policy=AdminPolicy.SELF_USE_WARN)
    ticket = p09_partita()
    response = start(tablet, ticket)
    assert response.status_code == 200
    assert response.json()["warnings"] == [{"code": "FASCICOLO_REQUIRED", "reason": "threshold", "total_kg": "390.00",
                                            "threshold_kg": "350.00"}]
    event = AuditEvent.objects.get(event_type="compliance.milling_warned")
    assert (event.actor, event.payload["ticket_id"], event.payload["policy"]) == (tablet.user, ticket.id, "warn")
    assert NAME not in json.dumps(event.payload) and events == []


# --- ADM1-P11 advance-queue -----------------------------------------------------------------------


def test_p11_advance_queue_skips_the_refused_partita_and_starts_the_next(tablet):
    refused = p09_partita()
    following = QueueTicketFactory(status=Q.STATUS_QUEUED, olives_kg=D("200.00"))
    assert refused.position < following.position
    response = tablet.post("/api/v1/queue-tickets/advance-queue/", json.dumps({}), content_type="application/json")
    assert response.status_code == 200
    body = response.json()
    assert body["skipped"] == [{"ticket_id": refused.id, "code": "fascicolo_required"}]
    assert body["started_ids"] == [following.id]
    refused.refresh_from_db()
    following.refresh_from_db()
    assert (refused.status, following.status) == (Q.STATUS_QUEUED, Q.STATUS_MILLING)
    assert not AuditEvent.objects.filter(event_type="compliance.override").exists()


def test_p11_advance_queue_with_warn_starts_it_with_its_warning(tablet):
    AdminPolicyFactory(self_use_policy=AdminPolicy.SELF_USE_WARN)
    ticket = p09_partita()
    body = tablet.post("/api/v1/queue-tickets/advance-queue/", json.dumps({}), content_type="application/json").json()
    assert body["started_ids"] == [ticket.id] and "skipped" not in body
    assert body["warnings"] == [{"ticket_id": ticket.id, "code": "FASCICOLO_REQUIRED", "reason": "threshold",
                                 "total_kg": "390.00", "threshold_kg": "350.00"}]


# --- replays (Idempotency-Key) -------------------------------------------------------------------


def test_a_replayed_refusal_keeps_the_guard_data(tablet):
    ticket = p09_partita()
    headers = {"HTTP_IDEMPOTENCY_KEY": str(uuid.uuid4())}
    first = start(tablet, ticket, headers=headers, expect_status="queued", override_reason="corto")
    assert first.status_code == 409
    replay = start(tablet, ticket, headers=headers, expect_status="queued", override_reason="corto")
    assert replay.status_code == 409 and replay["Idempotent-Replayed"] == "true"
    assert replay.json() == first.json()
    body = replay.json()
    assert (body["reason_required"], body["overridable"], body["reason_invalid"], body["total_kg"], body["forecast_kg"],
            body["threshold_kg"], body["policy"]) == (True, True, True, "390.00", "90.00", "350.00", "confirm")


def test_a_replayed_override_is_applied_once(tablet, events):
    ticket = p09_partita()
    headers = {"HTTP_IDEMPOTENCY_KEY": str(uuid.uuid4())}
    first = start(tablet, ticket, headers=headers, expect_status="queued", override_reason=REASON)
    replay = start(tablet, ticket, headers=headers, expect_status="queued", override_reason=REASON)
    assert (first.status_code, replay.status_code, replay["Idempotent-Replayed"]) == (200, 200, "true")
    assert replay.json()["warnings"] == first.json()["warnings"]
    assert AuditEvent.objects.filter(event_type="compliance.override").count() == 1 and len(events) == 1


def test_a6_without_the_threshold_the_policy_decides(tablet, events):
    """Domain review A6: without FASCICOLO_SELF_USE_MAX the guard no longer lets everything
    through. ``confirm`` asks a reason (409 threshold_missing), ``block`` refuses, ``warn`` starts
    with the warning; a producer whose group has a fascicolo starts as always."""
    from oilmill.models import RegulatoryThreshold

    RegulatoryThreshold.objects.filter(code="FASCICOLO_SELF_USE_MAX").delete()
    ticket = p09_partita()
    refused = start(tablet, ticket)
    assert refused.status_code == 409
    assert {key: refused.json()[key] for key in ("code", "reason_required", "overridable", "threshold", "policy")} == {
        "code": "threshold_missing", "reason_required": True, "overridable": True, "threshold": "FASCICOLO_SELF_USE_MAX",
        "policy": "confirm"}
    assert QueueTicket.objects.get(pk=ticket.pk).status == Q.STATUS_QUEUED
    started = start(tablet, ticket, override_reason=REASON)
    assert started.status_code == 200, started.content
    assert started.json()["warnings"][0]["code"] == "threshold_missing" and started.json()["warnings"][0]["overridden"] is True
    event = AuditEvent.objects.get(event_type="compliance.override")
    assert (event.payload["codes"], event.payload["reason"], event.payload["reason_code"]) == (["threshold_missing"], REASON, "other")
    assert events == [("compliance.override", {"ticket_id": ticket.id})]

    QueueTicket.objects.filter(status=Q.STATUS_MILLING).update(status=Q.STATUS_COMPLETED)  # the capacity is 1
    AdminPolicyFactory(self_use_policy=AdminPolicy.SELF_USE_BLOCK)
    blocked = start(tablet, p09_partita(), override_reason=REASON)
    assert (blocked.status_code, blocked.json()["code"], blocked.json()["overridable"]) == (409, "threshold_missing", False)
    AdminPolicyFactory(self_use_policy=AdminPolicy.SELF_USE_WARN)
    warned = start(tablet, p09_partita())
    assert warned.status_code == 200 and warned.json()["warnings"][0]["code"] == "threshold_missing"


def test_a6_a_producer_with_a_fascicolo_starts_without_the_threshold(tablet):
    from oilmill.models import RegulatoryThreshold

    RegulatoryThreshold.objects.filter(code="FASCICOLO_SELF_USE_MAX").delete()
    ticket = p09_partita()
    CustomerCampaignProfile.objects.filter(customer=ticket.customer).update(fascicolo_status=P.FASCICOLO_VERIFIED)
    response = start(tablet, ticket)
    assert response.status_code == 200 and "warnings" not in response.json()
