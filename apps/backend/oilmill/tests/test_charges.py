"""F3: the charges of a partita, its minimum, its manual lines, closing and reopening
(docs/specs/fase-2-funzioni-competitor.md §4 F3)."""

import json
import threading
import time as clock
from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from django.db import connection
from django.utils import timezone

from oilmill.models import AuditEvent, PartitaCharge, PriceListItem, QueueTicket, UserProfile
from oilmill.services import pricing
from oilmill.tests.factories import (
    CustomerFactory,
    OilSettlementFactory,
    PriceListFactory,
    PriceListItemFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db

STAFF_ROLES = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE)
NO_PRICE_ROLES = (UserProfile.ROLE_TABLET, UserProfile.ROLE_FORKLIFT, UserProfile.ROLE_VIEWER)


def _as(client, role=UserProfile.ROLE_OFFICE):
    user = UserFactory(role=role)
    client.force_login(user)
    return user


def _post(client, url, payload=None):
    return client.post(url, json.dumps(payload or {}), content_type="application/json")


def _today_at(hour=9):
    return timezone.make_aware(datetime.combine(timezone.localdate(), time(hour)))


@pytest.fixture
def price_list():
    """Milling 12 €/q.le for everyone, a 5 L tin at 4 €, storage per kg and month."""
    price_list = PriceListFactory(valid_from=timezone.localdate().replace(day=1))
    PriceListItemFactory(price_list=price_list, code="MOL", unit=PriceListItem.UNIT_QUINTAL,
                         price_member=Decimal("12.0000"), price_non_member=Decimal("12.0000"))
    PriceListItemFactory(price_list=price_list, kind=PriceListItem.KIND_CONTAINER, code="LAT5", name="Latta da 5 L",
                         unit=PriceListItem.UNIT_PIECE, price_member=Decimal("4.0000"), price_non_member=Decimal("4.0000"))
    PriceListItemFactory(price_list=price_list, kind=PriceListItem.KIND_STORAGE, code="STO", name="Stoccaggio",
                         unit=PriceListItem.UNIT_KG_MONTH, price_member=Decimal("0.0500"), price_non_member=Decimal("0.0500"))
    return price_list


def _item(price_list, code):
    return price_list.items.get(code=code)


def _partita(kg="150.000", status=QueueTicket.STATUS_COMPLETED, price="0.1200"):
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer, net_kg=Decimal(kg), applied_price_per_kg=Decimal(price), occurred_at=_today_at())
    return QueueTicketFactory(customer=customer, status=status, olives_kg=Decimal(kg).quantize(Decimal("0.01")),
                              weighings=[weighing])


def _url(ticket, tail=""):
    return f"/api/v1/queue-tickets/{ticket.id}/charges/{tail}"


def _amounts(summary):
    return [(line["kind"], line["amount"]) for line in summary["lines"]]


# --- minimums ------------------------------------------------------------------------------


def test_the_quantity_minimum_tops_up_the_milling(price_list):
    mill = _item(price_list, "MOL")
    mill.minimum_quantity = Decimal("2")  # quintals
    mill.save()
    summary = pricing.summary(_partita())
    assert _amounts(summary) == [("milling", "18.00"), ("minimum", "6.00")]
    assert summary["lines"][1]["quantity"] == "50.000" and summary["lines"][1]["unit_price"] == "0.1200"
    assert summary["total"] == "24.00"


def test_the_amount_minimum_tops_up_to_the_amount(price_list):
    mill = _item(price_list, "MOL")
    mill.minimum_amount = Decimal("20.00")
    mill.save()
    summary = pricing.summary(_partita())
    assert _amounts(summary) == [("milling", "18.00"), ("minimum", "2.00")]
    assert summary["total"] == "20.00"


def test_with_both_minimums_the_higher_top_up_wins(price_list):
    mill = _item(price_list, "MOL")
    mill.minimum_quantity = Decimal("2")
    mill.minimum_amount = Decimal("20.00")
    mill.save()
    assert _amounts(pricing.summary(_partita())) == [("milling", "18.00"), ("minimum", "6.00")]


def test_with_both_minimums_the_amount_wins_when_its_top_up_is_higher(price_list):
    mill = _item(price_list, "MOL")
    mill.minimum_quantity = Decimal("1.6")  # 160 kg: 10 kg x 0.12 = 1.20
    mill.minimum_amount = Decimal("25.00")  # 25.00 - 18.00 = 7.00
    mill.save()
    summary = pricing.summary(_partita())
    assert _amounts(summary) == [("milling", "18.00"), ("minimum", "7.00")]
    top_up = summary["lines"][1]
    assert (top_up["unit"], top_up["quantity"], top_up["unit_price"]) == (PriceListItem.UNIT_FLAT, "1.000", "7.0000")
    assert summary["total"] == "25.00"


def test_above_the_minimum_there_is_no_top_up(price_list):
    mill = _item(price_list, "MOL")
    mill.minimum_quantity = Decimal("2")
    mill.save()
    assert _amounts(pricing.summary(_partita(kg="250.000"))) == [("milling", "30.00")]


def test_automatic_items_are_computed_on_the_kilos(price_list):
    PriceListItemFactory(price_list=price_list, kind=PriceListItem.KIND_WASHING, code="LAV", name="Lavaggio",
                         unit=PriceListItem.UNIT_QUINTAL, price_member=Decimal("1.0000"),
                         price_non_member=Decimal("1.0000"), auto_apply=True)
    PriceListItemFactory(price_list=price_list, kind=PriceListItem.KIND_OTHER, code="FOR", name="Diritto fisso",
                         unit=PriceListItem.UNIT_FLAT, price_member=Decimal("2.5000"),
                         price_non_member=Decimal("2.5000"), auto_apply=True)
    summary = pricing.summary(_partita(kg="250.000"))
    assert _amounts(summary) == [("milling", "30.00"), ("auto", "2.50"), ("auto", "2.50")]
    assert summary["total"] == "35.00"


def test_a_manual_partita_is_priced_on_its_kilos(price_list):
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED, olives_kg=Decimal("100.00"))
    assert _amounts(pricing.summary(ticket)) == [("milling", "12.00")]


def test_without_a_list_the_milling_line_uses_the_weighing_prices():
    summary = pricing.summary(_partita(price="0.1500"))
    assert summary["price_list"] is None
    assert _amounts(summary) == [("milling", "22.50")]


def member_price_list(day):
    """Members pay less on every item: milling 10 / 12 €/q.le with a 2 q.li minimum, washing
    0.80 / 1.00 €/q.le applied on the kilos, a tin 3.50 / 4.00 €."""
    price_list = PriceListFactory(valid_from=day)
    PriceListItemFactory(price_list=price_list, code="MOL", unit=PriceListItem.UNIT_QUINTAL, minimum_quantity=Decimal("2"),
                         price_member=Decimal("10.0000"), price_non_member=Decimal("12.0000"))
    PriceListItemFactory(price_list=price_list, kind=PriceListItem.KIND_WASHING, code="LAV", name="Lavaggio",
                         unit=PriceListItem.UNIT_QUINTAL, auto_apply=True,
                         price_member=Decimal("0.8000"), price_non_member=Decimal("1.0000"))
    PriceListItemFactory(price_list=price_list, kind=PriceListItem.KIND_CONTAINER, code="LAT5", name="Latta da 5 L",
                         unit=PriceListItem.UNIT_PIECE, price_member=Decimal("3.5000"), price_non_member=Decimal("4.0000"))
    return price_list


@pytest.mark.parametrize("is_member,price,expected,total", [
    # 150 kg: milling at the price applied at validation, top-up to 200 kg, washing, 2 tins
    (True, "0.1000", [("milling", "15.00"), ("minimum", "5.00"), ("auto", "1.20"), ("manual", "7.00")], "28.20"),
    (False, "0.1200", [("milling", "18.00"), ("minimum", "6.00"), ("auto", "1.50"), ("manual", "8.00")], "33.50"),
])
def test_members_pay_the_member_price_on_every_line(is_member, price, expected, total):
    price_list = member_price_list(timezone.localdate().replace(day=1))
    ticket = _partita(price=price)
    ticket.customer.is_member = is_member
    ticket.customer.save()
    pricing.add_line(ticket.id, _item(price_list, "LAT5").id, "2", actor=None)

    summary = pricing.summary(ticket)
    assert _amounts(summary) == expected
    assert summary["total"] == total
    member = {"minimum": "0.1000", "auto": "0.8000", "manual": "3.5000"}
    non_member = {"minimum": "0.1200", "auto": "1.0000", "manual": "4.0000"}
    assert {line["kind"]: line["unit_price"] for line in summary["lines"][1:]} == (member if is_member else non_member)
    # the closing stores the same amounts
    assert _amounts(pricing.close(ticket, None)) == expected


# --- manual lines --------------------------------------------------------------------------


@pytest.mark.parametrize("role", STAFF_ROLES)
def test_the_staff_adds_3_tins(client, price_list, role):
    user = _as(client, role)
    ticket = _partita()
    response = _post(client, _url(ticket), {"item_id": _item(price_list, "LAT5").id, "quantity": 3})
    assert response.status_code == 201, response.content
    body = response.json()
    assert body["line"]["amount"] == "12.00" and body["line"]["kind"] == "manual"
    assert body["total"] == "30.00"  # 18.00 milling + 12.00 tins
    event = AuditEvent.objects.get(event_type="charges.line_added")
    assert (event.actor_id, event.before, event.after["amount"]) == (user.id, None, "12.00")


@pytest.mark.parametrize("quantity", [-1, 0, "abc", "", None, "NaN", "Infinity", True])
def test_a_bad_quantity_is_400(client, price_list, quantity):
    _as(client)
    response = _post(client, _url(_partita()), {"item_id": _item(price_list, "LAT5").id, "quantity": quantity})
    assert (response.status_code, response.json()["code"]) == (400, "invalid_quantity")
    assert not PartitaCharge.objects.exists()


def test_an_item_of_another_list_is_400(client, price_list):
    _as(client)
    other = PriceListItemFactory(price_list=PriceListFactory(valid_from=timezone.localdate().replace(day=1).replace(year=2020)),
                                 kind=PriceListItem.KIND_CONTAINER, code="LAT5", unit=PriceListItem.UNIT_PIECE)
    for item_id in (other.id, _item(price_list, "MOL").id, 999999, "x"):
        response = _post(client, _url(_partita()), {"item_id": item_id, "quantity": 1})
        assert (response.status_code, response.json()["code"]) == (400, "invalid_item")


@pytest.mark.parametrize("status", [QueueTicket.STATUS_REGISTERED, QueueTicket.STATUS_QUEUED])
def test_a_line_on_a_partita_in_the_queue_is_409(client, price_list, status):
    _as(client)
    response = _post(client, _url(_partita(status=status)), {"item_id": _item(price_list, "LAT5").id, "quantity": 1})
    assert (response.status_code, response.json()["code"]) == (409, "charges_not_allowed")


def test_a_line_is_deleted_with_open_charges_also_back_in_the_queue(client, price_list):
    user = _as(client)
    ticket = _partita(status=QueueTicket.STATUS_MILLING)
    line_id = _post(client, _url(ticket), {"item_id": _item(price_list, "STO").id, "quantity": "150"}).json()["line"]["id"]
    QueueTicket.objects.filter(pk=ticket.pk).update(status=QueueTicket.STATUS_QUEUED)  # milling without oil, back
    response = client.delete(_url(ticket, f"{line_id}/"))
    assert response.status_code == 200 and _amounts(response.json()) == [("milling", "18.00")]
    event = AuditEvent.objects.get(event_type="charges.line_removed")
    assert (event.actor_id, event.before["amount"], event.after) == (user.id, "7.50", None)
    assert client.delete(_url(ticket, f"{line_id}/")).status_code == 404


@pytest.mark.parametrize("role", NO_PRICE_ROLES)
def test_queue_intake_and_viewer_roles_never_see_charges(client, price_list, role):
    _as(client, role)
    ticket = _partita()
    assert client.get(_url(ticket)).status_code == 403
    assert _post(client, _url(ticket), {"item_id": _item(price_list, "LAT5").id, "quantity": 1}).status_code == 403
    assert _post(client, _url(ticket, "close/")).status_code == 403
    assert _post(client, _url(ticket, "reopen/")).status_code == 403


def test_anonymous_is_403(client, price_list):
    ticket = _partita()
    assert client.get(_url(ticket)).status_code == 403
    assert _post(client, _url(ticket, "close/")).status_code == 403


def test_get_lists_lines_and_available_items(client, price_list):
    _as(client)
    body = client.get(_url(_partita())).json()
    assert body["closed"] is False and body["can_add"] is True
    assert body["price_list"]["id"] == price_list.id
    assert [item["code"] for item in body["available_items"]] == ["LAT5", "STO"]
    assert body["available_items"][0]["unit_price"] == "4.0000"
    assert client.get("/api/v1/queue-tickets/999999/charges/").status_code == 404


# --- closing and reopening -----------------------------------------------------------------


def test_close_stores_a_snapshot_and_freezes_the_lines(client, price_list):
    user = _as(client)
    mill = _item(price_list, "MOL")
    mill.minimum_quantity = Decimal("2")
    mill.save()
    ticket = _partita()
    line_id = _post(client, _url(ticket), {"item_id": _item(price_list, "LAT5").id, "quantity": 3}).json()["line"]["id"]

    response = _post(client, _url(ticket, "close/"))
    assert response.status_code == 200
    body = response.json()
    assert body["closed"] is True and body["can_add"] is False and body["total"] == "36.00"
    assert all(line["id"] for line in body["lines"])
    assert PartitaCharge.objects.filter(ticket=ticket, is_automatic=True).count() == 2
    ticket.refresh_from_db()
    assert ticket.charges_closed_by_id == user.id and ticket.charges_closed_at is not None
    event = AuditEvent.objects.get(event_type="charges.closed")
    assert (event.actor_id, event.before["closed"], event.after["closed"], event.after["total"]) == (user.id, False, True, "36.00")

    # idempotent
    again = _post(client, _url(ticket, "close/"))
    assert again.status_code == 200 and again.json()["already_applied"] is True
    assert AuditEvent.objects.filter(event_type="charges.closed").count() == 1

    # no more changes
    added = _post(client, _url(ticket), {"item_id": _item(price_list, "LAT5").id, "quantity": 1})
    assert (added.status_code, added.json()["code"]) == (409, "charges_closed")
    assert client.delete(_url(ticket, f"{line_id}/")).status_code == 409

    # a later price change does not change the amounts
    PriceListItem.objects.filter(price_list=price_list).update(price_member=Decimal("99"), price_non_member=Decimal("99"),
                                                                minimum_quantity=Decimal("50"))
    assert client.get(_url(ticket)).json()["total"] == "36.00"


def test_a_closed_partita_names_the_list_of_its_automatic_lines(client):
    """A manual line added under an older list, then a newer list valid from the partita's day:
    the closing prices with the newer one, and the summary names it (not the list of the
    first line with an item, the manual one)."""
    _as(client)
    today = timezone.localdate()
    older = member_price_list(today - timedelta(days=10))
    ticket = _partita()
    pricing.add_line(ticket.id, _item(older, "LAT5").id, "1", actor=None)
    newer = PriceListFactory(valid_from=today)
    PriceListItemFactory(price_list=newer, code="MOL", unit=PriceListItem.UNIT_QUINTAL,
                         price_member=Decimal("15.0000"), price_non_member=Decimal("15.0000"))

    closed = pricing.close(ticket, None)
    assert closed["price_list"]["id"] == newer.id
    assert client.get(_url(ticket)).json()["price_list"]["id"] == newer.id
    assert _amounts(closed) == [("milling", "18.00"), ("manual", "4.00")]  # the applied 0.12 €/kg, the older tin


def test_close_is_refused_before_the_milling(client, price_list):
    _as(client)
    response = _post(client, _url(_partita(status=QueueTicket.STATUS_QUEUED), "close/"))
    assert (response.status_code, response.json()["code"]) == (409, "charges_not_allowed")


def test_reopen_is_for_admins_and_keeps_the_manual_lines(client, price_list):
    office = _as(client)
    mill = _item(price_list, "MOL")
    mill.minimum_amount = Decimal("20.00")
    mill.save()
    ticket = _partita()
    _post(client, _url(ticket), {"item_id": _item(price_list, "LAT5").id, "quantity": 2})
    assert _post(client, _url(ticket, "close/")).status_code == 200
    assert _post(client, _url(ticket, "reopen/")).status_code == 403
    assert office  # the office closed, an admin reopens

    admin = _as(client, UserProfile.ROLE_ADMIN)
    response = _post(client, _url(ticket, "reopen/"))
    assert response.status_code == 200
    body = response.json()
    assert body["closed"] is False
    assert _amounts(body) == [("milling", "18.00"), ("minimum", "2.00"), ("manual", "8.00")]
    assert list(PartitaCharge.objects.filter(ticket=ticket).values_list("is_automatic", flat=True)) == [False]
    event = AuditEvent.objects.get(event_type="charges.reopened")
    assert (event.actor_id, event.before["closed"], event.after["closed"]) == (admin.id, True, False)
    again = _post(client, _url(ticket, "reopen/"))
    assert (again.status_code, again.json()["code"]) == (409, "charges_open")


def test_reopen_is_refused_after_the_delivery(client, price_list):
    _as(client, UserProfile.ROLE_ADMIN)
    ticket = _partita(status=QueueTicket.STATUS_COLLECTED)
    pricing.close(ticket, None)
    OilSettlementFactory(ticket=ticket)
    response = _post(client, _url(ticket, "reopen/"))
    assert (response.status_code, response.json()["code"]) == (409, "has_delivery")


def test_service_close_and_reopen_take_ids_and_tickets(price_list):
    ticket = _partita()
    assert pricing.close(ticket.id, None)["closed"] is True
    assert pricing.close(ticket, None)["already_applied"] is True
    assert pricing.reopen(ticket, None)["closed"] is False
    with pytest.raises(pricing.ChargesError) as error:
        pricing.reopen(ticket.id, None)
    assert error.value.code == "charges_open"


def test_a_partita_with_lines_is_never_removed_from_the_queue(client, price_list):
    _as(client)
    ticket = _partita(status=QueueTicket.STATUS_MILLING)
    _post(client, _url(ticket), {"item_id": _item(price_list, "LAT5").id, "quantity": 1})
    QueueTicket.objects.filter(pk=ticket.pk).update(status=QueueTicket.STATUS_QUEUED)
    from oilmill.services import queue as queue_service

    with pytest.raises(queue_service.QueueError) as error:
        queue_service.remove(ticket.id, actor=None)
    assert (error.value.code, error.value.detail) == (
        "not_removable", "La partita ha addebiti registrati: eliminali (con gli addebiti aperti) prima di toglierla dalla coda.")
    assert QueueTicket.objects.filter(pk=ticket.pk, status=QueueTicket.STATUS_QUEUED).exists()


# --- a line added while the list or its item is deleted ----------------------------------------


def _waiting_on_a_lock(cursor, own_pid):
    cursor.execute("SELECT pg_stat_clear_snapshot()")  # pg_stat_activity is a snapshot per transaction
    cursor.execute("SELECT count(*) FROM pg_stat_activity WHERE pid <> %s AND wait_event_type = 'Lock' "
                   "AND datname = current_database() AND query ILIKE %s", [own_pid, "%oilmill_pricelist%"])
    return cursor.fetchone()[0] > 0


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("target,hook", [("list", "price_list_referenced"), ("item", "price_list_in_use")])
def test_a_line_added_during_a_deletion_waits_for_it_and_is_never_a_500(monkeypatch, target, hook):
    """The deletion holds the list's lock between its "unused" check and the delete: the line
    waits for it (pricing.add_line locks the list after the ticket), then finds no item (400),
    instead of inserting a line whose item is deleted under it (a 500 at the commit)."""
    from rest_framework.test import APIRequestFactory, force_authenticate

    from oilmill.views.pricing import PriceListDetailView, PriceListItemDetailView

    price_list = PriceListFactory(valid_from=timezone.localdate().replace(day=1))
    tin = PriceListItemFactory(price_list=price_list, kind=PriceListItem.KIND_CONTAINER, code="LAT5",
                               unit=PriceListItem.UNIT_PIECE)
    ticket = _partita()
    admin = UserFactory(role=UserProfile.ROLE_ADMIN)
    checked, release = threading.Event(), threading.Event()
    original = getattr(pricing, hook)

    def held_check(*args, **kwargs):
        """The deletion's check, under the list lock: it waits until the line is waiting."""
        result = original(*args, **kwargs)
        checked.set()
        release.wait(timeout=20)
        return result

    monkeypatch.setattr(pricing, hook, held_check)
    outcome = {}

    def delete():
        try:
            if target == "list":
                request = APIRequestFactory().delete(f"/api/v1/price-lists/{price_list.id}/")
                force_authenticate(request, user=admin)
                outcome["delete"] = PriceListDetailView.as_view()(request, pk=price_list.id).status_code
            else:
                request = APIRequestFactory().delete(f"/api/v1/price-lists/{price_list.id}/items/{tin.id}/")
                force_authenticate(request, user=admin)
                outcome["delete"] = PriceListItemDetailView.as_view()(request, pk=price_list.id, item_id=tin.id).status_code
        finally:
            connection.close()

    def add():
        try:
            outcome["add"] = pricing.add_line(ticket.id, tin.id, "2", actor=None)
        except pricing.ChargesError as exc:
            outcome["add"] = (exc.status, exc.code)
        finally:
            connection.close()

    deleting = threading.Thread(target=delete)
    deleting.start()
    assert checked.wait(timeout=20)
    adding = threading.Thread(target=add)
    adding.start()
    waited = False
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_backend_pid()")
        own = cursor.fetchone()[0]
        deadline = clock.monotonic() + 5
        while clock.monotonic() < deadline and not (waited := _waiting_on_a_lock(cursor, own)):
            clock.sleep(0.02)
    release.set()
    deleting.join(timeout=30)
    adding.join(timeout=30)

    assert waited  # the line really waited for the deletion's lock
    assert outcome["delete"] == 204
    assert outcome["add"] == (400, "invalid_item")
    assert not PartitaCharge.objects.exists()
