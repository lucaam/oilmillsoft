"""ADM-1 rules of the customer position (docs/specs/amministrazione-sian-pacchetti.md §3.3 and
§3.6, ADM1-P01…P08, P12): the oil of a campaign per producer (CUAA), the prudent forecast, the
threshold (law or policy, versioned by date), the codes, the badges and the advisories of an oil
transfer. Time fixed in Europe/Rome; kg compared as strings."""

import importlib
import itertools
from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.apps import apps as django_apps
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AppConfiguration,
    Campaign,
    Customer,
    CustomerCampaignProfile,
    QueueTicket,
    UserProfile,
)
from oilmill.services import compliance, thresholds
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerCampaignProfileFactory,
    CustomerFactory,
    MillingBatchFactory,
    OilCorrectionFactory,
    QueueTicketFactory,
    RegulatoryThresholdFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db
ROME = ZoneInfo("Europe/Rome")
D = Decimal
Q = QueueTicket
P = CustomerCampaignProfile
SEED = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")
NOW = datetime(2026, 11, 18, 10, 0, tzinfo=ROME)
TAX_CODES = (f"TSTCDE{n:010d}" for n in itertools.count())


def at(*args):
    return datetime(*args, tzinfo=ROME)


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    """2026-11-18 10:00 Europe/Rome (campaign 2026/27), with the seeded legal thresholds and the
    default policy (fallback yield 20 %, history mode, confirm)."""
    SEED.seed_thresholds(django_apps, None)
    clock = {"now": NOW}
    monkeypatch.setattr(timezone, "now", lambda: clock["now"])
    return clock


def milled(customer, kg=None, *, liters=None, density="0.9160", olives="1000.00", completed_at=None, status=Q.STATUS_COMPLETED):
    """A partita of ``customer`` milled with ``kg`` (or only ``liters``, as the older batches)."""
    ticket = QueueTicketFactory(customer=customer, status=status, olives_kg=D(olives))
    kg_value = D(kg) if kg is not None else None
    if liters is None and kg_value is not None:
        liters = (kg_value / D(density)).quantize(D("0.01"))
    return MillingBatchFactory(
        ticket=ticket, completed_at=completed_at or NOW, oil_kg=kg_value, oil_liters=D(liters),
        oil_density_kg_per_l=D(density) if density else None, oil_measured_unit="kg" if kg_value is not None else "l",
    )


def position(customer, **kwargs):
    return compliance.evaluate(customer.id, **kwargs)


def codes(pos):
    return [code["code"] for code in pos.codes]


# --- ADM1-P01 conversion ------------------------------------------------------------------------


def test_p01_a_batch_without_kg_counts_its_litres_through_its_density():
    customer = CustomerFactory()
    milled(customer, liters="100.00", density="0.9160")
    assert str(position(customer).loaded_kg) == "91.60"
    milled(customer, "50.00")
    assert str(position(customer).loaded_kg) == "141.60"


def test_p01_a_batch_without_density_uses_the_configured_one():
    config = AppConfiguration.get_current()
    config.oil_density_kg_per_l = D("0.9200")
    config.save()
    customer = CustomerFactory()
    milled(customer, liters="100.00", density=None)
    assert str(position(customer).loaded_kg) == "92.00"


# --- ADM1-P02 campaign of the oil -----------------------------------------------------------------


def test_p02_the_oil_counts_in_the_campaign_of_its_completion():
    customer = CustomerFactory()
    ticket = QueueTicketFactory(customer=customer, status=Q.STATUS_COMPLETED, olives_kg=D("500.00"),
                                campaign=Campaign.for_date(date(2026, 6, 30)))
    MillingBatchFactory(ticket=ticket, started_at=at(2026, 6, 30, 22, 0), completed_at=at(2026, 7, 1, 0, 30),
                        oil_kg=D("80.00"), oil_liters=D("87.34"), oil_density_kg_per_l=D("0.9160"), oil_measured_unit="kg")
    previous = Campaign.for_date(date(2026, 6, 30))
    assert ticket.campaign == previous  # the partita belongs to 2025/26, its oil to 2026/27
    assert str(position(customer).loaded_kg) == "80.00"
    assert str(position(customer, campaign=previous).loaded_kg) == "0.00"
    other = CustomerFactory()
    milled(other, "40.00", completed_at=at(2026, 6, 30, 23, 59))  # still the old campaign
    assert str(position(other, campaign=previous).loaded_kg) == "40.00"
    assert str(position(other).loaded_kg) == "0.00"


def test_a_past_campaign_has_no_forecast():
    customer = CustomerFactory()
    QueueTicketFactory(customer=customer, status=Q.STATUS_QUEUED, olives_kg=D("1000.00"))
    assert str(position(customer).forecast_kg) == "200.00"
    previous = Campaign.for_date(date(2026, 3, 1))
    assert str(position(customer, campaign=previous).forecast_kg) == "0.00"


# --- ADM1-P03 legal threshold 350 -------------------------------------------------------------------


@pytest.mark.parametrize(("kg", "status", "expected"), [
    ("279.99", "green", []),
    ("280.00", "yellow", ["FASCICOLO_NEAR_LIMIT"]),
    ("350.00", "yellow", ["FASCICOLO_NEAR_LIMIT"]),
    ("350.01", "red", ["FASCICOLO_REQUIRED"]),
])
def test_p03_the_legal_threshold_and_its_pre_warning(kg, status, expected):
    customer = CustomerFactory()
    CustomerCampaignProfileFactory(customer=customer, oil_destination=P.DESTINATION_SELF_USE, fascicolo_status=P.FASCICOLO_UNKNOWN)
    milled(customer, kg)
    pos = position(customer)
    assert (pos.status, codes(pos)) == (status, expected)
    assert (str(pos.threshold_kg), str(pos.prewarning_kg), str(pos.total_kg)) == ("350.00", "280.00", kg)
    assert str(pos.residual_kg) == str(D("350.00") - D(kg))
    if pos.required:
        assert pos.codes[0] == {"code": "FASCICOLO_REQUIRED", "severity": "danger", "reason": "threshold",
                                "total_kg": kg, "threshold_kg": "350.00"}


def test_exempt_declared_counts_as_no_fascicolo():
    customer = CustomerFactory()
    CustomerCampaignProfileFactory(customer=customer, fascicolo_status=P.FASCICOLO_EXEMPT_DECLARED)
    milled(customer, "350.01")
    assert position(customer).status == "red"


# --- ADM1-P04 configured cap --------------------------------------------------------------------------


def test_p04_the_policy_cap_lowers_the_threshold():
    AdminPolicyFactory(self_use_cap_kg=D("250.00"))
    near, required = CustomerFactory(), CustomerFactory()
    for customer in (near, required):
        CustomerCampaignProfileFactory(customer=customer)
    milled(near, "200.00")
    milled(required, "250.01")
    assert codes(position(near)) == ["FASCICOLO_NEAR_LIMIT"]
    assert codes(position(required)) == ["FASCICOLO_REQUIRED"]
    assert str(position(near).threshold_kg) == "250.00"


def test_p04_a_cap_never_raises_the_threshold_above_the_law():
    AdminPolicyFactory(self_use_cap_kg=D("400.00"))  # saved before a lower law: the law still wins
    customer = CustomerFactory()
    milled(customer, "360.00")
    assert (str(position(customer).threshold_kg), position(customer).status) == ("350.00", "red")


def test_p04_the_legal_threshold_follows_the_date(fixed_time):
    RegulatoryThresholdFactory(code=thresholds.FASCICOLO_SELF_USE_MAX, value=D("300.0000"), valid_from=date(2026, 7, 1),
                               valid_to=date(2026, 8, 31))
    RegulatoryThresholdFactory(code=thresholds.FASCICOLO_SELF_USE_MAX, value=D("350.0000"), valid_from=date(2026, 9, 1))
    customer = CustomerFactory()
    milled(customer, "320.00", completed_at=at(2026, 7, 20, 12, 0))
    fixed_time["now"] = at(2026, 8, 15, 10, 0)
    assert (str(position(customer).threshold_kg), position(customer).status) == ("300.00", "red")
    fixed_time["now"] = NOW
    assert (str(position(customer).threshold_kg), position(customer).status) == ("350.00", "yellow")
    # a past campaign is checked against the law in force at its end (the seeded 350)
    assert str(compliance.Context(Campaign.for_date(date(2026, 3, 1))).threshold_kg) == "350.00"


def test_a_missing_legal_threshold_is_an_error_never_a_default():
    from oilmill.models import RegulatoryThreshold

    RegulatoryThreshold.objects.filter(code=thresholds.FASCICOLO_SELF_USE_MAX).delete()
    customer = CustomerFactory()
    WeighingFactory(customer=customer)
    with pytest.raises(thresholds.ThresholdMissing):
        position(customer)
    assert compliance.badges([customer.id]) == {}  # the lists keep working


# --- ADM1-P05 destination --------------------------------------------------------------------------


@pytest.mark.parametrize("destination", [P.DESTINATION_SALE_OWN, P.DESTINATION_SOLD_TO_MILL, P.DESTINATION_MIXED])
def test_p05_a_destination_other_than_self_use_requires_the_fascicolo(destination):
    customer = CustomerFactory()
    CustomerCampaignProfileFactory(customer=customer, oil_destination=destination)
    milled(customer, "10.00")
    pos = position(customer)
    assert (pos.status, pos.required_reason) == ("red", "destination")
    expected = ["FASCICOLO_REQUIRED"] + (["CUSTOMER_REGISTER_REQUIRED"] if destination != P.DESTINATION_SOLD_TO_MILL else [])
    assert codes(pos) == expected


@pytest.mark.parametrize("fascicolo", [P.FASCICOLO_PRESENT, P.FASCICOLO_VERIFIED])
def test_p05_with_the_fascicolo_no_code_on_it_whatever_the_quantity(fascicolo):
    customer = CustomerFactory()
    CustomerCampaignProfileFactory(customer=customer, oil_destination=P.DESTINATION_SALE_OWN, fascicolo_status=fascicolo)
    milled(customer, "5000.00")
    pos = position(customer)
    assert (pos.status, pos.fascicolo_ok, pos.required) == ("green", True, False)
    assert codes(pos) == ["CUSTOMER_REGISTER_REQUIRED", "MONTHLY_REGISTRATION_EXCEEDED"]


# --- ADM1-P06 prudent yield -------------------------------------------------------------------------


def _open_partita(customer, olives="1000.00"):
    return QueueTicketFactory(customer=customer, status=Q.STATUS_QUEUED, olives_kg=D(olives))


def _two_batches(customer):
    milled(customer, "152.00", olives="1000.00", completed_at=at(2026, 1, 10, 12, 0))  # 15.20 %, campaign 2025/26
    milled(customer, "184.00", olives="1000.00", completed_at=at(2026, 10, 10, 12, 0))  # 18.40 %, this campaign


def test_p06_the_best_yield_of_the_customer_in_the_last_two_campaigns():
    customer = CustomerFactory()
    _two_batches(customer)
    _open_partita(customer)
    pos = position(customer)
    assert (str(pos.forecast_kg), str(pos.yield_percent), pos.yield_source) == ("184.00", "18.40", "group_history")
    assert (str(pos.loaded_kg), str(pos.total_kg), pos.warnings) == ("184.00", "368.00", [])


def test_p06_one_batch_of_the_customer_and_few_in_the_mill_use_the_manual_value():
    AdminPolicyFactory(forecast_yield_percent=D("19.00"))
    customer = CustomerFactory()
    milled(customer, "150.00", olives="1000.00")
    _open_partita(customer)
    pos = position(customer)
    assert (str(pos.forecast_kg), pos.yield_source) == ("190.00", "policy")


def test_p06_nothing_at_all_uses_the_fallback():
    customer = CustomerFactory()
    _open_partita(customer)
    pos = position(customer)
    assert (str(pos.forecast_kg), str(pos.yield_percent), pos.yield_source) == ("200.00", "20.00", "fallback")


def test_p06_the_campaign_yield_wins_over_the_history_with_a_warning():
    customer = CustomerFactory()
    _two_batches(customer)
    _open_partita(customer)
    Campaign.objects.filter(pk=Campaign.current().pk).update(forecast_yield_percent=D("17.50"))
    pos = position(customer)
    assert (str(pos.forecast_kg), pos.yield_source) == ("175.00", "campaign")
    assert pos.warnings == [{"code": "forecast_below_history", "yield_percent": "17.50", "history_yield_percent": "18.40"}]


def test_p06_the_customer_yield_wins_over_everything():
    customer = CustomerFactory()
    _two_batches(customer)
    Campaign.objects.filter(pk=Campaign.current().pk).update(forecast_yield_percent=D("17.50"))
    AdminPolicyFactory(forecast_yield_percent=D("19.00"))
    CustomerCampaignProfileFactory(customer=customer, forecast_yield_percent=D("21.00"))
    _open_partita(customer)
    pos = position(customer)
    assert (str(pos.forecast_kg), pos.yield_source, pos.warnings) == ("210.00", "customer", [])


def test_p06_the_mill_p90_with_twenty_batches_and_the_manual_mode():
    for index in range(20):  # yields 10.00 % ... 19.50 %
        milled(CustomerFactory(), str(D("100.00") + D(index) * 5), olives="1000.00")
    customer = CustomerFactory()
    _open_partita(customer)
    pos = position(customer)
    # nearest rank: ceil(0.9 × 20) = the 18th of 20 → 18.50 %
    assert (str(pos.yield_percent), pos.yield_source, str(pos.forecast_kg)) == ("18.50", "mill_history", "185.00")
    AdminPolicyFactory(forecast_yield_mode=AdminPolicy.FORECAST_MANUAL, forecast_yield_percent=D("16.00"))
    pos = position(customer)
    assert (str(pos.yield_percent), pos.yield_source, pos.warnings) == ("16.00", "policy", [])


def test_the_forecast_counts_open_partite_and_validated_weighings_not_in_a_partita():
    customer = CustomerFactory()
    for status in (Q.STATUS_REGISTERED, Q.STATUS_ACCEPTED, Q.STATUS_QUEUED, Q.STATUS_MILLING):
        QueueTicketFactory(customer=customer, status=status, olives_kg=D("100.00"))
    QueueTicketFactory(customer=customer, status=Q.STATUS_COMPLETED, olives_kg=D("900.00"))  # milled: not forecast
    WeighingFactory(customer=customer, net_kg=D("250.000"), is_validated=True)
    WeighingFactory(customer=customer, net_kg=D("999.000"), is_validated=False)
    WeighingFactory(customer=customer, net_kg=D("999.000"), is_validated=True, occurred_at=at(2026, 5, 1, 9, 0))  # 2025/26
    assert str(position(customer).forecast_kg) == "130.00"  # (400 + 250) × 20 %


def test_a_pending_correction_does_not_count_the_applied_oil_does():
    correction = OilCorrectionFactory()  # 41.25 L (37.79 kg) → 39.80 L (36.46 kg), pending
    customer = correction.batch.ticket.customer
    assert str(position(customer).loaded_kg) == "37.79"


# --- ADM1-P07 CUAA ------------------------------------------------------------------------------------


def test_p07_customers_with_the_same_tax_code_are_one_producer():
    first = CustomerFactory(tax_code="RSSMRA80A01H501U")
    second = CustomerFactory(tax_code="rssmra80a01h501u ")
    milled(first, "200.00")
    milled(second, "160.00")
    for customer in (first, second):
        pos = position(customer)
        assert (str(pos.total_kg), codes(pos), pos.group_size) == ("360.00", ["FASCICOLO_REQUIRED"], 2)
    Customer.objects.filter(pk=second.pk).update(cuaa="02345678901")
    assert (str(position(first).total_kg), position(first).group_size) == ("200.00", 1)
    assert (str(position(second).total_kg), position(second).group_size) == ("160.00", 1)


def test_the_cuaa_of_one_may_be_the_vat_number_of_another():
    first = CustomerFactory(cuaa="01234567890", tax_code="RSSMRA80A01H501U")
    second = CustomerFactory(vat_number="01234567890")
    alone = CustomerFactory()
    for customer in (first, second, alone):
        milled(customer, "100.00")
    assert position(first).group_size == position(second).group_size == 2
    assert str(position(second).total_kg) == "200.00"
    assert (position(alone).group_size, compliance.effective_cuaa(alone)) == (1, "")
    assert compliance.effective_cuaa(first) == "01234567890"


# --- ADM1-P08 oil elsewhere ----------------------------------------------------------------------------


def test_p08_the_oil_declared_elsewhere_is_added():
    customer = CustomerFactory()
    CustomerCampaignProfileFactory(customer=customer, external_oil_kg=D("50.00"))
    milled(customer, "100.00")
    pos = position(customer)
    assert (str(pos.loaded_kg), str(pos.external_kg), str(pos.total_kg)) == ("100.00", "50.00", "150.00")


def test_p08_a_negative_oil_elsewhere_is_refused():
    customer = CustomerFactory()
    with pytest.raises(compliance.ComplianceError) as refused:
        compliance.update_profile(customer.id, {"external_oil_kg": "-1.00"}, actor=UserFactory(role=UserProfile.ROLE_OFFICE))
    assert (refused.value.status, refused.value.code) == (400, "invalid_profile")
    assert "external_oil_kg" in refused.value.extra["errors"]
    assert not CustomerCampaignProfile.objects.exists()


def test_more_decimals_than_the_column_is_invalid_decimal():
    customer = CustomerFactory()
    with pytest.raises(compliance.ComplianceError) as refused:
        compliance.update_profile(customer.id, {"external_oil_kg": "1.005"}, actor=UserFactory(role=UserProfile.ROLE_OFFICE))
    assert (refused.value.status, refused.value.code) == (400, "invalid_decimal")


# --- ADM1-P12 R3 --------------------------------------------------------------------------------------


def test_p12_monthly_registration_above_700_for_sale_own():
    at_limit, above = CustomerFactory(), CustomerFactory()
    for customer, kg in ((at_limit, "700.00"), (above, "700.01")):
        CustomerCampaignProfileFactory(customer=customer, oil_destination=P.DESTINATION_SALE_OWN,
                                       fascicolo_status=P.FASCICOLO_PRESENT)
        milled(customer, kg)
    assert "MONTHLY_REGISTRATION_EXCEEDED" not in codes(position(at_limit))
    assert "MONTHLY_REGISTRATION_EXCEEDED" in codes(position(above))


# --- the profile code and the badges ------------------------------------------------------------------


def test_the_profile_is_missing_for_a_customer_with_a_validated_weighing():
    customer = CustomerFactory()
    assert codes(position(customer)) == []
    WeighingFactory(customer=customer, is_validated=True)
    assert codes(position(customer)) == ["COMPLIANCE_PROFILE_MISSING"]
    CustomerCampaignProfileFactory(customer=customer, oil_destination=P.DESTINATION_SELF_USE, fascicolo_status=P.FASCICOLO_ABSENT)
    assert codes(position(customer)) == []


def test_badges_only_for_the_customers_with_a_code_in_constant_queries():
    def setup(count):
        ids = []
        for _ in range(count):
            customer = CustomerFactory(tax_code=next(TAX_CODES))
            milled(customer, "300.00")
            WeighingFactory(customer=customer)  # 250 kg not in a partita: 50 kg of forecast
            ids.append(customer.id)
        return ids

    AdminPolicyFactory(forecast_yield_mode=AdminPolicy.FORECAST_MANUAL)  # the fallback 20 %, whatever the mill's history
    few = setup(1)
    compliance.badges(few)  # the configuration rows exist from here on
    with CaptureQueriesContext(connection) as one:
        compliance.badges(few)
    many = setup(20)
    with CaptureQueriesContext(connection) as twenty:
        result = compliance.badges(many)
    assert len(one.captured_queries) == len(twenty.captured_queries)
    assert result[many[0]] == [
        {"code": "FASCICOLO_NEAR_LIMIT", "severity": "warning", "total_kg": "350.00", "threshold_kg": "350.00"},
        {"code": "COMPLIANCE_PROFILE_MISSING", "severity": "info"},
    ]
    quiet = CustomerFactory()
    assert compliance.badges([quiet.id]) == {} and compliance.badges([]) == {} and compliance.badges([None]) == {}


def test_a_read_never_creates_the_policy_row():
    from oilmill.models import AdminPolicy as Policy

    Policy.objects.all().delete()
    customer = CustomerFactory()
    milled(customer, "10.00")
    assert position(customer).status == "green"
    assert compliance.policy_body()["self_use_policy"] == "confirm"
    assert not Policy.objects.exists()


@pytest.mark.parametrize("saved", [False, True])
def test_the_compliance_and_sian_reads_take_the_saved_policy_or_its_defaults_and_never_create_it(client, saved):
    from oilmill.tests.credit_helpers import login

    AdminPolicy.objects.all().delete()
    if saved:
        AdminPolicyFactory(self_use_policy="block", sian_due_warning_days=5)
    office = login(client, "office")
    assert office.get("/api/v1/admin-policy/compliance/").json()["self_use_policy"] == ("block" if saved else "confirm")
    assert office.get("/api/v1/sian/deadlines/").json()["due_warning_days"] == (5 if saved else 2)
    assert AdminPolicy.objects.count() == (1 if saved else 0)


def test_read_current_is_the_saved_row_or_its_defaults_and_never_writes(django_assert_num_queries):
    AdminPolicy.objects.all().delete()
    with django_assert_num_queries(1):
        unsaved = AdminPolicy.read_current()
    assert (unsaved.pk, unsaved._state.adding, unsaved.self_use_policy, unsaved.sian_due_warning_days) == (1, True, "confirm", 2)
    assert not AdminPolicy.objects.exists()
    AdminPolicyFactory(self_use_policy="block", sian_due_warning_days=5)
    with django_assert_num_queries(1):
        saved = AdminPolicy.read_current()
    assert (saved.pk, saved._state.adding, saved.self_use_policy, saved.sian_due_warning_days) == (1, False, "block", 5)
    assert AdminPolicy.objects.count() == 1


# --- advisories of an oil transfer (R8, R9) ------------------------------------------------------------


def test_advisories_for_an_oil_transfer():
    exempt = CustomerFactory(vat_regime=Customer.VAT_REGIME_AGRI_EXEMPT)
    assert [a["code"] for a in compliance.advisories_for_oil_transfer(exempt, kind="molenda")] == [
        "SELF_INVOICE_REQUIRED", "OIL_PAYMENT_DOCUMENT", "FASCICOLO_NO_SALE",
    ]
    private = CustomerFactory()
    CustomerCampaignProfileFactory(customer=private, fascicolo_status=P.FASCICOLO_VERIFIED)
    assert [a["code"] for a in compliance.advisories_for_oil_transfer(private, kind="oil_payment")] == ["OIL_PAYMENT_DOCUMENT"]
    assert compliance.advisories_for_oil_transfer(None, kind="molenda") == []
    with pytest.raises(ValueError):
        compliance.advisories_for_oil_transfer(private, kind="gift")


def test_the_vat_regime_has_one_source_the_customer_set_by_its_payment_terms(client):
    """R8 reads Customer.vat_regime, which only PATCH /customers/{id}/payment-terms/ (WP-PAG)
    writes: the compliance profile keeps no copy of it and refuses the field."""
    from oilmill.tests.credit_helpers import login, patch

    customer = CustomerFactory()
    CustomerCampaignProfileFactory(customer=customer, fascicolo_status=P.FASCICOLO_PRESENT)
    assert "vat_regime" not in {field.name for field in CustomerCampaignProfile._meta.get_fields()}
    assert [a["code"] for a in compliance.advisories_for_oil_transfer(customer, kind="molenda")] == ["OIL_PAYMENT_DOCUMENT"]

    login(client, "office")
    assert patch(client, f"/api/v1/customers/{customer.id}/payment-terms/", {"vat_regime": "agri_exempt"}).status_code == 200
    customer.refresh_from_db()
    assert [a["code"] for a in compliance.advisories_for_oil_transfer(customer, kind="molenda")] == [
        "SELF_INVOICE_REQUIRED", "OIL_PAYMENT_DOCUMENT",
    ]
    refused = patch(client, f"/api/v1/customers/{customer.id}/compliance/", {"vat_regime": "private"})
    assert (refused.status_code, refused.json()["code"]) == (400, "invalid_profile")
    assert "vat_regime" in refused.json()["errors"]
    assert "vat_regime" not in client.get(f"/api/v1/customers/{customer.id}/compliance/").json()["profile"]
    customer.refresh_from_db()
    assert customer.vat_regime == Customer.VAT_REGIME_AGRI_EXEMPT


def test_percentile_is_the_nearest_rank():
    assert compliance.percentile([]) is None
    assert compliance.percentile([D("1")]) == D("1")
    assert compliance.percentile([D(n) for n in range(1, 11)]) == D("9")
