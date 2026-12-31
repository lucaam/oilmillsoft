"""Wave F schema and seams (F0; docs/specs/amministrazione-sian-pacchetti.md §2 F0, §8.2, §9.2,
§10.2, §1.5, with the domain review of wave F): the constraints and defaults of the new models and
columns, the AdminPolicy sections bottling, sian and byproducts, the mill's legal data in the
settings, the migrations back to 0078 and forward with the seeds 0080 (formats) and 0082 (SIAN
codes), the wipe of the development tools, and the seams that stay neutral until ADM-3, ADM-4 and
ADM-6 fill them (SIAN hooks, the deadlines task, the by-products provider of the reconciliation,
the view modules)."""

import importlib
import inspect
from datetime import date
from decimal import Decimal

import pytest
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.db.models import ProtectedError

from oilmill.models import (
    AdminPolicy,
    AppConfiguration,
    AuditEvent,
    BottlingOrder,
    BottlingRun,
    ByProduct,
    ByProductSale,
    ByProductSaleLine,
    Customer,
    DeliveryNote,
    DeliveryNoteLine,
    PackagingFormat,
    PriceListItem,
    QueueTicket,
    ReconciliationItem,
    SianOperation,
    SianOperationCode,
    SianSubmission,
    StorageTank,
)
from oilmill.permissions import policy_groups, policy_roles
from oilmill.services import byproducts, reconciliation, sian_hooks
from oilmill.services.sian import review
from oilmill.tests.factories import (
    AdminPolicyFactory,
    BottlingOrderLineFactory,
    BottlingRunFactory,
    BottlingRunLineFactory,
    ByProductFactory,
    ByProductMovementFactory,
    ByProductSaleFactory,
    ByProductSaleLineFactory,
    CustomerFactory,
    DeliveryNoteFactory,
    DeliveryNoteLineFactory,
    FiscalDocumentFactory,
    MillingBatchFactory,
    OilSettlementFactory,
    PackagingFormatFactory,
    PriceListItemFactory,
    QueueTicketFactory,
    ReconciliationItemFactory,
    SianOperationCodeFactory,
    SianOperationFactory,
    SianSubmissionFactory,
    StorageTankFactory,
    UserFactory,
)

D = Decimal


def _refused(create):
    with pytest.raises(IntegrityError), transaction.atomic():
        create()


# --- AdminPolicy and settings -------------------------------------------------------------------

WAVE_F_POLICY_DEFAULTS = {
    "bottling": {
        "lot_format": "L{yy}-{nnnn}", "packaged_max_liters": D("5.00"), "packaged_max_liters_catering": D("25.00"),
        "bottling_density_min": D("0.9000"), "bottling_density_max": D("0.9300"), "bottling_autoclose": True,
        "bottling_default_labelled": True,
    },
    "sian": {
        "sian_confirm_roles": "admins", "sian_four_eyes": False, "sian_due_warning_days": 2, "sian_check_policies": {},
        "sian_export_adapter": "provisional_csv_v0", "sian_establishment_code": "", "sian_operator_cuaa": "",
        "sian_registry_start_date": None, "sian_default_origin_code": "1", "sian_rettifica_four_eyes": True,
        "sian_measured_tolerance_percent": D("0.00"),
    },
    # wave G extends the section with the pomace (test_schema_quality_einvoicing_haccp.py)
    "byproducts": {"byproduct_unverified_sale": "confirm"},
}


@pytest.mark.django_db
def test_the_database_defaults_of_the_wave_f_policy_sections():
    """A row with nothing but its id (as the migrations add the columns to the existing row) has
    the defaults of the spec; get_current() gives the same in Python."""
    AdminPolicy.objects.all().delete()
    with connection.cursor() as cursor:
        cursor.execute("INSERT INTO oilmill_adminpolicy (id, updated_at) VALUES (1, now())")
    stored = AdminPolicy.objects.get(pk=1)
    for section, defaults in WAVE_F_POLICY_DEFAULTS.items():
        assert {field: getattr(stored, field) for field in defaults} == defaults, section
    AdminPolicy.objects.all().delete()
    created = AdminPolicy.get_current()
    for defaults in WAVE_F_POLICY_DEFAULTS.values():
        assert {field: getattr(created, field) for field in defaults} == defaults


@pytest.mark.django_db
def test_the_wave_f_sections_and_the_sian_role_field(client):
    assert {section: set(AdminPolicy.SECTIONS[section]) for section in ("bottling", "sian")} == {
        section: set(WAVE_F_POLICY_DEFAULTS[section]) for section in ("bottling", "sian")
    }
    # wave G (G0-3) extends byproducts with the pomace and adds spreading, quality, einvoicing and
    # haccp (test_schema_quality_einvoicing_haccp.py)
    assert set(AdminPolicy.SECTIONS["byproducts"]) >= set(WAVE_F_POLICY_DEFAULTS["byproducts"])
    assert set(AdminPolicy.SECTIONS) >= {"compliance", "stock", "credits", "notifications", "bottling", "sian", "byproducts"}
    assert "sian_confirm_roles" in AdminPolicy.ROLE_FIELDS
    assert policy_roles("sian_confirm_roles").policy_field == "sian_confirm_roles"  # the matrix: test_policy_roles
    assert policy_groups()["sian_confirm_roles"] == "admins"
    AdminPolicyFactory(sian_confirm_roles="staff")
    client.force_login(UserFactory(role="office"))
    assert client.get("/api/v1/me/").json()["policy_roles"]["sian_confirm_roles"] == "staff"


@pytest.mark.django_db
def test_the_bottling_and_sian_policy_limits():
    AdminPolicy.get_current()

    def update(**fields):
        return AdminPolicy.objects.filter(pk=1).update(**fields)

    _refused(lambda: update(packaged_max_liters=D("0")))
    _refused(lambda: update(packaged_max_liters_catering=D("4.99")))  # the catering limit never lowers the general one
    _refused(lambda: update(bottling_density_min=D("0.9300")))  # = max: not a range
    _refused(lambda: update(bottling_density_max=D("0.8999")))
    _refused(lambda: update(bottling_density_min=D("0")))
    _refused(lambda: update(sian_confirm_roles="office"))  # one of the two groups only
    update(packaged_max_liters=D("3.00"), packaged_max_liters_catering=D("3.00"), bottling_density_min=D("0.9100"))
    policy = AdminPolicy.get_current()
    assert (policy.packaged_max_liters, policy.packaged_max_liters_catering, policy.bottling_density_min) == (
        D("3.00"), D("3.00"), D("0.9100"))


@pytest.mark.django_db
def test_the_mill_legal_data_is_for_the_staff_and_written_by_the_administrators(client):
    config = AppConfiguration.get_current()
    assert (config.legal_name, config.registered_office, config.plant_address, config.vat_number, config.tax_code) == (
        "", "", "", "", "")
    client.force_login(UserFactory(role="admin"))
    body = {"legal_name": "Oleificio Prova S.r.l.", "registered_office": "Via Roma 1, 70121 Bari (BA)",
            "plant_address": "Contrada Lama 3, 70054 Giovinazzo (BA)", "vat_number": "0123 4567 890", "tax_code": "01234567890"}
    response = client.patch("/api/v1/app-settings/", body, content_type="application/json")
    assert response.status_code == 200
    assert response.json()["vat_number"] == "01234567890" and response.json()["legal_name"] == "Oleificio Prova S.r.l."
    assert client.patch("/api/v1/app-settings/", {"vat_number": "IT123"}, content_type="application/json").status_code == 400
    assert client.patch("/api/v1/app-settings/", {"tax_code": "ABC"}, content_type="application/json").status_code == 400
    client.force_login(UserFactory(role="office"))
    assert client.get("/api/v1/app-settings/").json()["plant_address"] == "Contrada Lama 3, 70054 Giovinazzo (BA)"
    assert client.patch("/api/v1/app-settings/", {"legal_name": "Altro"}, content_type="application/json").status_code == 403
    for role in ("tablet", "viewer", None):  # the public payload never carries them
        client.logout()
        if role:
            client.force_login(UserFactory(role=role))
        public = client.get("/api/v1/app-settings/").json()
        assert not {"legal_name", "registered_office", "plant_address", "vat_number", "tax_code"} & set(public), role
    assert AppConfiguration.get_current().legal_name == "Oleificio Prova S.r.l."


# --- ADM-3 ---------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_packaging_formats_and_request_lines():
    fmt = PackagingFormatFactory(capacity_liters=D("0.250"))
    stored = PackagingFormat.objects.get(pk=fmt.pk)
    assert (stored.for_catering, stored.is_active, stored.price_list_item_code, stored.position) == (False, True, "", 0)
    _refused(lambda: PackagingFormatFactory(code=fmt.code))
    _refused(lambda: PackagingFormatFactory(capacity_liters=D("0.000")))
    line = BottlingOrderLineFactory(format=fmt)
    assert BottlingOrder.objects.get(pk=line.order_id).status == "open"
    _refused(lambda: BottlingOrderLineFactory(order=line.order, format=fmt))  # one line per format
    _refused(lambda: BottlingOrderLineFactory(quantity=0))
    with pytest.raises(ProtectedError):
        fmt.delete()  # a format in use is deactivated, never deleted
    line.order.delete()  # a request without runs takes its lines along
    fmt.delete()


@pytest.mark.django_db
def test_a_lot_is_unique_and_holds_its_movement():
    run = BottlingRunFactory(lot_year=2026, lot_number=7, lot_code="L26-0007")
    stored = BottlingRun.objects.get(pk=run.pk)
    movement = stored.tank_movement
    assert (movement.kind, movement.direction, movement.owner_id, movement.kg, movement.liters) == (
        "bottling_unload", -1, run.order.customer_id, D("137.40"), D("150.00"))
    assert (stored.category, stored.is_organic, stored.certification, stored.reversed_at, stored.reverse_reason) == (
        "", False, "", None, "")
    # the domain review of wave F: TL by default, the best-before date, the harvest campaign, the origin
    assert (stored.labelled, stored.best_before, stored.harvest_campaign, stored.origin_code) == (True, None, "", "")
    _refused(lambda: BottlingRunFactory(lot_year=2026, lot_number=7, lot_code="L26-7B"))  # the same number in the year
    _refused(lambda: BottlingRunFactory(lot_year=2026, lot_number=8, lot_code="L26-0007"))  # the same code
    BottlingRunFactory(lot_year=2027, lot_number=7, lot_code="L27-0007")  # numbered per year
    _refused(lambda: BottlingRunFactory(bulk_kg=D("0.00")))
    _refused(lambda: BottlingRunFactory(liters_obtained=D("0.00")))
    _refused(lambda: BottlingRunFactory(tank_movement=run.tank_movement))  # one run per movement
    line = BottlingRunLineFactory(run=run)
    assert line.liters == D("150.00")
    _refused(lambda: BottlingRunLineFactory(run=run, format=line.format))
    _refused(lambda: BottlingRunLineFactory(units=0))
    for protected in (run.tank_movement, run.order):
        with pytest.raises(ProtectedError):
            protected.delete()


@pytest.mark.django_db
def test_delivery_notes_are_numbered_per_year_with_their_defaults():
    note = DeliveryNoteFactory(issued_on=date(2026, 11, 20), number=12)
    stored = DeliveryNote.objects.get(pk=note.pk)
    assert (stored.year, stored.reason, stored.transport_by, stored.status, stored.print_count, stored.carrier_name,
            stored.packages_count, stored.snapshot) == (
        2026, "Restituzione olio ottenuto da lavorazione conto terzi in conto deposito", "recipient", "issued", 0, "", None, {})
    _refused(lambda: DeliveryNoteFactory(issued_on=date(2026, 12, 1), number=12))
    DeliveryNoteFactory(issued_on=date(2027, 1, 4), number=12)  # a new year starts again
    frozen = {"sender": {"legal_name": "Oleificio Prova S.r.l."}, "recipient": {"customer_number": "T00001"}}
    DeliveryNote.objects.filter(pk=note.pk).update(snapshot=frozen)
    assert DeliveryNote.objects.get(pk=note.pk).snapshot == frozen


@pytest.mark.django_db
def test_a_delivery_note_line_is_packaged_or_bulk_with_its_fields():
    line = DeliveryNoteLineFactory()
    assert line.run.owner_id == line.note.customer_id and line.liters == D("150.00")
    bulk = DeliveryNoteLineFactory(bulk=True, note=line.note)
    assert (bulk.kind, bulk.kg, bulk.run, bulk.format, bulk.tank_movement.kind, bulk.tank_movement.owner_id) == (
        "bulk", D("10.00"), None, None, "return_bulk", line.note.customer_id)
    note = line.note

    def create(**fields):
        return DeliveryNoteLine.objects.create(note=note, **fields)

    _refused(lambda: create(kind="packaged", run=line.run, format=line.format, units=3))  # no litres
    _refused(lambda: create(kind="packaged", format=line.format, units=3, liters=D("15.00")))  # no lot
    _refused(lambda: create(kind="bulk", kg=D("5.00")))  # no movement
    _refused(lambda: create(kind="bulk", tank_movement=bulk.tank_movement))  # no kg
    _refused(lambda: create(kind="other", tank_movement=bulk.tank_movement, kg=D("5.00")))
    with pytest.raises(ProtectedError):
        line.run.delete()
    with pytest.raises(ProtectedError):
        bulk.tank_movement.delete()
    note.delete()  # its lines go with it
    assert not DeliveryNoteLine.objects.exists()


# --- ADM-4 ---------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_sian_codes_are_versioned():
    code = SianOperationCodeFactory(code="XT0A", valid_from=date(2014, 1, 1))
    stored = SianOperationCode.objects.get(pk=code.pk)
    assert (stored.verified, stored.valid_to, stored.requires_category_end, stored.requires_tank) == (False, None, False, False)
    _refused(lambda: SianOperationCodeFactory(code="XT0A", valid_from=date(2014, 1, 1)))
    SianOperationCodeFactory(code="XT0A", valid_from=date(2027, 1, 1))  # a new version of the same code
    _refused(lambda: SianOperationCodeFactory(valid_from=date(2026, 1, 1), valid_to=date(2025, 12, 31)))
    SianOperationCodeFactory(unit=SianOperationCode.UNIT_KG_LITERS)  # the packaging codes: kg and litres
    # the domain fix of wave H (B-1): the bulk oil in kg with its tank, or the packaged in litres with its lot
    SianOperationCodeFactory(unit=SianOperationCode.UNIT_KG_OR_LITERS)
    assert [unit for unit, _ in SianOperationCode.UNIT_CHOICES] == ["kg", "l", "kg_l", "kg_or_l"]


@pytest.mark.django_db
def test_sian_operation_defaults_and_revisions():
    op = SianOperationFactory()
    stored = SianOperation.objects.get(pk=op.pk)
    assert (stored.status, stored.action, stored.revision, stored.registration_seq, stored.check_results,
            stored.content_snapshot, stored.needs_review, stored.needs_code, stored.manual_entry) == (
        "draft", "insert", 0, None, [], None, False, False, False)
    assert (stored.document_type, stored.sian_operation_number, stored.category_end, stored.origin_code,
            stored.origin_specific, stored.cold_extraction, stored.first_cold_pressing) == ("", "", "", "", "", False, False)
    assert "see_notes" in dict(SianOperation.DOCUMENT_TYPE_CHOICES)
    _refused(lambda: SianOperationFactory(source_key=op.source_key))  # revision 0 again
    rettifica = SianOperationFactory(source_key=op.source_key, revision=1, corrects=op, action="update",
                                     correction_reason="Correzione dell'olio misurato")
    assert list(op.corrections.all()) == [rettifica]
    with pytest.raises(ProtectedError):
        op.delete()
    # the internal progressive of the register: unique, null until allocated
    SianOperation.objects.filter(pk=op.pk).update(registration_seq=41)
    _refused(lambda: SianOperation.objects.filter(pk=rettifica.pk).update(registration_seq=41))
    SianOperation.objects.filter(pk=rettifica.pk).update(registration_seq=42)
    assert SianOperation.REGISTRATION_COUNTER == "sian:registration"


@pytest.mark.django_db
def test_sian_operation_confirmation_sending_and_code():
    op = SianOperationFactory()
    admin, other = UserFactory(role="admin"), UserFactory(role="admin")
    _refused(lambda: SianOperation.objects.filter(pk=op.pk).update(confirmed_by=admin, second_confirmed_by=admin))
    SianOperation.objects.filter(pk=op.pk).update(status="confirmed", confirmed_by=admin, second_confirmed_by=other)
    # a line sent to the SIAN: through a submission, or entered by hand on the portal
    for status in SianOperation.SENT_STATUSES:
        _refused(lambda status=status: SianOperation.objects.filter(pk=op.pk).update(status=status))
    submission = SianSubmissionFactory()
    SianOperation.objects.filter(pk=op.pk).update(status="exported", submission=submission)
    with pytest.raises(ProtectedError):
        submission.delete()
    SianOperationFactory(status="accepted", manual_entry=True, sian_operation_number="2026/123456")
    # the code is chosen by hand only on a draft that needs it
    _refused(lambda: SianOperationFactory(code=None))
    manual = SianOperationFactory(code=None, needs_code=True, customer=None, is_third_party=False)
    _refused(lambda: SianOperation.objects.filter(pk=manual.pk).update(status="confirmed"))
    SianOperation.objects.filter(pk=manual.pk).update(status="cancelled")
    with pytest.raises(ProtectedError):
        op.code.delete()


@pytest.mark.django_db
def test_sian_submission_keeps_its_file_and_outcome():
    submission = SianSubmissionFactory(content=b"PK\x03\x04 contenuto")
    stored = SianSubmission.objects.get(pk=submission.pk)
    assert bytes(stored.content) == b"PK\x03\x04 contenuto"
    assert (stored.status, stored.outcome_status, stored.outcome_sha256, stored.uploaded_at) == ("generated", "", "", None)
    assert [value for value, _ in SianSubmission.OUTCOME_CHOICES] == [
        "", "acquired", "acquired_with_errors", "rejected", "processing"]
    SianSubmission.objects.filter(pk=submission.pk).update(status="outcome_imported", outcome_status="acquired_with_errors")


@pytest.mark.django_db
def test_sian_operation_sources_keep_or_release_it():
    settlement = OilSettlementFactory()
    batch = MillingBatchFactory(ticket=settlement.ticket)
    tank = StorageTankFactory()
    op = SianOperationFactory(settlement=settlement, ticket=settlement.ticket, milling_batch=batch, tank=tank,
                              customer=settlement.ticket.customer)
    # the batch of a partita sent back to the queue is deleted (queue.transition): the line stays
    batch.delete()
    settlement.delete()  # the delivery's undo deletes the settlement (F6)
    stored = SianOperation.objects.get(pk=op.pk)
    assert (stored.milling_batch_id, stored.settlement_id, stored.ticket_id) == (None, None, settlement.ticket_id)
    for protected in (QueueTicket.objects.get(pk=settlement.ticket_id), tank, settlement.ticket.customer):
        with pytest.raises(ProtectedError):
            protected.delete()


@pytest.mark.django_db
def test_customer_tank_and_reconciliation_columns(client):
    customer = CustomerFactory()
    assert Customer.objects.get(pk=customer.pk).sian_subject_code == ""
    # written only by its endpoint (ADM-4): read-only in the customer API, for the office only (fix round)
    client.force_login(UserFactory(role="office"))
    assert client.get(f"/api/v1/customers/{customer.pk}/").json()["sian_subject_code"] == ""
    client.patch(f"/api/v1/customers/{customer.pk}/", {"sian_subject_code": "X1"}, content_type="application/json")
    assert Customer.objects.get(pk=customer.pk).sian_subject_code == ""
    tank = StorageTankFactory()
    assert StorageTank.objects.get(pk=tank.pk).capacity_kg is None
    StorageTank.objects.filter(pk=tank.pk).update(capacity_kg=D("916.00"))
    op = SianOperationFactory()
    item = ReconciliationItemFactory(sian_operation=op)
    assert ReconciliationItem.objects.get(pk=item.pk).sian_operation == op
    with pytest.raises(ProtectedError):
        op.delete()


# --- ADM-6 ---------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_by_products_and_their_movements():
    product = ByProductFactory()
    stored = ByProduct.objects.get(pk=product.pk)
    assert (stored.kind, stored.classification, stored.is_active, stored.classification_note, stored.classified_by,
            stored.classified_at) == ("nocciolino", "unverified", True, "", None, None)
    _refused(lambda: ByProductFactory(code=product.code))
    _refused(lambda: ByProductFactory(unit_weight_kg=D("0.000")))
    production = ByProductMovementFactory(product=product)
    assert production.kg == D("1000.00")
    _refused(lambda: ByProductMovementFactory(product=product, units=0))
    _refused(lambda: ByProductMovementFactory(product=product, direction=0))
    _refused(lambda: ByProductMovementFactory(product=product, kind="reversal", direction=-1))  # reversing what?
    ByProductMovementFactory(product=product, kind="reversal", direction=-1, reverses=production,
                             reason="Produzione registrata due volte")
    _refused(lambda: ByProductMovementFactory(product=product, kind="reversal", direction=-1, reverses=production))
    _refused(lambda: ByProductMovementFactory(product=product, kind="sale", direction=-1, units=10))  # names its sale
    with pytest.raises(ProtectedError):
        production.delete()  # immutable: a mistake is reversed
    with pytest.raises(ProtectedError):
        product.delete()


@pytest.mark.django_db
def test_by_product_sales_are_gross_with_the_vat_frozen():
    line = ByProductSaleLineFactory()
    sale = line.sale
    stored = ByProductSaleLine.objects.get(pk=line.pk)
    assert (str(stored.amount), str(stored.vat_rate), stored.vat_included, str(stored.amount_gross)) == (
        "40.00", "22.00", True, "40.00")
    assert (sale.customer, sale.fiscal_document, sale.voided_at, sale.document_pending_reason) == (
        None, None, None, "Documento commerciale da emettere")
    excluded = ByProductSaleLineFactory(sale=sale, vat_included=False)  # prices without VAT: 40.00 + 22 %
    assert str(excluded.amount_gross) == "48.80"
    _refused(lambda: ByProductSaleFactory(amount=D("0.00")))
    _refused(lambda: ByProductSaleLineFactory(sale=sale, units=0))
    _refused(lambda: ByProductSaleLineFactory(sale=sale, vat_rate=D("100.01")))
    _refused(lambda: ByProductSaleLineFactory(sale=sale, vat_included=False, amount_gross=D("39.99")))
    _refused(lambda: ByProductSaleLineFactory(sale=sale, vat_included=True, amount_gross=D("48.80")))
    assert "oil" not in dict(ByProductSale.METHOD_CHOICES)  # a payment in oil goes through the molenda (review B2)
    ByProductMovementFactory(product=line.product, kind="sale", direction=-1, units=10, sale=sale)
    with pytest.raises(ProtectedError):
        sale.delete()  # voided, never deleted
    document = FiscalDocumentFactory()
    ByProductSale.objects.filter(pk=sale.pk).update(fiscal_document=document, document_pending_reason="")
    with pytest.raises(ProtectedError):
        document.delete()


@pytest.mark.django_db
def test_a_price_list_item_prices_a_by_product():
    product = ByProductFactory(code="NOC20")
    item = PriceListItemFactory(kind=PriceListItem.KIND_BY_PRODUCT, code="NOC20", by_product=product,
                                unit=PriceListItem.UNIT_PIECE, price_member=D("3.5000"), price_non_member=D("4.0000"))
    assert PriceListItem.objects.get(pk=item.pk).by_product == product
    assert ("by_product", "By-product") in PriceListItem.KIND_CHOICES
    with pytest.raises(ProtectedError):
        product.delete()
    assert PriceListItemFactory().by_product is None  # the other kinds


# --- migrations ---------------------------------------------------------------------------------

BEFORE_WAVE_F = "0078_fiscal_review_reminder_templates"
WAVE_F_TABLES = {
    "oilmill_packagingformat", "oilmill_bottlingorder", "oilmill_bottlingorderline", "oilmill_bottlingrun",
    "oilmill_bottlingrunline", "oilmill_deliverynote", "oilmill_deliverynoteline", "oilmill_sianoperationcode",
    "oilmill_siansubmission", "oilmill_sianoperation", "oilmill_byproduct", "oilmill_byproductmovement",
    "oilmill_byproductsale", "oilmill_byproductsaleline",
}
WAVE_F_COLUMNS = {
    "oilmill_customer": {"sian_subject_code"},
    "oilmill_storagetank": {"capacity_kg"},
    "oilmill_pricelistitem": {"by_product_id"},
    "oilmill_reconciliationitem": {"sian_operation_id", "sale_id"},
    "oilmill_appconfiguration": {"legal_name", "registered_office", "plant_address", "vat_number", "tax_code"},
    "oilmill_adminpolicy": {field for fields in WAVE_F_POLICY_DEFAULTS.values() for field in fields},
}
SEEDED_FORMATS = {
    ("LAT5", "can", D("5.000")), ("LAT3", "can", D("3.000")), ("BOT100", "bottle", D("1.000")),
    ("BOT075", "bottle", D("0.750")), ("BOT050", "bottle", D("0.500")), ("BOT025", "bottle", D("0.250")),
}
SEEDED_CODES = {
    "T0A", "T0B", "T1", "T2", "T3", "T4", "T6", "T9", "TL", "TL1", "TL2", "TP1", "T12", "T16", "M1", "C4",
    # from the domain reviews of waves E and F (guide v6 §8.11, §8.13.8, §8.16)
    "SP", "SS", "M2", "N", "O1", "T10", "T11", "Z", "L", "L1", "L2",
}


def _migrate(target):
    executor = MigrationExecutor(connection)
    executor.migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


def _leaf():
    return MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]


def _columns(table):
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, table)}


@pytest.mark.django_db(transaction=True)
def test_the_wave_f_migrations_go_back_to_0078_and_forward_with_their_seeds():
    leaf = _leaf()
    try:
        apps = _migrate(BEFORE_WAVE_F)
        assert not set(connection.introspection.table_names()) & WAVE_F_TABLES
        for table, columns in WAVE_F_COLUMNS.items():
            assert not _columns(table) & columns, table
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0083", full_name="Cliente storico")
        apps.get_model("oilmill", "AdminPolicy").objects.update_or_create(pk=1, defaults={"oil_correction_roles": "staff"})
        campaign, _ = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": date(2026, 7, 1), "end_date": date(2027, 6, 30)}
        )

        apps = _migrate("0079_adm3_bottling")  # schema only
        assert not apps.get_model("oilmill", "PackagingFormat").objects.exists()
        policy = apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1)
        assert (policy.oil_correction_roles, policy.lot_format, policy.bottling_default_labelled) == ("staff", "L{yy}-{nnnn}", True)

        apps = _migrate("0080_adm3_seed_formats")
        Format = apps.get_model("oilmill", "PackagingFormat")
        assert {(f.code, f.kind, f.capacity_liters) for f in Format.objects.all()} == SEEDED_FORMATS
        assert not Format.objects.filter(is_active=False).exists() and not Format.objects.filter(for_catering=True).exists()
        assert list(Format.objects.order_by("position").values_list("code", flat=True)) == [
            "LAT5", "LAT3", "BOT100", "BOT075", "BOT050", "BOT025"]
        order = apps.get_model("oilmill", "BottlingOrder").objects.create(customer_id=customer.pk, campaign_id=campaign.pk)
        apps.get_model("oilmill", "BottlingOrderLine").objects.create(
            order_id=order.pk, format_id=Format.objects.get(code="LAT5").pk, quantity=30)
        apps = _migrate("0079_adm3_bottling")  # the reverse keeps the format in use
        assert list(apps.get_model("oilmill", "PackagingFormat").objects.values_list("code", flat=True)) == ["LAT5"]
        apps = _migrate("0080_adm3_seed_formats")  # forward again: the others come back, LAT5 is left alone
        assert apps.get_model("oilmill", "PackagingFormat").objects.count() == 6

        apps = _migrate("0081_adm4_sian_registry")
        assert not apps.get_model("oilmill", "SianOperationCode").objects.exists()
        apps = _migrate("0082_adm4_seed_operation_codes")
        rows = {row.code: row for row in apps.get_model("oilmill", "SianOperationCode").objects.all()}
        assert set(rows) == SEEDED_CODES
        assert not any(row.verified for row in rows.values())
        assert all(row.valid_from == date(2014, 1, 1) and row.valid_to is None for row in rows.values())
        assert all(row.source.startswith("Guida rapida registro olio SIAN v6.0") and ", p. " in row.source for row in rows.values())
        assert {code for code, row in rows.items() if row.unit == "kg_l"} == {"TL", "TL1", "L", "L1"}
        assert {code for code, row in rows.items() if row.unit == "l"} == {"T9", "TL2", "L2"}
        assert {code for code, row in rows.items() if not row.third_party} == {
            "C4", "M1", "M2", "N", "O1", "L", "L1", "L2", "SP", "SS", "Z"}
        assert {code for code, row in rows.items() if row.requires_category_end} == {"M1", "M2", "T12", "T16", "T10", "T11", "O1"}
        assert {code for code, row in rows.items() if row.requires_lot} == {"T9", "TL", "TL1", "TL2", "L", "L1", "L2"}
        assert rows["T0B"].requires_tank and not rows["T0A"].requires_tank and rows["T6"].requires_document
        assert (rows["T0A"].description, rows["C4"].description, rows["SP"].description, rows["T11"].description) == (
            "Carico olive e produzione olio con restituzione immediata", "Carico olio da molenda",
            "Perdite o cali di olio (per esempio per rettifiche inventariali)", "Cambio categoria/origine/qualifica")
        Operation = apps.get_model("oilmill", "SianOperation")
        Operation.objects.create(code_id=rows["T0A"].pk, source_key="batch:83", operation_date=date(2026, 11, 20),
                                 campaign_id=campaign.pk, due_date=date(2026, 11, 26), customer_id=customer.pk,
                                 is_third_party=True, oil_kg=D("48.00"))
        apps = _migrate("0081_adm4_sian_registry")  # the reverse keeps the code in use
        assert list(apps.get_model("oilmill", "SianOperationCode").objects.values_list("code", flat=True)) == ["T0A"]
        apps = _migrate("0082_adm4_seed_operation_codes")
        assert apps.get_model("oilmill", "SianOperationCode").objects.count() == len(SEEDED_CODES)

        apps = _migrate("0083_adm6_byproducts")
        product = apps.get_model("oilmill", "ByProduct").objects.create(code="NOC20", name="Nocciolino", unit_weight_kg=D("20.000"))
        price_list = apps.get_model("oilmill", "PriceList").objects.create(name="Listino M83", valid_from=date(2026, 7, 1))
        item = apps.get_model("oilmill", "PriceListItem").objects.create(
            price_list_id=price_list.pk, kind="by_product", code="NOC20", name="Nocciolino", unit="piece",
            price_member=D("3.5000"), price_non_member=D("4.0000"), by_product_id=product.pk)
        apps = _migrate("0082_adm4_seed_operation_codes")  # the by-products go, the item keeps its kind (choices only)
        assert not set(connection.introspection.table_names()) & {"oilmill_byproduct", "oilmill_byproductsale"}
        assert apps.get_model("oilmill", "PriceListItem").objects.get(pk=item.pk).kind == "by_product"
        apps.get_model("oilmill", "PriceListItem").objects.filter(pk=item.pk).delete()

        _migrate(leaf)
        assert set(connection.introspection.table_names()) >= WAVE_F_TABLES
        for table, columns in WAVE_F_COLUMNS.items():
            assert _columns(table) >= columns, table
        assert Customer.objects.get(pk=customer.pk).sian_subject_code == ""
        policy = AdminPolicy.objects.get(pk=1)
        assert policy.oil_correction_roles == "staff"  # the existing row kept its values and took the defaults
        for defaults in WAVE_F_POLICY_DEFAULTS.values():
            assert {field: getattr(policy, field) for field in defaults} == defaults
    finally:
        _migrate(leaf)  # the rest of the suite runs on the latest schema


# --- wipe ----------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_the_wipe_removes_the_wave_f_data_children_first(client, settings):
    settings.ENABLE_DEBUG_ENDPOINTS = True
    run_line = BottlingRunLineFactory()
    run = run_line.run
    note_line = DeliveryNoteLineFactory(run=run, format=run_line.format, note__customer=run.owner)
    DeliveryNoteLineFactory(bulk=True, note=note_line.note)
    head = SianOperationFactory(bottling_run=run, customer=run.owner, tank=run.tank, tank_movement=run.tank_movement,
                                status="exported", submission=SianSubmissionFactory())
    second = SianOperationFactory(source_key=head.source_key, revision=1, corrects=head, customer=run.owner)
    SianOperationFactory(source_key=head.source_key, revision=2, corrects=second, customer=run.owner)  # a chain
    SianOperationFactory(delivery_note=note_line.note, customer=run.owner, ticket=QueueTicketFactory(customer=run.owner))
    ReconciliationItemFactory(sian_operation=head)
    product = ByProductFactory()
    production = ByProductMovementFactory(product=product)
    ByProductMovementFactory(product=product, kind="reversal", direction=-1, reverses=production)
    item = PriceListItemFactory(kind=PriceListItem.KIND_BY_PRODUCT, by_product=product, unit=PriceListItem.UNIT_PIECE)
    sale_line = ByProductSaleLineFactory(product=product, price_list_item=item,
                                         sale__fiscal_document=FiscalDocumentFactory(), sale__document_pending_reason="")
    sale = sale_line.sale
    ByProductMovementFactory(product=product, kind="sale", direction=-1, units=10, sale=sale)
    ReconciliationItem.objects.create(code="SALE_WITHOUT_DOCUMENT", subject_key=f"sale:{sale.pk}", campaign=sale.campaign,
                                      sale=sale)
    client.force_login(UserFactory(role="superuser"))
    AdminPolicyFactory(sian_confirm_roles="staff")

    assert client.post("/api/v1/debug/reset-production-clean/").status_code == 200

    from oilmill import models

    for name in ("ReconciliationItem", "SianOperation", "SianSubmission", "DeliveryNote", "DeliveryNoteLine",
                 "BottlingRun", "BottlingRunLine", "BottlingOrder", "BottlingOrderLine", "ByProductMovement",
                 "ByProductSale", "ByProductSaleLine", "ByProduct", "PriceListItem", "FiscalDocument", "TankMovement",
                 "StorageTank", "QueueTicket", "Customer", "Campaign"):
        assert not getattr(models, name).objects.exists(), name
    # the catalogues and the configuration stay: formats, SIAN codes, the policies
    assert PackagingFormat.objects.filter(pk=run_line.format_id).exists()
    assert SianOperationCode.objects.filter(pk=head.code_id).exists()
    assert AdminPolicy.get_current().sian_confirm_roles == "staff"


# --- seams ---------------------------------------------------------------------------------------

WAVE_F_HOOKS = {
    "on_oil_recorded": "batch", "on_bottling_run": "run", "on_bottling_run_reversed": "run",
    "on_delivery_note": "note", "on_delivery_note_voided": "note",
}


@pytest.mark.django_db
def test_the_wave_f_sian_hooks_keep_the_final_signatures():
    """F0's signatures, filled by ADM-4 (test_sian_drafts.py covers what they register): a batch
    without oil and a delivery note without lines register nothing; a run its TL, then cancelled
    when the run is reversed."""
    for name, first in WAVE_F_HOOKS.items():
        parameters = inspect.signature(getattr(sian_hooks, name)).parameters
        assert list(parameters) == [first, "actor"], name
        assert parameters["actor"].kind is inspect.Parameter.KEYWORD_ONLY
    actor = UserFactory(role="office")
    run, note = BottlingRunFactory(), DeliveryNoteFactory()
    batch = MillingBatchFactory()
    for name, target in (("on_oil_recorded", batch), ("on_delivery_note", note), ("on_delivery_note_voided", note)):
        assert getattr(sian_hooks, name)(target, actor=actor) is None
    assert not SianOperation.objects.exists()
    assert sian_hooks.on_bottling_run(run, actor=actor) is None
    assert SianOperation.objects.get().source_key == f"run:{run.id}"
    run.reversed_at = run.performed_at
    run.save(update_fields=["reversed_at"])
    assert sian_hooks.on_bottling_run_reversed(run, actor=actor) is None
    assert SianOperation.objects.get().status == "cancelled"
    assert review.due_counts(date(2026, 11, 25)) == {"due_soon": 0, "overdue": 0}
    assert AuditEvent.objects.filter(event_type__in=["sian.draft_created", "sian.draft_cancelled"]).count() == 2


@pytest.mark.django_db
def test_record_oil_calls_the_sian_hook_for_a_completed_milling(monkeypatch):
    from django.utils import timezone

    from oilmill.services import queue

    calls = []
    monkeypatch.setattr(sian_hooks, "on_oil_recorded", lambda batch, *, actor: calls.append((batch.pk, batch.oil_kg, actor)))
    actor = UserFactory(role="office")
    milling = MillingBatchFactory()  # still milling: its draft is born at the completion
    queue.record_oil(milling.pk, actor=actor, oil_kg=D("40.00"))
    assert calls == []
    # completed without oil: its first measure is still allowed, and the register follows it
    completed = MillingBatchFactory(ticket__status=QueueTicket.STATUS_COMPLETED, completed_at=timezone.now())
    queue.record_oil(completed.pk, actor=actor, oil_kg=D("48.00"))
    assert calls == [(completed.pk, D("48.00"), actor)]
    queue.record_oil(completed.pk, actor=actor, notes="Solo una nota")  # no oil: nothing for the register
    assert len(calls) == 1


@pytest.mark.django_db
def test_the_beat_refreshes_the_sian_deadlines_before_the_scan():
    from config import settings as base_settings
    from oilmill import tasks

    entry = base_settings.CELERY_BEAT_SCHEDULE["sian-deadline-refresh"]
    assert entry["task"] == tasks.deadline_refresh.name == "oilmill.services.sian_hooks.deadline_refresh"
    assert (entry["schedule"].hour, entry["schedule"].minute) == ({6}, {30})
    scan = base_settings.CELERY_BEAT_SCHEDULE["reconciliation-nightly-scan"]["schedule"]
    assert (6, 30) < (min(scan.hour), min(scan.minute))
    assert tasks.deadline_refresh.apply().get() == 0  # ADM-4: no open line, nothing to recompute


def test_the_wave_f_view_modules_are_mounted():
    from config import urls

    for module in ("bottling", "sian", "byproducts"):
        assert module in urls.FEATURE_URL_MODULES
        # the owner packages fill them (wave F): a list of routes relative to /api/v1/
        assert isinstance(importlib.import_module(f"oilmill.views.{module}").urlpatterns, list)
    for module in ("bottling", "delivery_notes", "byproducts", "pdf"):
        importlib.import_module(f"oilmill.services.{module}")


@pytest.mark.django_db
def test_the_by_products_provider_feeds_the_reconciliation(monkeypatch):
    assert byproducts.detect_items() == []
    assert reconciliation.sale_providers() == (byproducts.detect_items,)
    sale = ByProductSaleFactory()
    # ADM-6 filled the provider: the sale without a document is found (test_byproduct_sales.py)
    assert [finding["subject"] for finding in byproducts.detect_items()] == [("sale", sale.pk)]
    monkeypatch.setattr(byproducts, "detect_items", lambda sale_ids=None: [])
    reconciliation.refresh(sale=sale)  # a provider that finds nothing
    assert not ReconciliationItem.objects.exists()
    # what ADM-6 returns: the item opens on the sale and resolves when the finding goes away
    finding = {"code": "SALE_WITHOUT_DOCUMENT", "subject": ("sale", sale.pk), "customer_id": None,
               "campaign_id": sale.campaign_id, "details": {"sale_id": sale.pk, "amount": "40.00"}}
    monkeypatch.setattr(byproducts, "detect_items", lambda sale_ids=None: [finding])
    reconciliation.refresh(sale=sale)
    item = ReconciliationItem.objects.get()
    assert (item.code, item.subject_key, item.sale_id, item.status, item.details) == (
        "SALE_WITHOUT_DOCUMENT", f"sale:{sale.pk}", sale.pk, "open", {"sale_id": sale.pk, "amount": "40.00"})
    monkeypatch.setattr(byproducts, "detect_items", lambda sale_ids=None: [])
    assert reconciliation.scan()["resolved"] == 1
    item.refresh_from_db()
    assert item.status == "resolved"
    monkeypatch.setattr(byproducts, "detect_items", lambda sale_ids=None: [finding])
    assert reconciliation.scan()["opened"] == 1  # the nightly scan finds it again
    assert ReconciliationItem.objects.filter(sale=sale, status="open").count() == 1
