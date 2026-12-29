"""The domain review of wave E, ADM-1 (docs/specs/amministrazione-revisione-ondata-e.md, A1-A12):
the molenda of a producer without a fascicolo, the cumulative four eyes, the correction across
the threshold, the oil locked at the completion, the CUAA group's state, the guard without the
threshold and with a prudent yield, the structured reasons and the carried fascicolo, the last
weighings of the previous campaign, the customer's transport document, the monthly registration
of the mixed destination. Time fixed on 18/11/2026 10:00 Europe/Rome; kg compared as strings."""

import importlib
import json
from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.apps import apps as django_apps
from django.test import Client
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AppConfiguration,
    AuditEvent,
    Campaign,
    CustomerCampaignProfile,
    MillingBatch,
    OilCorrection,
    OilSettlement,
    QueueTicket,
    UserProfile,
)
from oilmill.services import compliance
from oilmill.tests import stock_helpers
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerCampaignProfileFactory,
    CustomerFactory,
    MillingBatchFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db
ROME = ZoneInfo("Europe/Rome")
D = Decimal
Q = QueueTicket
P = CustomerCampaignProfile
R = UserProfile
SEED = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")
NOW = datetime(2026, 11, 18, 10, 0, tzinfo=ROME)
TAX_CODE = "BNCLRA80A41H501Z"
NAME = "Laura Bianchi"
REASON = "Rilettura del contatore della centrifuga"


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    SEED.seed_thresholds(django_apps, None)
    monkeypatch.setattr(timezone, "now", lambda: NOW)
    config = AppConfiguration.get_current()
    config.milling_capacity = 3
    config.save()


@pytest.fixture
def events(monkeypatch):
    sent = []
    monkeypatch.setattr(compliance.staff_alerts, "publish", lambda event, actor=None, **ids: sent.append((event, ids)))
    return sent


def login(role):
    client = Client()
    user = UserFactory(role=role)
    client.force_login(user)
    client.user = user
    return client


def post(client, url, body=None):
    return client.post(url, json.dumps(body or {}), content_type="application/json")


def producer(fascicolo=None, *, tax_code=None, destination=P.DESTINATION_SELF_USE, campaign=None, **fields):
    """A customer with (``fascicolo`` not None) a profile of ``campaign`` (default the current)."""
    customer = CustomerFactory(full_name=NAME, tax_code=tax_code or "", **fields)
    if fascicolo is not None:
        CustomerCampaignProfileFactory(customer=customer, fascicolo_status=fascicolo, oil_destination=destination,
                                       campaign=campaign or Campaign.current())
    return customer


def milled(customer, kg="37.79", *, liters="41.25", olives="275.00", completed_at=None, status=Q.STATUS_COMPLETED):
    ticket = QueueTicketFactory(customer=customer, status=status, olives_kg=D(olives))
    return MillingBatchFactory(ticket=ticket, completed_at=completed_at or NOW, oil_kg=D(kg), oil_liters=D(liters),
                               oil_density_kg_per_l=D("0.9160"), oil_measured_unit="kg")


def start(client, ticket, **extra):
    return post(client, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling", **extra})


def codes(position):
    return [code["code"] for code in position.codes]


# --- A1: the molenda of a producer without a fascicolo --------------------------------------------


def _deliver(client, ticket, **body):
    return post(client, f"/api/v1/queue-tickets/{ticket.id}/delivery/", {"payment_mode": "oil", **body})


def test_a1_the_molenda_without_a_fascicolo_is_confirmed_only_with_a_structured_reason(events):
    stock_helpers.price_list()  # molenda at 10 %
    storage = stock_helpers.tank()
    customer = producer(P.FASCICOLO_ABSENT, tax_code=TAX_CODE)
    ticket, _batch = stock_helpers.milled(customer=customer)
    office = login(R.ROLE_OFFICE)

    asked = _deliver(office, ticket, tank_id=storage.id, acknowledge=["FASCICOLO_NO_SALE"])
    assert (asked.status_code, asked.json()["code"]) == (409, "confirmation_required")
    (warning,) = [item for item in asked.json()["warnings"] if item["code"] == "FASCICOLO_NO_SALE"]
    assert {key: warning[key] for key in ("reason_required", "reason_codes", "policy", "kind", "campaign_id")} == {
        "reason_required": True, "reason_codes": ["caa_pending", "sian_verified", "other"], "policy": "confirm",
        "kind": "molenda", "campaign_id": Campaign.current().id}
    for invalid in ({"reason_code": "caa_pending"}, {"reason_code": "caa_pending", "reason_date": "2026-11-19"},
                    {"reason_code": "other", "reason": "breve"}, {"reason_code": "guessed"}):
        refused = _deliver(office, ticket, tank_id=storage.id, confirmations=[{"code": "FASCICOLO_NO_SALE", **invalid}])
        assert refused.status_code == 409, invalid
        assert [item.get("reason_invalid") for item in refused.json()["warnings"] if item["code"] == "FASCICOLO_NO_SALE"] == [True]
    assert not OilSettlement.objects.exists() and not AuditEvent.objects.filter(event_type="compliance.override").exists()

    done = _deliver(office, ticket, tank_id=storage.id,
                    confirmations=[{"code": "FASCICOLO_NO_SALE", "reason_code": "caa_pending", "reason_date": "2026-11-15"}])
    assert done.status_code == 201, done.content
    settlement = OilSettlement.objects.get(ticket=ticket)
    override = AuditEvent.objects.get(event_type="compliance.override")
    assert override.actor == office.user and override.target_id == str(ticket.id)
    assert {key: override.payload[key] for key in ("codes", "kind", "policy", "reason_code", "reason_date", "reason",
                                                    "settlement_id", "molenda_kg", "customer_number")} == {
        "codes": ["FASCICOLO_NO_SALE"], "kind": "molenda", "policy": "confirm", "reason_code": "caa_pending",
        "reason_date": "2026-11-15", "reason": "Fascicolo in costituzione presso il CAA (dal 15/11/2026)",
        "settlement_id": settlement.id, "molenda_kg": "3.78", "customer_number": customer.customer_number}
    recorded = AuditEvent.objects.get(event_type="delivery.recorded")
    assert recorded.payload["confirmation_reason_codes"] == {"FASCICOLO_NO_SALE": "caa_pending"}
    dump = json.dumps([override.payload, recorded.payload])
    assert NAME not in dump and TAX_CODE not in dump
    assert ("compliance.override", {"ticket_id": ticket.id}) in events


def test_a1_with_the_block_policy_the_molenda_is_refused_and_cash_still_delivers():
    AdminPolicyFactory(self_use_policy=AdminPolicy.SELF_USE_BLOCK)
    stock_helpers.price_list()
    storage = stock_helpers.tank()
    ticket, _batch = stock_helpers.milled(customer=producer(P.FASCICOLO_UNKNOWN))
    office = login(R.ROLE_OFFICE)
    preview = office.get(f"/api/v1/queue-tickets/{ticket.id}/delivery/preview/", {"payment": "oil", "tank_id": storage.id})
    assert (preview.status_code, preview.json()["code"], preview.json()["overridable"]) == (409, "fascicolo_no_sale", False)
    refused = _deliver(office, ticket, tank_id=storage.id,
                       confirmations=[{"code": "FASCICOLO_NO_SALE", "reason_code": "sian_verified"}])
    assert (refused.status_code, refused.json()["code"]) == (409, "fascicolo_no_sale")
    assert not OilSettlement.objects.exists()
    cash = post(office, f"/api/v1/queue-tickets/{ticket.id}/delivery/", {"payment_mode": "cash"})
    assert cash.status_code == 201, cash.content


def test_a1_with_the_warn_policy_an_acknowledgement_is_enough():
    AdminPolicyFactory(self_use_policy=AdminPolicy.SELF_USE_WARN)
    stock_helpers.price_list()
    storage = stock_helpers.tank()
    ticket, _batch = stock_helpers.milled(customer=producer(P.FASCICOLO_ABSENT))
    office = login(R.ROLE_OFFICE)
    asked = _deliver(office, ticket, tank_id=storage.id)
    (warning,) = [item for item in asked.json()["warnings"] if item["code"] == "FASCICOLO_NO_SALE"]
    assert "reason_required" not in warning and warning["policy"] == "warn"
    done = _deliver(office, ticket, tank_id=storage.id, acknowledge=["FASCICOLO_NO_SALE"])
    assert done.status_code == 201 and not AuditEvent.objects.filter(event_type="compliance.override").exists()


def test_a1_the_fascicolo_is_the_cuaa_groups_in_the_campaign_of_the_milling():
    """A member of the group with the fascicolo is enough; the campaign is the milling's, not
    today's (Campaign.for_date(batch.completed_at))."""
    alone = producer(P.FASCICOLO_UNKNOWN, tax_code=TAX_CODE)
    twin = producer(P.FASCICOLO_PRESENT, tax_code=TAX_CODE)
    current = Campaign.current()
    assert "FASCICOLO_NO_SALE" not in [a["code"] for a in compliance.advisories_for_oil_transfer(alone, kind="molenda")]
    assert twin.id != alone.id
    # the oil of a milling completed in June 2026 counts in 2025/26, where nobody had a fascicolo
    june = datetime(2026, 6, 20, 18, 0, tzinfo=ROME)
    batch = milled(alone, completed_at=june)
    previous = compliance.batch_campaign(batch)
    assert (previous.label, current.label) == ("2025/26", "2026/27")
    advisories = compliance.advisories_for_oil_transfer(alone, kind="molenda", campaign=previous)
    assert [(a["code"], a["campaign_id"]) for a in advisories if a["code"] == "FASCICOLO_NO_SALE"] == [
        ("FASCICOLO_NO_SALE", previous.id)]


def test_a1_the_milling_start_warns_when_the_price_list_has_a_molenda():
    tablet = login(R.ROLE_TABLET)
    without = QueueTicketFactory(customer=producer(P.FASCICOLO_ABSENT), status=Q.STATUS_QUEUED, olives_kg=D("100.00"))
    first = start(tablet, without)
    assert first.status_code == 200 and "warnings" not in first.json()  # no price list, no molenda
    stock_helpers.price_list()
    ticket = QueueTicketFactory(customer=producer(P.FASCICOLO_ABSENT), status=Q.STATUS_QUEUED, olives_kg=D("100.00"))
    response = start(tablet, ticket)
    assert response.status_code == 200, response.content
    assert response.json()["warnings"] == [{"code": "MOLENDA_WITHOUT_FASCICOLO", "severity": "warning", "ticket_id": ticket.id,
                                            "policy": "confirm", "molenda_mode": "percent"}]
    assert QueueTicket.objects.get(pk=ticket.pk).status == Q.STATUS_MILLING
    verified = QueueTicketFactory(customer=producer(P.FASCICOLO_VERIFIED), status=Q.STATUS_QUEUED, olives_kg=D("100.00"))
    assert "warnings" not in start(tablet, verified).json()


def test_a1_advance_queue_lists_the_molenda_warning_of_a_started_partita():
    stock_helpers.price_list()
    ticket = QueueTicketFactory(customer=producer(P.FASCICOLO_ABSENT), status=Q.STATUS_QUEUED, olives_kg=D("100.00"))
    body = post(login(R.ROLE_TABLET), "/api/v1/queue-tickets/advance-queue/").json()
    assert body["started_ids"] == [ticket.id]
    assert [(item["ticket_id"], item["code"]) for item in body["warnings"]] == [(ticket.id, "MOLENDA_WITHOUT_FASCICOLO")]


# --- A2 and A3: the four eyes of the corrections --------------------------------------------------


def correct(client, batch, **body):
    return post(client, f"/api/v1/milling-batches/{batch.id}/oil-corrections/", {"reason": REASON, **body})


def test_a2_small_corrections_add_up_against_the_oil_measured_at_the_completion():
    admin = login(R.ROLE_ADMIN)
    batch = milled(producer(P.FASCICOLO_PRESENT))  # 37.79 kg
    first = correct(admin, batch, oil_kg="37.30")  # 1.30 %
    assert (first.status_code, first.json()["applied"]) == (201, True)
    assert (first.json()["correction"]["baseline_kg"], first.json()["correction"]["cumulative_deviation_percent"]) == ("37.79", "1.30")
    second = correct(admin, batch, oil_kg="36.80")  # 1.34 % from 37.30, 2.62 % from 37.79
    body = second.json()["correction"]
    assert (second.status_code, second.json()["applied"], body["status"]) == (201, False, "pending")
    assert (body["deviation_percent"], body["cumulative_deviation_percent"], body["baseline_kg"]) == ("1.34", "2.62", "37.79")
    assert body["requires_second_approval"] is True
    assert MillingBatch.objects.get(pk=batch.pk).oil_kg == D("37.30")  # the pending one waits
    event = AuditEvent.objects.filter(event_type="oil_correction.requested").latest("id")
    assert (event.payload["cumulative_deviation_percent"], event.payload["requires_second_approval"]) == ("2.62", True)


def test_a2_a_single_step_above_the_threshold_still_needs_the_second_user():
    """Back to the measured oil after an approved correction: 0 % cumulative, 3.65 % in one step."""
    batch = milled(producer(P.FASCICOLO_PRESENT))
    requester, approver = login(R.ROLE_ADMIN), login(R.ROLE_SUPERUSER)
    pending = correct(requester, batch, oil_kg="36.46").json()["correction"]  # 3.52 %
    assert post(approver, f"/api/v1/oil-corrections/{pending['id']}/approve/").status_code == 200
    back = correct(requester, batch, oil_kg="37.79").json()
    assert (back["applied"], back["correction"]["cumulative_deviation_percent"], back["correction"]["deviation_percent"]) == (
        False, "0.00", "3.65")


def test_a2_the_baseline_ignores_the_corrections_that_were_not_applied():
    batch = milled(producer(P.FASCICOLO_PRESENT))
    admin = login(R.ROLE_ADMIN)
    pending = correct(admin, batch, oil_kg="36.46").json()["correction"]
    post(admin, f"/api/v1/oil-corrections/{pending['id']}/cancel/", {"reason": "Inserita per errore"})
    AdminPolicyFactory(oil_edit_lock=AdminPolicy.OIL_LOCK_DELIVERY)
    patched = login(R.ROLE_TABLET).patch(f"/api/v1/milling-batches/{batch.id}/", json.dumps({"oil_kg": "38.00"}),
                                         content_type="application/json")
    assert patched.status_code == 200  # a free edit before the lock, policy delivery
    after = correct(admin, batch, oil_kg="37.80").json()["correction"]
    assert (after["baseline_kg"], after["cumulative_deviation_percent"]) == ("38.00", "0.53")


@pytest.mark.parametrize(("before", "after", "four_eyes"), [
    ("349.00", "351.00", "2.00"),  # up across 350, 0.57 %
    ("352.00", "349.50", "2.00"),  # down across 350, 0.71 %
    ("349.00", "351.00", None),  # never four eyes by percentage: the crossing still needs them
])
def test_a3_a_correction_across_the_fascicolo_threshold_needs_two_users(events, before, after, four_eyes):
    AdminPolicyFactory(oil_correction_four_eyes_percent=D(four_eyes) if four_eyes else None)
    customer = producer(P.FASCICOLO_ABSENT, tax_code=TAX_CODE)
    batch = milled(customer, kg=before, liters=str((D(before) / D("0.916")).quantize(D("0.01"))), olives="2000.00")
    response = correct(login(R.ROLE_ADMIN), batch, oil_kg=after)
    assert response.status_code == 201, response.content
    body = response.json()["correction"]
    assert (response.json()["applied"], body["crosses_fascicolo_threshold"], body["requires_second_approval"]) == (False, True, True)
    event = AuditEvent.objects.get(event_type="oil_correction.requested")
    assert (event.payload["crosses_fascicolo_threshold"], event.payload["total_before_kg"], event.payload["total_after_kg"],
            event.payload["threshold_kg"]) == (True, before, str(D(after)), "350.00")
    assert ("oil_correction.threshold_crossed", {"id": body["id"], "batch_id": batch.id, "ticket_id": batch.ticket_id,
                                                  "customer_id": customer.id}) in events
    assert NAME not in json.dumps(event.payload) and TAX_CODE not in json.dumps(event.payload)


def test_a3_no_crossing_with_a_fascicolo_or_within_the_same_side():
    with_fascicolo = milled(producer(P.FASCICOLO_PRESENT), kg="349.00", liters="381.00", olives="2000.00")
    same_side = milled(producer(P.FASCICOLO_ABSENT), kg="340.00", liters="371.18", olives="2000.00")
    admin = login(R.ROLE_ADMIN)
    for batch, value in ((with_fascicolo, "351.00"), (same_side, "345.00")):
        response = correct(admin, batch, oil_kg=value).json()
        assert (response["applied"], response["correction"]["crosses_fascicolo_threshold"]) == (True, False)


# --- A4: the oil locked at the completion ----------------------------------------------------------


def _patch_oil(batch, **body):
    return login(R.ROLE_TABLET).patch(f"/api/v1/milling-batches/{batch.id}/", json.dumps(body), content_type="application/json")


def test_a4_by_default_the_oil_of_a_completed_milling_changes_only_through_a_correction():
    assert AdminPolicy.get_current().oil_edit_lock == AdminPolicy.OIL_LOCK_COMPLETION
    batch = milled(producer(P.FASCICOLO_PRESENT))
    refused = _patch_oil(batch, oil_liters="40.00")
    assert (refused.status_code, refused.json()["code"]) == (409, "oil_locked")
    reopened = start(login(R.ROLE_TABLET), batch.ticket)
    assert (reopened.status_code, reopened.json()["code"]) == (409, "oil_locked")
    assert correct(login(R.ROLE_ADMIN), batch, oil_liters="40.65").json()["applied"] is True


def test_a4_a_completion_with_its_oil_is_not_undoable_under_the_lock():
    """The header's undo of a completion would reopen a locked oil: the set-status says
    ``undoable: false`` and the event refuses the undo; without oil, or with the policy
    ``delivery``, it stays undoable."""
    tablet = login(R.ROLE_TABLET)

    def complete(**oil):
        ticket = QueueTicketFactory(customer=producer(P.FASCICOLO_PRESENT), status=Q.STATUS_MILLING, olives_kg=D("275.00"))
        MillingBatchFactory(ticket=ticket)
        return post(tablet, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "completed", "destination": "t0a", **oil})

    locked = complete(oil_liters="41.25")
    assert (locked.status_code, locked.json()["undoable"]) == (200, False)
    undo = post(tablet, "/api/v1/queue-tickets/undo/", {"event_id": locked.json()["event_id"]})
    assert (undo.status_code, undo.json()["code"]) == (400, "not_undoable")
    assert complete().json()["undoable"] is True  # no oil yet: nothing to protect
    AdminPolicyFactory(oil_edit_lock=AdminPolicy.OIL_LOCK_DELIVERY)
    assert complete(oil_liters="41.25").json()["undoable"] is True


def test_a4_a_milling_completed_without_oil_still_gets_its_first_measure():
    ticket = QueueTicketFactory(customer=producer(P.FASCICOLO_PRESENT), status=Q.STATUS_COMPLETED, olives_kg=D("275.00"))
    batch = MillingBatchFactory(ticket=ticket, completed_at=NOW)
    first = _patch_oil(batch, oil_liters="41.25")
    assert first.status_code == 200, first.content
    again = _patch_oil(batch, oil_liters="40.00")
    assert (again.status_code, again.json()["code"]) == (409, "oil_locked")
    empty = MillingBatchFactory(ticket=QueueTicketFactory(status=Q.STATUS_COMPLETED), completed_at=NOW)
    assert start(login(R.ROLE_TABLET), empty.ticket).status_code == 200  # nothing to protect: reopened


# --- A5: the state of the CUAA group ----------------------------------------------------------------


def test_a5_one_member_with_the_fascicolo_is_enough_and_the_conflict_is_shown():
    absent = producer(P.FASCICOLO_ABSENT, tax_code=TAX_CODE)
    present = producer(P.FASCICOLO_PRESENT, tax_code=TAX_CODE)
    milled(absent, kg="400.00", liters="436.68", olives="2000.00")
    position = compliance.evaluate(absent.id)
    assert (position.status, position.fascicolo_ok, position.group_size) == ("green", True, 2)
    assert {"code": "COMPLIANCE_PROFILE_CONFLICT", "severity": "warning", "fields": ["fascicolo_status"]} in position.codes
    assert "FASCICOLO_REQUIRED" not in codes(position)
    body = login(R.ROLE_OFFICE).get(f"/api/v1/customers/{absent.id}/compliance/").json()["evaluation"]
    assert [(member["customer_id"], member["fascicolo_status"], member["fascicolo_ok"], member["loaded_kg"])
            for member in body["members"]] == [(absent.id, "absent", False, "400.00"), (present.id, "present", True, "0.00")]
    assert body["group_key"] == absent.customer_number
    assert TAX_CODE not in json.dumps(body)


def test_a5_the_most_restrictive_destination_of_the_group_applies():
    self_use = producer(P.FASCICOLO_ABSENT, tax_code=TAX_CODE)
    producer(P.FASCICOLO_UNKNOWN, tax_code=TAX_CODE, destination=P.DESTINATION_SALE_OWN)
    milled(self_use, kg="10.00", liters="10.92")
    position = compliance.evaluate(self_use.id)
    assert (position.status, position.required_reason, position.group_destination, position.oil_destination) == (
        "red", "destination", "sale_own", "self_use")
    assert "CUSTOMER_REGISTER_REQUIRED" in codes(position)
    assert {"code": "COMPLIANCE_PROFILE_CONFLICT", "severity": "warning", "fields": ["oil_destination"]} in position.codes


# --- A7: the guard's prudent yield ------------------------------------------------------------------


def test_a7_the_guard_never_uses_a_manual_yield_below_the_history():
    """Loaded 210.00 (20 % and 22 %), a partita of 1000.00 kg queued, the customer's yield 10 %:
    the view forecasts 100.00 (310.00, yellow, with forecast_below_history), the guard 220.00
    (430.00, above 350)."""
    customer = producer(P.FASCICOLO_ABSENT)
    P.objects.filter(customer=customer).update(forecast_yield_percent=D("10.00"))
    milled(customer, kg="100.00", liters="109.17", olives="500.00")
    milled(customer, kg="110.00", liters="120.09", olives="500.00")
    ticket = QueueTicketFactory(customer=customer, status=Q.STATUS_QUEUED, olives_kg=D("1000.00"))
    position = compliance.evaluate(customer.id)
    assert (str(position.forecast_kg), str(position.total_kg), position.status) == ("100.00", "310.00", "yellow")
    assert position.warnings[0]["code"] == "forecast_below_history"
    refused = start(login(R.ROLE_TABLET), ticket)
    assert (refused.status_code, refused.json()["code"]) == (409, "fascicolo_required")
    assert (refused.json()["forecast_kg"], refused.json()["total_kg"], refused.json()["forecast_yield_percent"]) == (
        "220.00", "430.00", "22.00")


# --- A8: structured reasons and the fascicolo carried over -------------------------------------------


def test_a8_the_structured_reasons():
    parse = compliance.structured_reason
    assert parse(None) == (None, False) and parse({}) == (None, False) and parse("   ") == (None, False)
    assert parse("Fascicolo in corso") == ({"reason_code": "other", "reason_date": None, "note": "Fascicolo in corso",
                                           "reason": "Fascicolo in corso"}, True)
    assert parse({"reason_code": "sian_verified"})[0]["reason"] == "Fascicolo verificato sul SIAN"
    caa = parse({"reason_code": "caa_pending", "reason_date": "2026-11-15", "reason": "CAA di Andria"})[0]
    assert (caa["reason_date"], caa["reason"]) == ("2026-11-15", "Fascicolo in costituzione presso il CAA (dal 15/11/2026): CAA di Andria")
    for invalid in ({"reason_code": "caa_pending"}, {"reason_code": "caa_pending", "reason_date": "2026-11-19"},
                    {"reason_code": "caa_pending", "reason_date": "2025-11-17"}, {"reason_code": "caa_pending", "reason_date": "ieri"},
                    {"reason_code": "other"}, {"reason_code": "other", "reason": "breve"}, {"reason_code": "nope"},
                    {"reason_code": "sian_verified", "reason": "x" * 201}):
        assert parse(invalid) == (None, True), invalid


def test_a8_the_guard_takes_a_structured_reason(events):
    customer = producer(P.FASCICOLO_ABSENT, destination=P.DESTINATION_SALE_OWN)
    ticket = QueueTicketFactory(customer=customer, status=Q.STATUS_QUEUED, olives_kg=D("100.00"))
    tablet = login(R.ROLE_TABLET)
    missing_date = start(tablet, ticket, override_reason_code="caa_pending")
    assert (missing_date.status_code, missing_date.json()["reason_invalid"], missing_date.json()["reason_codes"]) == (
        409, True, ["caa_pending", "sian_verified", "other"])
    started = start(tablet, ticket, override_reason_code="caa_pending", override_reason_date="2026-11-10")
    assert started.status_code == 200, started.content
    event = AuditEvent.objects.get(event_type="compliance.override")
    assert (event.payload["reason_code"], event.payload["reason_date"], event.payload["reason"]) == (
        "caa_pending", "2026-11-10", "Fascicolo in costituzione presso il CAA (dal 10/11/2026)")


def test_a8_a_fascicolo_of_the_previous_campaign_carries_over_to_be_confirmed_again():
    previous = Campaign.for_date(date(2026, 3, 1))
    customer = producer(P.FASCICOLO_PRESENT, campaign=previous)
    P.objects.filter(customer=customer).update(fascicolo_checked_on=date(2025, 10, 2))
    milled(customer, kg="400.00", liters="436.68", olives="2000.00")
    position = compliance.evaluate(customer.id)
    assert (position.fascicolo_status, position.fascicolo_ok, position.status) == ("to_reconfirm", True, "green")
    assert codes(position) == ["FASCICOLO_TO_RECONFIRM"] and not position.has_profile
    office = login(R.ROLE_OFFICE)
    url = f"/api/v1/customers/{customer.id}/compliance/"
    body = office.get(url).json()
    assert (body["profile"]["exists"], body["profile"]["fascicolo_status"], body["profile"]["fascicolo_checked_on"]) == (
        False, "to_reconfirm", "2025-10-02")
    # a user never sets it: only kept as it is (the whole form sent back)
    stranger = producer(P.FASCICOLO_ABSENT)
    refused = office.patch(f"/api/v1/customers/{stranger.id}/compliance/", json.dumps({"fascicolo_status": "to_reconfirm"}),
                           content_type="application/json")
    assert (refused.status_code, list(refused.json()["errors"])) == (400, ["fascicolo_status"])
    # the profile of the new campaign starts from it: saving the destination keeps it to be confirmed
    saved = office.patch(url, json.dumps({"oil_destination": "self_use", "fascicolo_status": "to_reconfirm"}),
                         content_type="application/json")
    assert saved.status_code == 200
    profile = P.objects.get(customer=customer, campaign=Campaign.current())
    assert (profile.fascicolo_status, profile.fascicolo_checked_on) == ("to_reconfirm", date(2025, 10, 2))
    assert saved.json()["evaluation"]["fascicolo_carried_over"] is True
    confirmed = office.patch(url, json.dumps({"fascicolo_status": "verified", "fascicolo_checked_on": "2026-11-18"}),
                             content_type="application/json")
    assert confirmed.json()["evaluation"]["codes"] == []


def test_a8_an_absent_fascicolo_or_one_never_confirmed_does_not_carry_over():
    previous = Campaign.for_date(date(2026, 3, 1))
    absent = producer(P.FASCICOLO_ABSENT, campaign=previous)
    chained = producer(P.FASCICOLO_TO_RECONFIRM, campaign=previous)
    for customer in (absent, chained):
        assert compliance.evaluate(customer.id).fascicolo_status == "unknown"


# --- A9: the last weighings of the previous campaign -------------------------------------------------


def test_a9_free_weighings_of_the_previous_campaigns_last_days_are_forecast():
    customer = producer(P.FASCICOLO_ABSENT)
    WeighingFactory(customer=customer, occurred_at=datetime(2026, 6, 15, 9, 0, tzinfo=ROME), net_kg=D("1000.000"))
    WeighingFactory(customer=customer, occurred_at=datetime(2026, 5, 1, 9, 0, tzinfo=ROME), net_kg=D("1000.000"))
    assert str(compliance.evaluate(customer.id).forecast_kg) == "200.00"  # the June one only, at 20 %
    AdminPolicyFactory(self_use_previous_weighings_days=0)
    assert str(compliance.evaluate(customer.id).forecast_kg) == "0.00"
    admin = login(R.ROLE_ADMIN)
    url = "/api/v1/admin-policy/compliance/"
    changed = admin.patch(url, json.dumps({"self_use_previous_weighings_days": 61}), content_type="application/json")
    assert (changed.status_code, changed.json()["self_use_previous_weighings_days"]) == (200, 61)  # from 1 May
    assert str(compliance.evaluate(customer.id).forecast_kg) == "400.00"
    for bad in (-1, 121, "30", True):
        refused = admin.patch(url, json.dumps({"self_use_previous_weighings_days": bad}), content_type="application/json")
        assert (refused.status_code, list(refused.json()["errors"])) == (400, ["self_use_previous_weighings_days"]), bad


# --- A10: the customer's transport document ----------------------------------------------------------


def test_a10_the_document_never_follows_the_weighing_and_an_old_one_is_flagged():
    office = login(R.ROLE_OFFICE)
    weighing = WeighingFactory(is_validated=True, occurred_at=datetime(2026, 11, 16, 9, 0, tzinfo=ROME))
    url = f"/api/v1/weighings/{weighing.id}/customer-document/"

    def put(day):
        return office.put(url, json.dumps({"number": "DDT 7", "date": day}), content_type="application/json")

    after = put("2026-11-17")
    assert (after.status_code, after.json()["code"], list(after.json()["errors"])) == (400, "invalid_document", ["date"])
    same_day = put("2026-11-16")
    assert same_day.status_code == 200 and "warnings" not in same_day.json()
    assert "warnings" not in put("2026-11-13").json()  # 3 days before
    early = put("2026-11-12")
    assert (early.status_code, early.json()["warnings"]) == (200, [{"code": "document_date_early", "severity": "warning", "days": 4}])


# --- A11: the monthly registration of the mixed destination -----------------------------------------


def test_a11_the_monthly_registration_also_for_the_mixed_destination():
    customer = producer(P.FASCICOLO_PRESENT, destination=P.DESTINATION_MIXED)
    milled(customer, kg="700.01", liters="764.20", olives="4000.00")
    assert "MONTHLY_REGISTRATION_EXCEEDED" in codes(compliance.evaluate(customer.id))
    other = producer(P.FASCICOLO_PRESENT, destination=P.DESTINATION_SOLD_TO_MILL)
    milled(other, kg="700.01", liters="764.20", olives="4000.00")
    assert "MONTHLY_REGISTRATION_EXCEEDED" not in codes(compliance.evaluate(other.id))


def test_a3_a_pending_correction_across_the_threshold_does_not_count_yet():
    """A3 with the rule of ADM-1: a pending correction never counts in the totals."""
    batch = milled(producer(P.FASCICOLO_ABSENT), kg="349.00", liters="381.00", olives="2000.00")
    correct(login(R.ROLE_ADMIN), batch, oil_kg="351.00")
    assert OilCorrection.objects.get().status == OilCorrection.STATUS_PENDING
    assert str(compliance.evaluate(batch.ticket.customer_id).loaded_kg) == "349.00"
