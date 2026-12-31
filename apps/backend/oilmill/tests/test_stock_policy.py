"""The domain review of wave E, F6+ADM-2 (docs/specs/amministrazione-revisione-ondata-e.md, B1,
B3-B5, B7) and the data migrations of the round (0072-0074): the tank of the molenda required
by default, the SIAN term from its threshold (with the exemption of the areas without
broadband), the real date of deliveries, transfers and losses, the tank's qualification after a
mix of provenance, the molenda in kg of oil per quintal of olives. Time fixed on 18/11/2026 10:00
Europe/Rome; kg compared as strings."""

import importlib
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.apps import apps as django_apps
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    CustomerCampaignProfile,
    MillingBatch,
    OilSettlement,
    PriceList,
    TankMovement,
    UserProfile,
)
from oilmill.services import stock
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerCampaignProfileFactory,
    CustomerFactory,
    RegulatoryThresholdFactory,
    UserFactory,
    WeighingFactory,
)
from oilmill.tests.stock_helpers import D, Q, R, balance, login, milled, post, price_list, t0b, tank

pytestmark = pytest.mark.django_db
ROME = ZoneInfo("Europe/Rome")
TM = TankMovement
NOW = datetime(2026, 11, 18, 10, 0, tzinfo=ROME)
SEED = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")
SEED_NO_BROADBAND = importlib.import_module("oilmill.migrations.0072_seed_sian_reg_days_no_broadband")
PRUDENT_DEFAULTS = importlib.import_module("oilmill.migrations.0073_policy_prudent_defaults")
PREFERENCE = importlib.import_module("oilmill.migrations.0074_threshold_crossed_preference")
WITHDRAWALS = "/api/v1/stock/withdrawals/"
REASON = "Registrato in ritardo dall'ufficio"
CONVENTIONAL = {"is_organic": False, "certification": "", "certification_name": ""}


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    SEED.seed_thresholds(django_apps, None)
    SEED_NO_BROADBAND.seed(django_apps, None)
    monkeypatch.setattr(timezone, "now", lambda: NOW)


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


def producer():
    """A customer with the fascicolo (no ADM-1 confirmation in the way)."""
    customer = CustomerFactory()
    CustomerCampaignProfileFactory(customer=customer, fascicolo_status=CustomerCampaignProfile.FASCICOLO_PRESENT)
    return customer


def _opening(storage, owner, kg, *, days_ago=30):
    movement, _warnings = stock.opening_balance(tank=storage, owner=owner, kg=D(kg), reason="Giacenza di avvio del registro",
                                                actor=None)
    TM.objects.filter(pk=movement.pk).update(moved_at=NOW - timedelta(days=days_ago))
    return movement


def _day(days_ago):
    return (NOW.date() - timedelta(days=days_ago)).isoformat()


# --- B1: the tank of the molenda --------------------------------------------------------------------


def test_b1_by_default_the_molenda_goes_into_a_tank(office):
    price_list()
    ticket, _batch = milled(customer=producer())
    assert AdminPolicy.get_current().molenda_tank_required is True
    refused = post(office, f"/api/v1/queue-tickets/{ticket.id}/delivery/", {"payment_mode": "oil"})
    assert (refused.status_code, refused.json()["code"]) == (400, "molenda_tank_required")
    done = post(office, f"/api/v1/queue-tickets/{ticket.id}/delivery/", {"payment_mode": "oil", "tank_id": tank().id})
    assert done.status_code == 201, done.content
    assert [movement["kind"] for movement in done.json()["movements"]] == ["molenda_load"]


def test_0073_moves_the_existing_policy_to_the_prudent_defaults_unless_chosen():
    AdminPolicyFactory(oil_edit_lock="delivery", molenda_tank_required=False)
    PRUDENT_DEFAULTS.apply_defaults(django_apps, None)
    policy = AdminPolicy.objects.get()
    assert (policy.oil_edit_lock, policy.molenda_tank_required) == ("completion", True)
    # a value an administrator saved stays
    AdminPolicyFactory(oil_edit_lock="delivery", molenda_tank_required=False)
    AuditEvent.objects.create(event_type="policy.changed", payload={"section": "stock", "fields": ["molenda_tank_required"]})
    PRUDENT_DEFAULTS.apply_defaults(django_apps, None)
    policy = AdminPolicy.objects.get()
    assert (policy.oil_edit_lock, policy.molenda_tank_required) == ("completion", False)


def test_0074_adds_the_threshold_crossed_type_to_the_staff_preferences():
    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    UserProfile.objects.filter(user=office).update(notification_preferences=["compliance.override"])
    tablet = UserFactory(role=UserProfile.ROLE_TABLET)
    UserProfile.objects.filter(user=tablet).update(notification_preferences=["queue.created"])
    PREFERENCE.seed(django_apps, None)
    assert UserProfile.objects.get(user=office).notification_preferences == ["compliance.override", "oil_correction.threshold_crossed"]
    assert UserProfile.objects.get(user=tablet).notification_preferences == ["queue.created"]
    PREFERENCE.unseed(django_apps, None)
    assert UserProfile.objects.get(user=office).notification_preferences == ["compliance.override"]


# --- B3: the SIAN term ---------------------------------------------------------------------------------


def _withdraw(client, storage, customer, days_ago, **extra):
    return post(client, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, "kg": "1.00",
                                      "occurred_on": _day(days_ago), **extra})


def test_b3_the_term_is_the_threshold_of_the_day_of_the_fact(office):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "100.00")
    assert _withdraw(office, storage, customer, 6).json()["warnings"] == []  # D+6 in time
    late = _withdraw(office, storage, customer, 7)
    assert (late.status_code, late.json()["code"]) == (400, "late_reason_required")
    # a law of 3 days in force from 1/11 (as the DAO announced on 9/10/2026): a new version, no code
    RegulatoryThresholdFactory(code="SIAN_REG_DAYS", value=D("3"), unit="DAYS", period="operation", valid_from=date(2026, 11, 1))
    assert stock.registration_days(date(2026, 11, 14)) == 3 and stock.registration_days(date(2026, 10, 30)) == 6
    shorter = _withdraw(office, storage, customer, 4, reason=REASON)
    assert shorter.json()["warnings"] == [{"code": "late_registration", "severity": "info", "days": 4, "term_days": 3}]


def test_b3_the_mills_without_broadband_have_seven_days(office):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "100.00")
    AdminPolicyFactory(sian_no_broadband=True)
    assert stock.registration_days() == 7
    assert _withdraw(office, storage, customer, 7).json()["warnings"] == []
    late = _withdraw(office, storage, customer, 8, reason=REASON)
    assert late.json()["warnings"] == [{"code": "late_registration", "severity": "info", "days": 8, "term_days": 7}]
    admin = login(office, R.ROLE_ADMIN)
    policy = admin.get("/api/v1/admin-policy/stock/").json()
    assert (policy["sian_no_broadband"], policy["sian_reg_days"]) == (True, 7)


def test_b3_without_the_threshold_the_term_falls_back_to_six_days():
    from oilmill.models import RegulatoryThreshold

    RegulatoryThreshold.objects.filter(code="SIAN_REG_DAYS").delete()
    assert stock.registration_days() == stock.LATE_DAYS == 6


# --- B4: the real date of transfers, losses and deliveries -------------------------------------------


def test_b4_a_transfer_keeps_its_real_date_and_a_late_one_is_flagged(office):
    source, target, customer = tank(), tank(), CustomerFactory()
    _opening(source, customer, "50.00")
    body = {"from_tank_id": source.id, "to_tank_id": target.id, "customer_id": customer.id, "kg": "20.00",
            "reason": "Travaso per pulizia della botte", "occurred_on": _day(10)}
    response = post(office, "/api/v1/stock/transfers/", body)
    assert response.status_code == 201, response.content
    assert response.json()["warnings"][0] == {"code": "late_registration", "severity": "info", "days": 10, "term_days": 6}
    for movement in TM.objects.filter(kind__in=["transfer_out", "transfer_in"]):
        assert timezone.localtime(movement.moved_at).date() == NOW.date() - timedelta(days=10)
    assert (balance(source, customer), balance(target, customer)) == ("30.00", "20.00")
    future = post(office, "/api/v1/stock/transfers/", {**body, "occurred_on": "2026-11-19"})
    assert (future.status_code, future.json()["code"]) == (400, "date_in_future")


def test_b4_a_loss_keeps_its_real_date(client):
    admin = login(client, R.ROLE_ADMIN)
    storage = tank()
    _opening(storage, None, "50.00")
    response = post(admin, "/api/v1/stock/losses/", {"tank_id": storage.id, "kg": "2.00", "reason": "Fondo della botte perso",
                                                      "occurred_on": _day(2)})
    assert (response.status_code, response.json()["warnings"]) == (201, [])
    movement = TM.objects.get(kind="loss")
    assert timezone.localtime(movement.moved_at).date() == NOW.date() - timedelta(days=2)


def test_b4_a_delivery_registered_later_keeps_its_real_date_with_a_reason(office):
    storage = tank()
    ticket, batch = t0b(storage, customer=producer())  # completed now
    MillingBatch.objects.filter(pk=batch.pk).update(completed_at=NOW - timedelta(days=12))
    TM.objects.filter(ticket=ticket).update(moved_at=NOW - timedelta(days=12))
    url = f"/api/v1/queue-tickets/{ticket.id}/delivery/"
    before = post(office, url, {"payment_mode": "cash", "occurred_on": _day(13)})
    assert (before.status_code, before.json()["code"]) == (400, "invalid_date")  # before the end of the milling
    preview = office.get(f"{url}preview/", {"payment": "cash", "occurred_on": _day(9)})
    assert preview.status_code == 200 and preview.json()["warnings"][0]["code"] == "late_registration"
    refused = post(office, url, {"payment_mode": "cash", "withdraw_kg": "10.00", "occurred_on": _day(9)})
    assert (refused.status_code, refused.json()["code"]) == (400, "late_reason_required")
    done = post(office, url, {"payment_mode": "cash", "withdraw_kg": "10.00", "occurred_on": _day(9), "late_reason": REASON})
    assert done.status_code == 201, done.content
    assert done.json()["warnings"][0] == {"code": "late_registration", "severity": "info", "days": 9, "term_days": 6}
    settlement = OilSettlement.objects.get(ticket=ticket)
    assert (timezone.localtime(settlement.delivered_at).date(), settlement.late_reason) == (NOW.date() - timedelta(days=9), REASON)
    assert done.json()["settlement"]["delivered_on"] == _day(9) and done.json()["settlement"]["late_reason"] == REASON
    withdrawal = TM.objects.get(kind="return_bulk")
    assert timezone.localtime(withdrawal.moved_at).date() == NOW.date() - timedelta(days=9)
    event = AuditEvent.objects.get(event_type="delivery.recorded")
    assert (event.payload["late_registration"], event.payload["late_reason"]) == (True, REASON)
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_COLLECTED


def test_b4_a_delivery_of_today_needs_no_date(office):
    ticket, _batch = milled(customer=producer())
    done = post(office, f"/api/v1/queue-tickets/{ticket.id}/delivery/", {"payment_mode": "cash"})
    assert done.status_code == 201 and done.json()["settlement"]["delivered_on"] == NOW.date().isoformat()
    assert OilSettlement.objects.get().late_reason == ""


# --- B5: the tank's qualification after a mix ---------------------------------------------------------


def test_b5_a_confirmed_mix_leaves_the_tank_its_new_qualification():
    storage = tank()
    t0b(storage, weighings=[WeighingFactory(is_organic=False)])
    _ticket, organic = milled(weighings=[WeighingFactory(is_organic=True)])
    _batch, movements, warnings = stock.change_destination(organic.id, sian_mode="t0b", tank_id=storage.id, actor=None,
                                                           acknowledge=["tank_mixed_origin"])
    (load,) = movements
    assert load.qualification_after == [[False, "", ""]]
    assert [w["qualification"] for w in warnings if w["code"] == "tank_mixed_origin"] == [CONVENTIONAL]
    origins, mixes = stock.tank_provenance([storage.id])
    assert (origins[storage.id], mixes[storage.id]) == ([CONVENTIONAL], {"movement_id": load.id})
    event = AuditEvent.objects.filter(event_type="stock.movement_recorded").latest("id")
    assert event.payload["qualification_after"] == [[False, "", ""]]
    # the organic oil moved out of the mixed tank is conventional now: a transfer carries it so
    target = tank()
    movements, _warnings = stock.transfer(from_tank=storage, to_tank=target, owner=organic.ticket.customer, kg=D("10.00"),
                                          reason="Travaso dopo la miscela", actor=None)
    assert movements[1].origin_keys == [[False, "", ""]]
    assert stock.tank_origins([target.id])[target.id] == [CONVENTIONAL]


def test_b5_the_mix_keeps_what_every_oil_shares():
    merged = stock.merged_qualification
    assert merged([(True, "dop", "Terra di Bari"), (False, "dop", "Terra di Bari")]) == (False, "dop", "Terra di Bari")
    assert merged([(True, "", ""), (True, "igp", "Puglia")]) == (True, "", "")
    assert merged([(True, "dop", "Terra di Bari"), (True, "dop", "Dauno")]) == (True, "", "")


def test_b5_the_reversed_mix_or_an_emptied_tank_forget_the_qualification():
    storage = tank()
    t0b(storage, weighings=[WeighingFactory(is_organic=False)])
    _ticket, organic = milled(weighings=[WeighingFactory(is_organic=True)])
    stock.change_destination(organic.id, sian_mode="t0b", tank_id=storage.id, actor=None, acknowledge=["tank_mixed_origin"])
    assert stock.tank_provenance([storage.id])[1][storage.id] is not None
    # back to T0A: the organic load is reversed, the conventional oil stays conventional
    stock.change_destination(organic.id, sian_mode="t0a", actor=None)
    origins, mixes = stock.tank_provenance([storage.id])
    assert (origins[storage.id], mixes[storage.id]) == ([CONVENTIONAL], None)


def test_b5_the_tanks_api_shows_the_mix(client):
    storage = tank()
    t0b(storage, weighings=[WeighingFactory(is_organic=False)])
    _ticket, organic = milled(weighings=[WeighingFactory(is_organic=True)])
    stock.change_destination(organic.id, sian_mode="t0b", tank_id=storage.id, actor=None, acknowledge=["tank_mixed_origin"])
    load = TM.objects.get(ticket=organic.ticket, kind="milling_load")
    office = login(client, R.ROLE_OFFICE)
    body = office.get(f"/api/v1/storage-tanks/{storage.id}/").json()
    assert (body["origins"], body["mixed_origin"]) == ([CONVENTIONAL], {"movement_id": load.id})
    rows = office.get("/api/v1/tank-movements/", {"tank": storage.id}).json()["results"]
    assert [row["qualification_after"] for row in rows if row["id"] == load.id] == [[CONVENTIONAL]]
    tablet = login(client, R.ROLE_TABLET)
    listed = tablet.get("/api/v1/storage-tanks/").json()
    listed = listed["results"] if isinstance(listed, dict) else listed
    assert [row["mixed_origin"] for row in listed if row["id"] == storage.id] == [{"movement_id": load.id}]


# --- B7: the molenda in kg of oil per quintal of olives -----------------------------------------------


def test_b7_the_molenda_per_quintal_of_olives(office):
    listed = price_list(mode=PriceList.MOLENDA_QUINTAL, percent=None, value=None)
    PriceList.objects.filter(pk=listed.pk).update(molenda_kg_per_quintal=D("1.50"))
    ticket, _batch = milled(customer=producer())  # 275.00 kg of olives, 37.79 kg of oil
    preview = office.get(f"/api/v1/queue-tickets/{ticket.id}/delivery/preview/", {"payment": "oil", "tank_id": tank().id}).json()
    assert (preview["molenda_mode"], preview["molenda_rate"], preview["molenda_kg"], preview["covered_amount"],
            preview["oil_returned_kg"]) == ("quintal", "1.50", "4.13", "55.00", "33.66")  # 275 × 1.50 / 100 = 4.125
    done = post(office, f"/api/v1/queue-tickets/{ticket.id}/delivery/", {"payment_mode": "oil", "tank_id": tank().id})
    assert done.status_code == 201, done.content
    assert (done.json()["settlement"]["molenda_mode"], done.json()["settlement"]["molenda_kg"]) == ("quintal", "4.13")


def test_b7_a_molenda_per_quintal_above_the_oil_needs_the_override(office):
    listed = price_list(mode=PriceList.MOLENDA_QUINTAL, percent=None, value=None)
    PriceList.objects.filter(pk=listed.pk).update(molenda_kg_per_quintal=D("15.00"))  # 41.25 kg > 37.79
    ticket, _batch = milled(customer=producer())
    url = f"/api/v1/queue-tickets/{ticket.id}/delivery/"
    refused = post(office, url, {"payment_mode": "oil", "tank_id": tank().id})
    assert (refused.status_code, refused.json()["code"], refused.json()["molenda_kg_computed"]) == (400, "molenda_exceeds_oil", "41.25")
    done = post(office, url, {"payment_mode": "oil", "tank_id": tank().id, "molenda_kg": "37.79",
                              "override_reason": "Tutto l'olio trattenuto, accordo con il cliente"})
    assert done.status_code == 201, done.content


def test_b7_the_price_list_api_takes_the_quintal_mode(client):
    admin = login(client, R.ROLE_ADMIN)
    created = post(admin, "/api/v1/price-lists/", {"name": "Listino al quintale", "valid_from": "2026-12-01",
                                                   "molenda_mode": "quintal", "molenda_kg_per_quintal": "1.80"})
    assert created.status_code == 201, created.content
    assert (created.json()["molenda_mode"], created.json()["molenda_kg_per_quintal"]) == ("quintal", "1.80")
    refused = post(admin, "/api/v1/price-lists/", {"name": "Troppo", "valid_from": "2026-12-02", "molenda_mode": "quintal",
                                                   "molenda_kg_per_quintal": "61.00"})
    assert refused.status_code == 400 and "molenda_kg_per_quintal" in refused.json()
