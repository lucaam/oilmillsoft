"""Migrations: moved from test_schema_quality_einvoicing_haccp.py."""

from datetime import date

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone

from oilmill.models import AdminPolicy, Customer, EInvoiceSeries, HaccpRegisterType, ProcessingLine
from oilmill.tests.test_schema_quality_einvoicing_haccp import G_CODES, TG_CODES, WAVE_G_POLICY_DEFAULTS, D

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
def test_the_wave_g_migrations_go_back_to_0087_and_forward_with_their_seeds():
    leaf = _leaf()
    try:
        apps = _migrate(BEFORE_WAVE_G)
        assert not set(connection.introspection.table_names()) & WAVE_G_TABLES
        for table, columns in WAVE_G_COLUMNS.items():
            assert not _columns(table) & columns, table
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0088", full_name="Cliente storico")
        apps.get_model("oilmill", "AdminPolicy").objects.update_or_create(pk=1, defaults={"sian_four_eyes": True})
        campaign, _ = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": date(2026, 7, 1), "end_date": date(2027, 6, 30)}
        )

        apps = _migrate("0088_g0_quality_lines_archive")  # schema only
        assert not apps.get_model("oilmill", "ProcessingLine").objects.exists()
        policy = apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1)
        assert (policy.sian_four_eyes, policy.classification_analysis_required, policy.cold_flag_mode) == (True, "block", "suggest")

        apps = _migrate("0089_g0_seed_line_cold_quality_limits")
        Line = apps.get_model("oilmill", "ProcessingLine")
        assert list(Line.objects.values_list("code", "extraction_system")) == [("L1", "")]
        assert apps.get_model("oilmill", "OilQualityLimit").objects.count() == 37  # 2022/2104 and 2026/2358
        cold = apps.get_model("oilmill", "RegulatoryThreshold").objects.get(code="COLD_EXTRACTION_MAX_C")
        assert (cold.value, cold.unit) == (D("27.0000"), "CELSIUS")
        ticket = apps.get_model("oilmill", "QueueTicket").objects.create(
            customer_id=customer.pk, campaign_id=campaign.pk, queue_number=88, position=88, status="milling")
        apps.get_model("oilmill", "MillingBatch").objects.create(ticket_id=ticket.pk, line_id=Line.objects.get().pk)
        apps = _migrate("0088_g0_quality_lines_archive")  # the reverse keeps the line in use
        assert apps.get_model("oilmill", "ProcessingLine").objects.count() == 1
        assert not apps.get_model("oilmill", "OilQualityLimit").objects.exists()
        assert not apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(code="COLD_EXTRACTION_MAX_C").exists()
        apps = _migrate("0089_g0_seed_line_cold_quality_limits")  # forward again: the line is left alone
        assert apps.get_model("oilmill", "ProcessingLine").objects.count() == 1
        assert apps.get_model("oilmill", "OilQualityLimit").objects.count() == 37  # 2022/2104 and 2026/2358

        apps = _migrate("0090_g0_pomace_spreading")
        assert not apps.get_model("oilmill", "SpreadingRuleSet").objects.exists()
        assert apps.get_model("oilmill", "DeliveryNote")._meta.get_field("kind").default == "oil_return"
        apps = _migrate("0091_g0_seed_pomace_codes_spreading")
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
        apps = _migrate("0090_g0_pomace_spreading")  # the reverse keeps what is in use
        assert list(apps.get_model("oilmill", "SianOperationCode").objects.filter(
            code__in=G_CODES | TG_CODES).values_list("code", flat=True)) == ["G3"]
        assert list(apps.get_model("oilmill", "SpreadingRuleSet").objects.values_list("region", flat=True)) == ["national"]
        assert not apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(unit="M3_HA").exists()
        apps = _migrate("0091_g0_seed_pomace_codes_spreading")
        assert apps.get_model("oilmill", "SianOperationCode").objects.filter(code__in=G_CODES | TG_CODES).count() == 18
        assert apps.get_model("oilmill", "SpreadingRuleSet").objects.count() == 2

        apps = _migrate("0092_g0_einvoicing")
        assert not apps.get_model("oilmill", "EInvoiceSeries").objects.exists()
        stored = apps.get_model("oilmill", "Customer").objects.get(pk=customer.pk)
        assert (stored.sdi_recipient_code, stored.pec, stored.fiscal_regime_code) == ("", "", "")
        apps = _migrate("0093_g0_seed_einvoicing")
        Series = apps.get_model("oilmill", "EInvoiceSeries")
        assert set(Series.objects.values_list("code", flat=True)) == {"A", "AF"}
        assert apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(
            code__in=["INVOICE_ISSUE_DAYS", "DEFERRED_INVOICE_DAY", "BOLLO_THRESHOLD", "BOLLO_AMOUNT"]).count() == 4
        apps.get_model("oilmill", "EInvoice").objects.create(document_type="TD01", series_id=Series.objects.get(code="A").pk,
                                                             customer_id=customer.pk)
        apps = _migrate("0092_g0_einvoicing")  # the series in use stays
        assert list(apps.get_model("oilmill", "EInvoiceSeries").objects.values_list("code", flat=True)) == ["A"]
        apps = _migrate("0093_g0_seed_einvoicing")
        assert apps.get_model("oilmill", "EInvoiceSeries").objects.count() == 2

        apps = _migrate("0094_g0_haccp")
        assert not apps.get_model("oilmill", "HaccpRegisterType").objects.exists()
        apps = _migrate("0095_g0_seed_haccp_registers")
        Register = apps.get_model("oilmill", "HaccpRegisterType")
        assert Register.objects.count() == 10 and Register.objects.filter(is_active=True).count() == 5
        apps.get_model("oilmill", "HaccpEntry").objects.create(register_type_id=Register.objects.get(code="cleaning").pk,
                                                               occurred_at=timezone.now())
        apps = _migrate("0094_g0_haccp")
        assert list(apps.get_model("oilmill", "HaccpRegisterType").objects.values_list("code", flat=True)) == ["cleaning"]

        apps = _migrate(BEFORE_WAVE_G)  # all the way back with data in the wave G tables
        assert not set(connection.introspection.table_names()) & WAVE_G_TABLES
        for table, columns in WAVE_G_COLUMNS.items():
            assert not _columns(table) & columns, table
        assert apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1).sian_four_eyes is True

        _migrate(leaf)
        assert set(connection.introspection.table_names()) >= WAVE_G_TABLES
        for table, columns in WAVE_G_COLUMNS.items():
            assert _columns(table) >= columns, table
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
        _migrate(leaf)  # the rest of the suite runs on the latest schema
