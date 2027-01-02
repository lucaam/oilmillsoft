"""The migrations of the bottling, the SIAN registry and the by-products (0079-0087), back and forward
with their seeds, the labels of the lots (0125-0126) and the live spreading of a wet pomace exit."""

from datetime import date
from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import AdminPolicy, BottlingRun, Customer, SpreadingEvent
from oilmill.tests import pomace_helpers as h
from oilmill.tests.factories import BottlingRunFactory
from oilmill.tests.label_helpers import mill_lot, mill_oil
from oilmill.tests.migrations.helpers import leaf_migration, migrate, table_columns
from oilmill.tests.test_finished_goods import FGM
from oilmill.tests.test_schema_bottling_sian_byproducts import WAVE_F_POLICY_DEFAULTS

D = Decimal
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


@pytest.mark.django_db(transaction=True)
def test_the_bottling_sian_byproducts_migrations_go_back_to_0078_and_forward_with_their_seeds():
    leaf = leaf_migration()
    try:
        apps = migrate(BEFORE_WAVE_F)
        assert not set(connection.introspection.table_names()) & WAVE_F_TABLES
        for table, columns in WAVE_F_COLUMNS.items():
            assert not table_columns(table) & columns, table
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0083", full_name="Cliente storico")
        apps.get_model("oilmill", "AdminPolicy").objects.update_or_create(pk=1, defaults={"oil_correction_roles": "staff"})
        campaign, _ = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": date(2026, 7, 1), "end_date": date(2027, 6, 30)}
        )

        apps = migrate("0079_adm3_bottling")  # schema only
        assert not apps.get_model("oilmill", "PackagingFormat").objects.exists()
        policy = apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1)
        assert (policy.oil_correction_roles, policy.lot_format, policy.bottling_default_labelled) == ("staff", "L{yy}-{nnnn}", True)

        apps = migrate("0080_adm3_seed_formats")
        Format = apps.get_model("oilmill", "PackagingFormat")
        assert {(f.code, f.kind, f.capacity_liters) for f in Format.objects.all()} == SEEDED_FORMATS
        assert not Format.objects.filter(is_active=False).exists() and not Format.objects.filter(for_catering=True).exists()
        assert list(Format.objects.order_by("position").values_list("code", flat=True)) == [
            "LAT5", "LAT3", "BOT100", "BOT075", "BOT050", "BOT025"]
        order = apps.get_model("oilmill", "BottlingOrder").objects.create(customer_id=customer.pk, campaign_id=campaign.pk)
        apps.get_model("oilmill", "BottlingOrderLine").objects.create(
            order_id=order.pk, format_id=Format.objects.get(code="LAT5").pk, quantity=30)
        apps = migrate("0079_adm3_bottling")  # the reverse keeps the format in use
        assert list(apps.get_model("oilmill", "PackagingFormat").objects.values_list("code", flat=True)) == ["LAT5"]
        apps = migrate("0080_adm3_seed_formats")  # forward again: the others come back, LAT5 is left alone
        assert apps.get_model("oilmill", "PackagingFormat").objects.count() == 6

        apps = migrate("0081_adm4_sian_registry")
        assert not apps.get_model("oilmill", "SianOperationCode").objects.exists()
        apps = migrate("0082_adm4_seed_operation_codes")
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
        apps = migrate("0081_adm4_sian_registry")  # the reverse keeps the code in use
        assert list(apps.get_model("oilmill", "SianOperationCode").objects.values_list("code", flat=True)) == ["T0A"]
        apps = migrate("0082_adm4_seed_operation_codes")
        assert apps.get_model("oilmill", "SianOperationCode").objects.count() == len(SEEDED_CODES)

        apps = migrate("0083_adm6_byproducts")
        product = apps.get_model("oilmill", "ByProduct").objects.create(code="NOC20", name="Nocciolino", unit_weight_kg=D("20.000"))
        price_list = apps.get_model("oilmill", "PriceList").objects.create(name="Listino M83", valid_from=date(2026, 7, 1))
        item = apps.get_model("oilmill", "PriceListItem").objects.create(
            price_list_id=price_list.pk, kind="by_product", code="NOC20", name="Nocciolino", unit="piece",
            price_member=D("3.5000"), price_non_member=D("4.0000"), by_product_id=product.pk)
        apps = migrate("0082_adm4_seed_operation_codes")  # the by-products go, the item keeps its kind (choices only)
        assert not set(connection.introspection.table_names()) & {"oilmill_byproduct", "oilmill_byproductsale"}
        assert apps.get_model("oilmill", "PriceListItem").objects.get(pk=item.pk).kind == "by_product"
        apps.get_model("oilmill", "PriceListItem").objects.filter(pk=item.pk).delete()

        migrate(leaf)
        assert set(connection.introspection.table_names()) >= WAVE_F_TABLES
        for table, columns in WAVE_F_COLUMNS.items():
            assert table_columns(table) >= columns, table
        assert Customer.objects.get(pk=customer.pk).sian_subject_code == ""
        policy = AdminPolicy.objects.get(pk=1)
        assert policy.oil_correction_roles == "staff"  # the existing row kept its values and took the defaults
        for defaults in WAVE_F_POLICY_DEFAULTS.values():
            assert {field: getattr(policy, field) for field in defaults} == defaults
    finally:
        migrate(leaf)  # the rest of the suite runs on the latest schema


BEFORE = "0085_sian_fix_seed_code_o0"  # the migration before 0086 (after the SIAN fix round)
SCHEMA = "0086_bottling_fix_round_schema"
DATA = "0087_bottling_categories_vocabulary"
NEW_COLUMNS = {"certification_name", "labelled_at", "labelled_by_id"}


def _reason_default():
    with connection.cursor() as cursor:
        cursor.execute("SELECT column_default FROM information_schema.columns WHERE table_name = 'oilmill_deliverynote' "
                       "AND column_name = 'reason'")
        return cursor.fetchone()[0]


@pytest.mark.django_db(transaction=True)
def test_the_categories_of_the_lots_go_to_the_codes_and_back():
    leaf = leaf_migration()
    runs = {category: BottlingRunFactory(category=category).pk for category in ("evo", "pending", "virgin", "olive_oil")}
    try:
        apps = migrate(SCHEMA)  # 0087 backwards: the names ADM-3 wrote before
        Run = apps.get_model("oilmill", "BottlingRun")
        assert {pk: Run.objects.get(pk=pk).category for pk in runs.values()} == {
            runs["evo"]: "extra_virgin", runs["pending"]: "unclassified", runs["virgin"]: "virgin", runs["olive_oil"]: "olive_oil"}
        apps = migrate(DATA)
        Run = apps.get_model("oilmill", "BottlingRun")
        assert {Run.objects.get(pk=pk).category for pk in runs.values()} == {"evo", "pending", "virgin", "olive_oil"}

        migrate(BEFORE)  # 0086 backwards: the columns go, the old default comes back
        assert not table_columns("oilmill_bottlingrun") & NEW_COLUMNS
        assert "Restituzione olio di proprietà in conto deposito" in _reason_default()
        migrate(SCHEMA)
        assert NEW_COLUMNS <= table_columns("oilmill_bottlingrun")
        assert "Restituzione olio ottenuto da lavorazione conto terzi in conto deposito" in _reason_default()
    finally:
        migrate(leaf)
    stored = {run.pk: (run.category, run.certification_name, run.labelled_at) for run in BottlingRun.objects.all()}
    assert stored[runs["evo"]] == ("evo", "", None) and stored[runs["pending"]][0] == "pending"


@pytest.mark.django_db(transaction=True)
def test_the_label_migrations_go_back_and_forward_and_fill_the_cold_flags_of_the_old_lots():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    try:
        run, _warnings, fmt = mill_lot(units=20, kg="13.74")
        cold_storage = mill_oil(cold={"cold_extraction": True, "first_cold_pressing": False})
        cold_run, _warnings, _fmt = mill_lot(cold_storage, units=20, kg="13.74", fmt=fmt)
        assert cold_run.cold_extraction is True
        FGM.objects.all().delete()  # the production rows of these lots: not what the way back is about
        apps = migrate("0125_whe_labels_schema")
        assert apps.get_model("oilmill", "BottlingRun").objects.get(pk=cold_run.pk).cold_extraction is False
        apps = migrate("0126_whe_backfill_lot_cold_flags")
        Run = apps.get_model("oilmill", "BottlingRun")
        assert (Run.objects.get(pk=cold_run.pk).cold_extraction, Run.objects.get(pk=run.pk).cold_extraction) == (True, False)
        apps = migrate("0125_whe_labels_schema")
        Print = apps.get_model("oilmill", "LabelPrint")
        Template = apps.get_model("oilmill", "LabelTemplate")
        layout = Template.objects.create(code="MIG", name="Migrazione", width_mm=Decimal("70.0"), height_mm=Decimal("50.0"))
        Print.objects.create(run_id=run.pk, format_id=fmt.pk, template_id=layout.pk, mode="lot_only", units=1)
        with pytest.raises(RuntimeError, match="1 stampe di etichette"):
            migrate("0122_whc_seed_member_series_withholding")
        Print.objects.all().delete()
        Template.objects.all().delete()
        migrate("0122_whc_seed_member_series_withholding")
        tables = set(connection.introspection.table_names())
        assert not tables & {"oilmill_labelprint", "oilmill_labeltemplate", "oilmill_categorylabeltext", "oilmill_originlabeltext"}
        migrate(leaf)
        assert {"oilmill_labelprint", "oilmill_labeltemplate"} <= set(connection.introspection.table_names())
    finally:
        migrate(leaf)


@pytest.fixture
def timeline(monkeypatch):
    h.setup(monkeypatch)
    h.three_phase_line()  # a continuous plant: 80 m³/ha of water


@pytest.mark.usefixtures("timeline")
@pytest.mark.django_db(transaction=True)
def test_the_migration_of_the_live_event_per_exit_goes_back_and_forward():
    from django.db.migrations.executor import MigrationExecutor

    def constraints():
        with connection.cursor() as cursor:
            found = connection.introspection.get_constraints(cursor, SpreadingEvent._meta.db_table)
        unique = {name for name, spec in found.items() if spec["unique"] and spec["columns"] == ["pomace_movement_id"]}
        return "uq_spreading_event_live_pomace_movement" in unique, len(unique)

    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    assert constraints() == (True, 1)
    try:
        MigrationExecutor(connection).migrate([("oilmill", "0145_app_yield_warning_bounds")])
        assert constraints() == (False, 1)  # the one-to-one's own unique index
    finally:
        MigrationExecutor(connection).migrate([("oilmill", leaf)])
    assert constraints() == (True, 1)


@pytest.mark.django_db(transaction=True)
def test_the_moment_of_a_classification_goes_to_its_recording_within_its_day_and_back():
    from datetime import datetime
    from zoneinfo import ZoneInfo

    from oilmill.models import OilClassification
    from oilmill.tests.factories import StorageTankFactory

    rome = ZoneInfo("Europe/Rome")
    leaf = leaf_migration()
    storage = StorageTankFactory()
    values = {"tank": storage, "category_from": "pending", "category_to": "evo", "kg": D("600.00"), "reason": "Analisi del laboratorio"}
    same_day = OilClassification.objects.create(classified_on=date(2026, 11, 25), **values)
    later = OilClassification.objects.create(classified_on=date(2026, 11, 12), **values)
    OilClassification.objects.filter(pk=same_day.pk).update(created_at=datetime(2026, 11, 25, 17, 0, tzinfo=rome))
    OilClassification.objects.filter(pk=later.pk).update(created_at=datetime(2026, 11, 14, 9, 0, tzinfo=rome))
    try:
        migrate("0160_user_seen_version")
        assert "classified_at" not in table_columns("oilmill_oilclassification")
        assert "fact_at" not in table_columns("oilmill_sianoperation")
        apps = migrate("0161_classified_at_fact_at")
        Item = apps.get_model("oilmill", "OilClassification")
        assert set(Item.objects.values_list("classified_at", flat=True)) == {None}
        apps = migrate("0162_oil_classification_classified_at_data")
        Item = apps.get_model("oilmill", "OilClassification")
        # recorded on its day: that moment; recorded two days later: the end of its day
        assert Item.objects.get(pk=same_day.pk).classified_at == datetime(2026, 11, 25, 17, 0, tzinfo=rome)
        assert Item.objects.get(pk=later.pk).classified_at == datetime(2026, 11, 12, 23, 59, 59, 999999, tzinfo=rome)
        apps = migrate("0161_classified_at_fact_at")
        assert set(apps.get_model("oilmill", "OilClassification").objects.values_list("classified_at", flat=True)) == {None}
    finally:
        migrate(leaf)
    assert OilClassification.objects.get(pk=later.pk).classified_at == datetime(2026, 11, 12, 23, 59, 59, 999999, tzinfo=rome)
