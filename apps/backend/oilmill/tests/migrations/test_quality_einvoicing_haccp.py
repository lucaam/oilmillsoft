"""The migrations of the quality, the e-invoicing and the HACCP (0088-0109), back and forward with their
seeds, the unique live replacement of an e-invoice, and the default date of a draft (0170)."""

from datetime import date
from decimal import Decimal
from importlib import import_module

import pytest
from django.apps import apps as django_apps
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone

from oilmill.models import AdminPolicy, Customer, EInvoiceSeries, HaccpRegisterType, ProcessingLine
from oilmill.tests import einvoice_helpers as h
from oilmill.tests.migrations.helpers import leaf_migration, migrate, table_columns
from oilmill.tests.test_schema_quality_einvoicing_haccp import G_CODES, TG_CODES, WAVE_G_POLICY_DEFAULTS

D = Decimal
HACCP_SEED = import_module("oilmill.migrations.0095_g0_seed_haccp_registers")
BEFORE_WAVE_G = "0087_bottling_categories_vocabulary"
WAVE_G_TABLES = {
    "oilmill_processingline", "oilmill_protectedfile", "oilmill_laboratory", "oilmill_tastingpanel", "oilmill_oilsample",
    "oilmill_oilanalysis", "oilmill_oilqualitylimit", "oilmill_millingtemperaturereading", "oilmill_pomaceinventory",
    "oilmill_pomacemovement", "oilmill_vegetationwatercontainer", "oilmill_vegetationwatermovement",
    "oilmill_spreadingruleset", "oilmill_spreadingparcel", "oilmill_spreadingnotice", "oilmill_spreadingnoticeplot",
    "oilmill_spreadingevent", "oilmill_fiscalregimecode", "oilmill_vatnaturecode", "oilmill_taxlegalreference",
    "oilmill_einvoiceseries", "oilmill_einvoice", "oilmill_einvoiceline", "oilmill_einvoicereceipt",
    "oilmill_haccpregistertype", "oilmill_haccpentry", "oilmill_nonconformity", "oilmill_nonconformity_tanks",
    "oilmill_nonconformity_bottling_runs", "oilmill_nonconformity_tickets", "oilmill_compliancedocument",
}
WAVE_G_COLUMNS = {
    "oilmill_millingbatch": {"line_id", "cold_status", "cold_max_c", "cold_reasons"},
    "oilmill_tankmovement": {"cold_after"},
    "oilmill_storagetank": {"sign_printed_at", "sign_snapshot"},
    "oilmill_oilclassification": {"analysis_id"},
    "oilmill_sianoperation": {"pomace_kg"},
    "oilmill_queueticket": {"customer_keeps_pomace"},
    "oilmill_reconciliationitem": {"vegetation_water_container_id"},
    "oilmill_deliverynote": {"kind"},
    "oilmill_deliverynoteline": {"weighing_id"},
    "oilmill_customer": {"sdi_recipient_code", "pec", "fiscal_regime_code", "einvoice_checked_at"},
    "oilmill_appconfiguration": {"fiscal_regime_code", "rea_office", "rea_number", "share_capital", "sole_shareholder",
                                 "liquidation_status", "iban", "sdi_recipient_code", "pec"},
    "oilmill_fiscaldocument": {"rt_document_kind", "rt_original_id", "amount_cash", "amount_electronic",
                               "amount_not_collected", "vat_breakdown"},
    "oilmill_adminpolicy": {field for fields in WAVE_G_POLICY_DEFAULTS.values() for field in fields} - {"byproduct_unverified_sale"},
}


@pytest.mark.django_db(transaction=True)
def test_the_quality_einvoicing_haccp_migrations_go_back_to_0087_and_forward_with_their_seeds():
    leaf = leaf_migration()
    try:
        apps = migrate(BEFORE_WAVE_G)
        assert not set(connection.introspection.table_names()) & WAVE_G_TABLES
        for table, columns in WAVE_G_COLUMNS.items():
            assert not table_columns(table) & columns, table
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0088", full_name="Cliente storico")
        apps.get_model("oilmill", "AdminPolicy").objects.update_or_create(pk=1, defaults={"sian_four_eyes": True})
        campaign, _ = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": date(2026, 7, 1), "end_date": date(2027, 6, 30)}
        )

        apps = migrate("0088_g0_quality_lines_archive")  # schema only
        assert not apps.get_model("oilmill", "ProcessingLine").objects.exists()
        policy = apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1)
        assert (policy.sian_four_eyes, policy.classification_analysis_required, policy.cold_flag_mode) == (True, "block", "suggest")

        apps = migrate("0089_g0_seed_line_cold_quality_limits")
        Line = apps.get_model("oilmill", "ProcessingLine")
        assert list(Line.objects.values_list("code", "extraction_system")) == [("L1", "")]
        assert apps.get_model("oilmill", "OilQualityLimit").objects.count() == 37  # 2022/2104 and 2026/2358
        cold = apps.get_model("oilmill", "RegulatoryThreshold").objects.get(code="COLD_EXTRACTION_MAX_C")
        assert (cold.value, cold.unit) == (D("27.0000"), "CELSIUS")
        ticket = apps.get_model("oilmill", "QueueTicket").objects.create(
            customer_id=customer.pk, campaign_id=campaign.pk, queue_number=88, position=88, status="milling")
        apps.get_model("oilmill", "MillingBatch").objects.create(ticket_id=ticket.pk, line_id=Line.objects.get().pk)
        apps = migrate("0088_g0_quality_lines_archive")  # the reverse keeps the line in use
        assert apps.get_model("oilmill", "ProcessingLine").objects.count() == 1
        assert not apps.get_model("oilmill", "OilQualityLimit").objects.exists()
        assert not apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(code="COLD_EXTRACTION_MAX_C").exists()
        apps = migrate("0089_g0_seed_line_cold_quality_limits")  # forward again: the line is left alone
        assert apps.get_model("oilmill", "ProcessingLine").objects.count() == 1
        assert apps.get_model("oilmill", "OilQualityLimit").objects.count() == 37  # 2022/2104 and 2026/2358

        apps = migrate("0090_g0_pomace_spreading")
        assert not apps.get_model("oilmill", "SpreadingRuleSet").objects.exists()
        assert apps.get_model("oilmill", "DeliveryNote")._meta.get_field("kind").default == "oil_return"
        apps = migrate("0091_g0_seed_pomace_codes_spreading")
        Code = apps.get_model("oilmill", "SianOperationCode")
        assert set(Code.objects.filter(code__in=G_CODES | TG_CODES).values_list("code", flat=True)) == G_CODES | TG_CODES
        RuleSet = apps.get_model("oilmill", "SpreadingRuleSet")
        assert set(RuleSet.objects.values_list("region", flat=True)) == {"national", "campania"}
        assert apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(unit="M3_HA").count() == 2
        apps.get_model("oilmill", "SianOperation").objects.create(
            code_id=Code.objects.get(code="G3").pk, source_key="pomace:88", operation_date=date(2026, 11, 25),
            campaign_id=campaign.pk, due_date=date(2026, 12, 1), is_third_party=False, pomace_kg=D("12340.00"))
        apps.get_model("oilmill", "SpreadingNotice").objects.create(
            comune_code="072006", recipient="Sindaco", rule_set_id=RuleSet.objects.get(region="national").pk,
            year_start=date(2026, 11, 1), period_from=date(2026, 12, 1), period_to=date(2027, 3, 31), form="AV1")
        apps = migrate("0090_g0_pomace_spreading")  # the reverse keeps what is in use
        assert list(apps.get_model("oilmill", "SianOperationCode").objects.filter(
            code__in=G_CODES | TG_CODES).values_list("code", flat=True)) == ["G3"]
        assert list(apps.get_model("oilmill", "SpreadingRuleSet").objects.values_list("region", flat=True)) == ["national"]
        assert not apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(unit="M3_HA").exists()
        apps = migrate("0091_g0_seed_pomace_codes_spreading")
        assert apps.get_model("oilmill", "SianOperationCode").objects.filter(code__in=G_CODES | TG_CODES).count() == 18
        assert apps.get_model("oilmill", "SpreadingRuleSet").objects.count() == 2

        apps = migrate("0092_g0_einvoicing")
        assert not apps.get_model("oilmill", "EInvoiceSeries").objects.exists()
        stored = apps.get_model("oilmill", "Customer").objects.get(pk=customer.pk)
        assert (stored.sdi_recipient_code, stored.pec, stored.fiscal_regime_code) == ("", "", "")
        apps = migrate("0093_g0_seed_einvoicing")
        Series = apps.get_model("oilmill", "EInvoiceSeries")
        assert set(Series.objects.values_list("code", flat=True)) == {"A", "AF"}
        assert apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(
            code__in=["INVOICE_ISSUE_DAYS", "DEFERRED_INVOICE_DAY", "BOLLO_THRESHOLD", "BOLLO_AMOUNT"]).count() == 4
        apps.get_model("oilmill", "EInvoice").objects.create(document_type="TD01", series_id=Series.objects.get(code="A").pk,
                                                             customer_id=customer.pk)
        apps = migrate("0092_g0_einvoicing")  # the series in use stays
        assert list(apps.get_model("oilmill", "EInvoiceSeries").objects.values_list("code", flat=True)) == ["A"]
        apps = migrate("0093_g0_seed_einvoicing")
        assert apps.get_model("oilmill", "EInvoiceSeries").objects.count() == 2

        apps = migrate("0094_g0_haccp")
        assert not apps.get_model("oilmill", "HaccpRegisterType").objects.exists()
        apps = migrate("0095_g0_seed_haccp_registers")
        Register = apps.get_model("oilmill", "HaccpRegisterType")
        assert Register.objects.count() == 10 and Register.objects.filter(is_active=True).count() == 5
        apps.get_model("oilmill", "HaccpEntry").objects.create(register_type_id=Register.objects.get(code="cleaning").pk,
                                                               occurred_at=timezone.now())
        apps = migrate("0094_g0_haccp")
        assert list(apps.get_model("oilmill", "HaccpRegisterType").objects.values_list("code", flat=True)) == ["cleaning"]

        apps = migrate(BEFORE_WAVE_G)  # all the way back with data in the wave G tables
        assert not set(connection.introspection.table_names()) & WAVE_G_TABLES
        for table, columns in WAVE_G_COLUMNS.items():
            assert not table_columns(table) & columns, table
        assert apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1).sian_four_eyes is True

        migrate(leaf)
        assert set(connection.introspection.table_names()) >= WAVE_G_TABLES
        for table, columns in WAVE_G_COLUMNS.items():
            assert table_columns(table) >= columns, table
        assert Customer.objects.get(pk=customer.pk).sdi_recipient_code == ""
        policy = AdminPolicy.objects.get(pk=1)
        assert policy.sian_four_eyes is True  # the existing row kept its values and took the defaults
        for section, defaults in WAVE_G_POLICY_DEFAULTS.items():
            assert {field: getattr(policy, field) for field in defaults} == defaults, section
        assert ProcessingLine.objects.filter(code="L1").count() == 1
        # A and AF of 0093, D of 0108 (the deferred invoices, WG-F fix round F-2), AS of 0122 (WH-C: the
        # invoices on the members' behalf)
        assert HaccpRegisterType.objects.count() == 10
        assert set(EInvoiceSeries.objects.values_list("code", flat=True)) == {"A", "AF", "D", "AS"}
    finally:
        migrate(leaf)  # the rest of the suite runs on the latest schema


EINVOICING_SEED = import_module("oilmill.migrations.0101_wgf_seed_einvoicing_codes")
EINVOICING_BEFORE = "0095_g0_seed_haccp_registers"


@pytest.mark.django_db(transaction=True)
def test_the_einvoicing_flow_migrations_go_back_and_forward_with_their_seed():
    leaf = leaf_migration()
    try:
        apps = migrate(EINVOICING_BEFORE)
        assert "oilmill_einvoicetransmission" not in connection.introspection.table_names()
        assert not {"seat_address", "seat_postal_code"} & table_columns("oilmill_appconfiguration")
        assert not {"source", "discarded_at", "replaces_id"} & table_columns("oilmill_einvoice")
        assert not apps.get_model("oilmill", "FiscalRegimeCode").objects.exists()

        apps = migrate("0100_wgf_einvoicing_flow")  # schema only
        assert "oilmill_einvoicetransmission" in connection.introspection.table_names()
        assert {"kind", "amount_gross"} <= table_columns("oilmill_einvoiceline")
        assert not apps.get_model("oilmill", "TaxLegalReference").objects.exists()
        config = apps.get_model("oilmill", "AppConfiguration").objects.create()
        assert (config.seat_address, config.seat_country_code) == ("", "IT")

        apps = migrate("0101_wgf_seed_einvoicing_codes")
        regimes = apps.get_model("oilmill", "FiscalRegimeCode").objects
        assert regimes.count() == 20 and not regimes.filter(code="RF03").exists()
        assert regimes.get(code="RF21").schema_from == "1.2.4" and regimes.get(code="RF20").schema_from == "1.2.3"
        natures = apps.get_model("oilmill", "VatNatureCode").objects
        assert natures.count() == 21 and not natures.filter(code__in=["N2", "N3", "N6"]).exists()
        assert set(natures.filter(stamp_duty=True).values_list("code", flat=True)) == {"N1", "N2.1", "N2.2", "N4"}
        references = apps.get_model("oilmill", "TaxLegalReference").objects
        assert references.filter(concept="agri_exemption").count() == 2
        assert references.get(concept="credit_note").valid_to.isoformat() == "2026-12-31"
        EINVOICING_SEED.seed(apps, None)  # idempotent
        assert regimes.count() == 20 and references.count() == len(EINVOICING_SEED.REFERENCES)
        references.filter(concept="agri_exemption", valid_from__year=2027).update(text="testo cambiato")

        apps = migrate("0100_wgf_einvoicing_flow")  # the reverse of the seed
        assert not apps.get_model("oilmill", "FiscalRegimeCode").objects.exists()
        assert not apps.get_model("oilmill", "TaxLegalReference").objects.exists()
        migrate(EINVOICING_BEFORE)
        assert "oilmill_einvoicetransmission" not in connection.introspection.table_names()
    finally:
        migrate(leaf)  # the rest of the suite runs on the latest schema


@pytest.mark.django_db(transaction=True)
def test_the_unique_live_replacement_is_added_only_without_duplicates():
    from oilmill.tests import einvoice_helpers as h

    h.reseed()
    h.configure_mill()
    customer = h.company_customer()
    lines = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]
    first = h.generated(h.free_draft(customer, lines))
    copies = [h.free_draft(customer, lines), h.free_draft(customer, lines)]
    leaf = leaf_migration()
    try:
        # the model of that state: the current one has columns added since
        old = migrate("0148_audit_queue_oil_regulatory").get_model("oilmill", "EInvoice")
        old.objects.filter(pk__in=[copy.pk for copy in copies]).update(replaces_id=first.pk)
        with pytest.raises(RuntimeError, match=f"id \\[{first.id}\\]"):
            migrate(leaf)
        old.objects.filter(pk=copies[1].pk).delete()
    finally:
        migrate(leaf)
    with connection.cursor() as cursor:
        assert "uq_einvoice_live_replacement" in connection.introspection.get_constraints(cursor, "oilmill_einvoice")


@pytest.fixture
def seeded_registers():
    """The registers of migration 0095 (a transactional test elsewhere may have flushed them)."""
    HACCP_SEED.seed(django_apps, None)


@pytest.mark.usefixtures("seeded_registers")
@pytest.mark.django_db(transaction=True)
def test_migration_0105_turns_the_voids_by_supersession_into_superseded_and_back():
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor

    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    try:
        apps = migrate("0104_wg_fix_quality_haccp")
        Document = apps.get_model("oilmill", "ComplianceDocument")
        author = apps.get_model("auth", "User").objects.create(username="h1-author")
        newer = Document.objects.create(kind="self_control_plan", title="Piano v4", created_by_id=author.id)
        older = Document.objects.create(kind="self_control_plan", title="Piano v3", voided_at=timezone.now(),
                                        voided_by_id=author.id, void_reason=f"Sostituito dal documento {newer.id}.")
        mistaken = Document.objects.create(kind="other", title="Planimetria", voided_at=timezone.now(), void_reason="Errata")
        nc = apps.get_model("oilmill", "NonConformity").objects.create(
            year=2026, number=9001, opened_at=timezone.now(), description="Olio torbido", cause="Filtro")

        apps = migrate("0105_wg_fix_quality_haccp_data")
        Document = apps.get_model("oilmill", "ComplianceDocument")
        converted = Document.objects.get(pk=older.pk)
        assert (converted.voided_at, converted.void_reason, converted.superseded_by_id) == (None, "", newer.id)
        assert converted.superseded_at is not None
        assert Document.objects.get(pk=mistaken.pk).void_reason == "Errata"  # a real void stays one
        versions = list(apps.get_model("oilmill", "NonConformityVersion").objects.filter(non_conformity_id=nc.pk)
                        .values_list("version", "event", "description", "cause"))
        assert versions == [(1, "baseline", "Olio torbido", "Filtro")]

        apps = migrate("0104_wg_fix_quality_haccp")
        restored = apps.get_model("oilmill", "ComplianceDocument").objects.get(pk=older.pk)
        assert (restored.superseded_at, restored.void_reason, restored.voided_by_id) == (
            None, f"Sostituito dal documento {newer.id}.", author.id)
        assert not apps.get_model("oilmill", "NonConformityVersion").objects.exists()
    finally:
        migrate(leaf)


@pytest.mark.django_db(transaction=True)
def test_the_deferred_series_and_nature_migrations_go_back_and_forward():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    seed_0108, seed_0109 = h.SEED_0108, h.SEED_0109
    try:
        apps = migrate("0107_wgs_fix_national_wet_pomace_note")
        h.SEED_0093.seed(apps, None)
        h.SEED_0101.seed(apps, None)
        natures = apps.get_model("oilmill", "VatNatureCode").objects
        assert not apps.get_model("oilmill", "EInvoiceSeries").objects.filter(code="D").exists()
        assert natures.get(code="N3.5").stamp_duty is False and not natures.filter(valid_from__year=2027).exists()
        apps = migrate("0109_wgf_fix_nature_references")
        natures = apps.get_model("oilmill", "VatNatureCode").objects
        series = apps.get_model("oilmill", "EInvoiceSeries").objects
        assert series.get(code="D").document_types == ["TD24"]
        assert natures.get(code="N3.5", valid_from__year=2021).stamp_duty is True
        assert natures.filter(valid_from__year=2027).count() == len(seed_0109.NATURES_2027) == 21
        seed_0108.seed(apps, None)  # idempotent
        seed_0109.seed(apps, None)
        assert series.filter(code="D").count() == 1 and natures.filter(valid_from__year=2027).count() == 21
        apps = migrate("0107_wgs_fix_national_wet_pomace_note")
        natures = apps.get_model("oilmill", "VatNatureCode").objects
        assert not apps.get_model("oilmill", "EInvoiceSeries").objects.filter(code="D").exists()
        assert natures.get(code="N3.5").stamp_duty is False and not natures.filter(valid_from__year=2027).exists()
    finally:
        migrate(leaf)


DEFAULT_DATE = "0170_einvoice_issued_on_is_default"


@pytest.mark.django_db(transaction=True)
def test_a_draft_made_before_the_default_date_flag_keeps_its_date_as_one_the_office_wrote(monkeypatch):
    """Its date, the default of 10/11 the series has passed since (A/5 of 14/11), is not computed again:
    the refresh keeps it and the generation refuses it, as before the flag."""
    from oilmill.models import EInvoice
    from oilmill.services.einvoicing import drafts, issue, starts
    from oilmill.services.einvoicing.common import EInvoiceError

    def today(*args):
        moment = h.aware(*args, 10, 0)
        monkeypatch.setattr(timezone, "now", lambda: moment)

    h.configure_mill()
    today(2026, 11, 12)
    starts.set_series_start({"series": "A", "year": 2026, "last_number": 4, "last_date": "2026-11-05",
                             "reason": "Ultima fattura del vecchio programma"}, actor=None)
    customer = h.company_customer()
    draft = h.partita_draft([h.closed_partita(customer, completed_at=h.aware(2026, 11, 10, 10, 0))])
    today(2026, 11, 14)
    h.generated(h.partita_draft([h.closed_partita(customer, completed_at=h.aware(2026, 11, 14, 9, 0))]))
    leaf = leaf_migration()
    before = MigrationExecutor(connection).loader.get_migration("oilmill", DEFAULT_DATE).dependencies[0][1]
    try:
        migrate(before)
        assert "issued_on_is_default" not in table_columns("oilmill_einvoice")
        migrate(DEFAULT_DATE)
        with connection.cursor() as cursor:  # the database default, for the rows already there
            cursor.execute("SELECT column_default FROM information_schema.columns "
                           "WHERE table_name = 'oilmill_einvoice' AND column_name = 'issued_on_is_default'")
            assert cursor.fetchone()[0] == "false"
    finally:
        migrate(leaf)
    assert EInvoice.objects.get(pk=draft.pk).issued_on_is_default is False
    today(2026, 11, 15)
    refreshed, _warnings = drafts.refresh(draft.id, actor=None)
    assert refreshed.issued_on == date(2026, 11, 10)
    with pytest.raises(EInvoiceError) as refused:
        issue.generate(draft.id, actor=None)
    assert (refused.value.code, refused.value.extra["previous_number"]) == ("date_before_previous", "A/5")
    assert EInvoice.objects.get(pk=draft.pk).number is None
