"""Step F21: revenue over a date range in Decimal, audited repricing, one definition of kg."""

import json
from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from oilmill.models import AppConfiguration, AuditEvent, PriceListItem, QueueTicket, UserProfile, Weighing
from oilmill.services import pricing
from oilmill.services.insights import build_operations_insights
from oilmill.tests.factories import (
    CustomerFactory,
    PriceListFactory,
    PriceListItemFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)
from oilmill.views.settings_dashboard import todays_customer_charges

pytestmark = pytest.mark.django_db


def _at(day, hour=9):
    return timezone.make_aware(datetime.combine(day, time(hour)))


@pytest.fixture
def mario():
    config = AppConfiguration.get_current()
    config.member_price_per_kg = Decimal("0.15")
    config.save()
    customer = CustomerFactory(is_member=True)
    today = timezone.localdate()
    WeighingFactory(customer=customer, net_kg=Decimal("312.500"), occurred_at=_at(today), applied_price_per_kg=None)
    WeighingFactory(customer=customer, net_kg=Decimal("187.250"), occurred_at=_at(today, 10), applied_price_per_kg=None)
    WeighingFactory(customer=customer, net_kg=Decimal("100.000"), occurred_at=_at(today - timedelta(days=1)), applied_price_per_kg=Decimal("0.20"))
    WeighingFactory(customer=customer, net_kg=Decimal("999.000"), occurred_at=_at(today), is_validated=False)  # pending: not billed
    return customer


def _get(client, query=""):
    return client.get(f"/api/v1/revenue/customers/{query}")


def test_revenue_is_decimal_and_rounded_per_line(client, mario):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    body = _get(client).json()

    (row,) = body["customers"]
    assert (row["total_kg"], row["price_per_kg"], row["amount_due"]) == ("499.750", "0.15", "74.97")  # 46.88 + 28.09
    assert [line["amount"] for line in row["weighings"]] == ["46.88", "28.09"]
    assert sorted(row["weighings"][0]) == ["amount", "id", "net_kg", "occurred_at", "price_per_kg"]
    assert body["totals"] == {"customers": 1, "total_kg": "499.750", "amount_due": "74.97"}


def test_a_date_range_adds_the_previous_days(client, mario):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    today = timezone.localdate()
    body = _get(client, f"?date_from={today - timedelta(days=1)}&date_to={today}").json()

    (row,) = body["customers"]
    assert row["total_kg"] == "599.750"
    assert row["amount_due"] == "94.97"  # + 100 kg x 0.20 of yesterday
    assert _get(client, "?date_from=2026-13-01").status_code == 400
    assert _get(client, f"?date_from={today}&date_to={today - timedelta(days=1)}").status_code == 400
    assert _get(client, f"?date_from={today - timedelta(days=400)}&date_to={today}").status_code == 400
    assert client.get("/api/v1/revenue/today-customers/").status_code == 404  # the former path is gone


def test_repricing_is_for_administrators_and_audited_line_by_line(client, mario):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    url = f"/api/v1/revenue/customers/{mario.id}/"
    assert client.patch(url, json.dumps({"price_per_kg": "0.10"}), content_type="application/json").status_code == 403

    admin = UserFactory(role=UserProfile.ROLE_ADMIN)
    client.force_login(admin)
    response = client.patch(url, json.dumps({"price_per_kg": "0.10"}), content_type="application/json")

    assert response.status_code == 200, response.content
    assert response.json()["amount_due"] == "49.98"  # 31.25 + 18.73 (rounded per line)
    today_lines = Weighing.objects.filter(customer=mario, is_validated=True, occurred_at__date=timezone.localdate())
    assert set(today_lines.values_list("applied_price_per_kg", flat=True)) == {Decimal("0.10")}
    assert Weighing.objects.get(customer=mario, net_kg=Decimal("100.000")).applied_price_per_kg == Decimal("0.20")  # other day
    summary = AuditEvent.objects.get(event_type="revenue.repriced")
    assert summary.actor == admin and summary.payload["price_per_kg"] == "0.1000"  # 4 decimals, as stored
    assert AuditEvent.objects.filter(event_type="weighing.edited", actor=admin).count() == 2


def test_repricing_takes_four_decimals_like_a_price_per_quintal(client, mario):
    # F3: 13.50 €/q.le is exactly 0.1350 €/kg; the amounts stay rounded per line
    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    url = f"/api/v1/revenue/customers/{mario.id}/"
    response = client.patch(url, json.dumps({"price_per_kg": "0.1350"}), content_type="application/json")

    assert response.status_code == 200, response.content
    row = response.json()
    assert [line["price_per_kg"] for line in row["weighings"]] == ["0.1350", "0.1350"]
    assert [line["amount"] for line in row["weighings"]] == ["42.19", "25.28"]  # 42.1875, 25.27875
    assert row["amount_due"] == "67.47"
    assert row["partita_lines"] == []  # no partita: no lines beyond the weighings
    for value in ("abc", "-0.01", "NaN", "1000000"):
        assert client.patch(url, json.dumps({"price_per_kg": value}), content_type="application/json").status_code == 400


def test_dashboard_statistics_and_revenue_count_the_same_kilos(client, mario):
    # dashboard: validated weighings per day; statistics counted only those already in a partita
    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    today = timezone.localdate()
    insights_kg = {row["date"]: row["kg"] for row in build_operations_insights()["charts"]["period_weights"]}
    dashboard = client.get("/api/v1/dashboard/summary/?period=week").json()
    dashboard_kg = {row["date"]: row["kg"] for row in dashboard["charts"]["period_weights"]}

    assert insights_kg[today.isoformat()] == dashboard_kg[today.isoformat()] == "499.750"
    assert insights_kg[(today - timedelta(days=1)).isoformat()] == "100.000"


def test_the_row_price_is_the_applied_one_when_every_line_shares_it(client, mario):
    # the default price is 0.15: the row used to say 0.15 for weighings billed at 0.20
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    yesterday = timezone.localdate() - timedelta(days=1)

    (row,) = _get(client, f"?date_from={yesterday}&date_to={yesterday}").json()["customers"]

    assert row["mixed_prices"] is False and Decimal(row["price_per_kg"]) == Decimal("0.20")
    assert row["amount_due"] == "20.00"


def test_the_row_price_is_null_and_mixed_when_the_lines_differ(client, mario):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    today = timezone.localdate()

    (row,) = _get(client, f"?date_from={today - timedelta(days=1)}&date_to={today}").json()["customers"]

    assert (row["price_per_kg"], row["mixed_prices"]) == (None, True)  # 0.15 (default) today, 0.20 yesterday
    assert {Decimal(line["price_per_kg"]) for line in row["weighings"]} == {Decimal("0.15"), Decimal("0.20")}


def test_equal_prices_with_different_decimals_are_not_mixed(client, mario):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    today = timezone.localdate()
    yesterday = today - timedelta(days=1)
    Weighing.objects.filter(customer=mario, is_validated=True, occurred_at__date=yesterday).update(applied_price_per_kg=Decimal("0.15"))

    (row,) = _get(client, f"?date_from={yesterday}&date_to={today}").json()["customers"]

    # today: no applied price, the default 0.15; yesterday: 0.15 applied
    assert row["mixed_prices"] is False and Decimal(row["price_per_kg"]) == Decimal("0.15")


# --- F3: partita lines (minimum top-ups, services) in the revenue -------------------------


def _tin_list(day):
    """Milling 12 €/q.le with a 2 q.li minimum and a 5 L tin at 4 €, valid from ``day``'s 1st."""
    price_list = PriceListFactory(valid_from=day.replace(day=1))
    PriceListItemFactory(price_list=price_list, code="MOL", unit=PriceListItem.UNIT_QUINTAL, minimum_quantity=Decimal("2"),
                         price_member=Decimal("12"), price_non_member=Decimal("12"))
    return PriceListItemFactory(price_list=price_list, kind=PriceListItem.KIND_CONTAINER, code="LAT5",
                                unit=PriceListItem.UNIT_PIECE, price_member=Decimal("4"), price_non_member=Decimal("4"))


def _partita_with_tins(day):
    """A completed partita of 150 kg at 0.12 €/kg (2 q.li minimum) with 2 tins."""
    tin = _tin_list(day)
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer, net_kg=Decimal("150.000"), occurred_at=_at(day),
                               applied_price_per_kg=Decimal("0.1200"))
    ticket = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_COMPLETED, olives_kg=Decimal("150.00"),
                                weighings=[weighing])
    pricing.add_line(ticket.id, tin.id, "2", actor=None)
    return customer, ticket


def test_partita_lines_are_in_the_customer_total(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    customer, ticket = _partita_with_tins(timezone.localdate())
    body = _get(client).json()

    (row,) = body["customers"]
    assert row["customer_id"] == customer.id
    assert [line["amount"] for line in row["weighings"]] == ["18.00"]
    assert [(line["kind"], line["amount"], line["ticket_id"]) for line in row["partita_lines"]] == [
        ("minimum", "6.00", ticket.id), ("manual", "8.00", ticket.id),
    ]
    assert row["amount_due"] == "32.00"  # 18.00 weighings + 6.00 minimum + 8.00 tins
    assert body["totals"]["amount_due"] == "32.00"
    assert row["price_per_kg"] == "0.1200"


def test_closed_partita_lines_come_from_the_snapshot(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    _customer, ticket = _partita_with_tins(timezone.localdate())
    pricing.close(ticket, None)
    PriceListItem.objects.update(price_member=Decimal("99"), price_non_member=Decimal("99"))

    (row,) = _get(client).json()["customers"]
    assert [(line["kind"], line["amount"], line["closed"]) for line in row["partita_lines"]] == [
        ("minimum", "6.00", True), ("manual", "8.00", True),
    ]
    assert row["amount_due"] == "32.00"


def test_partita_lines_follow_the_partita_date(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    yesterday = timezone.localdate() - timedelta(days=1)
    _partita_with_tins(yesterday)

    assert _get(client).json()["customers"] == []
    (row,) = _get(client, f"?date_from={yesterday}&date_to={yesterday}").json()["customers"]
    assert row["amount_due"] == "32.00"


def test_a_customer_with_only_partita_lines_has_a_row(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    tin = _tin_list(timezone.localdate())
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED, olives_kg=Decimal("250.00"))  # manual partita
    pricing.add_line(ticket.id, tin.id, 1, actor=None)

    (row,) = _get(client).json()["customers"]
    assert (row["total_kg"], row["weighings"], row["price_per_kg"]) == ("0.000", [], None)
    # no weighing represents the milling of a manual partita: its line is in the revenue
    # (250 kg at 12 €/q.le, above the 2 q.li minimum), with the tin
    assert [(line["kind"], line["quantity"], line["amount"]) for line in row["partita_lines"]] == [
        ("milling", "250.000", "30.00"), ("manual", "1.000", "4.00"),
    ]
    assert row["amount_due"] == "34.00"


def test_a_closed_manual_partita_keeps_its_milling_line(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    _tin_list(timezone.localdate())
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED, olives_kg=Decimal("150.00"))  # manual partita
    pricing.close(ticket, None)
    PriceListItem.objects.update(price_member=Decimal("99"), price_non_member=Decimal("99"))

    (row,) = _get(client).json()["customers"]
    assert [(line["kind"], line["amount"], line["closed"]) for line in row["partita_lines"]] == [
        ("milling", "18.00", True), ("minimum", "6.00", True),
    ]
    assert row["amount_due"] == "24.00" == pricing.summary(QueueTicket.objects.get(pk=ticket.pk))["total"]


def test_a_partita_with_weighings_leaves_its_milling_line_to_them(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    _partita_with_tins(timezone.localdate())
    (row,) = _get(client).json()["customers"]
    assert "milling" not in {line["kind"] for line in row["partita_lines"]}
    assert row["amount_due"] == "32.00"  # 18.00 once, from the weighing


def test_without_partita_lines_the_totals_do_not_change(client, mario):
    # the E2E seed: a milling item without minimum nor automatic items, no lines
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    PriceListItemFactory(price_list=PriceListFactory(valid_from=timezone.localdate().replace(day=1)), code="MOL")
    QueueTicketFactory(customer=mario, status=QueueTicket.STATUS_COMPLETED,
                       weighings=list(Weighing.objects.filter(customer=mario, is_validated=True)))

    (row,) = _get(client).json()["customers"]
    assert (row["amount_due"], row["partita_lines"]) == ("74.97", [])


def test_members_pay_the_member_price_on_the_partita_lines(client):
    """Members and non-members of one list, each with 150 kg and 2 tins: minimum, washing and
    tins at their own prices, in the lines and in the totals."""
    from oilmill.tests.test_charges import member_price_list

    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    today = timezone.localdate()
    price_list = member_price_list(today.replace(day=1))
    tin = price_list.items.get(code="LAT5")
    rows = {}
    for is_member, price in ((True, "0.1000"), (False, "0.1200")):
        customer = CustomerFactory(is_member=is_member)
        weighing = WeighingFactory(customer=customer, net_kg=Decimal("150.000"), occurred_at=_at(today),
                                   applied_price_per_kg=Decimal(price))
        ticket = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_COMPLETED, olives_kg=Decimal("150.00"),
                                    weighings=[weighing])
        pricing.add_line(ticket.id, tin.id, "2", actor=None)
        rows[is_member] = customer.id

    by_customer = {row["customer_id"]: row for row in _get(client).json()["customers"]}
    member, non_member = by_customer[rows[True]], by_customer[rows[False]]
    assert [(line["kind"], line["unit_price"], line["amount"]) for line in member["partita_lines"]] == [
        ("minimum", "0.1000", "5.00"), ("auto", "0.8000", "1.20"), ("manual", "3.5000", "7.00"),
    ]
    assert [(line["kind"], line["unit_price"], line["amount"]) for line in non_member["partita_lines"]] == [
        ("minimum", "0.1200", "6.00"), ("auto", "1.0000", "1.50"), ("manual", "4.0000", "8.00"),
    ]
    assert (member["amount_due"], non_member["amount_due"]) == ("28.20", "33.50")  # 15.00 + 13.20, 18.00 + 15.50


def _reprice(client, customer, price):
    return client.patch(f"/api/v1/revenue/customers/{customer.id}/", json.dumps({"price_per_kg": price}),
                        content_type="application/json")


def test_repricing_never_touches_a_partita_with_closed_charges(client):
    """Review A: 150 kg at 0.12 €/kg with a 20 € minimum closes at 18.00 + 2.00. Repricing to
    0.15 would show 22.50 + 2.00 in the revenue while the closed charges say 20.00: refused,
    and nothing is repriced, not even the customer's weighings outside that partita."""
    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    today = timezone.localdate()
    price_list = PriceListFactory(valid_from=today.replace(day=1))
    PriceListItemFactory(price_list=price_list, code="MOL", minimum_amount=Decimal("20.00"))
    customer = CustomerFactory()
    milled = WeighingFactory(customer=customer, net_kg=Decimal("150.000"), occurred_at=_at(today),
                             applied_price_per_kg=Decimal("0.1200"))
    free = WeighingFactory(customer=customer, net_kg=Decimal("50.000"), occurred_at=_at(today, 10),
                           applied_price_per_kg=Decimal("0.1200"))
    ticket = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_COMPLETED, olives_kg=Decimal("150.00"),
                                weighings=[milled])
    assert pricing.close(ticket, None)["total"] == "20.00"
    before = _get(client).json()["customers"][0]

    response = _reprice(client, customer, "0.15")
    assert response.status_code == 409
    body = response.json()
    assert (body["code"], body["weighing_ids"], body["queue_ticket_ids"]) == ("charges_closed", [milled.id], [ticket.id])
    assert set(Weighing.objects.filter(customer=customer).values_list("applied_price_per_kg", flat=True)) == {Decimal("0.1200")}
    assert not AuditEvent.objects.filter(event_type__in=["revenue.repriced", "weighing.edited"]).exists()
    assert _get(client).json()["customers"][0] == before  # 18.00 + 6.00 + 2.00 = 26.00, as closed
    assert before["amount_due"] == "26.00"

    pricing.reopen(ticket, None)  # an administrator reopens: then the repricing applies
    repriced = _reprice(client, customer, "0.15")
    assert repriced.status_code == 200
    assert repriced.json()["amount_due"] == "30.00"  # 22.50 + 7.50, the minimum is met
    assert pricing.summary(QueueTicket.objects.get(pk=ticket.pk))["total"] == "22.50"
    assert free.id in {line["id"] for line in repriced.json()["weighings"]}


# --- queries: a fixed set, never one per customer, weighing, partita or line ----------------


def _revenue_queries(user):
    """The endpoint alone: authenticated without a session (its lookup and its save are the
    same for every page), the role check included."""
    request = APIRequestFactory().get("/api/v1/revenue/customers/")
    force_authenticate(request, user=user)
    with CaptureQueriesContext(connection) as queries:
        response = todays_customer_charges(request)
    assert response.status_code == 200
    return len(queries), response.data


def _charged_customers(day, count, *, tin, close_every=None):
    """``count`` customers, each with a weighing without an applied price (its default comes
    from the list of its day) in a completed partita with 2 tins (closed every
    ``close_every``), and as many manual partite with a tin (their customers have partita
    lines and no weighing)."""
    for index in range(count):
        customer = CustomerFactory(is_member=index % 2 == 0)
        weighing = WeighingFactory(customer=customer, net_kg=Decimal("90.000"), occurred_at=_at(day), applied_price_per_kg=None)
        ticket = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_COMPLETED, olives_kg=Decimal("90.00"),
                                    weighings=[weighing])
        pricing.add_line(ticket.id, tin.id, "2", actor=None)
        if close_every and index % close_every == 0:
            pricing.close(ticket.id, None)
        manual = QueueTicketFactory(customer=CustomerFactory(), status=QueueTicket.STATUS_COMPLETED, olives_kg=Decimal("40.00"))
        pricing.add_line(manual.id, tin.id, 1, actor=None)


# the role; the configuration, the weighings, the price lists and their items, the partite with
# their weighings and their lines (pricing.revenue_partita_lines); the customers with partita
# lines only (one query whatever their number)
REVENUE_QUERIES = 9


def test_the_revenue_page_costs_a_fixed_set_of_queries_and_never_grows_with_the_data():
    """The partita lines (F3) are computed in memory from one read of the price lists, the
    partite, their weighings and their lines: more customers, partite, lines, minimums,
    automatic items, default prices and closed charges cost no query."""
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    AppConfiguration.get_current()
    today = timezone.localdate()
    tin = _tin_list(today)
    PriceListItemFactory(price_list=tin.price_list, kind=PriceListItem.KIND_WASHING, code="LAV", unit=PriceListItem.UNIT_QUINTAL,
                         auto_apply=True, price_member=Decimal("1"), price_non_member=Decimal("1"))
    _charged_customers(today, 1, tin=tin)
    before, body = _revenue_queries(user)
    assert len(body["customers"]) == 2
    assert before <= REVENUE_QUERIES

    _charged_customers(today, 10, tin=tin, close_every=3)
    after, body = _revenue_queries(user)
    assert len(body["customers"]) == 22
    assert after == before
    # the lines are really computed: 90 kg under the 2 q.li minimum, washing on the kilos, 2 tins
    priced = [row for row in body["customers"] if row["weighings"]]
    assert len(priced) == 11
    assert all([line["kind"] for line in row["partita_lines"]] == ["minimum", "auto", "manual"] for row in priced)
    # the top-up of 110 kg at 12 €/q.le, the default price of the list of the weighing's day
    assert all(row["partita_lines"][0]["amount"] == "13.20" for row in priced)


def test_a_weighing_without_a_price_is_valued_with_the_list_of_its_day_like_the_charges(client):
    config = AppConfiguration.get_current()
    config.non_member_price_per_kg = Decimal("0.10")
    config.save()
    PriceListItemFactory(price_list=PriceListFactory(), price_member=Decimal("0.1200"), price_non_member=Decimal("0.1500"))
    customer = CustomerFactory(is_member=False)
    WeighingFactory(customer=customer, net_kg=Decimal("200.000"), occurred_at=_at(timezone.localdate()), applied_price_per_kg=None)
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))

    (row,) = _get(client).json()["customers"]

    assert (row["price_per_kg"], row["amount_due"]) == ("0.1500", "30.00")


def test_a_milling_item_of_zero_euro_is_a_price_not_a_missing_one(client):
    config = AppConfiguration.get_current()
    config.non_member_price_per_kg = Decimal("0.18")
    config.save()
    today = timezone.localdate()
    PriceListItemFactory(price_list=PriceListFactory(valid_from=today.replace(day=1)), code="MOL",
                         price_member=Decimal("0"), price_non_member=Decimal("0"))
    customer = CustomerFactory(is_member=False)
    WeighingFactory(customer=customer, net_kg=Decimal("100.000"), occurred_at=_at(today), applied_price_per_kg=None)
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    (row,) = _get(client).json()["customers"]
    assert ([line["price_per_kg"] for line in row["weighings"]], row["amount_due"]) == (["0.0000"], "0.00")
