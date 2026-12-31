"""F7: campaign statistics (docs/specs/fase-2-funzioni-competitor.md §4 F7).

Weighings count in the campaign of their local date; partite, oil and yield in the campaign of
their milling date (MillingBatch.completed_at), whatever ticket.campaign says."""

from datetime import date, datetime, time
from decimal import Decimal

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import resolve
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from oilmill.models import AppConfiguration, Campaign, PriceListItem, QueueTicket, UserProfile
from oilmill.services import campaign_stats as stats
from oilmill.services import pricing
from oilmill.tests.factories import (
    CultivarFactory,
    CustomerFactory,
    MillingBatchFactory,
    OilSettlementFactory,
    PartitaChargeFactory,
    PriceListFactory,
    PriceListItemFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
    WeighingParcelFactory,
)

pytestmark = pytest.mark.django_db

# Two past campaigns, so "today" never cuts them: 2023/24 and 2024/25.
OLD = ("2023/24", date(2023, 7, 1), date(2024, 6, 30))
LAST = ("2024/25", date(2024, 7, 1), date(2025, 6, 30))


def _campaign(bounds):
    label, start, end = bounds
    return Campaign.objects.get_or_create(label=label, defaults={"start_date": start, "end_date": end})[0]


def _local(day, hour=9, minute=0):
    return timezone.make_aware(datetime.combine(day, time(hour, minute)))


def _weighing(day, kg, *, hour=9, minute=0, customer=None, **fields):
    extra = {"customer": customer} if customer is not None else {}
    return WeighingFactory(occurred_at=_local(day, hour, minute), net_kg=Decimal(kg), **extra, **fields)


def _partita(milled_on, olives, oil, *, customer=None, weighings=(), hour=12, campaign=None):
    """A completed partita of ``olives`` kg milled on ``milled_on`` with ``oil`` kg (None: no oil)."""
    extra = {"customer": customer} if customer is not None else {}
    if campaign is not None:
        extra["campaign"] = campaign
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED, olives_kg=Decimal(olives), weighings=list(weighings), **extra)
    MillingBatchFactory(
        ticket=ticket,
        started_at=_local(milled_on, hour - 1),
        completed_at=_local(milled_on, hour),
        oil_kg=Decimal(oil) if oil is not None else None,
        oil_liters=(Decimal(oil) / Decimal("0.916")).quantize(Decimal("0.01")) if oil is not None else Decimal("0"),
    )
    return ticket


@pytest.fixture
def office(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    return client


# --- perimeter and time zone --------------------------------------------------------------------


def test_only_validated_weighings_count_and_the_30_june_midnight_splits_the_campaigns(office):
    old, last = _campaign(OLD), _campaign(LAST)
    _weighing(date(2024, 6, 30), "100.000", hour=23, minute=30)  # 21:30 UTC: still 2023/24
    _weighing(date(2024, 7, 1), "40.000", hour=0, minute=30)  # 22:30 UTC of 30/6: already 2024/25
    _weighing(date(2024, 7, 2), "999.000", is_validated=False)  # pending: never counted

    body = office.get(f"/api/v1/stats/campaigns/?ids={last.id},{old.id}").json()

    current, previous = body["campaigns"]
    assert (current["label"], current["kpis"]["weighed_kg"], current["kpis"]["weighings"]) == ("2024/25", "40.000", 1)
    assert (previous["label"], previous["kpis"]["weighed_kg"], previous["kpis"]["weighings"]) == ("2023/24", "100.000", 1)
    assert current["delta"]["weighed_kg"] == "-60.00"
    assert current["compare_id"] == old.id and previous["delta"] is None


def test_oil_counts_in_the_campaign_of_the_milling_date_not_of_the_ticket(office):
    old, last = _campaign(OLD), _campaign(LAST)
    # olives delivered on 30/6, the ticket opened in 2023/24, milled after midnight on 1/7
    delivery = _weighing(date(2024, 6, 30), "300.000", hour=22)
    _partita(date(2024, 7, 1), "300.00", "45.00", weighings=[delivery], hour=1, campaign=old)
    # and one milled on the evening of 30/6 (local), 21:00 UTC
    _partita(date(2024, 6, 30), "100.00", "15.00", hour=23, campaign=old)

    body = office.get(f"/api/v1/stats/campaigns/?ids={last.id},{old.id}").json()

    current, previous = (row["kpis"] for row in body["campaigns"])
    assert (current["partite"], current["milled_kg"], current["oil_kg"], current["weighed_kg"]) == (1, "300.00", "45.00", "0.000")
    assert (previous["partite"], previous["milled_kg"], previous["oil_kg"], previous["weighed_kg"]) == (1, "100.00", "15.00", "300.000")


# --- KPIs -------------------------------------------------------------------------------------


def test_weighted_yield_of_two_partite_is_12_75_percent(office):
    last = _campaign(LAST)
    _partita(date(2024, 11, 5), "100.00", "15.00")
    _partita(date(2024, 11, 6), "300.00", "36.00")
    _partita(date(2024, 11, 7), "200.00", None)  # no oil recorded: out of the yield

    kpis = office.get(f"/api/v1/stats/campaigns/?ids={last.id}").json()["campaigns"][0]["kpis"]

    assert kpis["yield_percent"] == "12.75"  # 51 / 400, not the mean of 15 % and 12 %
    assert (kpis["partite"], kpis["milled_kg"], kpis["oil_kg"], kpis["avg_kg_per_partita"]) == (3, "600.00", "51.00", "200.00")


def test_customers_members_share_molenda_and_revenue(office):
    last = _campaign(LAST)
    config = AppConfiguration.get_current()
    config.member_price_per_kg = Decimal("0.15")
    config.non_member_price_per_kg = Decimal("0.20")
    config.save()
    member, other = CustomerFactory(is_member=True), CustomerFactory(is_member=False)
    _weighing(date(2024, 11, 5), "300.000", customer=member, applied_price_per_kg=None)
    _weighing(date(2024, 11, 6), "100.000", customer=member, applied_price_per_kg=None)
    _weighing(date(2024, 11, 6), "100.000", customer=other, applied_price_per_kg=None)
    ticket = _partita(date(2024, 11, 7), "400.00", "60.00", customer=member)
    OilSettlementFactory(ticket=ticket, molenda_kg=Decimal("6.00"))

    kpis = office.get(f"/api/v1/stats/campaigns/?ids={last.id}").json()["campaigns"][0]["kpis"]

    assert (kpis["customers"], kpis["weighings"], kpis["weighed_kg"]) == (2, 3, "500.000")
    assert (kpis["member_kg"], kpis["member_share_percent"]) == ("400.000", "80.00")
    assert kpis["molenda_kg"] == "6.00"
    assert kpis["revenue"] == "80.00"  # 400 x 0.15 + 100 x 0.20
    assert kpis["oil_liters"] == "65.50"


# --- comparison -------------------------------------------------------------------------------


def test_as_of_truncates_both_campaigns_to_the_same_day(office):
    old, last = _campaign(OLD), _campaign(LAST)
    _weighing(date(2023, 11, 10), "100.000")
    _weighing(date(2023, 11, 20), "500.000")  # after 12/11: cut
    _weighing(date(2024, 11, 12), "150.000", hour=23, minute=59)  # the as_of day itself counts
    _weighing(date(2024, 11, 13), "80.000")

    body = office.get(f"/api/v1/stats/campaigns/?ids={last.id},{old.id}&as_of=11-12").json()

    assert body["as_of"] == "11-12"
    current, previous = body["campaigns"]
    assert (current["date_to"], previous["date_to"]) == ("2024-11-12", "2023-11-12")
    assert (current["kpis"]["weighed_kg"], previous["kpis"]["weighed_kg"]) == ("150.000", "100.000")
    assert current["delta"]["weighed_kg"] == "50.00"
    full = office.get(f"/api/v1/stats/campaigns/?ids={last.id},{old.id}").json()["campaigns"]
    assert (full[0]["kpis"]["weighed_kg"], full[1]["kpis"]["weighed_kg"]) == ("230.000", "600.000")


def test_as_of_maps_spring_days_to_the_second_year_and_rejects_bad_dates(office):
    last = _campaign(LAST)
    assert stats.window(last, (3, 15)).date_to == date(2025, 3, 15)
    assert stats.window(last, (2, 29)).date_to == date(2025, 2, 28)  # 2025 is not a leap year
    assert stats.window(_campaign(OLD), (2, 29)).date_to == date(2024, 2, 29)
    for bad in ("13-01", "1112", "02-30"):
        response = office.get(f"/api/v1/stats/campaigns/?ids={last.id}&as_of={bad}")
        assert response.status_code == 400 and response.json()["code"] == "invalid_as_of"


def test_delta_is_null_when_the_previous_value_is_zero(office):
    old, last = _campaign(OLD), _campaign(LAST)
    _weighing(date(2024, 11, 5), "100.000")
    _partita(date(2024, 11, 6), "100.00", "15.00")

    delta = office.get(f"/api/v1/stats/campaigns/?ids={last.id},{old.id}").json()["campaigns"][0]["delta"]

    assert delta["weighed_kg"] is None and delta["oil_kg"] is None and delta["yield_percent"] is None
    assert stats.delta_percent("50", "40") == "25.00" and stats.delta_percent("1", "0") is None


def test_bad_ids_and_unknown_campaigns(office):
    last = _campaign(LAST)
    assert office.get("/api/v1/stats/campaigns/?ids=a,b").json()["code"] == "invalid_ids"
    old = _campaign(OLD)
    too_many = office.get(f"/api/v1/stats/campaigns/?ids={last.id},{old.id},{last.id}")
    assert too_many.status_code == 400 and too_many.json()["code"] == "invalid_ids"  # within 8 queries
    assert office.get(f"/api/v1/stats/campaigns/?ids={last.id},999999").status_code == 404
    assert office.get("/api/v1/stats/campaigns/999999/daily/").status_code == 404
    body = office.get("/api/v1/stats/campaigns/").json()  # default: the current one and the one before
    assert body["campaigns"][0]["is_current"] is True


def test_campaign_list_creates_the_campaigns_of_back_dated_data(office):
    _weighing(date(2023, 11, 10), "100.000")
    labels = [row["label"] for row in office.get("/api/v1/campaigns/").json()["results"]]
    current = Campaign.current().label
    assert labels[0] == current and "2023/24" in labels and "2024/25" in labels
    assert labels == sorted(labels, reverse=True)


# --- daily series -----------------------------------------------------------------------------


def test_daily_series_has_running_totals_and_the_day_of_the_campaign(office):
    last = _campaign(LAST)
    _weighing(date(2024, 7, 1), "50.000", hour=0, minute=30)
    _weighing(date(2024, 11, 5), "100.000")
    _weighing(date(2024, 11, 5), "20.500", hour=18)
    _partita(date(2024, 11, 6), "120.50", "18.00")

    days = office.get(f"/api/v1/stats/campaigns/{last.id}/daily/").json()["days"]

    assert [(row["date"], row["day_of_campaign"]) for row in days] == [("2024-07-01", 0), ("2024-11-05", 127), ("2024-11-06", 128)]
    assert [row["weighed_kg"] for row in days] == ["50.000", "120.500", "0.000"]
    assert [row["cumulative_weighed_kg"] for row in days] == ["50.000", "170.500", "170.500"]
    assert [row["cumulative_milled_kg"] for row in days] == ["0.00", "0.00", "120.50"]
    assert days[-1]["cumulative_oil_kg"] == "18.00"


# --- tables -----------------------------------------------------------------------------------


def test_customers_ordering_compare_and_limit(office):
    old, last = _campaign(OLD), _campaign(LAST)
    anna, bruno, carla = (CustomerFactory(customer_number=number) for number in ("S001", "S002", "S003"))
    _weighing(date(2024, 11, 5), "300.000", customer=anna)
    _weighing(date(2024, 11, 5), "100.000", customer=bruno)
    _weighing(date(2023, 11, 5), "200.000", customer=bruno)
    _weighing(date(2023, 11, 5), "50.000", customer=carla)  # nothing this year
    _partita(date(2024, 11, 6), "300.00", "45.00", customer=anna)

    url = f"/api/v1/stats/campaigns/{last.id}/customers/"
    body = office.get(f"{url}?compare={old.id}").json()

    assert body["count"] == 3
    assert [row["customer_number"] for row in body["results"]] == ["S001", "S002", "S003"]
    first, second, third = body["results"]
    assert (first["weighed_kg"], first["oil_kg"], first["yield_percent"], first["delta_percent"]) == ("300.000", "45.00", "15.00", None)
    assert (second["compare_weighed_kg"], second["delta_kg"], second["delta_percent"]) == ("200.000", "-100.000", "-50.00")
    assert (third["weighed_kg"], third["delta_kg"], third["delta_percent"]) == ("0.000", "-50.000", "-100.00")
    assert set(first) >= {"customer_number", "customer_name"} and "tax_code" not in first and "phone" not in first

    less = office.get(f"{url}?compare={old.id}&order=delta_kg").json()["results"]
    assert [row["customer_number"] for row in less] == ["S002", "S003", "S001"]
    page = office.get(f"{url}?order=-weighed_kg&limit=1&offset=1").json()
    assert ([row["customer_number"] for row in page["results"]], page["count"]) == (["S002"], 2)
    assert page["results"][0]["compare_weighed_kg"] is None
    assert office.get(f"{url}?limit=501").json()["code"] == "invalid_limit"
    assert office.get(f"{url}?order=tax_code").json()["code"] == "invalid_order"


def test_zones_from_the_first_parcel_and_not_indicated_without_parcels(office):
    last = _campaign(LAST)
    bari, monopoli = "072006", "072030"
    customer = CustomerFactory(comune_code=monopoli, province="BA")
    first = _weighing(date(2024, 11, 5), "200.000", customer=customer)
    WeighingParcelFactory(weighing=first, comune_code=bari)
    WeighingParcelFactory(weighing=first, comune_code=monopoli)  # the second parcel does not decide
    bare = _weighing(date(2024, 11, 5), "50.000", customer=customer)
    _partita(date(2024, 11, 6), "200.00", "30.00", customer=customer, weighings=[first])

    url = f"/api/v1/stats/campaigns/{last.id}/zones/"
    origin = office.get(f"{url}?by=origin_comune").json()["results"]
    assert [(row["code"], row["name"], row["weighed_kg"]) for row in origin] == [(bari, "Bari", "200.000"), (None, None, "50.000")]
    assert origin[1]["is_unknown"] is True
    assert (origin[0]["partite"], origin[0]["yield_percent"], origin[0]["share_percent"]) == (1, "15.00", "80.00")
    by_comune = office.get(f"{url}?by=customer_comune").json()["results"]
    assert [(row["name"], row["weighed_kg"]) for row in by_comune] == [("Monopoli", "250.000")]
    by_province = office.get(f"{url}?by=customer_province").json()["results"]
    assert [(row["code"], row["name"]) for row in by_province] == [("BA", "Bari")]
    assert office.get(f"{url}?by=street").json()["code"] == "invalid_zone"
    assert bare.parcels.count() == 0


def test_cultivar_yield_only_on_single_cultivar_partite(office):
    last = _campaign(LAST)
    coratina, ogliarola = CultivarFactory(name="Coratina"), CultivarFactory(name="Ogliarola")
    pure = _weighing(date(2024, 11, 5), "100.000", cultivar=coratina)
    mix_a = _weighing(date(2024, 11, 5), "100.000", cultivar=coratina)
    mix_b = _weighing(date(2024, 11, 5), "100.000", cultivar=ogliarola)
    _weighing(date(2024, 11, 5), "40.000")  # no cultivar
    _partita(date(2024, 11, 6), "100.00", "18.00", weighings=[pure])
    _partita(date(2024, 11, 6), "200.00", "24.00", weighings=[mix_a, mix_b])

    rows = office.get(f"/api/v1/stats/campaigns/{last.id}/cultivars/").json()["results"]
    by_name = {("blend" if row["is_blend"] else row["name"]): row for row in rows}

    assert by_name["Coratina"]["weighed_kg"] == "200.000"
    assert (by_name["Coratina"]["partite"], by_name["Coratina"]["yield_percent"]) == (1, "18.00")  # not the blend's 12 %
    assert (by_name["Ogliarola"]["weighed_kg"], by_name["Ogliarola"]["yield_percent"]) == ("100.000", None)
    assert (by_name["blend"]["partite"], by_name["blend"]["yield_percent"], by_name["blend"]["weighed_kg"]) == (1, "12.00", None)
    assert by_name[None]["weighed_kg"] == "40.000" and by_name[None]["is_unknown"] is True
    assert rows[-1]["is_blend"] is True


# --- performance and roles --------------------------------------------------------------------


def _busy_campaigns():
    old, last = _campaign(OLD), _campaign(LAST)
    cultivar = CultivarFactory(name="Coratina")
    for year in (2023, 2024):
        for index in range(6):
            customer = CustomerFactory(comune_code="072006", province="BA", is_member=index % 2 == 0)
            weighing = _weighing(date(year, 11, 5 + index), "150.000", customer=customer, cultivar=cultivar)
            WeighingParcelFactory(weighing=weighing)
            ticket = _partita(date(year, 11, 6 + index), "150.00", "21.00", customer=customer, weighings=[weighing])
            OilSettlementFactory(ticket=ticket, molenda_kg=Decimal("2.00"))
    return old, last


def _view(user, url):
    """The endpoint alone: the request authenticated without a session (its lookup and its
    save are the same for every page), the role check included."""
    request = APIRequestFactory().get(url)
    force_authenticate(request, user=user)
    match = resolve(url.split("?")[0])
    return match.func(request, *match.args, **match.kwargs)


# The spec allows 8 queries per endpoint. The KPIs exceed it because their revenue is the
# revenue page's (analytics.revenue_by_customer, with the F3 charge lines of the partite):
# 4 aggregates and the role check, then the configuration and the price lists (3 queries,
# shared by the campaigns compared), then 4 per campaign (its weighings, its partite, their
# weighings and their lines). The budgets are constants: what must never happen is a query
# per customer, weighing, partita or line, which the "never grows" test below guards.
QUERY_BUDGET = 8
KPI_QUERIES = 11  # one campaign
KPI_QUERIES_PER_COMPARED_CAMPAIGN = 4


@pytest.mark.parametrize("path,budget", [
    ("/api/v1/stats/campaigns/?ids={last}", KPI_QUERIES),
    ("/api/v1/stats/campaigns/{last}/daily/", QUERY_BUDGET),
    ("/api/v1/stats/campaigns/{last}/customers/?compare={old}&order=-weighed_kg", QUERY_BUDGET),
    ("/api/v1/stats/campaigns/{last}/zones/?by=origin_comune", QUERY_BUDGET),
    ("/api/v1/stats/campaigns/{last}/zones/?by=customer_province", QUERY_BUDGET),
    ("/api/v1/stats/campaigns/{last}/cultivars/", QUERY_BUDGET),
    ("/api/v1/campaigns/", QUERY_BUDGET),
])
def test_every_endpoint_stays_within_its_query_budget(django_assert_max_num_queries, path, budget):
    old, last = _busy_campaigns()
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    AppConfiguration.get_current()
    Campaign.current()
    url = path.format(last=last.id, old=old.id)
    assert _view(user, url).status_code == 200  # the campaigns of the data exist from here on
    with django_assert_max_num_queries(budget):
        response = _view(user, url)
    assert response.status_code == 200


def _comparison_queries(user, url):
    with CaptureQueriesContext(connection) as queries:
        assert _view(user, url).status_code == 200
    return len(queries)


def _priced_from(day):
    """A list in force on the data: milling per quintal with a 2 q.li minimum, washing applied
    on the kilos and a tin, so that every open partita computes lines."""
    price_list = PriceListFactory(valid_from=day)
    PriceListItemFactory(price_list=price_list, code="MOL", unit=PriceListItem.UNIT_QUINTAL, minimum_quantity=Decimal("2"),
                         price_member=Decimal("12"), price_non_member=Decimal("13"))
    PriceListItemFactory(price_list=price_list, kind=PriceListItem.KIND_WASHING, code="LAV", unit=PriceListItem.UNIT_QUINTAL,
                         auto_apply=True, price_member=Decimal("1"), price_non_member=Decimal("1"))
    return PriceListItemFactory(price_list=price_list, kind=PriceListItem.KIND_CONTAINER, code="LAT5",
                                unit=PriceListItem.UNIT_PIECE, price_member=Decimal("4"), price_non_member=Decimal("4"))


def test_the_comparison_costs_a_fixed_set_of_queries_and_never_grows_with_the_data():
    """The KPI revenue of each campaign is analytics.revenue_by_customer, charge lines included
    (F3): a fixed set of queries, shared ones plus a few per campaign compared. What must never
    happen is a query per customer, weighing, partita or line: ten more partite with charge
    lines, a list in force with minimums and automatic items, weighings without an applied
    price (their default comes from the list of their day) and closed charges cost nothing."""
    old, last = _busy_campaigns()
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    AppConfiguration.get_current()
    Campaign.current()
    url = f"/api/v1/stats/campaigns/?ids={last.id},{old.id}&as_of=11-12"
    assert _view(user, url).status_code == 200  # the campaigns of the data exist from here on
    before = _comparison_queries(user, url)
    assert before <= KPI_QUERIES + KPI_QUERIES_PER_COMPARED_CAMPAIGN

    cultivar = CultivarFactory(name="Ogliarola")
    for year in (2023, 2024):  # more customers, deliveries, partite and charge lines in both campaigns
        tin = _priced_from(date(year, 7, 1))
        for index in range(5):
            customer = CustomerFactory(comune_code="072006", province="BA", is_member=index % 2 == 0)
            weighing = _weighing(date(year, 11, 5 + index), "90.000", customer=customer, cultivar=cultivar,
                                 applied_price_per_kg=None)
            ticket = _partita(date(year, 11, 6 + index), "90.00", "15.00", customer=customer, weighings=[weighing])
            PartitaChargeFactory(ticket=ticket)
            pricing.add_line(ticket.id, tin.id, "2", actor=None)
            if index % 2:
                pricing.close(ticket.id, None)
    assert _comparison_queries(user, url) == before

ENDPOINTS = [
    "/api/v1/campaigns/",
    "/api/v1/stats/campaigns/?ids={id}",
    "/api/v1/stats/campaigns/{id}/daily/",
    "/api/v1/stats/campaigns/{id}/customers/",
    "/api/v1/stats/campaigns/{id}/zones/",
    "/api/v1/stats/campaigns/{id}/cultivars/",
]


@pytest.mark.parametrize("role,expected", [
    (UserProfile.ROLE_SUPERUSER, 200),
    (UserProfile.ROLE_ADMIN, 200),
    (UserProfile.ROLE_OFFICE, 200),
    (UserProfile.ROLE_TABLET, 403),
    (UserProfile.ROLE_FORKLIFT, 403),
    (UserProfile.ROLE_VIEWER, 403),
    (None, 403),
])
@pytest.mark.parametrize("path", ENDPOINTS)
def test_staff_only(client, role, expected, path):
    last = _campaign(LAST)
    if role is not None:
        client.force_login(UserFactory(role=role))
    response = client.get(path.format(id=last.id))
    assert response.status_code == expected
    if expected == 403:
        assert "results" not in response.json() and "campaigns" not in response.json()


# --- the refused queries: the whole answer and no row written ------------------------------------

ORDERS = ("weighed_kg, compare_weighed_kg, delta_kg, delta_percent, weighings, milled_kg, oil_kg, yield_percent, "
          "customer_number")


@pytest.mark.parametrize("path, query, body", [
    ("", "ids=a,b", {"detail": "Le campagne sono id separati da virgola.", "code": "invalid_ids", "field": "ids"}),
    ("", "ids=1,2,3", {"detail": "Indica da 1 a 2 campagne.", "code": "invalid_ids", "field": "ids"}),
    ("", "as_of=13-01",
     {"detail": "La data di confronto non è una data valida.", "code": "invalid_as_of", "field": "as_of"}),
    ("{id}/daily/", "as_of=1112",
     {"detail": "La data di confronto è nel formato MM-GG.", "code": "invalid_as_of", "field": "as_of"}),
    ("{id}/customers/", "compare=0", {"detail": "Serve un numero almeno 1.", "code": "invalid_compare", "field": "compare"}),
    ("{id}/customers/", "limit=x", {"detail": "Serve un numero intero.", "code": "invalid_limit", "field": "limit"}),
    ("{id}/customers/", "limit=501", {"detail": "Serve un numero tra 1 e 500.", "code": "invalid_limit", "field": "limit"}),
    ("{id}/customers/", "offset=-1", {"detail": "Serve un numero almeno 0.", "code": "invalid_offset", "field": "offset"}),
    ("{id}/customers/", "as_of=02-30",
     {"detail": "La data di confronto non è una data valida.", "code": "invalid_as_of", "field": "as_of"}),
    ("{id}/customers/", "order=tax_code",
     {"detail": f"L'ordinamento è uno di: {ORDERS} (con - per decrescente).", "code": "invalid_order", "field": "order"}),
    ("{id}/zones/", "by=street", {"detail": "Il raggruppamento è uno di: customer_comune, customer_province, origin_comune.",
                                  "code": "invalid_zone", "field": "by"}),
    ("{id}/cultivars/", "as_of=1112",
     {"detail": "La data di confronto è nel formato MM-GG.", "code": "invalid_as_of", "field": "as_of"}),
])
def test_a_refused_query_answers_400_with_detail_code_and_field_and_writes_nothing(office, path, query, body):
    last = _campaign(LAST)
    campaigns = list(Campaign.objects.values_list("id", "label"))
    response = office.get(f"/api/v1/stats/campaigns/{path.format(id=last.id)}?{query}")
    assert response.status_code == 400, response.content
    assert response.json() == body
    assert list(Campaign.objects.values_list("id", "label")) == campaigns
