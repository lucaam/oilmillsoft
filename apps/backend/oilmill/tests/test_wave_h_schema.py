"""Wave H schema and seams (H0; docs/specs/parere-ondata-h.md §0 H0-1…H0-14, with the fields of §1-§6): the
constraints and defaults of the new models and columns (the own partite without a customer, the own
weighings, the olive intakes, the supplier payments, the articles, the lots of the mill and their
finished goods, the policy sections own_account, cooperative, booking, labels, retail and plant), their
API by role, the capabilities and the device scope, the countries, the seeds of 0111 and 0112 and the
migrations back to 0109 with the guard of 0110, the dev wipe, and the seams that stay neutral until
WH-P, WH-B, WH-C, WH-E, WH-R and WH-I fill them. The guard ``own_partita_not_supported``:
test_wave_h_own_partita.py."""

import importlib
from datetime import date, timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest
from django.apps import apps as django_apps
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.db.models import Q
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    BottlingRun,
    DeviceToken,
    FinishedGoodsMovement,
    MillingBatch,
    OliveIntake,
    PriceListItem,
    ProductArticle,
    ProtectedFile,
    QueueTicket,
    RegulatoryThreshold,
    SianOperationCode,
    StorageTank,
    SupplierPayment,
    SupplierPaymentAllocation,
    TankMovement,
    TaxLegalReference,
    Weighing,
)
from oilmill.permissions import (
    ADMINS,
    CAPABILITIES,
    CAPABILITY_READ,
    PLANT_SCOPE,
    QUEUE_OPERATORS,
    STAFF,
    capability,
    device_required,
    policy_groups,
)
from oilmill.services import countries, finished_goods, partita, pricing, purchases, thresholds
from oilmill.services.einvoicing import rt, tables
from oilmill.services.einvoicing.common import EInvoiceError
from oilmill.services.sian import register, sources
from oilmill.tests.factories import (
    BottlingRunLineFactory,
    CustomerFactory,
    DeliveryNoteFactory,
    FinishedGoodsMovementFactory,
    MillBottlingRunFactory,
    MillingBatchFactory,
    OliveIntakeFactory,
    OwnQueueTicketFactory,
    OwnWeighingFactory,
    PackagingFormatFactory,
    PriceListFactory,
    ProductArticleFactory,
    QueueTicketFactory,
    SianOperationFactory,
    StorageTankFactory,
    SupplierPaymentAllocationFactory,
    SupplierPaymentFactory,
    TankMovementFactory,
    UserFactory,
    WeighingFactory,
)

D = Decimal
SEED_CODES = importlib.import_module("oilmill.migrations.0111_h0_seed_own_account_codes")
SEED_THRESHOLDS = importlib.import_module("oilmill.migrations.0112_h0_seed_thresholds_references")
# the domain fix of wave H (B-1, B-2): the units "kg or litres" and the guide's descriptions over 0111
HFD_CODES = importlib.import_module("oilmill.migrations.0133_hfd_reseed_codes_references")
SCHEMA = importlib.import_module("oilmill.migrations.0110_h0_schema")
ROLES = ("superuser", "admin", "office", "tablet", "forklift", "viewer")


def _refused(create):
    with pytest.raises(IntegrityError), transaction.atomic():
        create()


def _reseed():
    """The rows of the wave H seeds (a transactional test elsewhere may have flushed them)."""
    SEED_CODES.seed_codes(django_apps, None)
    HFD_CODES.reseed(django_apps, None)
    SEED_THRESHOLDS.seed(django_apps, None)


def _json(client, method, url, body):
    return getattr(client, method)(url, body, content_type="application/json")


# --- H0-1, H0-2: the account of partite and weighings ----------------------------------------------


@pytest.mark.django_db
def test_a_partita_is_third_party_with_its_customer_or_own_without_one():
    ticket = QueueTicketFactory()
    assert (ticket.account, partita.is_third_party(ticket)) == ("third_party", True)
    own = OwnQueueTicketFactory()
    assert (own.account, own.customer_id, partita.is_third_party(own)) == ("own", None, False)
    customer = CustomerFactory()
    _refused(lambda: QueueTicketFactory(customer=None))  # third party without its customer
    _refused(lambda: OwnQueueTicketFactory(customer=customer))  # own with a customer
    _refused(lambda: QueueTicket.objects.filter(pk=ticket.pk).update(account="own"))
    _refused(lambda: QueueTicket.objects.filter(pk=own.pk).update(account="third_party"))
    # the column's database default is third_party: a row written without it (as before wave H)
    with connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO oilmill_queueticket (customer_id, status, campaign_id, queue_number, position, olives_kg, "
            "created_at, updated_at) VALUES (%s, 'queued', %s, 9999, 9999, 0, now(), now()) RETURNING id",
            [customer.pk, ticket.campaign_id],
        )
        row_id = cursor.fetchone()[0]
    assert QueueTicket.objects.get(pk=row_id).account == "third_party"
    assert partita.customer_number_of(own) is None and partita.customer_number_of(ticket) == ticket.customer.customer_number


@pytest.mark.django_db
def test_the_weighings_have_an_account_and_the_trader_acquisition_time():
    weighing = WeighingFactory()
    assert (weighing.account, weighing.trader_acquired_at) == ("third_party", None)
    own = OwnWeighingFactory(trader_acquired_at=timezone.now() - timedelta(hours=3))
    own.refresh_from_db()
    assert own.account == "own" and own.trader_acquired_at is not None
    assert CustomerFactory().is_olive_trader is False
    with connection.cursor() as cursor:
        cursor.execute("SELECT account FROM oilmill_weighing WHERE id = %s", [weighing.pk])
        assert cursor.fetchone()[0] == "third_party"


@pytest.mark.django_db
def test_a_weighing_joins_only_a_partita_of_its_account():
    customer = CustomerFactory()
    own = OwnWeighingFactory(customer=customer)
    with pytest.raises(partita.PartitaError) as refused:
        partita.create_partita(customer, [own])
    assert (refused.value.status, refused.value.code) == (409, "own_partita_account_mismatch")
    third = WeighingFactory(customer=customer)
    ticket = partita.create_partita(customer, [third], status=QueueTicket.STATUS_QUEUED)
    assert ticket.account == "third_party"
    # WH-P builds the own partite: until then a 409, whatever the weighing
    own_ticket = OwnQueueTicketFactory()
    for weighing in (OwnWeighingFactory(), WeighingFactory()):
        with pytest.raises(partita.PartitaError) as refused:
            partita.attach_weighings(own_ticket, [weighing])
        assert (refused.value.status, refused.value.code) == (409, "own_partita_not_supported")


# --- H0-3, H0-12: intakes and supplier payments ---------------------------------------------------


@pytest.mark.django_db
def test_an_olive_intake_has_its_supplier_unless_it_is_the_own_harvest():
    intake = OliveIntakeFactory()
    assert (intake.kind, intake.price_status, intake.supplier_id) == ("purchase", "open", intake.weighing.customer_id)
    assert intake.kg == intake.weighing.net_kg and intake.weighing.olive_intake == intake
    harvest = OliveIntakeFactory(kind="own_harvest", supplier=None, weighing=OwnWeighingFactory(customer=None))
    assert harvest.supplier_id is None
    _refused(lambda: OliveIntakeFactory(kind="own_harvest"))  # the own harvest has no counterparty
    _refused(lambda: OliveIntakeFactory(kind="contribution", supplier=None))
    _refused(lambda: OliveIntakeFactory(weighing=intake.weighing))  # one intake per weighing
    _refused(lambda: OliveIntakeFactory(kg=D("0.000")))
    _refused(lambda: OliveIntake.objects.filter(pk=intake.pk).update(price_status="approved"))  # without amount
    _refused(lambda: OliveIntake.objects.filter(pk=intake.pk).update(voided_at=timezone.now()))  # without a reason
    OliveIntake.objects.filter(pk=intake.pk).update(price_status="approved", amount=D("800.00"), approved_at=timezone.now(),
                                                    unit_price=D("0.8000"), yield_basis="industrial")
    intake.refresh_from_db()
    assert (intake.amount, intake.unit_price) == (D("800.00"), D("0.8000"))
    with pytest.raises(IntegrityError), transaction.atomic():
        intake.weighing.delete()  # PROTECT


@pytest.mark.django_db
def test_a_supplier_payment_is_never_in_oil_and_its_void_says_why():
    payment = SupplierPaymentFactory()
    assert (payment.method, payment.amount, payment.campaign.start_date <= payment.paid_on) == ("bank_transfer", D("800.00"), True)
    assert "oil" not in dict(SupplierPayment.METHOD_CHOICES)
    _refused(lambda: SupplierPaymentFactory(amount=D("0.00")))
    _refused(lambda: SupplierPaymentFactory(method="oil"))
    _refused(lambda: SupplierPayment.objects.filter(pk=payment.pk).update(voided_at=timezone.now(), void_reason="Errore"))
    SupplierPayment.objects.filter(pk=payment.pk).update(voided_at=timezone.now(), void_reason="Errore di battitura",
                                                         void_kind="entry_error")
    allocation = SupplierPaymentAllocationFactory()
    assert allocation.payment.supplier_id == allocation.intake.supplier_id
    _refused(lambda: SupplierPaymentAllocationFactory(payment=allocation.payment, intake=allocation.intake))
    _refused(lambda: SupplierPaymentAllocation.objects.create(payment=allocation.payment, intake=None, amount=D("1.00")))
    _refused(lambda: SupplierPaymentAllocationFactory(amount=D("0.00")))


# --- H0-4: own millings, tanks and movements -----------------------------------------------------


@pytest.mark.django_db
def test_an_own_milling_is_always_in_a_tank_and_the_tanks_say_whose_oil_they_take():
    tank = StorageTankFactory()
    assert tank.reserved_for == "any"
    batch = MillingBatchFactory(ticket=OwnQueueTicketFactory(status=QueueTicket.STATUS_MILLING))
    _refused(lambda: MillingBatch.objects.filter(pk=batch.pk).update(sian_mode="own"))
    MillingBatch.objects.filter(pk=batch.pk).update(sian_mode="own", storage_tank=tank)
    assert dict(MillingBatch.SIAN_MODE_CHOICES)["own"] == "Own account"
    StorageTank.objects.filter(pk=tank.pk).update(reserved_for="own")
    assert {choice for choice, _label in StorageTank.RESERVED_CHOICES} == {"any", "own", "third_party"}


@pytest.mark.django_db
def test_the_movements_of_the_own_account():
    kinds = ("own_milling_load", "purchase_load", "sold_to_mill_unload", "sale_unload", "site_transfer_out",
             "self_use_unload", "other_use_unload", "customer_return_load", "supplier_return_unload", "surplus")
    assert set(kinds) <= set(dict(TankMovement.KIND_CHOICES))
    tank = StorageTankFactory()
    for kind in kinds:  # the 22 characters of supplier_return_unload fit
        movement = TankMovementFactory(storage_tank=tank, kind=kind, owner=None, kg=D("10.00"), liters=D("10.92"))
        assert TankMovement.objects.get(pk=movement.pk).kind == kind


# --- H0-5, H0-6, H0-9: SIAN line fields, threshold units, file kinds ------------------------------


@pytest.mark.django_db
def test_the_sian_lines_name_the_principal_of_a_triangulation_and_the_receipt():
    _reseed()
    buyer, receiver = CustomerFactory(), CustomerFactory()
    line = SianOperationFactory(code=SianOperationCode.objects.get(code="S1", valid_from=date(2014, 1, 1)), customer=receiver,
                                principal_customer=buyer, is_third_party=False, document_type="receipt", oil_kg=D("100.00"))
    line.refresh_from_db()
    assert (line.principal_customer_id, line.customer_id, line.document_type) == (buyer.pk, receiver.pk, "receipt")
    assert "receipt" in sources.DOCUMENT_TYPES
    assert {"HOURS", "MONTHS", "MM"} <= set(dict(RegulatoryThreshold.UNIT_CHOICES))
    assert {"contract", "member_document", "purchase_document"} <= set(dict(ProtectedFile.KIND_CHOICES))


# --- H0-10, H0-11: articles, lots of the mill, finished goods --------------------------------------


@pytest.mark.django_db
def test_an_article_is_a_packageable_oil_in_a_format():
    article = ProductArticleFactory()
    assert (article.category, article.is_active) == ("evo", True)
    _refused(lambda: ProductArticleFactory(category="lampante"))
    _refused(lambda: ProductArticleFactory(code=article.code))
    with pytest.raises(IntegrityError), transaction.atomic():
        article.format.delete()  # PROTECT


@pytest.mark.django_db
def test_a_finished_product_item_names_its_article_with_its_own_rate(client):
    client.force_login(UserFactory(role="admin"))
    price_list = PriceListFactory()
    article = ProductArticleFactory()
    url = f"/api/v1/price-lists/{price_list.pk}/items/"
    base = {"kind": "finished_product", "code": "EVO5", "name": "Olio EVO 5 L", "unit": "piece", "price_member": "45.0000",
            "price_non_member": "45.0000", "vat_rate": "4.00", "product_article": article.pk}
    for change, code in (({"product_article": None}, "product_article_required"), ({"vat_rate": None}, "vat_rate_required"),
                         ({"unit": "kg"}, "product_article_unit")):
        response = _json(client, "post", url, {**base, **change})
        assert (response.status_code, response.json()["code"]) == (400, code), change
    # an automatic piece is refused by the serializer already; the service refuses it too
    assert "auto_apply" in _json(client, "post", url, {**base, "auto_apply": True}).json()
    with pytest.raises(pricing.ChargesError) as refused:
        pricing.check_product_article_item({**base, "product_article": article, "auto_apply": True, "vat_rate": D("4.00")},
                                           price_list=price_list)
    assert refused.value.code == "product_article_not_automatic"
    response = _json(client, "post", url, {**base, "kind": "other", "code": "ALT"})
    assert (response.status_code, response.json()["code"]) == (400, "product_article_not_allowed")
    created = _json(client, "post", url, base)
    assert created.status_code == 201, created.content
    assert (created.json()["kind"], created.json()["product_article"]) == ("finished_product", article.pk)
    again = _json(client, "post", url, {**base, "code": "EVO5B"})
    assert (again.status_code, again.json()["code"]) == (400, "product_article_item_exists")
    assert PriceListItem.objects.get(pk=created.json()["id"]).product_article == article
    # never a charge of a partita
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED)
    assert all(item["kind"] != "finished_product" for item in pricing.available_items(ticket))


@pytest.mark.django_db
def test_a_lot_of_the_mill_has_no_owner_and_no_request():
    run = MillBottlingRunFactory()
    assert (run.owner_id, run.order_id, run.is_mill_lot) == (None, None, True)
    customer_run = BottlingRunLineFactory().run
    assert customer_run.is_mill_lot is False
    _refused(lambda: BottlingRun.objects.filter(pk=run.pk).update(order=customer_run.order))  # a request without owner
    _refused(lambda: BottlingRun.objects.filter(pk=customer_run.pk).update(order=None))  # an owner without request


@pytest.mark.django_db
def test_the_finished_goods_movements_and_their_stock():
    production = FinishedGoodsMovementFactory()
    run, fmt = production.run, production.format
    assert (production.direction, production.liters) == (1, D("150.00"))
    FinishedGoodsMovementFactory(run=run, format=fmt, kind="retail_sale", units=2, liters=D("10.00"))
    returned = FinishedGoodsMovementFactory(run=run, format=fmt, kind="return", units=1, liters=D("5.00"), quarantine=True)
    other_format = PackagingFormatFactory(capacity_liters=D("0.750"))
    FinishedGoodsMovementFactory(run=run, format=other_format, units=12, liters=D("9.00"))
    assert finished_goods.units_in_stock(run.pk, fmt.pk) == 28  # the return waits in quarantine
    assert finished_goods.units_in_stock(run.pk, fmt.pk, include_quarantine=True) == 29
    assert finished_goods.stock_by_format(run.pk) == {fmt.pk: 28, other_format.pk: 12}
    assert finished_goods.units_in_stock(run.pk) == 40 and finished_goods.available(run.pk, fmt.pk) == 28
    # the reversal of a return in quarantine cancels it there
    FinishedGoodsMovementFactory(run=run, format=fmt, kind="reversal", direction=-1, units=1, liters=D("5.00"),
                                 reverses=returned, quarantine=True)
    assert finished_goods.units_in_stock(run.pk, fmt.pk, include_quarantine=True) == 28
    assert finished_goods.liters_of(10, D("0.750")) == D("7.50")
    assert set(finished_goods.lock_runs(run.pk, None, run.pk)) == {run.pk}
    _refused(lambda: FinishedGoodsMovementFactory(run=run, format=fmt, kind="gift", direction=1))  # an exit going in
    _refused(lambda: FinishedGoodsMovementFactory(run=run, format=fmt, kind="reversal", direction=-1))  # of nothing
    _refused(lambda: FinishedGoodsMovementFactory(run=run, format=fmt, kind="wholesale", quarantine=True))
    _refused(lambda: FinishedGoodsMovementFactory(run=run, format=fmt, units=0))
    note = DeliveryNoteFactory()
    sale = FinishedGoodsMovementFactory(run=run, format=fmt, kind="wholesale", units=1, liters=D("5.00"), delivery_note=note)
    assert sale.delivery_note == note and finished_goods.units_in_stock(run.pk, fmt.pk) == 27


# --- H0-7: the policy sections ----------------------------------------------------------------------

WAVE_H_POLICY_DEFAULTS = {
    "own_account": {
        "own_milling_pooling": "per_supplier", "own_milling_codes": "b3", "a1_aggregation": "per_weighing",
        "purchase_contract_required": "confirm", "perishable_olives": True, "bulk_sale_unclassified": "block",
        "bulk_sale_invoice_mode": "ask", "self_invoice_deferred": "off", "einvoice_ali_comp": "off",
        "supplier_payment_due_warning_days": 5, "supplier_payment_void_roles": "admins",
    },
    "cooperative": {
        "cooperative_mode": "off", "member_delivery_default": "contribution", "share_nominal_value": None,
        "share_value_min": None, "share_value_max": None, "advance_max_ratio": D("0.80"),
        "member_invoice_mode": "cooperative_issues", "ristorno_withholding": "off", "prevalence_warning_ratio": D("0.50"),
        # the WH-C fix round (migration 0123): the VAT of the price, the cooperative's regime, its financial year
        "member_price_vat_mode": "net", "cooperative_vat_regime": "unknown", "social_year_start_month": 7,
    },
    "booking": {
        "booking_enabled": False, "booking_confirmation": "verify_contact", "booking_capacity_ratio": D("0.80"),
        "booking_window_days": 14, "booking_cutoff_hours": 12, "booking_cancel_cutoff_hours": 6, "booking_no_show_limit": 2,
        "booking_queue_priority": "none", "booking_overbooking_ratio": D("1.00"), "booking_retention_days": 90,
    },
    "labels": {"tmc_default_months": 18, "tmc_warning_months": 24, "third_party_label_mode": "lot_only",
               "label_quantity_min_digit_mm": None},  # the domain fix of wave H (M-7): no threshold by default
    "retail": {
        "retail_require_rt_document": "require", "retail_s0_period": "weekly", "retail_return_restock": False,
        "retail_void_roles": "admins",  # retail_bulk_sale: never a rule (Reg. UE 2022/2104 art. 4)
    },
    "plant": {
        "plant_ingest_enabled": False, "plant_temperature_interval_seconds": 60, "plant_sample_retention_days": 30,
        "plant_oil_mismatch_percent": D("5.00"),
    },
}
SECTION_URLS = {section: f"/api/v1/admin-policy/{section}/" for section in WAVE_H_POLICY_DEFAULTS}


def _as_json(value):
    return str(value) if isinstance(value, Decimal) else value


@pytest.mark.django_db
def test_the_database_defaults_of_the_wave_h_policy_sections():
    """A row with nothing but its id (as 0110 adds the columns to the existing row) has the defaults of
    the opinion; get_current() gives the same in Python."""
    AdminPolicy.objects.all().delete()
    with connection.cursor() as cursor:
        cursor.execute("INSERT INTO oilmill_adminpolicy (id, updated_at) VALUES (1, now())")
    stored = AdminPolicy.objects.get(pk=1)
    for section, defaults in WAVE_H_POLICY_DEFAULTS.items():
        assert {field: getattr(stored, field) for field in defaults} == defaults, section
    AdminPolicy.objects.all().delete()
    created = AdminPolicy.get_current()
    for section, defaults in WAVE_H_POLICY_DEFAULTS.items():
        assert {field: getattr(created, field) for field in defaults} == defaults, section


def test_the_wave_h_sections_and_role_fields():
    assert {section: set(AdminPolicy.SECTIONS[section]) for section in WAVE_H_POLICY_DEFAULTS} == {
        section: set(defaults) for section, defaults in WAVE_H_POLICY_DEFAULTS.items()
    }
    names = [name for fields in AdminPolicy.SECTIONS.values() for name in fields]
    assert len(names) == len(set(names))
    assert AdminPolicy.ROLE_FIELDS[-2:] == ("retail_void_roles", "supplier_payment_void_roles")


@pytest.mark.django_db
def test_the_wave_h_policy_limits_in_the_database():
    AdminPolicy.get_current()

    def update(**fields):
        return AdminPolicy.objects.filter(pk=1).update(**fields)

    for fields in ({"retail_void_roles": "office"}, {"supplier_payment_void_roles": "tablet"},
                   {"supplier_payment_due_warning_days": 0}, {"advance_max_ratio": D("1.01")},
                   {"prevalence_warning_ratio": D("0.00")}, {"share_value_min": D("100.00"), "share_value_max": D("50.00")},
                   {"booking_capacity_ratio": D("0.00")}, {"booking_overbooking_ratio": D("0.99")},
                   {"booking_window_days": 0}, {"tmc_default_months": 0}, {"tmc_warning_months": 12},
                   {"plant_oil_mismatch_percent": D("0.00")}, {"plant_temperature_interval_seconds": 0}):
        _refused(lambda fields=fields: update(**fields))
    update(retail_void_roles="staff", share_value_min=D("50.00"), share_value_max=D("50.00"), tmc_warning_months=18)
    assert policy_groups()["retail_void_roles"] == "staff"


@pytest.mark.django_db
@pytest.mark.parametrize("role", [*ROLES, None])
def test_the_wave_h_sections_are_read_by_the_staff_and_written_by_the_administrators(client, role):
    if role:
        client.force_login(UserFactory(role=role))
    # WH-B: the booking opens only with its privacy information published (test_booking.py), so its
    # section is written through another field here
    changes = {"own_account": {"a1_aggregation": "daily_per_supplier"}, "cooperative": {"cooperative_mode": "on"},
               "booking": {"booking_window_days": 21}, "labels": {"tmc_default_months": 20},
               "retail": {"retail_s0_period": "daily"}, "plant": {"plant_sample_retention_days": 7}}
    for section, url in SECTION_URLS.items():
        read = client.get(url)
        assert read.status_code == (200 if role in STAFF else 403), (section, role)
        write = _json(client, "patch", url, changes[section])
        assert write.status_code == (200 if role in ADMINS else 403), (section, role)
    policy = AdminPolicy.get_current()
    changed = (policy.a1_aggregation, policy.cooperative_mode, policy.booking_window_days, policy.tmc_default_months,
               policy.retail_s0_period, policy.plant_sample_retention_days)
    assert changed == (("daily_per_supplier", "on", 21, 20, "daily", 7) if role in ADMINS else
                       ("per_weighing", "off", 14, 18, "weekly", 30))


@pytest.mark.django_db
def test_a_wave_h_section_answers_its_fields_with_decimals_as_text_and_audits_the_change(client):
    admin = UserFactory(role="admin")
    client.force_login(admin)
    for section, defaults in WAVE_H_POLICY_DEFAULTS.items():
        body = client.get(SECTION_URLS[section]).json()
        assert body == {**{field: _as_json(value) for field, value in defaults.items()},
                        "updated_at": body["updated_at"], "updated_by_username": None}, section
    response = _json(client, "patch", SECTION_URLS["cooperative"],
                     {"share_nominal_value": "25,82", "share_value_min": 25.82, "share_value_max": "5000",
                      "advance_max_ratio": "0.75"})
    assert response.status_code == 200, response.content
    data = response.json()
    assert (data["share_nominal_value"], data["share_value_min"], data["share_value_max"], data["advance_max_ratio"],
            data["updated_by_username"]) == ("25.82", "25.82", "5000.00", "0.75", admin.username)
    event = AuditEvent.objects.get(event_type="policy.changed")
    assert event.payload == {"section": "cooperative",
                             "fields": ["advance_max_ratio", "share_nominal_value", "share_value_max", "share_value_min"]}
    assert (event.before["advance_max_ratio"], event.after["advance_max_ratio"], event.actor) == ("0.80", "0.75", admin)
    retail = _json(client, "patch", SECTION_URLS["retail"], {"retail_void_roles": "staff"})
    assert retail.status_code == 200 and policy_groups()["retail_void_roles"] == "staff"
    # the same values again: nothing changed, nothing audited
    _json(client, "patch", SECTION_URLS["retail"], {"retail_void_roles": "staff"})
    assert AuditEvent.objects.filter(event_type="policy.changed").count() == 2
    me = client.get("/api/v1/me/").json()
    assert {key: me["policy_roles"][key] for key in ("retail_void_roles", "supplier_payment_void_roles")} == {
        "retail_void_roles": "staff", "supplier_payment_void_roles": "admins"}


@pytest.mark.django_db
@pytest.mark.parametrize("section, body, field", [
    ("own_account", {}, None),
    ("own_account", {"bogus": 1}, "bogus"),
    ("own_account", {"cooperative_mode": "on"}, "cooperative_mode"),  # another section's
    ("own_account", {"own_milling_pooling": "mixed"}, "own_milling_pooling"),
    ("own_account", {"perishable_olives": "true"}, "perishable_olives"),
    ("own_account", {"supplier_payment_due_warning_days": 61}, "supplier_payment_due_warning_days"),
    ("own_account", {"supplier_payment_void_roles": "office"}, "supplier_payment_void_roles"),
    ("own_account", {"self_invoice_deferred": True}, "self_invoice_deferred"),
    ("cooperative", {"advance_max_ratio": "1.50"}, "advance_max_ratio"),
    ("cooperative", {"prevalence_warning_ratio": "0.505"}, "prevalence_warning_ratio"),
    ("cooperative", {"share_value_min": "100", "share_value_max": "50"}, "share_value_min"),
    ("cooperative", {"share_nominal_value": "60", "share_value_max": "50"}, "share_nominal_value"),
    ("cooperative", {"share_nominal_value": "0"}, "share_nominal_value"),
    ("booking", {"booking_confirmation": "sms"}, "booking_confirmation"),
    ("booking", {"booking_capacity_ratio": "0"}, "booking_capacity_ratio"),
    ("booking", {"booking_overbooking_ratio": "0.90"}, "booking_overbooking_ratio"),
    ("booking", {"booking_window_days": None}, "booking_window_days"),
    ("labels", {"tmc_warning_months": 12}, "tmc_warning_months"),
    ("labels", {"tmc_default_months": 30}, "tmc_warning_months"),  # the warning (24) would precede it
    ("labels", {"third_party_label_mode": "none"}, "third_party_label_mode"),
    ("retail", {"retail_s0_period": "monthly"}, "retail_s0_period"),
    ("retail", {"retail_require_rt_document": "block"}, "retail_require_rt_document"),
    ("plant", {"plant_temperature_interval_seconds": 5}, "plant_temperature_interval_seconds"),
    ("plant", {"plant_oil_mismatch_percent": "abc"}, "plant_oil_mismatch_percent"),
])
def test_a_wave_h_section_patch_validates_every_field(client, section, body, field):
    client.force_login(UserFactory(role="admin"))
    before = AdminPolicy.get_current()
    response = _json(client, "patch", SECTION_URLS[section], body)
    assert (response.status_code, response.json()["code"]) == (400, "invalid_policy")
    assert list(response.json()["errors"]) == ([field] if field else [])
    after = AdminPolicy.get_current()
    for fields in AdminPolicy.SECTIONS.values():
        assert {name: getattr(after, name) for name in fields} == {name: getattr(before, name) for name in fields}
    assert not AuditEvent.objects.filter(event_type="policy.changed").exists()


# --- H0-8: capabilities and the plant scope ---------------------------------------------------------

WAVE_H_CAPABILITIES = {
    "purchases.write": STAFF, "supplier_payments.write": STAFF, "labels.write": STAFF, "labels.print": STAFF,
    "retail.sell": STAFF, "plant.read": STAFF, "purchases.prices": ADMINS, "cooperative.members": ADMINS,
    "cooperative.settlement": ADMINS, "plant.devices": ADMINS, "booking.manage": STAFF, "booking.checkin": QUEUE_OPERATORS,
    "own_account.policy": ADMINS, "cooperative.policy": ADMINS, "booking.policy": ADMINS, "labels.policy": ADMINS,
    "retail.policy": ADMINS, "plant.policy": ADMINS,
}


@pytest.mark.django_db
def test_the_wave_h_capabilities():
    assert {name: CAPABILITIES[name] for name in WAVE_H_CAPABILITIES} == WAVE_H_CAPABILITIES
    assert CAPABILITY_READ == {"booking.manage": ("tablet",)}
    users = {role: UserFactory(role=role) for role in ROLES}
    for name, roles in WAVE_H_CAPABILITIES.items():
        permission = capability(name)
        reading = roles + CAPABILITY_READ.get(name, ())
        for role, user in users.items():
            for method, allowed_roles in (("GET", reading), ("POST", roles)):
                allowed = permission().has_permission(SimpleNamespace(user=user, method=method), None)
                assert allowed is (role in allowed_roles), (name, role, method)
    # booking.manage: the tablet reads, never writes; an explicit ``read`` replaces the default
    tablet = users["tablet"]
    manage = capability("booking.manage")()
    assert manage.has_permission(SimpleNamespace(user=tablet, method="GET"), None)
    assert not manage.has_permission(SimpleNamespace(user=tablet, method="POST"), None)
    assert capability("booking.checkin")().has_permission(SimpleNamespace(user=tablet, method="POST"), None)
    assert not capability("purchases.prices")().has_permission(SimpleNamespace(user=users["office"], method="POST"), None)


@pytest.mark.django_db
def test_the_plant_scope_is_a_device_s_only():
    from oilmill.device_auth import issue_device_token

    assert PLANT_SCOPE == "plant"
    permission = device_required(PLANT_SCOPE)()
    plant = issue_device_token("plant", "plant-key-0123456789abcdefghij", scopes=[PLANT_SCOPE])
    temperature = issue_device_token("temperature", "temp-key-0123456789abcdefghij", scopes=["temperature"])
    assert isinstance(plant, DeviceToken) and plant.scopes == ["plant"]
    assert permission.has_permission(SimpleNamespace(auth=plant), None)
    assert not permission.has_permission(SimpleNamespace(auth=temperature), None)
    assert not permission.has_permission(SimpleNamespace(auth=None), None)  # a session user


def test_the_plant_device_waits_for_its_endpoint():
    # WH-I is deferred: no ingest endpoint, so no token (test_device_tokens.py)
    from oilmill.management.commands import ensure_device_tokens

    assert "plant" not in ensure_device_tokens.DEVICES
    assert ensure_device_tokens.DEFERRED_DEVICES["plant"] == ("OILMILL_PLANT_DEVICE_TOKEN", [], ["plant"])
    assert "dev-plant-token-0123456789abcdef" in ensure_device_tokens.DEVELOPMENT_KEYS


# --- H0-14: the countries ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_the_area_of_a_counterparty():
    assert len(countries.EU_MEMBER_STATES) == 27 and "IT" in countries.EU_MEMBER_STATES
    assert not {"GB", "CH", "NO", "SM", "VA"} & countries.EU_MEMBER_STATES
    cases = {"IT": "it", "it": "it", "": "it", " fr ": "eu", "ES": "eu", "DE": "eu", "GR": "eu", "EL": "eu", "HR": "eu",
             "SM": "extra_eu", "VA": "extra_eu", "TN": "extra_eu", "CH": "extra_eu", "GB": "extra_eu", "US": "extra_eu"}
    for code, area in cases.items():
        assert countries.area_of(code) == area, code
    assert countries.counterparty_area(None) is None
    assert countries.counterparty_area(CustomerFactory(country_code="ES")) == "eu"
    assert countries.counterparty_area(CustomerFactory(country_code="TN")) == "extra_eu"
    assert countries.counterparty_area(CustomerFactory()) == "it"  # the default country of a customer
    assert countries.AREAS == ("it", "eu", "extra_eu")


# --- the seeds of 0111 and 0112 ---------------------------------------------------------------------

OLIVE_CODES = {"AP", "A1", "A2", "A3", "A7", "A8", "B0", "B1", "B2", "B3", "A9", "A10", "A11", "A12", "A13", "A14", "A15",
               "A16"}
OIL_CODES = {"C0", "C1", "C2", "C3", "C5", "C7", "C10", "C8", "C9", "X", "F", "Q"}
EXIT_CODES = {"S0", "S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10"}
WAVE_H_CODES = OLIVE_CODES | OIL_CODES | EXIT_CODES | {"M3", "M4"}


@pytest.mark.django_db
def test_the_seeded_codes_of_the_own_account():
    _reseed()
    rows = {row.code: row for row in SianOperationCode.objects.filter(code__in=WAVE_H_CODES, valid_from=date(2014, 1, 1))}
    assert set(rows) == WAVE_H_CODES
    for code, row in rows.items():
        assert (row.verified, row.third_party) == (False, False), code
        assert row.source.startswith("Guida rapida registro olio SIAN v6.0 del 02/11/2015, ") and "p. " in row.source, code
    assert {code for code in OLIVE_CODES if rows[code].unit == "kg"} == OLIVE_CODES
    # the oil of B1, B2 and B3 goes into a tank (H0-4), the olives alone do not
    assert {code for code in OLIVE_CODES if rows[code].requires_tank} == {"B1", "B2", "B3"}
    # the domain fix of wave H (B-1, 0133): the oil in kg with its tank or in litres with its lot (guida v6 p. 61)
    assert {code: rows[code].unit for code in ("C8", "X", "S0", "S6", "S9", "C0", "S1", "S10", "C7", "Q", "F")} == {
        "C8": "l", "X": "kg_l", "S0": "l", "S6": "l", "S9": "l", "C0": "kg_or_l", "S1": "kg_or_l", "S10": "kg_or_l", "C7": "kg",
        "Q": "kg", "F": "kg"}
    assert {code for code in rows if rows[code].requires_lot} == {"C8", "X", "S0", "S6", "S9"}
    assert {code for code in rows if rows[code].requires_category_end} == {"X", "F", "M3", "M4"}
    assert rows["A1"].requires_document and rows["S1"].requires_document and not rows["AP"].requires_document
    assert "§8.6.1" in rows["A1"].source and "§8.11.7" in rows["S1"].source and "§8.11.5" in rows["C9"].source
    # M3 and M4 are no operations of a mill: out of force from their start
    assert all(rows[code].valid_to == rows[code].valid_from for code in ("M3", "M4"))
    today = date(2026, 11, 26)
    in_force = SianOperationCode.objects.filter(valid_from__lte=today).filter(Q(valid_to__isnull=True) | Q(valid_to__gte=today))
    assert not in_force.filter(code__in=["M3", "M4"]).exists() and in_force.filter(code="B3").exists()
    assert all(rows[code].valid_to is None for code in WAVE_H_CODES - {"M3", "M4"})
    # idempotent, and the codes of 0082 are left alone
    SEED_CODES.seed_codes(django_apps, None)
    assert SianOperationCode.objects.filter(code__in=WAVE_H_CODES).count() == len(WAVE_H_CODES)
    assert SianOperationCode.objects.filter(code="C4").count() <= 1  # 0082's, never seeded again here


@pytest.mark.django_db
def test_the_seeded_thresholds_and_references_of_wave_h():
    _reseed()
    expected = {
        "OLIVE_TRADER_DELIVERY_HOURS": (D("6"), "HOURS", date(2025, 7, 1)),
        "AGRI_PAYMENT_DAYS_PERISHABLE": (D("30"), "DAYS", date(2023, 8, 11)),
        "AGRI_PAYMENT_DAYS_NON_PERISHABLE": (D("60"), "DAYS", date(2023, 8, 11)),
        "AGRI_LATE_PAYMENT_EXTRA_POINTS": (D("4"), "PERCENT", date(2023, 8, 11)),
        "AGRI_CONTRACT_MIN_MONTHS": (D("12"), "MONTHS", date(2024, 7, 14)),
        "LABEL_ORIGIN_MIN_X_HEIGHT_MM": (D("1.20"), "MM", date(2016, 7, 23)),
    }
    assert set(thresholds.WAVE_H_CODES) == set(expected) and set(expected) <= set(thresholds.CODES)
    for code, (value, unit, valid_from) in expected.items():
        row = thresholds.in_force(code)
        assert (row.value, row.unit, row.valid_from, row.period) == (value, unit, valid_from, "operation"), code
        assert row.source_title and row.source_url.startswith("https://") and row.notes, code
    # the six hours apply from 1/7/2025 (DM 18/9/2024 art. 3)
    with pytest.raises(thresholds.ThresholdMissing):
        thresholds.value(thresholds.OLIVE_TRADER_DELIVERY_HOURS, on=date(2025, 6, 30))
    # the compensation rate of the olives is named, never seeded (the MEF decree was not read)
    assert thresholds.AGRI_COMPENSATION_OLIVES not in thresholds.CODES
    with pytest.raises(thresholds.ThresholdMissing):
        thresholds.value(thresholds.AGRI_COMPENSATION_OLIVES)

    references = {
        tables.AGRI_SPECIAL_REGIME: ("art. 34, c. 1, DPR 633/72", "art. 133, c. 1, D.Lgs. 10/2026"),
        tables.COOP_AS_PRODUCER: ("art. 34, c. 2, lett. c), DPR 633/72", "art. 133, c. 2, lett. c), D.Lgs. 10/2026"),
        tables.COOP_TRANSFER_EFFECTUATION: ("art. 34, c. 7, DPR 633/72", "art. 133, c. 6, D.Lgs. 10/2026"),
        tables.COOP_INVOICE_ON_BEHALF: ("art. 34, c. 7, DPR 633/72", "art. 133, c. 6, D.Lgs. 10/2026"),
        tables.SELF_INVOICE_REGISTRATION: ("art. 25 DPR 633/72", "art. 88 D.Lgs. 10/2026"),
        tables.RETAIL_INVOICE_ON_REQUEST: ("art. 22 DPR 633/72", "art. 81 D.Lgs. 10/2026"),
        tables.COOP_RISTORNI_DEDUCTION: ("art. 12 DPR 601/1973", "art. 266 D.Lgs. 117/2026"),
    }
    for concept, (until_2026, from_2027) in references.items():  # C-10
        assert tables.legal_reference(concept, date(2026, 12, 31)) == until_2026, concept
        assert tables.legal_reference(concept, date(2027, 1, 2)) == from_2027, concept
    unverified = set(TaxLegalReference.objects.filter(concept__in=references, verified=False).values_list("concept", flat=True))
    assert unverified == {tables.RETAIL_INVOICE_ON_REQUEST}  # art. 81: the mapping of wave E, not read again
    assert TaxLegalReference.objects.filter(concept__in=references).count() == 14
    SEED_THRESHOLDS.seed(django_apps, None)  # idempotent
    assert TaxLegalReference.objects.filter(concept__in=references).count() == 14
    assert RegulatoryThreshold.objects.filter(code__in=expected).count() == len(expected)


# --- the migrations ---------------------------------------------------------------------------------

BEFORE_WAVE_H = "0109_wgf_fix_nature_references"
WAVE_H_TABLES = {
    "oilmill_oliveintake", "oilmill_supplierpayment", "oilmill_supplierpaymentallocation", "oilmill_productarticle",
    "oilmill_finishedgoodsmovement",
}
WAVE_H_COLUMNS = {
    "oilmill_queueticket": {"account"},
    "oilmill_weighing": {"account", "trader_acquired_at"},
    "oilmill_customer": {"is_olive_trader"},
    "oilmill_storagetank": {"reserved_for"},
    "oilmill_sianoperation": {"principal_customer_id"},
    "oilmill_pricelistitem": {"product_article_id"},
    "oilmill_adminpolicy": {"own_milling_pooling", "cooperative_mode", "booking_enabled", "tmc_default_months",
                            "retail_void_roles", "plant_ingest_enabled", "supplier_payment_void_roles"},
}


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


def _leaf():
    return MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]


def _columns(table):
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, table)}


@pytest.mark.django_db
def test_the_way_back_of_0110_is_refused_while_own_data_exists():
    QueueTicketFactory()
    SCHEMA.refuse_own_account_data(django_apps, None)  # third-party partite only: the way back goes on
    own = OwnQueueTicketFactory()
    with pytest.raises(RuntimeError, match="1 partite conto proprio"):
        SCHEMA.refuse_own_account_data(django_apps, None)
    own.delete()
    run = MillBottlingRunFactory()
    with pytest.raises(RuntimeError, match="1 lotti del frantoio"):
        SCHEMA.refuse_own_account_data(django_apps, None)
    run.delete()
    SCHEMA.refuse_own_account_data(django_apps, None)


@pytest.mark.django_db(transaction=True)
def test_the_wave_h_migrations_go_back_to_0109_and_forward_with_their_seeds():
    leaf = _leaf()
    try:
        apps = _migrate(BEFORE_WAVE_H)
        assert not set(connection.introspection.table_names()) & WAVE_H_TABLES
        for table, columns in WAVE_H_COLUMNS.items():
            assert not _columns(table) & columns, table
        assert not apps.get_model("oilmill", "SianOperationCode").objects.filter(code__in=["A1", "B3", "S1"]).exists()
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0110", full_name="Cliente storico")
        campaign, _ = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": date(2026, 7, 1), "end_date": date(2027, 6, 30)})
        old = apps.get_model("oilmill", "QueueTicket").objects.create(customer_id=customer.pk, campaign_id=campaign.pk,
                                                                     queue_number=110, position=110, status="queued")
        apps.get_model("oilmill", "AdminPolicy").objects.update_or_create(pk=1, defaults={"sian_four_eyes": True})

        apps = _migrate("0110_h0_schema")  # schema only
        assert apps.get_model("oilmill", "QueueTicket").objects.get(pk=old.pk).account == "third_party"
        policy = apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1)
        assert (policy.sian_four_eyes, policy.own_milling_codes, policy.cooperative_mode, policy.retail_void_roles) == (
            True, "b3", "off", "admins")
        assert not apps.get_model("oilmill", "SianOperationCode").objects.filter(code="A1").exists()
        own = apps.get_model("oilmill", "QueueTicket").objects.create(customer_id=None, account="own", campaign_id=campaign.pk,
                                                                     queue_number=111, position=111, status="queued")
        with pytest.raises(RuntimeError, match="partite conto proprio"):
            _migrate(BEFORE_WAVE_H)
        apps.get_model("oilmill", "QueueTicket").objects.filter(pk=own.pk).delete()

        apps = _migrate("0111_h0_seed_own_account_codes")
        Code = apps.get_model("oilmill", "SianOperationCode")
        assert set(Code.objects.filter(code__in=WAVE_H_CODES).values_list("code", flat=True)) == WAVE_H_CODES
        apps.get_model("oilmill", "SianOperation").objects.create(
            code_id=Code.objects.get(code="A1").pk, source_key="intake:110", operation_date=date(2026, 11, 26),
            campaign_id=campaign.pk, due_date=date(2026, 12, 2), customer_id=customer.pk, is_third_party=False,
            olives_kg=D("1250.00"))
        apps = _migrate("0110_h0_schema")  # the reverse keeps the code in use
        assert list(apps.get_model("oilmill", "SianOperationCode").objects.filter(
            code__in=WAVE_H_CODES).values_list("code", flat=True)) == ["A1"]
        apps = _migrate("0111_h0_seed_own_account_codes")  # forward again: A1 left alone
        assert apps.get_model("oilmill", "SianOperationCode").objects.filter(code__in=WAVE_H_CODES).count() == len(WAVE_H_CODES)

        apps = _migrate("0112_h0_seed_thresholds_references")
        Threshold = apps.get_model("oilmill", "RegulatoryThreshold")
        assert Threshold.objects.filter(code__in=thresholds.WAVE_H_CODES).count() == 6
        assert apps.get_model("oilmill", "TaxLegalReference").objects.filter(concept="coop_ristorni_deduction").count() == 2
        apps = _migrate("0111_h0_seed_own_account_codes")
        assert not apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(code__in=thresholds.WAVE_H_CODES).exists()
        assert not apps.get_model("oilmill", "TaxLegalReference").objects.filter(concept="coop_ristorni_deduction").exists()

        apps.get_model("oilmill", "SianOperation").objects.filter(source_key="intake:110").delete()
        apps = _migrate(BEFORE_WAVE_H)  # all the way back: the third-party partita keeps its customer
        assert not set(connection.introspection.table_names()) & WAVE_H_TABLES
        for table, columns in WAVE_H_COLUMNS.items():
            assert not _columns(table) & columns, table
        assert apps.get_model("oilmill", "QueueTicket").objects.get(pk=old.pk).customer_id == customer.pk
        assert not apps.get_model("oilmill", "SianOperationCode").objects.filter(code__in=WAVE_H_CODES).exists()

        _migrate(leaf)
        assert set(connection.introspection.table_names()) >= WAVE_H_TABLES
        for table, columns in WAVE_H_COLUMNS.items():
            assert _columns(table) >= columns, table
        assert QueueTicket.objects.get(pk=old.pk).account == "third_party"
        policy = AdminPolicy.objects.get(pk=1)
        assert policy.sian_four_eyes is True  # the existing row kept its values and took the defaults
        for section, defaults in WAVE_H_POLICY_DEFAULTS.items():
            assert {field: getattr(policy, field) for field in defaults} == defaults, section
        assert SianOperationCode.objects.filter(code__in=WAVE_H_CODES).count() == len(WAVE_H_CODES)
    finally:
        _migrate(leaf)  # the rest of the suite runs on the latest schema


# --- the wipe of the development tools --------------------------------------------------------------


@pytest.mark.django_db
def test_the_wipe_removes_the_wave_h_data_children_first(client, settings):
    settings.ENABLE_DEBUG_ENDPOINTS = True
    allocation = SupplierPaymentAllocationFactory()
    OliveIntakeFactory(kind="own_harvest", supplier=None, weighing=OwnWeighingFactory(customer=None))
    production = FinishedGoodsMovementFactory()
    FinishedGoodsMovementFactory(run=production.run, format=production.format, kind="reversal", direction=-1,
                                 reverses=production)
    FinishedGoodsMovementFactory(run=production.run, format=production.format, kind="wholesale", units=1, liters=D("5.00"),
                                 delivery_note=DeliveryNoteFactory())
    article = ProductArticleFactory()
    PriceListFactory().items.create(kind="finished_product", code="EVO", name="EVO", unit="piece", price_member=D("1"),
                                    price_non_member=D("1"), vat_rate=D("4.00"), product_article=article)
    OwnQueueTicketFactory()
    fmt = article.format
    # WH-E: a print of labels PROTECTs its lot, article and template; the template is configuration
    from oilmill.models import LabelPrint, LabelTemplate

    layout = LabelTemplate.objects.create(code="WIPE", name="Modello", width_mm=D("70.0"), height_mm=D("50.0"))
    LabelPrint.objects.create(run=production.run, format=production.format, article=article, template=layout, mode="full", units=1)
    client.force_login(UserFactory(role="superuser"))
    assert client.post("/api/v1/debug/reset-production-clean/").status_code == 200
    for model in (SupplierPaymentAllocation, SupplierPayment, OliveIntake, FinishedGoodsMovement, ProductArticle, BottlingRun,
                  QueueTicket, Weighing, LabelPrint):
        assert not model.objects.exists(), model.__name__
    assert type(fmt).objects.filter(pk=fmt.pk).exists()  # the formats are reference data
    assert LabelTemplate.objects.filter(pk=layout.pk).exists()
    assert not SupplierPaymentAllocation.objects.filter(pk=allocation.pk).exists()


# --- the seams --------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_the_new_sian_keys_are_valid_and_register_nothing_yet():
    day = date(2026, 11, 26)
    keys = [sources.intake_key(7), sources.intake_day_key(3, day), sources.batch_key(5, "B3"), sources.batch_key(5, "B0"),
            sources.batch_key(5, "B1"), sources.batch_key(5, "B2"), sources.sale_key(9), sources.retail_key(4, day),
            sources.retail_key(4, "20261126"), sources.fg_movement_key(11)]
    assert keys[1] == "intake_day:3:20261126" and keys[7] == "retail:4:2026-W48"
    for key in keys:
        assert sources.valid_key(key), key
        assert sources.spec_for(key) is None, key
    for wrong in ("intake_day:3:2026-11-26", "retail:4:2026-48", "batch:5:B4", "intake:x", "intake_day:3:20261399"):
        assert sources.spec_for(wrong) is None
    assert not sources.valid_key("batch:5:B4")
    assert register.batch_keys(5) == ["batch:5:T0A", "batch:5:T0B"]
    assert register.batch_keys(5, own=True) == ["batch:5:B3", "batch:5:B0", "batch:5:B1", "batch:5:B2"]


@pytest.mark.django_db
def test_a_lot_of_the_mill_registers_l_l1_and_l2():
    run = MillBottlingRunFactory(labelled=True)
    spec = sources.spec_for(sources.run_key(run.pk))
    assert (spec["code"], spec["customer_id"], spec["is_third_party"]) == ("L", None, False)
    unlabelled = MillBottlingRunFactory(labelled=False)
    assert sources.spec_for(sources.run_key(unlabelled.pk))["code"] == "L1"
    BottlingRun.objects.filter(pk=unlabelled.pk).update(labelled_at=timezone.now())
    labelling = sources.spec_for(sources.labelling_key(unlabelled.pk))
    assert (labelling["code"], labelling["is_third_party"]) == ("L2", False)
    # a customer's lot keeps TL, and a DDT of the mill's lot is a sale (WH-E: S1/S2/S3 in litres), never a T9
    customer_run = BottlingRunLineFactory().run
    assert sources.spec_for(sources.run_key(customer_run.pk))["code"] == "TL"
    note = DeliveryNoteFactory()
    note.lines.create(kind="packaged", run=run, format=PackagingFormatFactory(), units=1, liters=D("5.00"))
    sale = sources.spec_for(sources.ddt_key(note.pk, run.pk))
    assert (sale["code"], sale["is_third_party"], sale["oil_liters"]) == ("S1", False, D("5.00"))


@pytest.mark.django_db
def test_the_wave_h_placeholders_are_neutral():
    # the own account's seams (services.purchases) are WH-P's now: test_wave_h_purchases.py; WH-E filled
    # the writers of the finished goods (test_finished_goods.py): no lot, no movement
    weighing = OwnWeighingFactory(is_validated=False, validated_at=None)
    assert purchases.on_weighing_validated(WeighingFactory(), actor=None) is None  # a third-party weighing: nothing
    assert purchases.on_weighing_invalidated(weighing, actor=None) is None  # no intake to void
    for result in (finished_goods.record_production(None, actor=None),):
        assert result is None
    assert not OliveIntake.objects.exists() and not FinishedGoodsMovement.objects.exists()
    # the retail branch of the RT (WH-R filled it, test_retail.py): without a counter sale nothing, a
    # counter sale that does not exist refused
    assert rt.retail_branch(None, {}, actor=None) is None
    with pytest.raises(EInvoiceError) as refused:
        rt.retail_branch(None, {"retail_sale_id": 3}, actor=None)
    assert (refused.value.status, refused.value.code) == (400, "invalid_retail_sale")
    adapter = rt.rt_adapter("manual")
    assert adapter.issues is False and adapter.status()["issues"] is False and adapter.last_document() is None
    for call in (lambda: adapter.issue(None, idempotency_key="k"), lambda: adapter.void(None),
                 lambda: adapter.refund(None, [])):
        with pytest.raises(NotImplementedError):
            call()


@pytest.mark.django_db
def test_the_validation_of_an_own_weighing_prices_no_milling_and_never_enqueues(monkeypatch):
    from oilmill.services import weighings

    calls = []
    monkeypatch.setattr(purchases, "on_weighing_validated", lambda weighing, *, actor: calls.append(("validated", weighing.pk)))
    monkeypatch.setattr(purchases, "on_weighing_invalidated", lambda weighing, *, actor: calls.append(("invalidated", weighing.pk)))
    own = OwnWeighingFactory(is_validated=False, validated_at=None)
    weighing, ticket = weighings.validate(own.pk, actor=UserFactory(role="office"), auto_enqueue=True)
    assert (weighing.is_validated, weighing.applied_price_per_kg, ticket, weighing.queue_ticket_id) == (True, None, None, None)
    weighings.invalidate(own.pk, actor=UserFactory(role="admin"))
    assert calls == [("validated", own.pk), ("invalidated", own.pk)]
    third = WeighingFactory(is_validated=False, validated_at=None)
    weighing, ticket = weighings.validate(third.pk, actor=UserFactory(role="office"), auto_enqueue=True)
    assert weighing.applied_price_per_kg is not None and ticket is not None  # as before wave H
    assert calls == [("validated", own.pk), ("invalidated", own.pk)]


@pytest.mark.django_db
def test_the_api_shows_the_account_read_only(client):
    client.force_login(UserFactory(role="office"))
    own = OwnQueueTicketFactory(weighings=[OwnWeighingFactory()])
    third = QueueTicketFactory()
    rows = {row["id"]: row for row in client.get("/api/v1/queue-tickets/", {"page_size": 50}).json()["results"]}
    assert (rows[own.pk]["account"], rows[own.pk]["customer"]) == ("own", None)
    assert (rows[third.pk]["account"], rows[third.pk]["customer"]["id"]) == ("third_party", third.customer_id)
    response = _json(client, "patch", f"/api/v1/queue-tickets/{third.pk}/", {"account": "own"})
    assert response.status_code in (200, 400) and QueueTicket.objects.get(pk=third.pk).account == "third_party"
    refused = _json(client, "patch", f"/api/v1/queue-tickets/{own.pk}/", {"customer_id": third.customer_id})
    assert refused.status_code == 400 and "customer_id" in refused.json()
    weighing = client.get(f"/api/v1/weighings/{own.weighings.get().pk}/").json()
    assert (weighing["account"], weighing["trader_acquired_at"]) == ("own", None)
    assert client.get("/api/v1/public-queue/").status_code == 200
