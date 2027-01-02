import importlib
import json
from datetime import date, datetime, time, timedelta
from datetime import timezone as dt_timezone
from decimal import Decimal

import pytest
from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db.models import F
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AppConfiguration,
    AuditEvent,
    Booking,
    BookingCalendar,
    BottlingRun,
    BulkOilSale,
    ByProductSale,
    Campaign,
    Customer,
    EInvoice,
    LabelPrint,
    Member,
    MemberSettlement,
    MillingBatch,
    OliveIntake,
    PackagingFormat,
    PomaceMovement,
    PriceList,
    ProcessingLine,
    PurchaseContractPrice,
    PurchaseDocument,
    QueueTicket,
    RegulatoryThreshold,
    RetailSale,
    Ristorno,
    SettlementPlan,
    SianOperation,
    SianSubmission,
    SpreadingNotice,
    SpreadingParcel,
    SSOIdentity,
    StorageTank,
    SupplierPayment,
    TankMovement,
    UserProfile,
    VegetationWaterContainer,
    Weighing,
)
from oilmill.serializers import STAFF_READER, CustomerSerializer
from oilmill.services import bulk_oil, compliance, purchases
from oilmill.services.sian import checks
from oilmill.tests.factories import CustomerFactory, UserFactory
from oilmill_dev.seeding import E2E_FILLER_CUSTOMERS, E2E_SSO_EMAIL_USERS, E2E_USERS, seed_e2e
from oilmill_dev.seeding_manuale import seed_e2e_manuale

pytestmark = pytest.mark.django_db
User = get_user_model()


def _assert_e2e_dataset():
    # 6 named (C0001-C0005, C0009) + 54 filler (C0006-C0060 minus C0009) + 1 quick (C0061) = 61.
    # The formula 5 + E2E_FILLER_CUSTOMERS + 1 still equals 61 because E2E_FILLER_CUSTOMERS counts
    # total filler *slots*, and C0009 occupies one slot as a named customer.
    assert Customer.objects.count() == 5 + E2E_FILLER_CUSTOMERS + 1
    assert Customer.objects.count() > 25, "must exceed one API page to expose pagination bugs"
    # 9 base weighings (W1-W8 + WG4) + 4 unassigned (W9-W12) + 1 archive = 14
    assert Weighing.objects.count() == 14
    # W4, W9, W10, W11, W12 have no customer (5 total — WG4 has C0009)
    assert Weighing.objects.filter(customer__isnull=True).count() == 5
    # W3 is pending; W4, W9-W12 are also not validated (6 total — WG4 is validated)
    assert Weighing.objects.filter(is_validated=False).count() == 6
    # W9-W12 are the source_ref-identified unassigned weighings for WP6
    assert list(Weighing.objects.filter(
        customer__isnull=True, is_validated=False,
    ).order_by("source_ref").values_list("source_ref", flat=True)) == [
        "e2e-W10", "e2e-W11", "e2e-W12", "e2e-W4", "e2e-W9",
    ]
    statuses = sorted(QueueTicket.objects.values_list("status", flat=True))
    # 5 base tickets + 1 archive: 2 queued (W5 + WG4), 1 milling, 1 completed, 2 collected
    assert statuses == sorted(["queued", "queued", "milling", "completed", "collected", "collected"])
    completed = QueueTicket.objects.get(status=QueueTicket.STATUS_COMPLETED)
    assert completed.batch.completed_at is not None
    assert completed.batch.oil_liters > 0
    assert MillingBatch.objects.get(ticket__status=QueueTicket.STATUS_MILLING).completed_at is None
    # two validated deliveries of the same customer not yet queued -> queue suggestion
    assert Weighing.objects.filter(is_validated=True, queue_ticket__isnull=True, customer__customer_number="C0001").count() == 2
    assert StorageTank.objects.count() == 2
    assert TankMovement.objects.filter(milling_batch=completed.batch).count() == 1
    # The archived partita: ticket #5 of C0001, status=collected, updated_at 3+ days in the past.
    archive_ticket = QueueTicket.objects.get(queue_number=5)
    assert archive_ticket.status == QueueTicket.STATUS_COLLECTED
    assert archive_ticket.customer.customer_number == "C0001"
    assert (timezone.now() - archive_ticket.updated_at) > timedelta(days=2, hours=23)
    # The archive ticket must appear in scope=archived and NOT in scope=active (D9).
    assert QueueTicket.objects.filter(
        pk=archive_ticket.pk, status__in=[QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED],
        updated_at__lt=timezone.now() - timedelta(days=2),
    ).exists(), "archive ticket is older than 2 days (scope=archived)"
    assert not QueueTicket.objects.filter(
        pk=archive_ticket.pk, updated_at__gte=timezone.now() - timedelta(days=2),
    ).exists(), "archive ticket must NOT be in scope=active window"
    # Quick-created customer: C0061, no address, data_quality.needs_correction (via serializer).
    quick = Customer.objects.get(customer_number="C0061")
    assert quick.first_name == "Rapido"
    assert quick.street_name == ""  # no address
    assert CustomerSerializer(quick, context={STAFF_READER: True}).data["data_quality"]["needs_correction"] is True
    roles = dict(UserProfile.objects.filter(user__username__startswith="e2e.").values_list("user__username", "role"))
    assert roles == {**dict(E2E_USERS), **{username: role for username, role, _ in E2E_SSO_EMAIL_USERS}}
    # the accounts of the SSO link tests carry the Dex users' emails and start unlinked
    sso_accounts = {username: email for username, _, email in E2E_SSO_EMAIL_USERS}
    assert dict(User.objects.filter(username__in=sso_accounts).values_list("username", "email")) == sso_accounts
    assert not SSOIdentity.objects.filter(user__username__in=sso_accounts).exists()
    # Phase 2: prices with 4 decimals, the oil in kilos (F1) and the E2E price list (F3, F6)
    assert str(Weighing.objects.get(source_ref="e2e-W1").applied_price_per_kg) == "0.1500"  # member
    assert str(Weighing.objects.get(source_ref="e2e-W3").applied_price_per_kg) == "0.2000"  # non-member
    assert (completed.batch.oil_liters, completed.batch.oil_kg) == (Decimal("41.25"), Decimal("37.79"))  # x 0.9160
    assert (completed.batch.oil_measured_unit, completed.batch.oil_density_kg_per_l) == ("l", Decimal("0.9160"))
    # The regular collected ticket is queue_number=4 (W8, C0002), the other is the archive one.
    collected = QueueTicket.objects.get(queue_number=4)
    assert collected.status == QueueTicket.STATUS_COLLECTED
    assert collected.batch.oil_kg == Decimal("27.21")  # 29.70 L
    assert MillingBatch.objects.get(ticket__status=QueueTicket.STATUS_MILLING).oil_kg is None  # no oil yet
    assert AppConfiguration.get_current().oil_density_kg_per_l == Decimal("0.9160")
    price_list = PriceList.objects.get()
    assert (price_list.name, price_list.valid_from) == ("Listino E2E", Campaign.bounds_for(timezone.localdate())[1])
    assert (price_list.molenda_mode, price_list.molenda_percent, price_list.oil_value_per_kg) == (
        PriceList.MOLENDA_PERCENT, Decimal("10.00"), Decimal("9.00"),
    )
    items = {item.code: (item.kind, item.unit, item.price_member, item.price_non_member) for item in price_list.items.all()}
    assert items == {
        "MOL": ("milling", "kg", Decimal("0.1500"), Decimal("0.2000")),
        "LAV": ("washing", "quintal", Decimal("1.0000"), Decimal("1.5000")),
        "LAT5": ("container", "piece", Decimal("4.0000"), Decimal("4.0000")),
        "STO": ("storage", "kg_month", Decimal("0.0500"), Decimal("0.0500")),
    }
    # nothing is charged automatically: the revenue totals of the seed stay as before
    assert not price_list.items.filter(auto_apply=True).exists()
    assert not price_list.items.filter(minimum_quantity__isnull=False).exists()


def test_seed_e2e_builds_deterministic_dataset_and_is_repeatable():
    CustomerFactory.create_batch(3)  # pre-existing data is wiped
    seed_e2e(password="Secret123!")
    _assert_e2e_dataset()
    config = AppConfiguration.get_current()
    config.oil_density_kg_per_l = Decimal("0.9200")  # e.g. left by an E2E spec
    config.save()
    seed_e2e(password="Secret123!")
    _assert_e2e_dataset()


def test_seed_e2e_puts_the_sian_four_eyes_back_at_their_defaults():
    # as a spec that failed before switching them back leaves them
    policy = AdminPolicy.get_current()
    AdminPolicy.objects.filter(pk=policy.pk).update(sian_four_eyes=True, sian_rettifica_four_eyes=False)

    seed_e2e(password="Secret123!")

    policy = AdminPolicy.objects.get(pk=policy.pk)
    assert (policy.sian_four_eyes, policy.sian_rettifica_four_eyes) == (False, True)


TODAY_FIXTURES = ["e2e-W1", "e2e-W2", "e2e-W3", "e2e-W4", "e2e-W5", "e2e-WG4", "e2e-W6", "e2e-W7", "e2e-W8",
                  "e2e-W9", "e2e-W10", "e2e-W11", "e2e-W12"]  # in the order of their deliveries


SEED_MOMENTS = [
    (None, "00:15", 0), (None, "00:00:30", 0), (None, "10:00", 0), (None, "23:59", 0),
    # the nights the clock changes: a day of 23 hours (March) and one of 25 (October, where 02:00-03:00
    # comes twice: fold=1 is the second time)
    ("2027-03-28", "04:30", 0), ("2027-03-28", "05:00", 0), ("2026-10-25", "03:00", 0), ("2026-10-25", "02:59:30", 1),
]


@pytest.mark.parametrize(("day", "seeded_at", "fold"), SEED_MOMENTS)
def test_the_fixtures_of_today_are_today_and_before_the_seed_at_any_hour(monkeypatch, day, seeded_at, fold):
    # fixed hours (06:00 onwards) were in the future after midnight: a weighing created by a test was
    # then the oldest of the day and fell off the first page (B2, E5)
    date = datetime.fromisoformat(day).date() if day else timezone.localdate()
    moment = timezone.make_aware(datetime.combine(date, time.fromisoformat(seeded_at)).replace(fold=fold))
    midnight = timezone.make_aware(datetime.combine(date, time(0, 0)))
    monkeypatch.setattr(timezone, "now", lambda: moment.astimezone(dt_timezone.utc))  # in UTC, as Django's

    seed_e2e(password="Secret123!")

    times = {w.source_ref: w for w in Weighing.objects.filter(source_ref__in=TODAY_FIXTURES)}
    assert len(times) == len(TODAY_FIXTURES)
    # in UTC: between two Europe/Rome datetimes Python subtracts wall-clock times
    utc = dt_timezone.utc
    seed, day_start = moment.astimezone(utc), midnight.astimezone(utc)
    occurred = [times[ref].occurred_at.astimezone(utc) for ref in TODAY_FIXTURES]
    assert all(timezone.localdate(when) == date for when in occurred)
    assert all(day_start <= when <= seed for when in occurred)
    assert occurred == sorted(occurred)  # the deliveries keep their order
    if seed - timedelta(minutes=241) >= day_start:
        # with room before the seed: four hours of deliveries, a minute before the seed at the latest
        assert occurred[-1] < seed - timedelta(seconds=59)
        assert occurred[-1] - occurred[0] > timedelta(hours=3)
        assert len(set(occurred)) == len(occurred)
    # a validation never lies in the future either
    assert all(w.validated_at <= moment for w in times.values() if w.validated_at)


@pytest.mark.parametrize(("day", "seeded_at", "fold"), SEED_MOMENTS)
def test_every_milling_of_the_seed_starts_after_the_last_weighing_of_its_partita(monkeypatch, day, seeded_at, fold):
    date = datetime.fromisoformat(day).date() if day else timezone.localdate()
    moment = timezone.make_aware(datetime.combine(date, time.fromisoformat(seeded_at)).replace(fold=fold))
    seed = moment.astimezone(dt_timezone.utc)
    monkeypatch.setattr(timezone, "now", lambda: seed)

    seed_e2e(password="Secret123!")

    batches = list(MillingBatch.objects.select_related("ticket").prefetch_related("ticket__weighings").order_by("id"))
    assert sorted(batch.ticket.queue_number for batch in batches) == [2, 3, 4, 5]
    # with room before the seed (four hours after midnight) every milling starts after its delivery
    roomy = seed - timedelta(minutes=241) >= timezone.make_aware(datetime.combine(date, time(0, 0))).astimezone(dt_timezone.utc)
    for batch in batches:
        number = batch.ticket.queue_number
        last = max(weighing.occurred_at for weighing in batch.ticket.weighings.all())
        assert last <= batch.started_at <= seed, number
        if roomy or number == 5:
            assert last < batch.started_at, number
        if batch.completed_at is not None:
            assert batch.started_at <= batch.completed_at <= seed, number
        if batch.ticket.status == QueueTicket.STATUS_COLLECTED:
            assert batch.completed_at <= batch.ticket.updated_at, number  # picked up after the milling


def test_seed_e2e_users_can_log_in_with_the_seed_password(client):
    seed_e2e(password="Secret123!")
    response = client.post("/api/v1/auth/login/", {"username": "e2e.office", "password": "Secret123!"}, content_type="application/json")
    assert response.status_code == 200


def test_seed_e2e_command_refuses_to_wipe_without_explicit_consent(monkeypatch):
    monkeypatch.delenv("OILMILL_ALLOW_SEED_WIPE", raising=False)
    CustomerFactory()
    with pytest.raises(CommandError):
        call_command("seed_e2e")
    assert Customer.objects.count() == 1  # untouched
    call_command("seed_e2e", "--yes-wipe-data")
    _assert_e2e_dataset()


def test_ensure_superuser_creates_admin_capable_superuser_and_keeps_password_unless_reset():
    call_command("ensure_superuser", username="boss", password="First123!")
    profile = UserProfile.objects.get(user__username="boss")
    assert profile.role == UserProfile.ROLE_SUPERUSER
    assert profile.user.is_superuser and profile.user.is_staff

    call_command("ensure_superuser", username="boss", password="Second123!")
    profile.user.refresh_from_db()
    assert profile.user.check_password("First123!")

    call_command("ensure_superuser", username="boss", password="Second123!", reset_password=True)
    profile.user.refresh_from_db()
    assert profile.user.check_password("Second123!")


def test_ensure_superuser_requires_credentials(monkeypatch):
    monkeypatch.delenv("OILMILL_SUPERUSER_USERNAME", raising=False)
    monkeypatch.delenv("OILMILL_SUPERUSER_PASSWORD", raising=False)
    with pytest.raises(CommandError):
        call_command("ensure_superuser")


def test_debug_seed_endpoints_require_superuser(client, settings):
    settings.ENABLE_DEBUG_ENDPOINTS = True
    viewer = UserFactory(role=UserProfile.ROLE_ADMIN)
    client.force_login(viewer)
    response = client.post("/api/v1/debug/seed-test-data/")
    assert response.status_code == 403
    response = client.post("/api/v1/debug/reset-production-clean/")
    assert response.status_code == 403


def test_debug_reset_production_clean_wipes_operational_data(client, settings):
    settings.ENABLE_DEBUG_ENDPOINTS = True
    seed_e2e()
    superuser = UserFactory(role=UserProfile.ROLE_SUPERUSER)
    client.force_login(superuser)
    response = client.post("/api/v1/debug/reset-production-clean/")
    assert response.status_code == 200
    assert Customer.objects.count() == 0
    assert Weighing.objects.count() == 0
    assert QueueTicket.objects.count() == 0


def test_debug_endpoints_are_hidden_unless_enabled(client, settings):
    settings.ENABLE_DEBUG_ENDPOINTS = False
    seed_e2e()
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    for url in ("/api/v1/debug/reset-production-clean/", "/api/v1/debug/seed-test-data/"):
        assert client.post(url).status_code == 404
    assert Customer.objects.count() > 0  # nothing wiped


def test_auth_state_exposes_debug_flag_to_the_ui(client, settings):
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    settings.ENABLE_DEBUG_ENDPOINTS = False
    assert client.get("/api/v1/auth/state/").json()["user"]["debug_endpoints_enabled"] is False
    settings.ENABLE_DEBUG_ENDPOINTS = True
    assert client.get("/api/v1/auth/state/").json()["user"]["debug_endpoints_enabled"] is True


def test_seed_test_data_works_for_superusers(client, settings, monkeypatch):
    settings.ENABLE_DEBUG_ENDPOINTS = True
    monkeypatch.setattr("oilmill_dev.views.seed_extended", lambda actor=None: {"status": "seed_complete"})
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    response = client.post("/api/v1/debug/seed-test-data/")
    assert response.status_code == 200
    assert response.json()["status"] == "seed_complete"


def test_the_dev_app_exposes_only_its_debug_endpoints():
    # the allow-list of what the development stacks add to the API: a new debug route (or the
    # former reset-and-seed alias coming back) must be a deliberate change of this list. Wave H
    # (WH-B): the E2E reads a booking's verification code (no SMS provider in the stack)
    from oilmill_dev.urls import urlpatterns

    assert sorted(str(pattern.pattern) for pattern in urlpatterns) == [
        "debug/booking-code/", "debug/client-ip/", "debug/reset-production-clean/", "debug/seed-test-data/",
    ]


def test_ensure_superuser_does_not_label_the_account_as_e2e():
    call_command("ensure_superuser", username="owner", password="Owner123!")
    user = UserProfile.objects.get(user__username="owner").user
    assert (user.first_name, user.last_name) == ("", "")


def test_seed_e2e_runs_again_after_a_test_certified_a_tank():
    # an E2E stack kept running reseeds over the rows the previous run left, a C9 among them
    from oilmill.models import DopCertification

    seed_e2e(password="Secret123!")
    tank = StorageTank.objects.first()
    DopCertification.objects.create(
        tank=tank, certified_at=timezone.now(), kg=Decimal("100.00"), certification="dop",
        certification_name="Terra di Bari", certificate_number="C9-1", certificate_date=timezone.localdate(),
        certifying_body="Ente di controllo",
    )

    seed_e2e(password="Secret123!")

    assert not DopCertification.objects.exists()
    assert StorageTank.objects.exists()


def test_seed_e2e_runs_again_after_a_haccp_document_was_superseded():
    from oilmill.models import ComplianceDocument
    from oilmill.tests.factories import ComplianceDocumentFactory

    seed_e2e(password="Secret123!")
    newer = ComplianceDocumentFactory(version="4")
    ComplianceDocumentFactory(superseded_at=timezone.now(), superseded_by=newer)

    seed_e2e(password="Secret123!")

    assert not ComplianceDocument.objects.exists()


def test_the_wipe_deletes_whatever_protects_a_row_before_that_row():
    """Every PROTECT foreign key towards a model the wipe deletes is gone first: deleted before its
    target, set to null before it, or deleted with a parent (CASCADE) deleted before it."""
    import inspect
    import re

    from django.apps import apps
    from django.db import models as dj

    from oilmill_dev import seeding

    source = inspect.getsource(seeding.wipe_operational_data)

    def first(pattern):
        match = re.search(pattern, source, re.M)
        return match.start() if match else None

    def deleted_at(name):
        return first(rf"\b{name}\.objects\.(?:all|filter)\([^)]*\)\.delete\(\)|while {name}\.objects")

    def nulled_at(name, field):
        return first(rf"\b{name}\.objects\.(?:filter\([^)]*\)\.)?update\([^)]*\b{field}=None")

    problems = []
    for model in apps.get_app_config("oilmill").get_models():
        for field in model._meta.get_fields():
            if not (isinstance(field, dj.ForeignKey) and field.remote_field.on_delete is dj.PROTECT):
                continue
            target, name = field.related_model.__name__, model.__name__
            target_at = deleted_at(target)
            if target_at is None:
                continue
            if name == target:
                # a chain in one table: unlinked, or its referring rows deleted first, before the whole table
                everything_at = first(rf"\b{name}\.objects\.all\(\)\.delete\(\)")
                first_out = [at for at in (nulled_at(name, field.name), first(rf"while {name}\.objects"),
                                           first(rf"\b{name}\.objects\.filter\({field.name}__isnull=False\)\.delete\(\)"))
                             if at is not None]
                if everything_at is not None and not any(at < everything_at for at in first_out):
                    problems.append(f"{name}.{field.name} -> {target}")
                continue
            gone = [at for at in (deleted_at(name), nulled_at(name, field.name)) if at is not None]
            gone += [
                deleted_at(parent.related_model.__name__) for parent in model._meta.get_fields()
                if isinstance(parent, dj.ForeignKey) and parent.remote_field.on_delete is dj.CASCADE
                and deleted_at(parent.related_model.__name__) is not None
            ]
            if not any(at < target_at for at in gone):
                problems.append(f"{name}.{field.name} -> {target}")
    assert problems == []


# --- the profile of the manual's screenshots (seed_e2e --manuale) ---------------------------------------

# the reference rows of the migrations the profile reads: a transactional test of the suite flushes them
REFERENCE_SEEDS = (
    ("0061_e0_seed_thresholds", "seed_thresholds"), ("0072_seed_sian_reg_days_no_broadband", "seed"),
    ("0077_fiscal_review_seed_vat_rate", "seed"), ("0080_adm3_seed_formats", "seed_formats"),
    ("0082_adm4_seed_operation_codes", "seed_codes"), ("0085_sian_fix_seed_code_o0", "seed"),
    ("0089_g0_seed_line_cold_quality_limits", "seed"), ("0091_g0_seed_pomace_codes_spreading", "seed"),
    ("0093_g0_seed_einvoicing", "seed"), ("0101_wgf_seed_einvoicing_codes", "seed"),
    ("0108_wgf_fix_seed_deferred_series", "seed"), ("0109_wgf_fix_nature_references", "seed"),
    ("0111_h0_seed_own_account_codes", "seed_codes"), ("0112_h0_seed_thresholds_references", "seed"),
    ("0119_whb_seed_booking_templates", "seed_templates"), ("0122_whc_seed_member_series_withholding", "seed"),
    ("0124_whc_fix_seed_withholding", "seed"), ("0133_hfd_reseed_codes_references", "reseed"),
)


def _reference_rows():
    for module, function in REFERENCE_SEEDS:
        getattr(importlib.import_module(f"oilmill.migrations.{module}"), function)(django_apps, None)


@pytest.fixture
def manuale(monkeypatch):
    """Tomorrow at 10:00 Europe/Rome, so every row the database or a model default stamps with the real time is
    in the past, with the reference rows of the migrations; the label of the previous campaign."""
    _reference_rows()
    tomorrow = timezone.localdate() + timedelta(days=1)
    moment = timezone.make_aware(datetime.combine(tomorrow, time(10)))
    monkeypatch.setattr(timezone, "now", lambda: moment)
    # a campaign starts on 1 July: the previous one started a year before the current one
    start = tomorrow.year - (1 if tomorrow.month >= 7 else 2)
    return f"{start}/{(start + 1) % 100:02d}"


def _manuale_counts(previous_label):
    policy = AdminPolicy.get_current()
    previous = Campaign.objects.get(label=previous_label)
    history = Weighing.objects.filter(source_ref__startswith="manuale-prev-")
    plan = SettlementPlan.objects.get(status="approved")
    ristorno = Ristorno.objects.get(status="approved")
    return {
        "policy": (policy.cooperative_mode, policy.booking_enabled, str(policy.sian_pomace_percent), policy.spreading_region),
        "members": sorted(Member.objects.values_list("number", "status")),
        "contributions": OliveIntake.objects.filter(kind="contribution").count(),
        "plan_pools": plan.pools.count(),
        "balances_paid": sorted(MemberSettlement.objects.filter(kind="balance", allocations__isnull=False)
                                .values_list("member__number", flat=True)),
        "balances": MemberSettlement.objects.filter(kind="balance").count(),
        "ristorno": (ristorno.allocations.count(), ristorno.allocations.filter(capital_amount__gt=0).count(),
                     ristorno.allocations.filter(withholding_amount__gt=0).count()),
        "contract_prices": PurchaseContractPrice.objects.count(),
        "purchases": sorted(OliveIntake.objects.filter(kind="purchase").values_list("price_status", flat=True)),
        "own_partite": QueueTicket.objects.filter(account="own").count(),
        "supplier_documents": PurchaseDocument.objects.count(),
        "supplier_payments": SupplierPayment.objects.filter(allocations__intake__isnull=False).distinct().count(),
        "bulk_sales": BulkOilSale.objects.count(),
        "mill_lots": sorted(BottlingRun.objects.filter(order__isnull=True).values_list("labelled", flat=True)),
        "label_prints_with_warnings": LabelPrint.objects.exclude(warnings=[]).count(),
        "pomace_movements": sorted(PomaceMovement.objects.values_list("kind", flat=True)),
        "water_containers": VegetationWaterContainer.objects.count(),
        "pit_sales": ByProductSale.objects.count(),
        "spreading": (SpreadingParcel.objects.count(), SpreadingNotice.objects.filter(status="sent").count()),
        "lines": sorted(ProcessingLine.objects.filter(is_active=True).values_list("code", flat=True)),
        "calendars": BookingCalendar.objects.filter(is_active=True).count(),
        "bookings_today": sorted(Booking.objects.filter(slot__starts_at__date=timezone.localdate()).values_list("status", flat=True)),
        "previous_campaign": (history.filter(is_validated=True, occurred_at__date__gte=previous.start_date,
                                             occurred_at__date__lte=previous.end_date).count(),
                              MillingBatch.objects.filter(ticket__weighings__in=history, completed_at__date__gte=previous.start_date,
                                                          completed_at__date__lte=previous.end_date).count()),
        "einvoices": sorted(EInvoice.objects.values_list("status", flat=True)),
        "retail": sorted(RetailSale.objects.values_list("status", flat=True)),
        "sian_submissions": SianSubmission.objects.count(),
    }


def test_the_manual_profile_adds_the_data_of_the_screenshots_with_its_fixed_values(manuale, client):

    summary = seed_e2e_manuale(password="Secret123!")

    fixed = summary["manuale"]
    assert {key: fixed[key] for key in ("line_choice_ticket", "selfuse_ticket", "portal_weighing_token", "portal_pin",
                                        "previous_campaign")} == {
        "line_choice_ticket": 10, "selfuse_ticket": 12, "portal_weighing_token": "ManualeAreaCliente2026",
        "portal_pin": "246810", "previous_campaign": manuale,
    }
    assert _manuale_counts(manuale) == {
        "policy": ("on", True, "40.00", "national"),
        "members": [(1, "active"), (2, "active"), (3, "active"), (4, "withdrawn")],
        "contributions": 6,
        "plan_pools": 2,
        "balances_paid": [1],
        "balances": 3,
        "ristorno": (3, 3, 1),
        "contract_prices": 2,
        "purchases": ["approved", "approved", "open", "open"],
        "own_partite": 1,
        "supplier_documents": 1,
        "supplier_payments": 1,
        "bulk_sales": 1,
        "mill_lots": [False, True],
        "label_prints_with_warnings": 1,
        "pomace_movements": ["exit", "theoretical_production", "theoretical_production", "theoretical_production"],
        "water_containers": 2,
        "pit_sales": 1,
        "spreading": (2, 1),
        "lines": ["L1", "L2"],
        "calendars": 2,
        "bookings_today": ["confirmed", "pending_verification"],
        "previous_campaign": (14, 14),
        "einvoices": ["delivered", "delivered", "discarded"],
        "retail": ["confirmed", "draft"],
        "sian_submissions": 1,
    }
    # the E2E accounts stay with their password, under the manual's usernames (the captures sign in with them)
    login = client.post("/api/v1/auth/login/", {"username": "ufficio", "password": "Secret123!"},
                        content_type="application/json")
    assert login.status_code == 200
    client.logout()

    # the ids of the routes point at the rows the captions describe
    member_weighing = Weighing.objects.get(pk=fixed["member_unvalidated_weighing_id"])
    assert (member_weighing.is_validated, member_weighing.queue_ticket_id, member_weighing.customer.member.status) == (
        False, None, "active")
    to_value = OliveIntake.objects.get(pk=fixed["intake_to_value_id"])
    to_partita = OliveIntake.objects.get(pk=fixed["intake_to_partita_id"])
    assert (to_value.price_status, to_value.supplier.full_name) == ("open", "Fornitore Esempio s.r.l.")
    assert (to_partita.weighing.queue_ticket_id, to_partita.supplier.full_name) == (None, "Fornitore Esempio s.r.l.")
    # the supplier's delivery without its document is listed, the bulk sale suggests its invoice
    missing = [item["intake_id"] for item in purchases.missing_documents() if "intake_id" in item]
    assert [OliveIntake.objects.get(pk=pk).weighing.source_ref for pk in missing] == ["manuale-own-late"]
    sale = BulkOilSale.objects.get()
    assert (sale.buyer.full_name, bulk_oil.invoice_suggestion(sale, AdminPolicy.get_current())["code"]) == (
        "Oleificio Esempio s.r.l.", "invoice_suggestion")
    discarded = EInvoice.objects.get(pk=fixed["discarded_invoice_id"])
    assert discarded.status == "discarded" and not EInvoice.objects.filter(replaces=discarded).exists()
    drafts = list(SianOperation.objects.filter(ticket_id=fixed["sian_draft_ticket_id"], status="draft"))
    results = checks.run(drafts, policy=AdminPolicy.get_current())
    failed = {(result["severity"], result["code"]) for line in drafts for result in results[line.id] if not result["passed"]}
    assert {severity for severity, _code in failed} == {"block", "warn"}, failed

    # the previous campaign reaches the same date of a year ago and goes beyond it (the comparison at the same date)
    same_day = timezone.localdate() - timedelta(days=365)
    history = Weighing.objects.filter(source_ref__startswith="manuale-prev-")
    assert history.filter(occurred_at__date__lte=same_day).exists()
    # (on 30 June nothing of the previous campaign comes after the same date)
    assert history.filter(occurred_at__date__gt=same_day).exists() or same_day >= Campaign.objects.get(label=manuale).end_date

    # the self-use partita is the first of the queue and its start asks the reason
    queued = QueueTicket.objects.filter(status="queued").order_by("position")
    assert queued[0].queue_number == fixed["selfuse_ticket"]
    assert compliance.evaluate(queued[0].customer_id).required_reason == "threshold"
    line_choice = QueueTicket.objects.get(queue_number=fixed["line_choice_ticket"], campaign__label="2026/27")
    assert (line_choice.status, line_choice.booking_id) == ("queued", None)

    # the public pages: the TV's QR and the customer's area unlocked with the PIN
    partita = client.get(f"/api/v1/public/partite/{fixed['public_partita_token']}/")
    assert partita.status_code == 200, partita.content
    assert partita.json()["partita"]["queue_number"] == 11
    unlocked = client.post(f"/api/v1/public/links/{fixed['portal_weighing_token']}/pin/", {"pin": "246810"},
                           content_type="application/json")
    assert unlocked.status_code == 200, unlocked.content
    assert json.loads(json.dumps(summary)) == summary  # the command prints it as JSON


def test_the_manual_profile_runs_twice_with_the_same_values(manuale):

    first = seed_e2e_manuale(password="Secret123!")
    counts = _manuale_counts(manuale)
    accounts = sorted(User.objects.values_list("pk", "username", "email"))
    second = seed_e2e_manuale(password="Secret123!")

    assert second["manuale"] == first["manuale"]
    assert _manuale_counts(manuale) == counts
    # the accounts of the first seed are found again, never seeded a second time under the E2E dataset's names
    assert sorted(User.objects.values_list("pk", "username", "email")) == accounts
    assert not User.objects.filter(username__startswith="e2e.").exists()


def test_the_manual_profile_after_a_standard_seed_keeps_one_account_per_role(manuale):
    """Manual, standard, manual on one database (a capture stack seeded again): the standard seed creates the E2E
    accounts beside the manual's, and the next manual seed keeps one of each, under the manual's names."""
    from oilmill_dev.seeding_manuale import MANUAL_USERNAMES

    seed_e2e_manuale(password="Secret123!")
    seed_e2e(password="Secret123!")
    assert User.objects.filter(username__in=MANUAL_USERNAMES).count() == len(MANUAL_USERNAMES)

    seed_e2e_manuale(password="Secret123!")

    assert not User.objects.filter(username__startswith="e2e.").exists()
    assert sorted(User.objects.filter(username__in=MANUAL_USERNAMES.values()).values_list("username", flat=True)) == sorted(
        MANUAL_USERNAMES.values())


def test_the_command_takes_the_manual_profile_and_prints_its_fixed_values(manuale, capsys):
    call_command("seed_e2e", "--yes-wipe-data", "--manuale")

    printed = json.loads(capsys.readouterr().out)
    assert printed["manuale"]["portal_pin"] == "246810"
    assert Campaign.objects.filter(label=manuale).exists()


def test_the_standard_seed_has_no_data_of_the_manual(manuale):

    summary = seed_e2e(password="Secret123!")

    assert "manuale" not in summary
    assert not Member.objects.exists() and not Campaign.objects.filter(label=manuale).exists()


# the SSO settings that configure_sso writes on the E2E stack (dev/e2e/compose.yml)
E2E_SSO = ("http://sso:5556/dex", "http://web-ui:5176/api/v1/auth/oidc/callback/")


def _sso_of_the_e2e_stack():
    AppConfiguration.objects.filter(pk=AppConfiguration.get_current().pk).update(
        oidc_provider_url=E2E_SSO[0], oidc_callback_url=E2E_SSO[1])


def _names_on_screen(usernames=("e2e.admin", "e2e.office", "e2e.viewer")):
    config = AppConfiguration.get_current()
    return {
        "users": {user.username: user.get_full_name() for user in User.objects.filter(username__in=usernames)},
        "filler": Customer.objects.get(customer_number="C0006").full_name,
        "load": TankMovement.objects.get(milling_batch__ticket__weighings__source_ref="e2e-W7",
                                         movement_type=TankMovement.TYPE_LOAD).notes,
        "price_list": PriceList.objects.filter(valid_from=Campaign.bounds_for(timezone.localdate())[1])
                                       .order_by("id").values_list("name", flat=True).first(),
        "sso": (config.oidc_provider_url, config.oidc_callback_url),
    }


def test_the_standard_seed_keeps_the_names_the_e2e_specs_search_for_and_the_sso_of_the_stack():
    _sso_of_the_e2e_stack()

    seed_e2e(password="Secret123!")

    assert _names_on_screen() == {
        "users": {"e2e.admin": "E2E admin", "e2e.office": "E2E office", "e2e.viewer": "E2E viewer"},
        "filler": "Cliente E2E 06", "load": "Carico seed E2E", "price_list": "Listino E2E", "sso": E2E_SSO,
    }


def test_the_manual_profile_shows_neutral_names_and_an_example_sso_provider(manuale):
    _sso_of_the_e2e_stack()

    seed_e2e_manuale(password="Secret123!")

    assert _names_on_screen(("amministratore", "ufficio", "consultazione")) == {
        "users": {"amministratore": "Amministratore", "ufficio": "Ufficio", "consultazione": "Consultazione"},
        "filler": "Cliente Prova 06", "load": "Giacenza iniziale", "price_list": "Listino della campagna",
        "sso": ("https://sso.example.it/realms/frantoio", "https://frantoio.example.it/api/v1/auth/oidc/callback/"),
    }
    texts = [*User.objects.values_list("first_name", flat=True), *User.objects.values_list("last_name", flat=True),
             *Customer.objects.values_list("full_name", flat=True), *TankMovement.objects.values_list("notes", flat=True),
             *PriceList.objects.values_list("name", flat=True), *PriceList.objects.values_list("notes", flat=True),
             *MillingBatch.objects.values_list("notes", flat=True)]
    assert [text for text in texts if "E2E" in text or "seed" in text.lower()] == []
    # no username of the E2E dataset: not the accounts', not the copies the activity log keeps of who did it
    assert not User.objects.filter(username__startswith="e2e.").exists()
    assert not User.objects.filter(email__startswith="e2e.").exists()
    assert User.objects.get(username="utente.sso").email == "link@oilmill.test"  # the SSO accounts keep Dex's email
    assert AuditEvent.objects.filter(actor_username__in=["amministratore", "ufficio"]).exists()
    assert not AuditEvent.objects.filter(actor_username__startswith="e2e.").exists()
    assert [event.payload for event in AuditEvent.objects.all() if "e2e." in json.dumps(event.payload)] == []
    # one active format per bottle size: the lots use the installation's, the screenshots list no twins
    sizes = list(PackagingFormat.objects.filter(is_active=True).values_list("kind", "capacity_liters"))
    assert len(sizes) == len(set(sizes))
    # a threshold version the superuser can still correct, whatever today is
    assert RegulatoryThreshold.objects.filter(code="COOP_RISTORNO_WITHHOLDING_PERCENT",
                                              valid_from__gt=timezone.localdate()).exists()
    # a milled partita was created before its milling started, never at the seed's hour after it
    milled = QueueTicket.objects.filter(batch__started_at__isnull=False)
    assert milled.exists()
    assert not milled.filter(created_at__gt=F("batch__started_at")).exists()
    # the named customers of the E2E dataset are recognisably invented, without a phone or an email
    from oilmill_dev.seeding_manuale import FICTIONAL_CUSTOMERS, MANUAL_USERNAMES

    named = {row["customer_number"]: row for row in Customer.objects.filter(customer_number__in=FICTIONAL_CUSTOMERS)
             .values("customer_number", "full_name", "mobile", "phone", "email")}
    assert {number: (row["full_name"], row["mobile"], row["phone"], row["email"]) for number, row in named.items()} == {
        number: (full, "", "", "") for number, (_first, _last, full) in FICTIONAL_CUSTOMERS.items()}
    assert not Customer.objects.filter(full_name__in=["Mario Rossi", "Anna Maria De Luca", "Giuseppe D'Angelo",
                                                      "Zoë Ünal", "Giovanna Quarti"]).exists()
    # the E2E accounts under the manual's usernames, with their roles: the captures sign in with them
    roles = {MANUAL_USERNAMES[name]: role for name, role in E2E_USERS}
    assert dict(User.objects.filter(username__in=roles).values_list("username", "profile__role")) == roles


def _next(month, day):
    """The next ``day``/``month`` after today: a clock never behind the real one (the model defaults stamp it)."""
    today = timezone.localdate()
    candidate = date(today.year, month, day)
    return candidate if candidate > today else date(today.year + 1, month, day)


@pytest.mark.parametrize(("day", "hour"), [
    (None, "00:15"), (None, "23:30"),
    # the first day of a campaign and the last one of the previous
    ((7, 1), "09:00"), ((6, 30), "18:00"),
])
def test_the_manual_profile_runs_at_any_hour_and_keeps_today_before_the_seed(monkeypatch, day, hour):

    _reference_rows()
    when = _next(*day) if day else timezone.localdate() + timedelta(days=1)
    moment = timezone.make_aware(datetime.combine(when, time.fromisoformat(hour)))
    monkeypatch.setattr(timezone, "now", lambda: moment)

    seed_e2e_manuale(password="Secret123!")

    mine = Weighing.objects.filter(source_ref__startswith="manuale-")
    assert all(row.occurred_at <= moment for row in mine)
    for batch in MillingBatch.objects.filter(ticket__weighings__source_ref__startswith="manuale-").distinct():
        delivered = max(row.occurred_at for row in batch.ticket.weighings.all())
        assert delivered <= batch.started_at <= batch.completed_at <= moment, batch.ticket.queue_number
    # the contributions and the purchases in the campaign of the plan, the bookings not over
    campaign = Campaign.for_date(when)
    assert set(OliveIntake.objects.filter(kind="contribution").values_list("campaign", flat=True)) == {campaign.id}
    assert SettlementPlan.objects.get(status="approved").campaign_id == campaign.id
    assert sorted(Booking.objects.values_list("status", flat=True)) == ["confirmed", "pending_verification"]
    assert all(row.slot.ends_at > moment for row in Booking.objects.select_related("slot"))
