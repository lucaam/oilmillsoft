"""F3: the price list in force, the milling price at validation, the price list API
(docs/specs/fase-2-funzioni-competitor.md §4 F3)."""

import json
import threading
from datetime import date, datetime, time
from decimal import Decimal

import pytest
from django.db import close_old_connections, connection
from django.test import Client
from django.utils import timezone

from oilmill.models import AppConfiguration, AuditEvent, PriceList, PriceListItem, QueueTicket, UserProfile
from oilmill.services import pricing
from oilmill.tests.factories import (
    ByProductFactory,
    CustomerFactory,
    PartitaChargeFactory,
    PriceListFactory,
    PriceListItemFactory,
    ProductArticleFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db

STAFF_ROLES = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE)
NO_PRICE_ROLES = (UserProfile.ROLE_TABLET, UserProfile.ROLE_FORKLIFT, UserProfile.ROLE_VIEWER)


def _at(day, hour=10):
    return timezone.make_aware(datetime.combine(day, time(hour)))


def _as(client, role):
    user = UserFactory(role=role)
    client.force_login(user)
    return user


def _json(client, method, url, payload=None):
    return getattr(client, method)(url, json.dumps(payload or {}), content_type="application/json")


def _milling(price_list, unit=PriceListItem.UNIT_QUINTAL, member="13.5000", non_member="15.0000", **extra):
    return PriceListItemFactory(price_list=price_list, code="MOL", unit=unit, price_member=Decimal(member),
                                price_non_member=Decimal(non_member), **extra)


# --- the list in force and the milling price ---------------------------------------------


def test_the_list_in_force_is_the_latest_not_after_the_day():
    october = PriceListFactory(valid_from=date(2026, 10, 1))
    december = PriceListFactory(valid_from=date(2026, 12, 1))
    assert pricing.applicable_price_list(date(2026, 9, 30)) is None
    assert pricing.applicable_price_list(date(2026, 11, 30)) == october
    assert pricing.applicable_price_list(date(2026, 12, 1)) == december


@pytest.mark.parametrize("sequence", [0, 400])
def test_the_factory_dates_each_list_after_the_previous_one_and_never_after_today(sequence):
    # 400: a long session has made more lists than the days since the campaign's start
    first, second = PriceListFactory(__sequence=sequence), PriceListFactory(__sequence=sequence + 1)
    assert first.valid_from < second.valid_from <= timezone.localdate()
    assert pricing.applicable_price_list(timezone.localdate()) == second


def test_a_partita_first_weighed_on_30_11_uses_the_october_list():
    october = PriceListFactory(valid_from=date(2026, 10, 1))
    PriceListFactory(valid_from=date(2026, 12, 1))
    customer = CustomerFactory()
    first = WeighingFactory(customer=customer, occurred_at=_at(date(2026, 11, 30), 23))  # local 23:00, UTC 22:00
    later = WeighingFactory(customer=customer, occurred_at=_at(date(2026, 12, 2)))
    ticket = QueueTicketFactory(customer=customer, weighings=[first, later])
    assert pricing.partita_day(ticket) == date(2026, 11, 30)
    assert pricing.summary(ticket)["price_list"]["id"] == october.id


def test_without_a_list_the_price_comes_from_the_configuration():
    config = AppConfiguration.get_current()
    config.member_price_per_kg = Decimal("0.12")
    config.non_member_price_per_kg = Decimal("0.18")
    config.save()
    assert pricing.default_milling_price(CustomerFactory(is_member=True), date(2026, 11, 30)) == Decimal("0.1200")
    assert pricing.default_milling_price(CustomerFactory(is_member=False), date(2026, 11, 30)) == Decimal("0.1800")
    # a list without an active milling item falls back too
    PriceListFactory(valid_from=date(2026, 10, 1))
    assert pricing.default_milling_price(CustomerFactory(is_member=False), date(2026, 11, 30)) == Decimal("0.1800")


def test_a_price_per_quintal_becomes_a_price_per_kg():
    _milling(PriceListFactory(valid_from=date(2026, 10, 1)))
    assert pricing.default_milling_price(CustomerFactory(is_member=False), date(2026, 11, 30)) == Decimal("0.1500")
    assert pricing.default_milling_price(CustomerFactory(is_member=True), date(2026, 11, 30)) == Decimal("0.1350")


def test_the_validation_takes_the_price_from_the_list(client):
    today = timezone.localdate()
    _milling(PriceListFactory(valid_from=today))
    _as(client, UserProfile.ROLE_OFFICE)
    non_member = WeighingFactory(customer=CustomerFactory(is_member=False), is_validated=False, applied_price_per_kg=None,
                                 occurred_at=_at(today, 8))
    member = WeighingFactory(customer=CustomerFactory(is_member=True), is_validated=False, applied_price_per_kg=None,
                             occurred_at=_at(today, 8))
    for weighing in (non_member, member):
        assert _json(client, "post", f"/api/v1/weighings/{weighing.id}/validate/").status_code == 200
    non_member.refresh_from_db()
    member.refresh_from_db()
    assert non_member.applied_price_per_kg == Decimal("0.1500")
    assert member.applied_price_per_kg == Decimal("0.1350")


# --- the price list API -------------------------------------------------------------------


@pytest.mark.parametrize("role", STAFF_ROLES)
def test_the_staff_reads_the_lists(client, role):
    price_list = PriceListFactory(valid_from=date(2026, 10, 1))
    _milling(price_list)
    _as(client, role)
    assert client.get("/api/v1/price-lists/").status_code == 200
    body = client.get(f"/api/v1/price-lists/{price_list.id}/").json()
    assert body["items"][0]["price_non_member"] == "15.0000"
    assert client.get("/api/v1/price-lists/current/?date=2026-11-30").json()["id"] == price_list.id


@pytest.mark.parametrize("role", NO_PRICE_ROLES)
def test_queue_intake_and_viewer_roles_see_no_prices(client, role):
    price_list = PriceListFactory()
    _as(client, role)
    assert client.get("/api/v1/price-lists/").status_code == 403
    assert client.get(f"/api/v1/price-lists/{price_list.id}/").status_code == 403
    assert client.get("/api/v1/price-lists/current/").status_code == 403
    assert _json(client, "post", "/api/v1/price-lists/", {"name": "X", "valid_from": "2026-10-01"}).status_code == 403


def test_anonymous_gets_403(client):
    assert client.get("/api/v1/price-lists/").status_code == 403
    assert _json(client, "post", "/api/v1/price-lists/", {"name": "X", "valid_from": "2026-10-01"}).status_code == 403


def test_office_reads_but_does_not_write(client):
    price_list = PriceListFactory()
    item = _milling(price_list)
    _as(client, UserProfile.ROLE_OFFICE)
    assert _json(client, "post", "/api/v1/price-lists/", {"name": "X", "valid_from": "2026-10-01"}).status_code == 403
    assert _json(client, "patch", f"/api/v1/price-lists/{price_list.id}/", {"name": "Y"}).status_code == 403
    assert client.delete(f"/api/v1/price-lists/{price_list.id}/").status_code == 403
    assert _json(client, "post", f"/api/v1/price-lists/{price_list.id}/items/", {}).status_code == 403
    assert _json(client, "patch", f"/api/v1/price-lists/{price_list.id}/items/{item.id}/", {"name": "Z"}).status_code == 403
    assert PriceList.objects.get(pk=price_list.pk).name == price_list.name


@pytest.mark.parametrize("role", (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN))
def test_admins_create_a_list_with_its_items(client, role):
    admin = _as(client, role)
    response = _json(client, "post", "/api/v1/price-lists/", {
        "name": "Listino 2026/27", "valid_from": "2026-10-01", "molenda_mode": "percent", "molenda_percent": "10.00",
    })
    assert response.status_code == 201, response.content
    list_id = response.json()["id"]
    item = _json(client, "post", f"/api/v1/price-lists/{list_id}/items/", {
        "kind": "milling", "code": "MOL", "name": "Molitura", "unit": "quintal", "price_member": "13.50",
        "price_non_member": "15", "minimum_quantity": "2",
    })
    assert item.status_code == 201, item.content
    assert item.json()["price_member"] == "13.5000"
    assert item.json()["minimum_quantity"] == "2.000"
    tin = _json(client, "post", f"/api/v1/price-lists/{list_id}/items/", {
        "kind": "container", "code": "LAT5", "name": "Latta da 5 L", "unit": "piece", "price_member": "4",
        "price_non_member": "4",
    })
    assert tin.status_code == 201
    created = AuditEvent.objects.get(event_type="price_list.created")
    assert created.actor_id == admin.id and created.after["name"] == "Listino 2026/27" and created.before is None
    added = AuditEvent.objects.filter(event_type="price_list.item_added").order_by("id")
    assert [event.after["code"] for event in added] == ["MOL", "LAT5"]
    assert all(event.actor_id == admin.id for event in added)


def test_list_validation(client):
    _as(client, UserProfile.ROLE_ADMIN)
    price_list = PriceListFactory(valid_from=date(2026, 10, 1))
    _milling(price_list)
    taken = _json(client, "post", "/api/v1/price-lists/", {"name": "Doppio", "valid_from": "2026-10-01"})
    assert (taken.status_code, taken.json()["code"]) == (409, "valid_from_taken")
    other = PriceListFactory(valid_from=date(2026, 11, 1))
    moved = _json(client, "patch", f"/api/v1/price-lists/{other.id}/", {"valid_from": "2026-10-01"})
    assert (moved.status_code, moved.json()["code"]) == (409, "valid_from_taken")
    other.refresh_from_db()
    assert other.valid_from == date(2026, 11, 1)
    url = f"/api/v1/price-lists/{price_list.id}/items/"
    base = {"kind": "container", "code": "X", "name": "X", "unit": "piece", "price_member": "1", "price_non_member": "1"}
    assert _json(client, "post", url, {**base, "price_member": "-1"}).status_code == 400
    assert _json(client, "post", url, {**base, "price_member": "1.00001"}).status_code == 400  # 4 decimals at most
    assert _json(client, "post", url, {**base, "auto_apply": True}).status_code == 400  # pieces are never automatic
    second_milling = _json(client, "post", url, {**base, "kind": "milling", "unit": "kg"})
    assert (second_milling.status_code, second_milling.json()["code"]) == (409, "milling_exists")
    assert _json(client, "post", url, {**base, "kind": "milling", "unit": "piece", "is_active": False}).status_code == 400
    duplicate = _json(client, "post", url, {**base, "code": "MOL"})
    assert (duplicate.status_code, duplicate.json()["code"]) == (409, "code_taken")


def test_copy_from_duplicates_items_and_molenda(client):
    admin = _as(client, UserProfile.ROLE_ADMIN)
    source = PriceListFactory(valid_from=date(2026, 10, 1), molenda_mode="value", oil_value_per_kg=Decimal("9.00"))
    _milling(source, minimum_quantity=Decimal("2"))
    PriceListItemFactory(price_list=source, kind="container", code="LAT5", unit="piece")
    response = _json(client, "post", "/api/v1/price-lists/", {"name": "Copia", "valid_from": "2026-12-01", "copy_from": source.id})
    assert response.status_code == 201, response.content
    body = response.json()
    assert [item["code"] for item in body["items"]] == ["MOL", "LAT5"]
    assert body["items"][0]["minimum_quantity"] == "2.000"
    assert (body["molenda_mode"], body["oil_value_per_kg"]) == ("value", "9.00")
    assert AuditEvent.objects.get(event_type="price_list.created").payload["copy_from"] == source.id
    assert AuditEvent.objects.get(event_type="price_list.created").actor_id == admin.id
    assert _json(client, "post", "/api/v1/price-lists/", {"name": "C", "valid_from": "2027-01-01", "copy_from": 999999}).status_code == 400


def test_patch_and_delete_are_audited(client):
    admin = _as(client, UserProfile.ROLE_ADMIN)
    price_list = PriceListFactory(name="Vecchio")
    item = _milling(price_list)
    response = _json(client, "patch", f"/api/v1/price-lists/{price_list.id}/items/{item.id}/", {"price_non_member": "16"})
    assert response.status_code == 200 and response.json()["price_non_member"] == "16.0000"
    event = AuditEvent.objects.get(event_type="price_list.item_updated")
    assert (event.before["price_non_member"], event.after["price_non_member"], event.actor_id) == ("15.0000", "16.0000", admin.id)
    assert _json(client, "patch", f"/api/v1/price-lists/{price_list.id}/", {"name": "Nuovo"}).json()["name"] == "Nuovo"
    event = AuditEvent.objects.get(event_type="price_list.updated")
    assert (event.before["name"], event.after["name"]) == ("Vecchio", "Nuovo")
    assert client.delete(f"/api/v1/price-lists/{price_list.id}/items/{item.id}/").status_code == 204
    assert AuditEvent.objects.get(event_type="price_list.item_removed").before["code"] == "MOL"
    assert client.delete(f"/api/v1/price-lists/{price_list.id}/").status_code == 204
    assert AuditEvent.objects.get(event_type="price_list.deleted").actor_id == admin.id
    assert not PriceList.objects.filter(pk=price_list.pk).exists()


AUDITED_ITEM_KEYS = {"code", "kind", "unit", "price_member", "price_non_member", "minimum_quantity", "minimum_amount",
                     "auto_apply", "is_active"}


def test_a_copy_and_a_deletion_keep_the_items_in_the_audit(client):
    """The items a copy creates and a deletion drops are in the audit, with their prices."""
    _as(client, UserProfile.ROLE_ADMIN)
    source = PriceListFactory(valid_from=date(2026, 10, 1))
    _milling(source, minimum_quantity=Decimal("2"), minimum_amount=Decimal("20.00"))
    PriceListItemFactory(price_list=source, kind="washing", code="LAV", unit="quintal", auto_apply=True,
                         price_member=Decimal("0.8000"), price_non_member=Decimal("1.0000"))
    copy = _json(client, "post", "/api/v1/price-lists/", {"name": "Copia", "valid_from": "2026-12-01", "copy_from": source.id})
    assert copy.status_code == 201

    created = AuditEvent.objects.get(event_type="price_list.created")
    assert created.before is None
    items = created.after["items"]
    assert [item["code"] for item in items] == ["MOL", "LAV"]
    assert all(AUDITED_ITEM_KEYS <= set(item) for item in items)
    assert (items[0]["unit"], items[0]["price_member"], items[0]["price_non_member"]) == ("quintal", "13.5000", "15.0000")
    assert (items[0]["minimum_quantity"], items[0]["minimum_amount"], items[0]["auto_apply"]) == ("2.000", "20.00", False)
    assert (items[1]["price_member"], items[1]["auto_apply"]) == ("0.8000", True)

    assert client.delete(f"/api/v1/price-lists/{copy.json()['id']}/").status_code == 204
    deleted = AuditEvent.objects.get(event_type="price_list.deleted")
    assert deleted.after is None
    assert deleted.before["items"] == items  # what was dropped, as it was created
    assert deleted.before["valid_from"] == "2026-12-01"


@pytest.mark.django_db(transaction=True)
def test_two_lists_moved_to_one_date_at_once_give_a_200_and_a_409(monkeypatch):
    admins = [UserFactory(role=UserProfile.ROLE_ADMIN) for _ in range(2)]
    october, november = PriceListFactory(valid_from=date(2026, 10, 1)), PriceListFactory(valid_from=date(2026, 11, 1))
    barrier = threading.Barrier(2)
    original = PriceList.save

    def save_together(price_list, *args, **kwargs):
        # both past the check of the date, each under the lock of its own list: only the unique index decides
        barrier.wait(timeout=10)
        return original(price_list, *args, **kwargs)

    monkeypatch.setattr(PriceList, "save", save_together)
    answers, errors = [], []

    def move(admin, price_list):
        close_old_connections()
        try:
            client = Client()
            client.force_login(admin)
            response = _json(client, "patch", f"/api/v1/price-lists/{price_list.id}/", {"valid_from": "2026-12-01"})
            answers.append((response.status_code, response.json().get("code")))
        except Exception as exc:  # a 500: the test client raises it
            errors.append(exc)
        finally:
            connection.close()

    threads = [threading.Thread(target=move, args=pair) for pair in zip(admins, (october, november), strict=True)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)

    assert errors == []
    assert sorted(answers, key=lambda answer: answer[0]) == [(200, None), (409, "valid_from_taken")]
    days = sorted(PriceList.objects.filter(pk__in=[october.id, november.id]).values_list("valid_from", flat=True))
    assert days in ([date(2026, 10, 1), date(2026, 12, 1)], [date(2026, 11, 1), date(2026, 12, 1)])
    assert AuditEvent.objects.filter(event_type="price_list.updated").count() == 1


def test_a_new_empty_list_audits_no_items(client):
    _as(client, UserProfile.ROLE_ADMIN)
    assert _json(client, "post", "/api/v1/price-lists/", {"name": "Nuovo", "valid_from": "2027-10-01"}).status_code == 201
    assert AuditEvent.objects.get(event_type="price_list.created").after["items"] == []


def test_a_list_used_by_closed_charges_is_frozen(client):
    _as(client, UserProfile.ROLE_ADMIN)
    price_list = PriceListFactory()
    item = _milling(price_list)
    tin = PriceListItemFactory(price_list=price_list, kind="container", code="LAT5", unit="piece")
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED, charges_closed_at=timezone.now())
    PartitaChargeFactory(ticket=ticket, item=tin)

    patch = _json(client, "patch", f"/api/v1/price-lists/{price_list.id}/items/{item.id}/", {"price_non_member": "16"})
    assert (patch.status_code, patch.json()["code"]) == (409, "price_list_in_use")
    assert _json(client, "post", f"/api/v1/price-lists/{price_list.id}/items/",
                 {"kind": "other", "code": "N", "name": "N", "unit": "flat", "price_member": "1", "price_non_member": "1"}).status_code == 409
    assert client.delete(f"/api/v1/price-lists/{price_list.id}/items/{item.id}/").status_code == 409
    delete = client.delete(f"/api/v1/price-lists/{price_list.id}/")
    assert (delete.status_code, delete.json()["code"]) == (409, "price_list_in_use")
    assert client.get(f"/api/v1/price-lists/{price_list.id}/").json()["in_use"] is True
    item.refresh_from_db()
    assert item.price_non_member == Decimal("15.0000")
    # its date does not move either (it would change the list of the open partite); the name may
    moved = _json(client, "patch", f"/api/v1/price-lists/{price_list.id}/", {"valid_from": "2020-01-01"})
    assert (moved.status_code, moved.json()["code"]) == (409, "price_list_in_use")
    assert _json(client, "patch", f"/api/v1/price-lists/{price_list.id}/", {"name": "Rinominato"}).status_code == 200


def test_a_list_in_use_still_takes_the_prices_of_by_products_and_finished_products(client):
    """A by-product and a finished product are never a charge of a partita (each sale keeps its own
    price): a list frozen by closed charges still takes, changes and removes their items, so the
    counter and the by-products can be priced mid-campaign without a new list."""
    _as(client, UserProfile.ROLE_ADMIN)
    price_list = PriceListFactory()
    tin = PriceListItemFactory(price_list=price_list, kind="container", code="LAT5", unit="piece")
    PartitaChargeFactory(ticket=QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED, charges_closed_at=timezone.now()),
                         item=tin)
    url = f"/api/v1/price-lists/{price_list.id}/items/"
    prices = {"price_member": "5.0000", "price_non_member": "6.0000", "vat_rate": "22.00", "unit": "piece"}
    pit = _json(client, "post", url, {"kind": "by_product", "code": "NOC20", "name": "Nocciolino 20 kg",
                                      "by_product": ByProductFactory().id, **prices})
    assert pit.status_code == 201, pit.json()
    bottle = _json(client, "post", url, {"kind": "finished_product", "code": "EVO5", "name": "Olio EVO 5 L",
                                         "product_article": ProductArticleFactory().id, **prices})
    assert bottle.status_code == 201, bottle.json()
    changed = _json(client, "patch", f"{url}{bottle.json()['id']}/", {"price_non_member": "7.5000"})
    assert (changed.status_code, changed.json()["price_non_member"]) == (200, "7.5000")
    assert client.delete(f"{url}{pit.json()['id']}/").status_code == 204
    # the kinds a closed charge prices with stay frozen, and an item may not turn into one of them
    other = _json(client, "post", url, {"kind": "other", "code": "N", "name": "N", "unit": "flat", "price_member": "1",
                                        "price_non_member": "1"})
    assert (other.status_code, other.json()["code"]) == (409, "price_list_in_use")
    turned = _json(client, "patch", f"{url}{bottle.json()['id']}/", {"kind": "other", "product_article": None})
    assert (turned.status_code, turned.json()["code"]) == (409, "price_list_in_use")
    assert pricing.frozen_for(price_list, "container") and not pricing.frozen_for(price_list, "by_product")


def test_a_list_with_open_lines_cannot_be_deleted(client):
    _as(client, UserProfile.ROLE_ADMIN)
    price_list = PriceListFactory()
    tin = PriceListItemFactory(price_list=price_list, kind="container", code="LAT5", unit="piece")
    PartitaChargeFactory(ticket=QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED), item=tin)
    assert client.delete(f"/api/v1/price-lists/{price_list.id}/").status_code == 409
    assert client.delete(f"/api/v1/price-lists/{price_list.id}/items/{tin.id}/").json()["code"] == "item_in_use"
    # open charges do not freeze the prices
    assert _json(client, "patch", f"/api/v1/price-lists/{price_list.id}/items/{tin.id}/", {"price_member": "5"}).status_code == 200


def test_current_without_a_list_is_404(client):
    _as(client, UserProfile.ROLE_OFFICE)
    response = client.get("/api/v1/price-lists/current/?date=2026-11-30")
    assert (response.status_code, response.json()["code"]) == (404, "no_price_list")
    assert client.get("/api/v1/price-lists/current/?date=30/11").status_code == 400
