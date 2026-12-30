"""Wave E schema (E0; docs/specs/amministrazione-sian-pacchetti.md §2 E0, §3.2, §4.2, §5.2, §7.2):
the constraints of the new models and columns, the defaults of the AdminPolicy sections, the
``PartitaCredit`` queries, the migrations back to 0058 and forward again, the backfill of the
tank movements (0064, ADM2-P18) and the seeds 0061 and 0067."""

from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.db.models import ProtectedError
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    FiscalDocument,
    MillingBatch,
    OilCorrection,
    PartitaCredit,
    QueueTicket,
    ReconciliationItem,
    StorageTank,
    TankMovement,
)
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerCampaignProfileFactory,
    CustomerFactory,
    FiscalDocumentCreditFactory,
    FiscalDocumentFactory,
    MillingBatchFactory,
    OilCorrectionFactory,
    OilSettlementFactory,
    PartitaCreditFactory,
    PaymentAllocationFactory,
    PaymentFactory,
    QueueTicketFactory,
    ReconciliationItemFactory,
    StorageTankFactory,
    TankMovementFactory,
    UserFactory,
)

D = Decimal


def _refused(create):
    with pytest.raises(IntegrityError), transaction.atomic():
        create()


# --- AdminPolicy --------------------------------------------------------------------------------

POLICY_DEFAULTS = {
    "compliance": {
        "self_use_cap_kg": None, "self_use_prewarning_ratio": D("0.80"), "self_use_policy": "confirm",
        "forecast_yield_mode": "history", "forecast_yield_percent": None, "forecast_yield_fallback_percent": D("20.00"),
        "oil_correction_roles": "admins", "oil_correction_four_eyes_percent": D("2.00"),
        # the domain review (0071): A4 the oil locked at the completion, A9 the previous campaign's last days
        "oil_edit_lock": "completion", "self_use_previous_weighings_days": 30,
    },
    "stock": {
        "default_milling_destination": "t0a", "multi_owner_tank_policy": "warn", "stock_adjustment_roles": "admins",
        "mixed_origin_tank_policy": "confirm",  # 0068 (wave E integration)
        "molenda_tank_required": True, "sian_no_broadband": False,  # the domain review (0071): B1, B3
    },
    "credits": {
        "payment_terms_b2b_days": 30, "payment_terms_private_days": 0, "member_due_rule": "campaign_end",
        "member_payment_terms_days": None, "pickup_open_balance_policy": "warn", "cash_split_window_days": 7,
        "payment_document_policy": "require", "reconciliation_close_roles": "admins", "reconciliation_item_policies": {},
        "reconciliation_reminder_days": 3, "document_unmatched_grace_days": 7,
        # 0075 (review C1, C2): the prices include VAT, the certification is checked from the next day
        "price_list_vat_mode": "included", "milling_certification_grace_days": 1,
    },
    "notifications": {
        "reminder_min_interval_days": 7, "reminder_requires_consent": False, "push_staff_events": False,
        "staff_digest_enabled": True, "push_enabled": True,  # 0152: the general switch of the web push
    },
}


@pytest.mark.django_db
def test_the_database_defaults_of_every_policy_section():
    """A row inserted with no value but its id (as the migrations add the columns to an existing
    row) has the defaults of the spec; get_current() gives the same in Python."""
    AdminPolicy.objects.all().delete()
    with connection.cursor() as cursor:
        cursor.execute("INSERT INTO oilmill_adminpolicy (id, updated_at) VALUES (1, now())")
    stored = AdminPolicy.objects.get(pk=1)
    for section, defaults in POLICY_DEFAULTS.items():
        assert {field: getattr(stored, field) for field in defaults} == defaults, section
    AdminPolicy.objects.all().delete()
    created = AdminPolicy.get_current()
    for defaults in POLICY_DEFAULTS.values():
        assert {field: getattr(created, field) for field in defaults} == defaults


def test_the_sections_cover_every_policy_field_once():
    concrete = ({field.name for field in AdminPolicy._meta.concrete_fields} - {"id", "updated_at", "updated_by"}
                - set(AdminPolicy.RETIRED_FIELDS))  # wave H fix round: retail_bulk_sale, a column kept
    listed = [field for fields in AdminPolicy.SECTIONS.values() for field in fields]
    assert sorted(listed) == sorted(concrete) and len(listed) == len(set(listed))
    # the sections of wave E (wave F's: test_schema_bottling_sian_byproducts)
    assert {section: set(AdminPolicy.SECTIONS[section]) for section in POLICY_DEFAULTS} == {
        section: set(defaults) for section, defaults in POLICY_DEFAULTS.items()
    }
    role_fields = {f.name for f in AdminPolicy._meta.concrete_fields if f.choices == AdminPolicy.ROLE_GROUP_CHOICES}
    assert set(AdminPolicy.ROLE_FIELDS) == role_fields


@pytest.mark.django_db
def test_the_policy_is_one_row_with_a_bounded_prewarning():
    policy = AdminPolicy.get_current()
    assert policy.pk == 1 and AdminPolicy.get_current().pk == 1 and AdminPolicy.objects.count() == 1
    _refused(lambda: AdminPolicy.objects.create(pk=2))
    _refused(lambda: AdminPolicy.objects.filter(pk=1).update(self_use_prewarning_ratio=D("0.49")))
    _refused(lambda: AdminPolicy.objects.filter(pk=1).update(self_use_prewarning_ratio=D("1.00")))
    AdminPolicyFactory(self_use_prewarning_ratio=D("0.50"))
    AdminPolicyFactory(self_use_prewarning_ratio=D("0.99"))
    assert AdminPolicy.get_current().self_use_prewarning_ratio == D("0.99")


# --- ADM-1 ---------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_one_profile_per_customer_and_campaign_with_bounded_values():
    profile = CustomerCampaignProfileFactory(external_oil_kg=D("50.00"), forecast_yield_percent=D("18.00"))
    assert (profile.fascicolo_status, profile.fascicolo_checked_on, profile.notes) == ("unknown", None, "")
    _refused(lambda: CustomerCampaignProfileFactory(customer=profile.customer, campaign=profile.campaign))
    _refused(lambda: CustomerCampaignProfileFactory(external_oil_kg=D("-0.01")))
    _refused(lambda: CustomerCampaignProfileFactory(forecast_yield_percent=D("0")))
    _refused(lambda: CustomerCampaignProfileFactory(forecast_yield_percent=D("60.01")))
    CustomerCampaignProfileFactory(forecast_yield_percent=D("60.00"))
    # the campaign is history (PROTECT); the customer takes its profiles along (CASCADE)
    with pytest.raises(ProtectedError):
        profile.campaign.delete()


@pytest.mark.django_db
def test_one_pending_correction_per_batch_and_four_eyes():
    correction = OilCorrectionFactory()
    _refused(lambda: OilCorrectionFactory(batch=correction.batch))
    OilCorrection.objects.filter(pk=correction.pk).update(status="rejected")
    second = OilCorrectionFactory(batch=correction.batch)  # the first one is decided: a new request
    _refused(lambda: OilCorrectionFactory(after_kg=D("0")))
    # the second approval is someone else's
    _refused(lambda: OilCorrection.objects.filter(pk=second.pk).update(decided_by=second.requested_by))
    OilCorrection.objects.filter(pk=second.pk).update(decided_by=UserFactory(role="admin"), status="applied")
    alone = OilCorrectionFactory(requires_second_approval=False)
    OilCorrection.objects.filter(pk=alone.pk).update(decided_by=alone.requested_by)  # applied at once by the requester
    with pytest.raises(ProtectedError):
        correction.batch.delete()


# --- F6+ADM-2 -----------------------------------------------------------------------------------


@pytest.mark.django_db
def test_tank_movement_constraints():
    tank = StorageTankFactory()
    owner = CustomerFactory()
    legacy = TankMovementFactory(storage_tank=tank, liters=D("-5.00"), movement_type="adjustment")  # legacy: no kg
    assert (legacy.kind, legacy.direction, legacy.kg, legacy.owner) == ("legacy", 1, None, None)
    assert TankMovement.objects.get(pk=legacy.pk).created_at is not None
    _refused(lambda: TankMovementFactory(storage_tank=tank, direction=0))
    _refused(lambda: TankMovementFactory(storage_tank=tank, kind="milling_load", owner=owner))  # no kg
    _refused(lambda: TankMovementFactory(storage_tank=tank, kind="loss", kg=D("0.00"), liters=D("0.00")))
    _refused(lambda: TankMovementFactory(storage_tank=tank, kind="loss", kg=D("1.00"), liters=D("-1.00")))
    load = TankMovementFactory(storage_tank=tank, kind="milling_load", owner=owner, kg=D("37.79"), liters=D("41.25"))
    _refused(lambda: TankMovementFactory(storage_tank=tank, kind="reversal", kg=D("1.00"), direction=-1))
    reversal = TankMovementFactory(storage_tank=tank, kind="reversal", kg=D("37.79"), liters=D("41.25"), direction=-1,
                                   movement_type="unload", owner=owner, reverses=load)
    _refused(lambda: TankMovementFactory(storage_tank=tank, kind="reversal", kg=D("37.79"), liters=D("41.25"),
                                         direction=-1, movement_type="unload", reverses=load))  # one reversal each
    assert TankMovement.objects.get(pk=load.pk).reversed_by == reversal  # (the refused one left its cache on load)
    with pytest.raises(ProtectedError):
        load.delete()  # a reversed movement stays
    with pytest.raises(ProtectedError):
        owner.delete()


@pytest.mark.django_db
def test_a_t0b_batch_needs_its_tank_and_the_kept_oil_is_not_negative():
    batch = MillingBatchFactory()
    assert batch.sian_mode == ""
    _refused(lambda: MillingBatch.objects.filter(pk=batch.pk).update(sian_mode="t0b"))
    tank = StorageTankFactory()
    MillingBatch.objects.filter(pk=batch.pk).update(sian_mode="t0b", storage_tank=tank)
    with pytest.raises(ProtectedError):
        tank.delete()
    settlement = OilSettlementFactory()
    assert settlement.oil_kept_in_stock_kg == D("0")
    _refused(lambda: type(settlement).objects.filter(pk=settlement.pk).update(oil_kept_in_stock_kg=D("-0.01")))


@pytest.mark.django_db
def test_signed_liters_read_both_forms_of_a_legacy_movement():
    tank = StorageTankFactory(capacity_liters=D("100.00"))
    TankMovementFactory(storage_tank=tank, movement_type="load", liters=D("20.00"))
    TankMovementFactory(storage_tank=tank, movement_type="unload", liters=D("2.00"))  # API form
    TankMovementFactory(storage_tank=tank, movement_type="unload", liters=D("3.00"), direction=-1)  # 0064 form
    TankMovementFactory(storage_tank=tank, movement_type="adjustment", liters=D("-1.00"))  # API form
    TankMovementFactory(storage_tank=tank, movement_type="adjustment", liters=D("4.00"), direction=-1)  # 0064 form
    assert StorageTank.objects.get(pk=tank.pk).current_liters == D("10.00")
    assert [m.api_liters for m in tank.movements.order_by("id")] == [D("20.00"), D("2.00"), D("3.00"), D("-1.00"), D("-4.00")]


# --- WP-PAG+ADM-5 -------------------------------------------------------------------------------


@pytest.mark.django_db
def test_credit_payment_and_document_constraints():
    credit = PartitaCreditFactory()
    _refused(lambda: PartitaCreditFactory(ticket=credit.ticket))  # one credit per partita
    _refused(lambda: PartitaCreditFactory(amount_due=D("-0.01")))
    PartitaCreditFactory(amount_due=D("0.00"))
    _refused(lambda: PaymentFactory(amount=D("0.00")))
    _refused(lambda: PaymentFactory(method="oil"))  # an oil payment needs kg and value
    _refused(lambda: PaymentFactory(method="cash", oil_kg=D("1.00"), oil_value_per_kg=D("9.00")))
    PaymentFactory(method="oil", oil_kg=D("3.00"), oil_value_per_kg=D("9.00"), amount=D("27.00"))
    allocation = PaymentAllocationFactory(credit=credit)
    _refused(lambda: PaymentAllocationFactory(credit=credit, payment=allocation.payment))
    _refused(lambda: PaymentAllocationFactory(amount=D("0.00")))
    with pytest.raises(ProtectedError):
        allocation.payment.delete()

    document = FiscalDocumentFactory(number="0012-0034", rt_serial="99MEX012345", issued_on=date(2026, 11, 14))
    duplicate = {"kind": "commercial", "number": "0012-0034", "rt_serial": "99MEX012345", "issued_on": date(2026, 11, 14)}
    _refused(lambda: FiscalDocumentFactory(**duplicate))
    FiscalDocument.objects.filter(pk=document.pk).update(voided_at=timezone.now(), void_reason="Importo sbagliato")
    FiscalDocumentFactory(**duplicate)  # a voided document frees its number
    _refused(lambda: FiscalDocumentFactory(amount=D("0.00")))
    PaymentFactory(fiscal_document=document)
    with pytest.raises(ProtectedError):
        document.delete()
    link = FiscalDocumentCreditFactory(credit=credit)
    _refused(lambda: FiscalDocumentCreditFactory(credit=credit, document=link.document))
    _refused(lambda: FiscalDocumentCreditFactory(amount=D("0.00")))


@pytest.mark.django_db
def test_one_open_reconciliation_item_per_code_and_subject():
    item = ReconciliationItemFactory()
    assert (item.status, item.severity, item.details) == ("open", "warning", {})
    same = {"payment": item.payment, "code": item.code, "subject_key": item.subject_key}
    _refused(lambda: ReconciliationItemFactory(**same))
    ReconciliationItem.objects.filter(pk=item.pk).update(status="closed", close_reason="Verificato con l'ufficio")
    ReconciliationItemFactory(**same)  # closed by hand: a new condition opens a new item
    ReconciliationItemFactory(payment=item.payment, code="DOCUMENT_AMOUNT_MISMATCH", subject_key=item.subject_key)


@pytest.mark.django_db
def test_partita_credit_queries():
    today = timezone.localdate()
    credit = PartitaCreditFactory(amount_due=D("55.00"), due_date=today - timedelta(days=1))
    PaymentAllocationFactory(credit=credit, amount=D("20.00"))
    voided = PaymentAllocationFactory(credit=credit, amount=D("10.00"))
    type(voided.payment).objects.filter(pk=voided.payment_id).update(voided_at=timezone.now(), void_reason="Doppio")
    untouched = PartitaCreditFactory(amount_due=D("12.30"), due_date=today)
    settled = PartitaCreditFactory(status=PartitaCredit.STATUS_SETTLED, due_date=today - timedelta(days=9))

    rows = {row.pk: row for row in PartitaCredit.objects.with_residual()}
    assert (str(rows[credit.pk].allocated), str(rows[credit.pk].residual)) == ("20.00", "35.00")
    assert (str(rows[untouched.pk].allocated), str(rows[untouched.pk].residual)) == ("0.00", "12.30")
    assert set(PartitaCredit.objects.open().values_list("pk", flat=True)) == {credit.pk, untouched.pk}
    assert list(PartitaCredit.objects.overdue().values_list("pk", flat=True)) == [credit.pk]  # today: not yet
    assert set(PartitaCredit.objects.overdue(today + timedelta(days=1)).values_list("pk", flat=True)) == {credit.pk, untouched.pk}
    assert settled.pk not in set(PartitaCredit.objects.overdue(today + timedelta(days=30)).values_list("pk", flat=True))
    chained = PartitaCredit.objects.open().with_residual().filter(residual__gt=D("20.00"))
    assert list(chained.values_list("pk", flat=True)) == [credit.pk]


@pytest.mark.django_db
def test_the_residual_costs_one_query_for_any_number_of_credits():
    def count():
        with CaptureQueriesContext(connection) as queries:
            rows = list(PartitaCredit.objects.with_residual())
        assert all(row.residual is not None for row in rows)
        return len(queries)

    PaymentAllocationFactory()
    one = count()
    for _ in range(19):
        PaymentAllocationFactory()
    assert count() == one == 1


# --- migrations ---------------------------------------------------------------------------------

BEFORE_WAVE_E = "0058_versions_and_idempotency"
WAVE_E_TABLES = {
    "oilmill_adminpolicy", "oilmill_regulatorythreshold", "oilmill_customercampaignprofile", "oilmill_oilcorrection",
    "oilmill_partitacredit", "oilmill_payment", "oilmill_paymentallocation", "oilmill_fiscaldocument",
    "oilmill_fiscaldocumentcredit", "oilmill_reconciliationitem",
}


def _migrate(target):
    executor = MigrationExecutor(connection)
    executor.migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


def _leaf():
    return MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]


def _old_partita(apps, customer, campaign, number):
    return apps.get_model("oilmill", "QueueTicket").objects.create(
        customer_id=customer.pk, campaign_id=campaign.pk, queue_number=number, position=number, status="completed",
        olives_kg=D("300.00"),
    )


@pytest.mark.django_db(transaction=True)
def test_the_wave_e_migrations_go_back_to_0058_and_forward_with_the_backfill():
    leaf = _leaf()
    try:
        apps = _migrate(BEFORE_WAVE_E)
        assert not set(connection.introspection.table_names()) & WAVE_E_TABLES
        Customer = apps.get_model("oilmill", "Customer")
        customer = Customer.objects.create(customer_number="M0064", full_name="Cliente storico")
        campaign, _ = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": date(2026, 7, 1), "end_date": date(2027, 6, 30)}
        )
        ticket = _old_partita(apps, customer, campaign, 64)
        batch = apps.get_model("oilmill", "MillingBatch").objects.create(
            ticket_id=ticket.pk, oil_liters=D("10.00"), oil_kg=D("9.20"), oil_density_kg_per_l=D("0.9200"),
            oil_measured_unit="l", completed_at=timezone.now(),
        )
        tank = apps.get_model("oilmill", "StorageTank").objects.create(code="M64", name="Botte", capacity_liters=D("500"))
        Movement = apps.get_model("oilmill", "TankMovement")
        load = Movement.objects.create(storage_tank_id=tank.pk, movement_type="load", liters=D("12.50"))
        adjustment = Movement.objects.create(storage_tank_id=tank.pk, movement_type="adjustment", liters=D("-5.00"))
        positive = Movement.objects.create(storage_tank_id=tank.pk, movement_type="adjustment", liters=D("1.00"))
        unload = Movement.objects.create(storage_tank_id=tank.pk, movement_type="unload", liters=D("2.00"))
        milled = Movement.objects.create(storage_tank_id=tank.pk, movement_type="load", liters=D("10.00"), milling_batch_id=batch.pk)

        apps = _migrate("0063_adm2_stock")  # schema only: every movement still in the old form
        stored = apps.get_model("oilmill", "TankMovement").objects.get(pk=adjustment.pk)
        assert (stored.kind, stored.direction, stored.liters, stored.kg) == ("legacy", 1, D("-5.00"), None)
        assert stored.created_at is not None
        assert apps.get_model("oilmill", "Customer").objects.get(pk=customer.pk).cuaa == ""

        apps = _migrate("0064_adm2_backfill_movements")
        Movement = apps.get_model("oilmill", "TankMovement")

        def row(movement):
            m = Movement.objects.get(pk=movement.pk)
            return m.direction, m.liters, m.kg, m.density_kg_per_l, m.owner_id, m.ticket_id

        assert row(load) == (1, D("12.50"), D("11.45"), D("0.9160"), None, None)  # ADM2-P18: 12.50 L × 0.916
        assert row(adjustment) == (-1, D("5.00"), D("4.58"), D("0.9160"), None, None)
        assert row(positive) == (1, D("1.00"), D("0.92"), D("0.9160"), None, None)
        assert row(unload) == (-1, D("2.00"), D("1.83"), D("0.9160"), None, None)
        assert row(milled) == (1, D("10.00"), D("9.20"), D("0.9200"), customer.pk, ticket.pk)  # the batch's density and owner

        apps = _migrate("0063_adm2_stock")  # the reverse gives the sign back and clears what it filled
        Movement = apps.get_model("oilmill", "TankMovement")
        assert row(adjustment) == (1, D("-5.00"), None, None, None, None)
        assert row(unload) == (1, D("2.00"), None, None, None, None)
        assert row(milled) == (1, D("10.00"), None, None, None, None)

        _migrate(leaf)
        assert set(connection.introspection.table_names()) >= WAVE_E_TABLES
        # the tank's volume is the same in both forms: 12.50 − 5.00 + 1.00 − 2.00 + 10.00
        assert StorageTank.objects.get(pk=tank.pk).current_liters == D("16.50")
        migrated = TankMovement.objects.get(pk=milled.pk)
        assert (migrated.owner_id, migrated.ticket_id, migrated.kind) == (customer.pk, ticket.pk, "legacy")
        assert QueueTicket.objects.get(pk=ticket.pk).tank_movements.count() == 1
        restored = MillingBatch.objects.get(pk=batch.pk)
        assert (restored.sian_mode, restored.storage_tank_id) == ("", None)
        assert StorageTank.objects.get(pk=tank.pk).sian_code == ""
    finally:
        _migrate(leaf)  # the rest of the suite runs on the latest schema


@pytest.mark.django_db(transaction=True)
def test_the_threshold_seed_goes_back_and_forward():
    leaf = _leaf()
    try:
        apps = _migrate("0060_e0_policy_thresholds")
        assert not apps.get_model("oilmill", "RegulatoryThreshold").objects.exists()
        apps = _migrate("0061_e0_seed_thresholds")
        Threshold = apps.get_model("oilmill", "RegulatoryThreshold")
        assert dict(Threshold.objects.values_list("code", "value")) == {
            "CASH_LIMIT": D("5000"), "FASCICOLO_SELF_USE_MAX": D("350"), "MONTHLY_REG_MAX": D("700"),
            "AGRI_EXEMPT_TURNOVER": D("7000"), "SIAN_REG_DAYS": D("6"), "B2B_TERMS_DAYS": D("30"),
            "B2B_TERMS_AGREEMENT_OVER": D("60"),
        }
        assert not Threshold.objects.filter(code="OIL_DENSITY").exists()
        later = Threshold.objects.create(code="CASH_LIMIT", value=D("3000"), unit="EUR", period="operation",
                                         valid_from=date(2027, 1, 1))  # a version added by the superuser
        apps = _migrate("0060_e0_policy_thresholds")
        assert list(apps.get_model("oilmill", "RegulatoryThreshold").objects.values_list("pk", flat=True)) == [later.pk]
    finally:
        _migrate(leaf)


@pytest.mark.django_db(transaction=True)
def test_the_reminder_seed_adds_the_staff_types_and_goes_back():
    leaf = _leaf()
    try:
        apps = _migrate("0066_not_policy")
        User = apps.get_model("auth", "User")
        Profile = apps.get_model("oilmill", "UserProfile")

        def profile(username, role, preferences):
            user = User.objects.create(username=username)
            return Profile.objects.create(user_id=user.pk, role=role, notification_preferences=preferences)

        office = profile("m67.office", "office", ["queue.created", "weighing.updated"])
        admin_off = profile("m67.admin", "admin", [])  # empty: gets the role's defaults at /me/
        tablet = profile("m67.tablet", "tablet", ["weighing.created"])
        assert not apps.get_model("oilmill", "NotificationTemplate").objects.filter(event="payment_reminder").exists()

        apps = _migrate("0067_not_seed_reminders")
        Profile = apps.get_model("oilmill", "UserProfile")
        staff_types = [
            "credit.overdue", "payment.recorded", "pickup.open_balance", "oil_correction.requested",
            "oil_correction.decided", "oil_correction.reminder", "compliance.override", "reconciliation.digest", "sian.due",
        ]
        assert Profile.objects.get(pk=office.pk).notification_preferences == ["queue.created", "weighing.updated", *staff_types]
        assert Profile.objects.get(pk=admin_off.pk).notification_preferences == []
        assert Profile.objects.get(pk=tablet.pk).notification_preferences == ["weighing.created"]
        templates = apps.get_model("oilmill", "NotificationTemplate").objects.filter(event="payment_reminder")
        assert set(templates.values_list("channel", "language")) == {("email", "it"), ("email", "en"), ("sms", "it"), ("sms", "en")}
        email_it = templates.get(channel="email", language="it")
        assert email_it.subject == "Riepilogo partita n. {queue_number} – {mill_name}"
        assert templates.get(channel="email", language="en").subject == "Summary of batch no. {queue_number} – {mill_name}"
        for template in templates:
            text = (template.subject + template.body).lower()
            assert "sollecit" not in text and "recupero" not in text and "reminder" not in text
            for placeholder in ("{amount_due}", "{due_date}", "{open_total}", "{partita_count}", "{mill_name}"):
                assert placeholder in template.body, (template.channel, template.language, placeholder)

        apps = _migrate("0066_not_policy")
        Profile = apps.get_model("oilmill", "UserProfile")
        assert Profile.objects.get(pk=office.pk).notification_preferences == ["queue.created", "weighing.updated"]
        assert not apps.get_model("oilmill", "NotificationTemplate").objects.filter(event="payment_reminder").exists()
    finally:
        _migrate(leaf)


# --- wipe ----------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_the_wipe_removes_the_wave_e_data_children_first(client, settings):
    settings.ENABLE_DEBUG_ENDPOINTS = True
    correction = OilCorrectionFactory()
    batch = correction.batch
    tank = StorageTankFactory()
    MillingBatch.objects.filter(pk=batch.pk).update(sian_mode="t0b", storage_tank=tank)
    owner = batch.ticket.customer
    load = TankMovementFactory(storage_tank=tank, kind="milling_load", owner=owner, kg=D("37.79"), liters=D("41.25"),
                               ticket=batch.ticket, milling_batch=batch)
    TankMovementFactory(storage_tank=tank, kind="reversal", kg=D("37.79"), liters=D("41.25"), direction=-1,
                        movement_type="unload", owner=owner, reverses=load)
    TankMovementFactory(storage_tank=tank, kind="correction", kg=D("1.33"), liters=D("1.45"), direction=-1,
                        movement_type="unload", owner=owner, correction=correction)
    CustomerCampaignProfileFactory(customer=owner)
    allocation = PaymentAllocationFactory()
    FiscalDocumentCreditFactory(credit=allocation.credit)
    ReconciliationItemFactory(payment=PaymentFactory(fiscal_document=FiscalDocumentFactory()))
    QueueTicketFactory()
    client.force_login(UserFactory(role="superuser"))
    AdminPolicyFactory(oil_correction_roles="staff")

    assert client.post("/api/v1/debug/reset-production-clean/").status_code == 200

    from oilmill import models

    for name in ("ReconciliationItem", "PaymentAllocation", "Payment", "FiscalDocumentCredit", "FiscalDocument",
                 "PartitaCredit", "TankMovement", "OilCorrection", "CustomerCampaignProfile", "MillingBatch",
                 "StorageTank", "QueueTicket", "Customer", "Campaign"):
        assert not getattr(models, name).objects.exists(), name
    # configuration stays: the policies and the legal thresholds
    assert AdminPolicy.get_current().oil_correction_roles == "staff"
