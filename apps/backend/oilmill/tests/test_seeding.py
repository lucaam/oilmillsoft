from datetime import datetime, time, timedelta
from datetime import timezone as dt_timezone
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils import timezone

from oilmill.models import (
    AppConfiguration,
    Campaign,
    Customer,
    MillingBatch,
    PriceList,
    QueueTicket,
    SSOIdentity,
    StorageTank,
    TankMovement,
    UserProfile,
    Weighing,
)
from oilmill.serializers import STAFF_READER, CustomerSerializer
from oilmill.tests.factories import CustomerFactory, UserFactory
from oilmill_dev.seeding import E2E_FILLER_CUSTOMERS, E2E_SSO_EMAIL_USERS, E2E_USERS, seed_e2e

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


TODAY_FIXTURES = ["e2e-W1", "e2e-W2", "e2e-W3", "e2e-W4", "e2e-W5", "e2e-WG4", "e2e-W6", "e2e-W7", "e2e-W8",
                  "e2e-W9", "e2e-W10", "e2e-W11", "e2e-W12"]  # in the order of their deliveries


@pytest.mark.parametrize(("day", "seeded_at", "fold"), [
    (None, "00:15", 0), (None, "00:00:30", 0), (None, "10:00", 0), (None, "23:59", 0),
    # the nights the clock changes: a day of 23 hours (March) and one of 25 (October, where 02:00-03:00
    # comes twice: fold=1 is the second time)
    ("2027-03-28", "04:30", 0), ("2027-03-28", "05:00", 0), ("2026-10-25", "03:00", 0), ("2026-10-25", "02:59:30", 1),
])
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
        "debug/booking-code/", "debug/reset-production-clean/", "debug/seed-test-data/",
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
            if target_at is None or name == target:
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
