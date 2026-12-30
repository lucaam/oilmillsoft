"""Wave G schema and seams (G0; docs/specs/parere-ondata-g.md §0 G0-1…G0-8, with the data models of
§1.3, §2.4, §3.8 and §4.3): the constraints and defaults of the new models and columns, the
AdminPolicy sections quality, spreading, einvoicing, haccp and byproducts with the pomace and their
API, the capabilities, the FatturaPA fields of the customers and of the mill, the certification of
an SdI e-invoice, the migrations back to 0087 and forward with their seeds (the default line, the
"a freddo" limit, table A, the G/TG codes, the spreading limits and rule sets, the e-invoice
thresholds and series, the HACCP registers), the wipe of the development tools, and the seams that
stay neutral until WG-Q, WG-S, WG-F and WG-H fill them. The protected archive: test_archive.py."""

import importlib
from datetime import date, timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest
from django.apps import apps as django_apps
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.db.models import ProtectedError, Q
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AppConfiguration,
    AuditEvent,
    Campaign,
    ComplianceDocument,
    Customer,
    DeliveryNote,
    DeliveryNoteLine,
    EInvoice,
    EInvoiceLine,
    EInvoiceSeries,
    FiscalDocument,
    FiscalDocumentCredit,
    HaccpEntry,
    HaccpRegisterType,
    MillingBatch,
    MillingTemperatureReading,
    NonConformity,
    OilAnalysis,
    OilClassification,
    OilQualityLimit,
    OilSample,
    Payment,
    PomaceMovement,
    ProcessingLine,
    ProtectedFile,
    QueueTicket,
    RegulatoryThreshold,
    SianOperation,
    SianOperationCode,
    SpreadingEvent,
    SpreadingNotice,
    SpreadingNoticePlot,
    SpreadingRuleSet,
    StorageTank,
    TankMovement,
    VegetationWaterContainer,
)
from oilmill.permissions import ADMINS, CAPABILITIES, STAFF, capability
from oilmill.services import einvoicing, haccp, milling_hooks, pomace, quality, sian_hooks, spreading, thresholds
from oilmill.tests.factories import (
    AdminPolicyFactory,
    BottlingRunFactory,
    ComplianceDocumentFactory,
    CustomerFactory,
    DeliveryNoteFactory,
    DeliveryNoteLineFactory,
    EInvoiceFactory,
    EInvoiceLineFactory,
    EInvoiceReceiptFactory,
    EInvoiceSeriesFactory,
    FiscalDocumentCreditFactory,
    FiscalDocumentFactory,
    FiscalRegimeCodeFactory,
    HaccpEntryFactory,
    HaccpRegisterTypeFactory,
    LaboratoryFactory,
    MillingBatchFactory,
    MillingTemperatureReadingFactory,
    NonConformityFactory,
    OilAnalysisFactory,
    OilQualityLimitFactory,
    OilSampleFactory,
    PartitaChargeFactory,
    PaymentFactory,
    PomaceInventoryFactory,
    PomaceMovementFactory,
    ProcessingLineFactory,
    ProtectedFileFactory,
    QueueTicketFactory,
    ReconciliationItemFactory,
    SianOperationFactory,
    SpreadingEventFactory,
    SpreadingNoticeFactory,
    SpreadingNoticePlotFactory,
    SpreadingParcelFactory,
    SpreadingRuleSetFactory,
    StorageTankFactory,
    TastingPanelFactory,
    TaxLegalReferenceFactory,
    UserFactory,
    VatNatureCodeFactory,
    VegetationWaterContainerFactory,
    VegetationWaterMovementFactory,
    WeighingFactory,
)

D = Decimal
SEED_LINE = importlib.import_module("oilmill.migrations.0089_g0_seed_line_cold_quality_limits")
SEED_POMACE = importlib.import_module("oilmill.migrations.0091_g0_seed_pomace_codes_spreading")
SEED_EINVOICING = importlib.import_module("oilmill.migrations.0093_g0_seed_einvoicing")
SEED_HACCP = importlib.import_module("oilmill.migrations.0095_g0_seed_haccp_registers")
SEEDS = (SEED_LINE, SEED_POMACE, SEED_EINVOICING, SEED_HACCP)


def _refused(create):
    with pytest.raises(IntegrityError), transaction.atomic():
        create()


def _reseed():
    """The rows of the wave G seeds (a transactional test elsewhere may have flushed them)."""
    for seed in SEEDS:
        seed.seed(django_apps, None)


def _json(client, method, url, body):
    return getattr(client, method)(url, body, content_type="application/json")


# --- AdminPolicy --------------------------------------------------------------------------------

WAVE_G_POLICY_DEFAULTS = {
    "byproducts": {
        "byproduct_unverified_sale": "confirm", "sian_pomace_percent": None, "pomace_ownership_default": "mill",
        "pomace_value_per_tonne": None,
    },
    "spreading": {"spreading_region": "", "av_storage_warning_days": 25},
    "quality": {
        "classification_analysis_required": "block", "classification_analysis_required_lampante": "confirm",
        "analysis_sample_after_last_load": "block", "analysis_max_age_days": 60, "lab_accreditation_check": "confirm",
        "panel_recognition_check": "confirm", "cold_flag_mode": "suggest", "quality_document_retention_years": 5,
        "cold_declaration_submitted_on": None, "cold_declaration_ref": "", "cold_declaration_withdrawn_on": None,
        # fix round of wave G (Q-2, Q-3, Q-7)
        "analysis_parameters_required": "confirm", "analysis_representativeness": "confirm", "cold_temperature_points": [],
    },
    "einvoicing": {
        "einvoice_adapter": "manual_xml_v1", "rt_adapter": "manual", "einvoice_retention_years": 10,
        "bollo_charged_to_customer": False,
    },
    "haccp": {"haccp_retention_years": 5, "haccp_expiry_warning_days": 30, "haccp_storage_min_celsius": None,
              "haccp_storage_max_celsius": None},
}


@pytest.mark.django_db
def test_the_database_defaults_of_the_wave_g_policy_sections():
    """A row with nothing but its id (as the migrations add the columns to the existing row) has
    the defaults of the opinion; get_current() gives the same in Python."""
    AdminPolicy.objects.all().delete()
    with connection.cursor() as cursor:
        cursor.execute("INSERT INTO oilmill_adminpolicy (id, updated_at) VALUES (1, now())")
    stored = AdminPolicy.objects.get(pk=1)
    for section, defaults in WAVE_G_POLICY_DEFAULTS.items():
        assert {field: getattr(stored, field) for field in defaults} == defaults, section
    AdminPolicy.objects.all().delete()
    created = AdminPolicy.get_current()
    for section, defaults in WAVE_G_POLICY_DEFAULTS.items():
        assert {field: getattr(created, field) for field in defaults} == defaults, section


def test_the_wave_g_sections_of_the_policy():
    assert {section: set(AdminPolicy.SECTIONS[section]) for section in WAVE_G_POLICY_DEFAULTS} == {
        section: set(defaults) for section, defaults in WAVE_G_POLICY_DEFAULTS.items()
    }
    assert set(AdminPolicy.SECTIONS) == {
        "compliance", "stock", "credits", "notifications", "bottling", "sian", "byproducts", "spreading", "quality",
        "einvoicing", "haccp",
        # wave H (H0-7): test_schema_own_account_cooperative_retail
        "own_account", "cooperative", "booking", "labels", "retail", "plant",
    }
    # no field in two sections, and no new configurable role field in wave G (wave H's: test_schema_own_account_cooperative_retail)
    names = [name for fields in AdminPolicy.SECTIONS.values() for name in fields]
    assert len(names) == len(set(names))
    assert AdminPolicy.ROLE_FIELDS[:4] == (
        "oil_correction_roles", "stock_adjustment_roles", "reconciliation_close_roles", "sian_confirm_roles")


@pytest.mark.django_db
def test_the_wave_g_policy_limits_in_the_database():
    AdminPolicy.get_current()

    def update(**fields):
        return AdminPolicy.objects.filter(pk=1).update(**fields)

    _refused(lambda: update(cold_declaration_withdrawn_on=date(2026, 11, 1)))  # a withdrawal of nothing
    _refused(lambda: update(cold_declaration_submitted_on=date(2026, 11, 2), cold_declaration_withdrawn_on=date(2026, 11, 1)))
    _refused(lambda: update(quality_document_retention_years=0))
    _refused(lambda: update(sian_pomace_percent=D("0.00")))
    _refused(lambda: update(sian_pomace_percent=D("100.01")))
    _refused(lambda: update(pomace_value_per_tonne=D("-0.01")))
    _refused(lambda: update(av_storage_warning_days=0))
    _refused(lambda: update(einvoice_retention_years=0))
    _refused(lambda: update(haccp_expiry_warning_days=0))
    update(cold_declaration_submitted_on=date(2026, 11, 2), cold_declaration_withdrawn_on=date(2026, 11, 2),
           sian_pomace_percent=D("100.00"), pomace_value_per_tonne=D("0.00"))
    policy = AdminPolicy.get_current()
    assert (policy.cold_declaration_withdrawn_on, policy.sian_pomace_percent) == (date(2026, 11, 2), D("100.00"))


SECTION_URLS = {section: f"/api/v1/admin-policy/{section}/" for section in WAVE_G_POLICY_DEFAULTS}
A_CHANGE = {
    "byproducts": {"sian_pomace_percent": "40.00"},
    "spreading": {"av_storage_warning_days": 20},
    "quality": {"cold_flag_mode": "off"},
    "einvoicing": {"bollo_charged_to_customer": True},
    "haccp": {"haccp_retention_years": 6},
}


@pytest.mark.django_db
@pytest.mark.parametrize("role", ["superuser", "admin", "office", "tablet", "forklift", "viewer", None])
def test_the_policy_sections_are_read_by_the_staff_and_written_by_the_administrators(client, role):
    if role:
        client.force_login(UserFactory(role=role))
    for section, url in SECTION_URLS.items():
        read = client.get(url)
        assert read.status_code == (200 if role in STAFF else 403), (section, role)
        write = _json(client, "patch", url, A_CHANGE[section])
        assert write.status_code == (200 if role in ADMINS else 403), (section, role)
    if role in ADMINS:
        policy = AdminPolicy.get_current()
        assert (policy.sian_pomace_percent, policy.av_storage_warning_days, policy.cold_flag_mode,
                policy.bollo_charged_to_customer, policy.haccp_retention_years) == (D("40.00"), 20, "off", True, 6)


@pytest.mark.django_db
def test_a_section_answers_its_fields_with_decimals_as_text(client):
    _reseed()
    admin = UserFactory(role="admin")
    client.force_login(admin)
    body = client.get(SECTION_URLS["byproducts"]).json()
    assert body == {**WAVE_G_POLICY_DEFAULTS["byproducts"], "updated_at": body["updated_at"], "updated_by_username": None}
    response = _json(client, "patch", SECTION_URLS["byproducts"],
                     {"sian_pomace_percent": 40.5, "pomace_value_per_tonne": "12,30", "pomace_ownership_default": "customer"})
    assert response.status_code == 200
    data = response.json()
    assert (data["sian_pomace_percent"], data["pomace_value_per_tonne"], data["pomace_ownership_default"],
            data["updated_by_username"]) == ("40.50", "12.30", "customer", admin.username)
    event = AuditEvent.objects.get(event_type="policy.changed")
    assert event.payload == {"section": "byproducts",
                             "fields": ["pomace_ownership_default", "pomace_value_per_tonne", "sian_pomace_percent"]}
    assert (event.before["sian_pomace_percent"], event.after["sian_pomace_percent"], event.after["pomace_value_per_tonne"]) == (
        None, "40.50", "12.30")
    assert event.actor == admin
    response = _json(client, "patch", SECTION_URLS["quality"],
                     {"cold_declaration_submitted_on": "2026-10-01", "cold_declaration_ref": "  Prot. 1234/2026 "})
    assert response.status_code == 200
    assert (response.json()["cold_declaration_submitted_on"], response.json()["cold_declaration_ref"]) == (
        "2026-10-01", "Prot. 1234/2026")
    assert AuditEvent.objects.filter(event_type="policy.changed").latest("id").after["cold_declaration_submitted_on"] == "2026-10-01"
    # the same values again: nothing changed, nothing audited
    _json(client, "patch", SECTION_URLS["quality"], {"cold_declaration_ref": "Prot. 1234/2026"})
    assert AuditEvent.objects.filter(event_type="policy.changed").count() == 2
    assert _json(client, "patch", SECTION_URLS["spreading"], {"spreading_region": "campania"}).json()["spreading_region"] == "campania"
    assert _json(client, "patch", SECTION_URLS["spreading"], {"spreading_region": ""}).json()["spreading_region"] == ""
    assert _json(client, "patch", SECTION_URLS["einvoicing"], {"einvoice_retention_years": "12"}).json()[
        "einvoice_retention_years"] == 12


@pytest.mark.django_db
@pytest.mark.parametrize("section, body, field", [
    ("quality", {}, None),
    ("quality", {"bogus": 1}, "bogus"),
    ("quality", {"sian_confirm_roles": "staff"}, "sian_confirm_roles"),  # another section's
    ("quality", {"cold_flag_mode": "always"}, "cold_flag_mode"),
    ("quality", {"analysis_max_age_days": 0}, "analysis_max_age_days"),
    ("quality", {"analysis_max_age_days": True}, "analysis_max_age_days"),
    ("quality", {"quality_document_retention_years": None}, "quality_document_retention_years"),
    ("quality", {"cold_declaration_withdrawn_on": "2026-11-01"}, "cold_declaration_withdrawn_on"),
    ("quality", {"cold_declaration_submitted_on": "2999-01-01"}, "cold_declaration_submitted_on"),
    ("quality", {"cold_declaration_submitted_on": "01/11/2026"}, "cold_declaration_submitted_on"),
    ("quality", {"cold_declaration_ref": "x" * 61}, "cold_declaration_ref"),
    ("byproducts", {"sian_pomace_percent": "40.123"}, "sian_pomace_percent"),
    ("byproducts", {"sian_pomace_percent": "0"}, "sian_pomace_percent"),
    ("byproducts", {"sian_pomace_percent": "abc"}, "sian_pomace_percent"),
    ("byproducts", {"pomace_value_per_tonne": "-1"}, "pomace_value_per_tonne"),
    ("byproducts", {"pomace_ownership_default": "nobody"}, "pomace_ownership_default"),
    ("byproducts", {"byproduct_unverified_sale": "maybe"}, "byproduct_unverified_sale"),
    ("spreading", {"spreading_region": "lombardia"}, "spreading_region"),
    ("spreading", {"av_storage_warning_days": -1}, "av_storage_warning_days"),
    ("einvoicing", {"bollo_charged_to_customer": "yes"}, "bollo_charged_to_customer"),
    ("einvoicing", {"einvoice_adapter": ""}, "einvoice_adapter"),
    ("haccp", {"haccp_expiry_warning_days": 400}, "haccp_expiry_warning_days"),
])
def test_a_section_patch_validates_every_field(client, section, body, field):
    _reseed()
    client.force_login(UserFactory(role="admin"))
    before = AdminPolicy.get_current()
    response = _json(client, "patch", SECTION_URLS[section], body)
    assert (response.status_code, response.json()["code"]) == (400, "invalid_policy")
    assert list(response.json()["errors"]) == ([field] if field else [])
    after = AdminPolicy.get_current()
    for fields in AdminPolicy.SECTIONS.values():
        assert {name: getattr(after, name) for name in fields} == {name: getattr(before, name) for name in fields}
    assert not AuditEvent.objects.filter(event_type="policy.changed").exists()


# --- capabilities (G0-7) ------------------------------------------------------------------------


@pytest.mark.django_db
def test_the_wave_g_capabilities():
    wave_g = {
        "quality.read": STAFF, "quality.write": STAFF, "byproducts.pomace": STAFF, "spreading.write": STAFF,
        "einvoice.issue": STAFF, "einvoice.void": ADMINS, "haccp.write": STAFF, "haccp.training": ADMINS,
        "quality.policy": ADMINS, "spreading.policy": ADMINS, "einvoicing.policy": ADMINS, "haccp.policy": ADMINS,
    }
    assert {name: CAPABILITIES[name] for name in wave_g} == wave_g  # wave H adds its own (test_schema_own_account_cooperative_retail)
    users = {role: UserFactory(role=role) for role in ("superuser", "admin", "office", "tablet", "forklift", "viewer")}
    for name, roles in wave_g.items():
        permission = capability(name)
        assert (permission.capability, permission.__name__) == (name, f"Capability_{name.replace('.', '_')}")
        for role, user in users.items():
            for method in ("GET", "POST"):
                allowed = permission().has_permission(SimpleNamespace(user=user, method=method), None)
                assert allowed is (role in roles), (name, role, method)
    # ``read``: more roles on the safe methods only, as roles_required
    tablet = users["tablet"]
    reading = capability("quality.write", read=("tablet",))()
    assert reading.has_permission(SimpleNamespace(user=tablet, method="GET"), None)
    assert not reading.has_permission(SimpleNamespace(user=tablet, method="POST"), None)
    with pytest.raises(ValueError):
        capability("quality.delete")


# --- WG-Q: lines, samples, analyses, limits, readings -------------------------------------------


@pytest.mark.django_db
def test_processing_lines_and_the_line_of_a_batch():
    line = ProcessingLineFactory()
    stored = ProcessingLine.objects.get(pk=line.pk)
    assert (stored.is_active, stored.capacity_t_per_8h, stored.vegetation_water_m3_per_t, stored.wet_pomace_kg_per_kg,
            stored.notes) == (True, None, None, None, "")
    assert stored.created_at is not None and stored.updated_at is not None
    _refused(lambda: ProcessingLineFactory(code=line.code))
    _refused(lambda: ProcessingLineFactory(capacity_t_per_8h=D("0.00")))
    _refused(lambda: ProcessingLineFactory(vegetation_water_m3_per_t=D("-0.001")))
    _refused(lambda: ProcessingLineFactory(wet_pomace_kg_per_kg=D("1.001")))
    ProcessingLineFactory(extraction_system="", capacity_t_per_8h=D("12.50"), wet_pomace_kg_per_kg=D("1.000"))
    assert [value for value, _ in ProcessingLine.SYSTEM_CHOICES] == [
        "", "press", "centrifuge_2ph", "centrifuge_3ph", "centrifuge_2_5ph", "percolation"]
    # Reg. UE 2022/2104 art. 10: the press for "prima spremitura", the others for "estratto"
    assert ProcessingLine.FIRST_COLD_PRESSING_SYSTEMS == ("press",)
    assert set(ProcessingLine.COLD_EXTRACTION_SYSTEMS) == {"centrifuge_2ph", "centrifuge_3ph", "centrifuge_2_5ph", "percolation"}

    ProcessingLine.objects.all().delete()
    only = ProcessingLineFactory()
    batch = MillingBatchFactory()
    assert MillingBatch.objects.get(pk=batch.pk).line is None
    assert ProcessingLine.for_batch(batch) == only  # the only active line
    other = ProcessingLineFactory()
    assert ProcessingLine.for_batch(batch) is None  # two lines: nobody guesses
    MillingBatch.objects.filter(pk=batch.pk).update(line=other)
    assert ProcessingLine.for_batch(MillingBatch.objects.get(pk=batch.pk)) == other
    ProcessingLine.objects.filter(pk=other.pk).update(is_active=False)
    assert ProcessingLine.for_batch(MillingBatchFactory()) == only
    assert ProcessingLine.for_batch(None) == only
    with pytest.raises(ProtectedError):
        other.delete()  # a line in use is deactivated, never deleted


@pytest.mark.django_db
def test_the_cold_columns_of_batches_movements_tanks_and_sian_lines():
    batch = MillingBatchFactory()
    stored = MillingBatch.objects.get(pk=batch.pk)
    assert (stored.cold_status, stored.cold_max_c, stored.cold_reasons) == ("unknown", None, [])
    _refused(lambda: MillingBatch.objects.filter(pk=batch.pk).update(cold_status="eligible"))
    MillingBatch.objects.filter(pk=batch.pk).update(cold_status="eligible", cold_max_c=D("26.9"))
    MillingBatch.objects.filter(pk=batch.pk).update(cold_status="not_eligible", cold_max_c=None,
                                                    cold_reasons=["no_readings"])
    assert MillingBatch.objects.get(pk=batch.pk).cold_reasons == ["no_readings"]
    tank = StorageTankFactory()
    assert (StorageTank.objects.get(pk=tank.pk).sign_printed_at, StorageTank.objects.get(pk=tank.pk).sign_snapshot) == (None, None)
    movement = TankMovement.objects.create(storage_tank=tank, movement_type="load", liters=D("10.00"))
    assert TankMovement.objects.get(pk=movement.pk).cold_after is None
    TankMovement.objects.filter(pk=movement.pk).update(cold_after={"cold_extraction": False, "first_cold_pressing": False})
    op = SianOperationFactory()
    assert SianOperation.objects.get(pk=op.pk).pomace_kg is None
    SianOperation.objects.filter(pk=op.pk).update(pomace_kg=D("12340.00"), document_type="fir")
    assert {"lab_report", "fir"} <= set(dict(SianOperation.DOCUMENT_TYPE_CHOICES))
    assert {"CELSIUS", "M3_HA"} <= set(dict(RegulatoryThreshold.UNIT_CHOICES))


@pytest.mark.django_db
def test_samples_name_their_subject_and_are_coded_per_campaign():
    sample = OilSampleFactory()
    stored = OilSample.objects.get(pk=sample.pk)
    assert (stored.method, stored.aliquot_count, stored.seal_numbers, stored.sampling_point, stored.sent_to_lab_on,
            stored.operator_aliquot_location, stored.voided_at, stored.void_reason) == (
        "EN ISO 5555", 1, "", "", None, "", None, "")
    _refused(lambda: OilSampleFactory(campaign=sample.campaign, code=sample.code))
    next_campaign = Campaign.for_date(sample.campaign.end_date + timedelta(days=1))
    OilSampleFactory(campaign=next_campaign, code=sample.code)  # a code per campaign
    _refused(lambda: OilSampleFactory(tank=None, owner=None))  # of what?
    ticket = QueueTicketFactory()
    _refused(lambda: OilSampleFactory(tank=None, ticket=ticket))  # an owner without a tank
    batch = MillingBatchFactory(ticket=ticket)
    _refused(lambda: OilSampleFactory(milling_batch=batch))  # a milling names its partita
    of_batch = OilSampleFactory(tank=None, owner=None, ticket=ticket, milling_batch=batch)
    OilSampleFactory(tank=None, owner=None, bottling_run=BottlingRunFactory())  # a lot
    OilSampleFactory(owner=None)  # the mill's oil in a tank
    _refused(lambda: OilSampleFactory(aliquot_count=0))
    _refused(lambda: OilSampleFactory(represented_kg=D("0.00")))
    _refused(lambda: OilSample.objects.filter(pk=sample.pk).update(voided_at=timezone.now()))  # a void says why
    OilSample.objects.filter(pk=sample.pk).update(voided_at=timezone.now(), void_reason="Campione contaminato")
    # the queue deletes a batch without oil when its partita goes back: the sample keeps the partita
    batch.delete()
    assert (OilSample.objects.get(pk=of_batch.pk).milling_batch_id, OilSample.objects.get(pk=of_batch.pk).ticket_id) == (
        None, ticket.pk)
    for protected in (sample.tank, sample.owner, sample.laboratory, ticket):
        with pytest.raises(ProtectedError):
            protected.delete()


@pytest.mark.django_db
def test_analyses_keep_the_parameters_with_the_decimals_of_the_limits():
    analysis = OilAnalysisFactory()
    stored = OilAnalysis.objects.get(pk=analysis.pk)
    assert (str(stored.free_acidity), str(stored.peroxide_value), str(stored.k232), str(stored.k_ext),
            stored.k_ext_wavelength, str(stored.delta_k), str(stored.median_defect), str(stored.median_fruity),
            str(stored.ethyl_esters)) == ("0.30", "8.0", "1.90", "0.15", "270", "0.002", "0.0", "3.5", "12")
    assert (stored.waxes, stored.polyphenols, stored.extra_results, stored.lab_category, stored.proposed_category,
            stored.proposal_reasons, stored.certificate, stored.voided_at) == (None, None, {}, "", "", [], None, None)
    for field in ("free_acidity", "peroxide_value", "k232", "k_ext", "median_defect", "median_fruity", "ethyl_esters",
                  "waxes", "polyphenols"):
        _refused(lambda field=field: OilAnalysisFactory(sample=analysis.sample, **{field: D("-1")}))
    OilAnalysisFactory(sample=analysis.sample, delta_k=D("-0.004"))  # ΔK may be negative
    _refused(lambda: OilAnalysisFactory(k_ext_wavelength=""))  # K268 or K270?
    _refused(lambda: OilAnalysisFactory(k_ext=None))  # a wavelength of nothing
    OilAnalysisFactory(k_ext=None, k_ext_wavelength="")
    _refused(lambda: OilAnalysisFactory(median_defect=D("10.1")))
    _refused(lambda: OilAnalysisFactory(median_fruity=D("10.1")))
    _refused(lambda: OilAnalysisFactory(free_acidity=D("100.01")))
    _refused(lambda: OilAnalysis.objects.filter(pk=analysis.pk).update(voided_at=timezone.now()))
    # two analyses of the same sample; the classification names the one it uses (PROTECT)
    second = OilAnalysisFactory(sample=analysis.sample, panel=None, median_defect=None, median_fruity=None)
    assert analysis.sample.analyses.count() == 3
    classification = OilClassification.objects.create(
        tank=analysis.sample.tank, owner=analysis.sample.owner, classified_on=timezone.localdate(),
        category_from="pending", category_to="evo", kg=D("500.00"), reason="Analisi", analysis=analysis,
        analysis_ref="RdP 1",
    )
    assert OilClassification.objects.get(pk=classification.pk).analysis == analysis
    assert OilClassification.objects.create(
        tank=analysis.sample.tank, owner=None, classified_on=timezone.localdate(), category_from="pending",
        category_to="lampante", kg=D("10.00"), reason="Declassata senza analisi").analysis is None
    for protected in (analysis, analysis.sample, analysis.panel, analysis.laboratory):
        with pytest.raises(ProtectedError):
            protected.delete()
    second.delete()  # an analysis nobody uses (the service voids, never deletes)


@pytest.mark.django_db
def test_quality_limits_are_versioned():
    limit = OilQualityLimitFactory()
    stored = OilQualityLimit.objects.get(pk=limit.pk)
    assert (stored.verified, stored.valid_to, stored.notes) == (False, None, "")
    _refused(lambda: OilQualityLimitFactory(parameter=limit.parameter, category=limit.category, valid_from=limit.valid_from))
    OilQualityLimitFactory(parameter=limit.parameter, category="virgin", valid_from=limit.valid_from)
    _refused(lambda: OilQualityLimitFactory(valid_to=date(2020, 1, 1)))
    _refused(lambda: OilQualityLimitFactory(decimals=4))


@pytest.mark.django_db
def test_temperature_readings_are_immutable_and_within_range():
    reading = MillingTemperatureReadingFactory()
    stored = MillingTemperatureReading.objects.get(pk=reading.pk)
    assert (stored.celsius, stored.source_ref, stored.probe_ref, stored.voided_at) == (D("24.5"), "", "", None)
    for celsius in (D("-5.1"), D("60.1")):  # a typing error (invalid_value)
        _refused(lambda celsius=celsius: MillingTemperatureReadingFactory(celsius=celsius))
    MillingTemperatureReadingFactory(celsius=D("-5.0"))
    MillingTemperatureReadingFactory(celsius=D("60.0"))
    probe = MillingTemperatureReadingFactory(source="device", source_ref="probe-1:2026-11-25T10:00:00", probe_ref="probe-1")
    _refused(lambda: MillingTemperatureReadingFactory(source="device", source_ref=probe.source_ref))  # the same reading again
    MillingTemperatureReadingFactory(source="import", source_ref=probe.source_ref)  # another producer
    MillingTemperatureReadingFactory(source="manual")
    MillingTemperatureReadingFactory(source="manual")  # by hand: no ref, no duplicate check
    _refused(lambda: MillingTemperatureReading.objects.filter(pk=reading.pk).update(voided_at=timezone.now()))
    batch, line = reading.milling_batch, reading.line
    batch.delete()  # back to the queue without oil: the reading keeps its line and instant
    assert MillingTemperatureReading.objects.get(pk=reading.pk).milling_batch_id is None
    with pytest.raises(ProtectedError):
        line.delete()


# --- WG-S: pomace, vegetation water, spreading ----------------------------------------------------


@pytest.mark.django_db
def test_pomace_movements_and_their_rules():
    production = PomaceMovementFactory()
    stored = PomaceMovement.objects.get(pk=production.pk)
    assert (stored.destination, stored.owner, stored.counterparty, stored.eer_code, stored.fir_number, stored.reason,
            stored.delay_reason) == ("", None, None, "", "", "", "")
    _refused(lambda: PomaceMovementFactory(kg=D("0.00")))
    _refused(lambda: PomaceMovementFactory(direction=0))
    _refused(lambda: PomaceMovementFactory(direction=-1))  # a production never goes out
    _refused(lambda: PomaceMovementFactory(ticket=None))  # a production names its partita
    exit_ = PomaceMovementFactory(exit=True)
    assert (exit_.direction, exit_.destination) == (-1, "pomace_plant")
    _refused(lambda: PomaceMovementFactory(exit=True, destination=""))  # an exit goes somewhere
    _refused(lambda: PomaceMovementFactory(exit=True, direction=1))
    _refused(lambda: PomaceMovementFactory(destination="pomace_plant"))  # only an exit has one
    _refused(lambda: PomaceMovementFactory(exit=True, destination="waste"))  # waste: EER and FIR
    _refused(lambda: PomaceMovementFactory(exit=True, destination="waste", eer_code="020301"))
    PomaceMovementFactory(exit=True, destination="waste", eer_code="020301", fir_number="FIR 123/2026",
                          fir_file=ProtectedFileFactory(kind=ProtectedFile.KIND_FIR))
    _refused(lambda: PomaceMovementFactory(kind="loss", direction=-1, ticket=None))  # the difference of an inventory
    inventory = PomaceInventoryFactory()
    PomaceMovementFactory(kind="loss", direction=-1, ticket=None, kg=D("300.00"), inventory=inventory)
    PomaceMovementFactory(kind="surplus", direction=1, ticket=None, kg=D("200.00"), inventory=PomaceInventoryFactory())
    _refused(lambda: PomaceMovementFactory(kind="customer_return", direction=1))
    PomaceMovementFactory(kind="opening_balance", ticket=None, kg=D("1000.00"))
    _refused(lambda: PomaceMovementFactory(kind="reversal", direction=-1))  # reversing what?
    PomaceMovementFactory(kind="reversal", direction=-1, reverses=production, reason="Partita rimessa in coda")
    _refused(lambda: PomaceMovementFactory(kind="reversal", direction=-1, reverses=production))
    with pytest.raises(ProtectedError):
        production.delete()  # immutable: reversed, never deleted
    with pytest.raises(ProtectedError):
        inventory.delete()
    weighing, note, document = WeighingFactory(), DeliveryNoteFactory(), FiscalDocumentFactory()
    linked = PomaceMovementFactory(exit=True, weighing=weighing, delivery_note=note, fiscal_document=document,
                                   milling_batch=MillingBatchFactory())
    for protected in (weighing, note, document, linked.counterparty):
        with pytest.raises(ProtectedError):
            protected.delete()
    linked.milling_batch.delete()
    assert PomaceMovement.objects.get(pk=linked.pk).milling_batch_id is None
    _refused(lambda: PomaceInventoryFactory(physical_kg=D("-0.01")))
    PomaceInventoryFactory(theoretical_kg=D("-200.00"))  # the theoretical stock may go below zero (a warning)


@pytest.mark.django_db
def test_vegetation_water_containers_and_movements():
    container = VegetationWaterContainerFactory(is_default=True)
    stored = VegetationWaterContainer.objects.get(pk=container.pk)
    assert (stored.is_active, stored.storage_notice_ref, stored.storage_notice_date, stored.location) == (True, "", None, "")
    _refused(lambda: VegetationWaterContainerFactory(is_default=True))  # one default container
    VegetationWaterContainerFactory()
    _refused(lambda: VegetationWaterContainerFactory(code=container.code))
    _refused(lambda: VegetationWaterContainerFactory(volume_m3=D("0.000")))
    production = VegetationWaterMovementFactory(container=container)
    assert production.measured is False
    _refused(lambda: VegetationWaterMovementFactory(m3=D("0.000")))
    _refused(lambda: VegetationWaterMovementFactory(direction=-1))
    _refused(lambda: VegetationWaterMovementFactory(kind="spreading", direction=1))
    _refused(lambda: VegetationWaterMovementFactory(kind="waste_exit", direction=-1))  # EER and FIR
    VegetationWaterMovementFactory(container=container, kind="waste_exit", direction=-1, eer_code="020301",
                                   fir_number="FIR 7/2026", counterparty=CustomerFactory())
    out = VegetationWaterMovementFactory(container=container, kind="transfer_out", direction=-1)
    into = VegetationWaterMovementFactory(kind="transfer_in", direction=1, pair=out)
    _refused(lambda: VegetationWaterMovementFactory(kind="reversal", direction=-1))
    VegetationWaterMovementFactory(container=container, kind="reversal", direction=-1, reverses=production)
    for protected in (production, container):
        with pytest.raises(ProtectedError):
            protected.delete()
    item = ReconciliationItemFactory(vegetation_water_container=container, code="AV_STORAGE_OVER_30_DAYS")
    assert container.reconciliation_items.get() == item
    assert into.pair == out


@pytest.mark.django_db
def test_spreading_rule_sets_are_versioned_by_region():
    rule_set = SpreadingRuleSetFactory()
    stored = SpreadingRuleSet.objects.get(pk=rule_set.pk)
    assert (stored.wet_pomace_traditional_m3_ha, stored.wet_pomace_continuous_m3_ha, stored.verified, stored.valid_to) == (
        None, None, False, None)
    _refused(lambda: SpreadingRuleSetFactory(region=rule_set.region, valid_from=rule_set.valid_from))
    _refused(lambda: SpreadingRuleSetFactory(year_mode="fixed"))  # from which day?
    _refused(lambda: SpreadingRuleSetFactory(year_start_month=9, year_start_day=1))  # a rolling year has no start
    _refused(lambda: SpreadingRuleSetFactory(year_mode="fixed", year_start_month=13, year_start_day=1))
    _refused(lambda: SpreadingRuleSetFactory(av_continuous_m3_ha=D("0.000")))
    _refused(lambda: SpreadingRuleSetFactory(valid_from=date(2026, 1, 1), valid_to=date(2025, 12, 31)))
    SpreadingRuleSetFactory(year_mode="fixed", year_start_month=9, year_start_day=1)
    # the version in force on a day, among those still valid
    region = rule_set.region
    newer = SpreadingRuleSetFactory(region=region, valid_from=date(2026, 9, 1), av_continuous_m3_ha=D("60.000"))
    assert spreading.rule_set_in_force(region, on=date(2026, 8, 31)) == rule_set
    assert spreading.rule_set_in_force(region, on=date(2026, 9, 1)) == newer
    SpreadingRuleSet.objects.filter(pk=newer.pk).update(valid_to=date(2026, 9, 30))
    assert spreading.rule_set_in_force(region, on=date(2026, 10, 1)) == rule_set
    assert spreading.rule_set_in_force(region, on=date(2019, 12, 31)) is None
    assert spreading.rule_set_in_force("") is None and spreading.rule_set_in_force("nowhere") is None


@pytest.mark.django_db
def test_spreading_plots_notices_and_events():
    plot = SpreadingParcelFactory()
    assert not plot.is_excluded and plot.tenure == "" and plot.exclusions_checked_on is None
    _refused(lambda: SpreadingParcelFactory(sheet=plot.sheet, parcel=plot.parcel))  # the same plot twice
    SpreadingParcelFactory(sheet=plot.sheet, parcel=plot.parcel, is_active=False)  # an old one, retired
    SpreadingParcelFactory(sheet=plot.sheet, parcel=plot.parcel, section="B")  # another section
    _refused(lambda: SpreadingParcelFactory(area_ha=D("0.0000")))
    _refused(lambda: SpreadingParcelFactory(area_ha=D("2.0000"), utilized_area_ha=D("2.0001")))
    SpreadingParcelFactory(area_ha=D("2.0000"), utilized_area_ha=D("2.0000"))
    assert SpreadingParcelFactory(excluded_vegetable_crops=True).is_excluded
    notice = SpreadingNoticeFactory()
    assert (notice.status, notice.sent_on, notice.protocol_number, notice.professional_kind, notice.report_file) == (
        "draft", None, "", "", None)
    _refused(lambda: SpreadingNoticeFactory(period_from=date(2027, 1, 1), period_to=date(2026, 12, 31)))
    _refused(lambda: SpreadingNotice.objects.filter(pk=notice.pk).update(status="sent"))  # sent when?
    _refused(lambda: SpreadingNotice.objects.filter(pk=notice.pk).update(status="withdrawn"))
    SpreadingNotice.objects.filter(pk=notice.pk).update(status="sent", sent_on=date(2026, 11, 1),
                                                       report_file=ProtectedFileFactory(kind=ProtectedFile.KIND_TECHNICAL_REPORT))
    planned = SpreadingNoticePlotFactory(notice=notice, parcel=plot)
    _refused(lambda: SpreadingNoticePlotFactory(notice=notice, parcel=plot))
    SpreadingNoticePlotFactory(notice=notice, parcel=plot, material="wet_pomace", planned_m3=D("5.000"))
    _refused(lambda: SpreadingNoticePlotFactory(planned_m3=D("0.000")))
    _refused(lambda: SpreadingNoticePlotFactory(material="sludge"))
    container = VegetationWaterContainerFactory()
    out = VegetationWaterMovementFactory(container=container, kind="spreading", direction=-1, m3=D("10.000"))
    event = SpreadingEventFactory(parcel=plot, notice=notice, container=container, water_movement=out,
                                  vehicle_plate="AB123CD", performed_by_text="Contoterzista")
    _refused(lambda: SpreadingEventFactory(parcel=plot, notice=notice, water_movement=out))  # one event per movement
    _refused(lambda: SpreadingEventFactory(m3=D("0.000")))
    _refused(lambda: SpreadingEventFactory(material="sludge"))
    wet = PomaceMovementFactory(exit=True, destination="own_reuse", counterparty=None, kg=D("4000.00"))
    _refused(lambda: SpreadingEventFactory(pomace_movement=wet))  # vegetation water from a pomace movement?
    _refused(lambda: SpreadingEventFactory(material="wet_pomace", container=container))
    SpreadingEventFactory(material="wet_pomace", pomace_movement=wet, m3=D("5.000"))
    _refused(lambda: SpreadingEvent.objects.filter(pk=event.pk).update(voided_at=timezone.now()))
    for protected in (plot, notice, out, container, plot.holder, notice.rule_set):
        with pytest.raises(ProtectedError):
            protected.delete()
    SpreadingEvent.objects.filter(notice=notice).delete()
    notice.delete()  # its plots go with it
    assert not SpreadingNoticePlot.objects.filter(pk=planned.pk).exists()


@pytest.mark.django_db
def test_pomace_delivery_notes_and_the_partita_choice():
    note = DeliveryNoteFactory()
    assert DeliveryNote.objects.get(pk=note.pk).kind == "oil_return"  # every note before wave G
    pomace_note = DeliveryNoteFactory(kind="pomace", reason=DeliveryNote.POMACE_SALE_REASON)
    weighing = WeighingFactory()
    line = DeliveryNoteLine.objects.create(note=pomace_note, kind="pomace", kg=D("12340.00"), weighing=weighing)
    _refused(lambda: DeliveryNoteLine.objects.create(note=pomace_note, kind="pomace"))  # how much?
    _refused(lambda: DeliveryNoteLine.objects.create(note=pomace_note, kind="pomace", kg=D("0.00")))
    lot_line = DeliveryNoteLineFactory()
    _refused(lambda: DeliveryNoteLine.objects.create(note=pomace_note, kind="pomace", kg=D("1.00"), run=lot_line.run))
    _refused(lambda: DeliveryNoteLine.objects.create(note=pomace_note, kind="other", kg=D("1.00")))
    with pytest.raises(ProtectedError):
        weighing.delete()
    assert line.weighing == weighing
    ticket = QueueTicketFactory()
    assert QueueTicket.objects.get(pk=ticket.pk).customer_keeps_pomace is None
    QueueTicket.objects.filter(pk=ticket.pk).update(customer_keeps_pomace=True)


# --- WG-F: e-invoices, code tables, the RT documents, FatturaPA data ----------------------------


@pytest.mark.django_db
def test_an_e_invoice_draft_has_no_number_and_a_generated_one_has_all_it_needs():
    draft = EInvoiceFactory()
    stored = EInvoice.objects.get(pk=draft.pk)
    assert (stored.status, stored.year, stored.number, stored.issued_on, stored.xml_file, stored.fiscal_document,
            stored.self_invoice, stored.recipient_snapshot, stored.stamp_duty_virtual, stored.schema_version) == (
        "draft", None, None, None, None, None, False, {}, False, "")
    EInvoiceFactory(series=draft.series)  # drafts consume no number
    for status in ("generated", "sent", "delivered", "issued_not_delivered", "rejected"):
        _refused(lambda status=status: EInvoice.objects.filter(pk=draft.pk).update(status=status))
    generated = EInvoiceFactory(generated=True)
    assert (generated.fiscal_document.source, generated.fiscal_document.kind, generated.xml_file.kind) == (
        "sdi", "invoice", "einvoice_xml")
    series, year, number = generated.series, generated.year, generated.number
    _refused(lambda: EInvoiceFactory(generated=True, series=series, number=number))  # one number per series and year
    EInvoiceFactory(generated=True, series=series, number=number, issued_on=date(year - 1, 12, 31))  # another year
    EInvoiceFactory(generated=True, number=number)  # another series
    _refused(lambda: EInvoiceFactory(generated=True, number=0))
    _refused(lambda: EInvoiceFactory(generated=True, fiscal_document=generated.fiscal_document))  # one invoice per document
    _refused(lambda: EInvoiceFactory(document_type="TD04"))  # a credit note names its invoice
    credit_note = EInvoiceFactory(document_type="TD04", corrects=generated, customer=generated.customer)
    _refused(lambda: EInvoiceFactory(stamp_duty_virtual=True))  # how much?
    EInvoiceFactory(stamp_duty_virtual=True, stamp_duty_amount=D("2.00"))
    for protected in (generated, generated.fiscal_document, generated.xml_file, series, generated.customer):
        with pytest.raises(ProtectedError):
            protected.delete()
    assert list(generated.credit_notes.all()) == [credit_note]
    assert {code for code, _ in EInvoice.DOCUMENT_TYPE_CHOICES} == {"TD01", "TD02", "TD04", "TD24"}
    assert EInvoice.CERTIFYING_STATUSES == ("delivered", "issued_not_delivered")


@pytest.mark.django_db
def test_e_invoice_lines_and_receipts():
    line = EInvoiceLineFactory()
    invoice = line.einvoice
    assert (line.vat_nature, line.other_data, line.ticket, line.charge, line.delivery_note) == ("", [], None, None, None)
    _refused(lambda: EInvoiceLineFactory(einvoice=invoice, line_number=line.line_number))
    _refused(lambda: EInvoiceLineFactory(line_number=0))
    _refused(lambda: EInvoiceLineFactory(vat_rate=D("100.01")))
    _refused(lambda: EInvoiceLineFactory(vat_rate=D("0.00")))  # Natura when the rate is zero
    _refused(lambda: EInvoiceLineFactory(vat_nature="N2.2"))  # and never otherwise
    EInvoiceLineFactory(vat_rate=D("0.00"), vat_nature="N1", description="Rimborso imposta di bollo",
                        quantity=None, unit_price=D("2.00000000"), total_price=D("2.00"))
    charge, note = PartitaChargeFactory(), DeliveryNoteFactory()
    billed = EInvoiceLineFactory(ticket=charge.ticket, charge=charge, delivery_note=note,
                                 other_data=[{"type": "ALI-COMP", "text": "4", "number": "4.00"}])
    for protected in (charge.ticket, charge, note):
        with pytest.raises(ProtectedError):
            protected.delete()
    billed.einvoice.delete()  # a draft goes with its lines
    assert not EInvoiceLine.objects.filter(pk=billed.pk).exists()
    receipt = EInvoiceReceiptFactory()
    assert (receipt.errors, receipt.sdi_id, receipt.received_at) == ([], "", None)
    _refused(lambda: EInvoiceReceiptFactory(sha256=receipt.sha256))  # the same file twice
    _refused(lambda: EInvoiceReceiptFactory(kind="NE"))  # the public administration's: never here
    _refused(lambda: EInvoiceReceiptFactory(sha256="x" * 64))
    EInvoiceReceiptFactory(einvoice=receipt.einvoice, kind="NS", errors=[{"code": "00305", "description": "IdCodice"}])
    for protected in (receipt.einvoice, receipt.file):
        with pytest.raises(ProtectedError):
            protected.delete()


@pytest.mark.django_db
def test_the_fatturapa_code_tables_are_versioned():
    regime = FiscalRegimeCodeFactory()
    assert (regime.verified, regime.schema_from, regime.valid_to) == (False, "", None)
    _refused(lambda: FiscalRegimeCodeFactory(valid_from=regime.valid_from))
    _refused(lambda: FiscalRegimeCodeFactory(code="RF1"))
    _refused(lambda: FiscalRegimeCodeFactory(code="rf21"))
    FiscalRegimeCodeFactory(code="RF21", schema_from="1.2.4", valid_from=date(2027, 1, 11))
    _refused(lambda: FiscalRegimeCodeFactory(valid_from=date(2026, 1, 1), valid_to=date(2025, 1, 1)))
    VatNatureCodeFactory()
    for code in ("N1", "N2.1", "N6.9", "N7"):
        VatNatureCodeFactory(code=code)
    for code in ("N22", "X1", "N2.", "N"):
        _refused(lambda code=code: VatNatureCodeFactory(code=code))
    reference = TaxLegalReferenceFactory()
    _refused(lambda: TaxLegalReferenceFactory(valid_from=reference.valid_from))
    TaxLegalReferenceFactory(text="art. 133, c. 5, D.Lgs. 10/2026", valid_from=date(2027, 1, 1))
    series = EInvoiceSeriesFactory()
    assert (series.self_invoice, series.is_active, series.document_types) == (False, True, ["TD01", "TD04", "TD24"])
    _refused(lambda: EInvoiceSeriesFactory(code=series.code))
    _refused(lambda: EInvoiceSeriesFactory(code="a-1"))


@pytest.mark.django_db
def test_the_commercial_documents_of_the_rt():
    document = FiscalDocumentFactory()
    stored = FiscalDocument.objects.get(pk=document.pk)
    assert (stored.rt_document_kind, stored.rt_original, stored.amount_cash, stored.amount_electronic,
            stored.amount_not_collected, stored.vat_breakdown) == ("", None, None, None, None, None)
    sale = FiscalDocumentFactory(rt_document_kind="sale", amount=D("50.00"), amount_cash=D("30.00"),
                                 amount_electronic=D("20.00"), vat_breakdown=[{"vat_rate": "4.00", "taxable": "48.08"}])
    FiscalDocumentFactory(rt_document_kind="sale", amount=D("50.00"), amount_not_collected=D("50.00"))
    _refused(lambda: FiscalDocumentFactory(rt_document_kind="sale", amount=D("50.00"), amount_cash=D("30.00")))  # 20.00 missing
    _refused(lambda: FiscalDocumentFactory(amount=D("50.00"), amount_cash=D("60.00"), amount_electronic=D("-10.00")))
    _refused(lambda: FiscalDocumentFactory(kind="invoice", rt_document_kind="sale"))  # only the RT's
    _refused(lambda: FiscalDocumentFactory(rt_document_kind="void"))  # a void names its original
    void = FiscalDocumentFactory(rt_document_kind="void", rt_original=sale, amount=D("50.00"))
    FiscalDocumentFactory(rt_document_kind="return", rt_original=sale, amount=D("10.00"))
    with pytest.raises(ProtectedError):
        sale.delete()
    assert void in sale.rt_corrections.all()


@pytest.mark.django_db
def test_an_sdi_e_invoice_certifies_only_once_delivered():
    manual = FiscalDocumentFactory(kind="invoice")
    assert manual.certifies
    orphan = FiscalDocumentFactory(kind="invoice", source="sdi")
    assert not orphan.certifies  # an SdI document without its e-invoice
    invoice = EInvoiceFactory(generated=True)
    document = invoice.fiscal_document

    def certifying_ids():
        return set(FiscalDocument.objects.filter(FiscalDocument.certifying_q()).values_list("id", flat=True))

    def not_certifying_ids():
        return set(FiscalDocument.objects.exclude(FiscalDocument.certifying_q()).values_list("id", flat=True))

    # the negation, as the reconciliation finds the payments whose document does not certify
    payment = PaymentFactory(fiscal_document=document, customer=document.customer)

    def payment_uncertified():
        return Payment.objects.filter(
            Q(fiscal_document__isnull=True) | ~FiscalDocument.certifying_q("fiscal_document__"), pk=payment.pk).exists()

    for status, certifies in (("generated", False), ("sent", False), ("rejected", False), ("delivered", True),
                              ("issued_not_delivered", True)):
        EInvoice.objects.filter(pk=invoice.pk).update(status=status)
        fresh = FiscalDocument.objects.get(pk=document.pk)
        assert fresh.certifies is certifies, status
        assert (document.pk in certifying_ids()) is certifies, status
        assert (document.pk in not_certifying_ids()) is not certifies, status
        assert payment_uncertified() is not certifies, status
    assert manual.pk in certifying_ids() and orphan.pk not in certifying_ids()
    assert orphan.pk in not_certifying_ids() and manual.pk not in not_certifying_ids()
    # through a relation, as the reconciliation and the credits read it (``prefix``)
    link = FiscalDocumentCreditFactory(document=document)

    def certified_by_link():
        return FiscalDocumentCredit.objects.filter(FiscalDocument.certifying_q("document__"), pk=link.pk).exists()

    assert certified_by_link()
    EInvoice.objects.filter(pk=invoice.pk).update(status="rejected")
    assert not certified_by_link()
    EInvoice.objects.filter(pk=invoice.pk).update(status="delivered")
    FiscalDocument.objects.filter(pk=document.pk).update(voided_at=timezone.now(), void_reason="Errore")
    assert not certified_by_link()
    assert not FiscalDocument.objects.get(pk=document.pk).certifies and document.pk not in certifying_ids()


@pytest.mark.django_db
def test_the_customer_fatturapa_fields_are_validated_and_for_the_staff_only(client):
    customer = CustomerFactory()
    stored = Customer.objects.get(pk=customer.pk)
    assert (stored.sdi_recipient_code, stored.pec, stored.fiscal_regime_code, stored.einvoice_checked_at) == ("", "", "", None)
    _refused(lambda: Customer.objects.filter(pk=customer.pk).update(sdi_recipient_code="abc1234"))
    _refused(lambda: Customer.objects.filter(pk=customer.pk).update(fiscal_regime_code="RF1"))
    url = f"/api/v1/customers/{customer.pk}/"
    client.force_login(UserFactory(role="office"))
    response = _json(client, "patch", url, {"sdi_recipient_code": " abc 1234", "pec": " cliente@pec.it ",
                                            "fiscal_regime_code": "rf19", "einvoice_checked_at": "2026-11-25T10:00:00Z"})
    assert response.status_code == 200, response.json()
    body = response.json()
    assert (body["sdi_recipient_code"], body["pec"], body["fiscal_regime_code"], body["einvoice_checked_at"]) == (
        "ABC1234", "cliente@pec.it", "RF19", None)  # the check date is written by WG-F only
    for field, value in (("sdi_recipient_code", "ABC123"), ("sdi_recipient_code", "ABC12345"), ("pec", "non-una-pec"),
                         ("fiscal_regime_code", "RF1"), ("fiscal_regime_code", "XX01")):
        refused = _json(client, "patch", url, {field: value})
        assert refused.status_code == 400 and field in refused.json(), (field, value)
    assert _json(client, "patch", url, {"sdi_recipient_code": "0000000"}).json()["sdi_recipient_code"] == "0000000"
    assert client.get(url).json()["pec"] == "cliente@pec.it"
    # the tablet and the forklift read the customers, never these fields (nor the SIAN subject code)
    for role in ("tablet", "forklift"):
        client.force_login(UserFactory(role=role))
        data = client.get(url).json()
        assert not {"sdi_recipient_code", "pec", "fiscal_regime_code", "einvoice_checked_at", "sian_subject_code"} & set(data), role
        assert data["id"] == customer.pk
    stored = Customer.objects.get(pk=customer.pk)
    assert (stored.sdi_recipient_code, stored.fiscal_regime_code) == ("0000000", "RF19")


MILL_EINVOICE = {
    "fiscal_regime_code": "rf01", "rea_office": "ba", "rea_number": "BA-123456", "share_capital": "10000.00",
    "sole_shareholder": "SU", "liquidation_status": "LN", "iban": "it60 x054 2811 1010 0000 0123 456",
    "sdi_recipient_code": "m5uxcr1", "pec": "frantoio@pec.it",
}


@pytest.mark.django_db
def test_the_mill_fatturapa_data_is_for_the_staff_and_written_by_the_administrators(client):
    config = AppConfiguration.get_current()
    assert (config.fiscal_regime_code, config.rea_office, config.rea_number, config.share_capital, config.sole_shareholder,
            config.liquidation_status, config.iban, config.sdi_recipient_code, config.pec) == ("", "", "", None, "", "", "", "", "")
    client.force_login(UserFactory(role="admin"))
    response = _json(client, "patch", "/api/v1/app-settings/", MILL_EINVOICE)
    assert response.status_code == 200, response.json()
    data = response.json()
    assert {field: data[field] for field in MILL_EINVOICE} == {
        "fiscal_regime_code": "RF01", "rea_office": "BA", "rea_number": "BA-123456", "share_capital": "10000.00",
        "sole_shareholder": "SU", "liquidation_status": "LN", "iban": "IT60X0542811101000000123456",
        "sdi_recipient_code": "M5UXCR1", "pec": "frantoio@pec.it",
    }
    event = AuditEvent.objects.filter(event_type="settings.changed").latest("id")
    assert set(event.payload["fields"]) == set(MILL_EINVOICE)
    assert "IT60" not in str(event.payload) and event.before is None and event.after is None  # names only, never values
    for field, value in (("iban", "IT60X0542811101000000123457"), ("iban", "IT60X054"), ("fiscal_regime_code", "RF100"),
                         ("rea_office", "bari"), ("sole_shareholder", "XX"), ("liquidation_status", "SI"),
                         ("share_capital", "-1.00"), ("share_capital", "1.001"), ("sdi_recipient_code", "ABC"), ("pec", "x")):
        refused = _json(client, "patch", "/api/v1/app-settings/", {field: value})
        assert refused.status_code == 400 and field in refused.json(), (field, value)
    client.force_login(UserFactory(role="office"))
    assert client.get("/api/v1/app-settings/").json()["iban"] == "IT60X0542811101000000123456"
    assert _json(client, "patch", "/api/v1/app-settings/", {"pec": "altra@pec.it"}).status_code == 403
    for role in ("tablet", "forklift", "viewer", None):  # the public payload never carries them
        client.logout()
        if role:
            client.force_login(UserFactory(role=role))
        public = client.get("/api/v1/app-settings/").json()
        assert not set(MILL_EINVOICE) & set(public), role
    assert AppConfiguration.get_current().sdi_recipient_code == "M5UXCR1"


# --- WG-H ----------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_haccp_registers_entries_and_documents():
    register = HaccpRegisterTypeFactory()
    assert (register.is_active, register.expected_frequency_days, register.verified, register.minimum_data) == (True, None, False, "")
    _refused(lambda: HaccpRegisterTypeFactory(code=register.code))
    _refused(lambda: HaccpRegisterTypeFactory(expected_frequency_days=0))
    entry = HaccpEntryFactory(register_type=register, values={"celsius": "18.5"})
    assert (HaccpEntry.objects.get(pk=entry.pk).values, entry.non_conformity, entry.attachment, entry.tank) == (
        {"celsius": "18.5"}, None, None, None)
    _refused(lambda: HaccpEntry.objects.filter(pk=entry.pk).update(voided_at=timezone.now()))
    nc = NonConformityFactory()
    linked = HaccpEntryFactory(register_type=register, outcome="ko", non_conformity=nc, tank=StorageTankFactory(),
                               attachment=ProtectedFileFactory(kind=ProtectedFile.KIND_HACCP_ATTACHMENT))
    for protected in (register, nc, linked.tank, linked.attachment):
        with pytest.raises(ProtectedError):
            protected.delete()
    assert {value for value, _ in HaccpEntry.OUTCOME_CHOICES} == {"", "ok", "ko", "not_applicable"}


@pytest.mark.django_db
def test_a_non_conformity_closes_only_with_its_corrective_action():
    nc = NonConformityFactory()
    assert (nc.status, nc.corrective_action, nc.closed_at, nc.verified_at) == ("open", "", None, None)
    _refused(lambda: NonConformityFactory(number=nc.number))  # one number in the year
    NonConformityFactory(year=2027, number=nc.number)
    _refused(lambda: NonConformity.objects.filter(pk=nc.pk).update(status="closed", closed_at=timezone.now()))
    _refused(lambda: NonConformity.objects.filter(pk=nc.pk).update(status="closed", corrective_action="Sostituita"))
    _refused(lambda: NonConformity.objects.filter(pk=nc.pk).update(verified_at=timezone.now()))  # verifying an open one
    NonConformity.objects.filter(pk=nc.pk).update(status="closed", closed_at=timezone.now(),
                                                  corrective_action="Guarnizione sostituita", verified_at=timezone.now())
    tank, run, ticket = StorageTankFactory(), BottlingRunFactory(), QueueTicketFactory()
    nc.tanks.add(tank)
    nc.bottling_runs.add(run)
    nc.tickets.add(ticket)
    assert (list(tank.non_conformities.all()), list(run.non_conformities.all()), list(ticket.non_conformities.all())) == (
        [nc], [nc], [nc])
    tank.delete()  # the link goes with the tank
    assert not nc.tanks.exists()


@pytest.mark.django_db
def test_compliance_documents_have_a_validity():
    document = ComplianceDocumentFactory()
    assert (document.file, document.person, document.person_name, document.hours, document.voided_at) == (None, None, "", None, None)
    _refused(lambda: ComplianceDocumentFactory(valid_from=date(2026, 7, 1), valid_to=date(2026, 6, 30)))
    ComplianceDocumentFactory(valid_from=None, valid_to=date(2026, 6, 30))
    _refused(lambda: ComplianceDocumentFactory(kind="training_certificate", hours=D("0.0")))
    training = ComplianceDocumentFactory(kind="training_certificate", person_name="Mario Rossi", course="Alimentarista",
                                         hours=D("8.0"), file=ProtectedFileFactory(kind=ProtectedFile.KIND_COMPLIANCE_DOCUMENT))
    _refused(lambda: ComplianceDocument.objects.filter(pk=training.pk).update(voided_at=timezone.now()))
    assert ComplianceDocument.PERSONAL_KINDS == ("training_certificate",)
    with pytest.raises(ProtectedError):
        training.file.delete()


# --- seeds ---------------------------------------------------------------------------------------

G_CODES = {"G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8", "G9"}
TG_CODES = {f"T{code}" for code in G_CODES}


@pytest.mark.django_db
def test_the_wave_g_seeds_are_idempotent_and_carry_their_sources():
    _reseed()
    counts = (ProcessingLine.objects.count(), OilQualityLimit.objects.count(), SianOperationCode.objects.count(),
              SpreadingRuleSet.objects.count(), EInvoiceSeries.objects.count(), HaccpRegisterType.objects.count(),
              RegulatoryThreshold.objects.count())
    _reseed()
    assert counts == (ProcessingLine.objects.count(), OilQualityLimit.objects.count(), SianOperationCode.objects.count(),
                      SpreadingRuleSet.objects.count(), EInvoiceSeries.objects.count(), HaccpRegisterType.objects.count(),
                      RegulatoryThreshold.objects.count())
    line = ProcessingLine.objects.get(code="L1")
    assert (line.name, line.extraction_system, line.is_active) == ("Linea 1", "", True)
    cold = thresholds.in_force(thresholds.COLD_EXTRACTION_MAX_C)
    assert (cold.value, cold.unit, cold.period, cold.valid_from) == (D("27.0000"), "CELSIUS", "operation", date(2022, 11, 24))
    assert "2022/2104" in cold.source_title and cold.source_url.startswith("https://eur-lex.europa.eu/")
    assert thresholds.value(thresholds.COLD_EXTRACTION_MAX_C, on=date(2022, 11, 24)) == D("27")
    with pytest.raises(thresholds.ThresholdMissing):
        thresholds.value(thresholds.COLD_EXTRACTION_MAX_C, on=date(2022, 11, 23))
    for code, value, unit in ((thresholds.SPREADING_AV_TRADITIONAL_M3_HA, "50", "M3_HA"),
                              (thresholds.SPREADING_AV_CONTINUOUS_M3_HA, "80", "M3_HA"),
                              (thresholds.SPREADING_NOTICE_LEAD_DAYS, "30", "DAYS"), (thresholds.AV_STORAGE_MAX_DAYS, "30", "DAYS"),
                              (thresholds.INVOICE_ISSUE_DAYS, "12", "DAYS"), (thresholds.DEFERRED_INVOICE_DAY, "15", "DAYS"),
                              (thresholds.BOLLO_THRESHOLD, "77.47", "EUR"), (thresholds.BOLLO_AMOUNT, "2.00", "EUR")):
        row = thresholds.in_force(code)
        assert (row.value, row.unit) == (D(value), unit), code
        assert row.source_title and row.source_url.startswith("https://"), code
    assert thresholds.in_force(thresholds.SPREADING_AV_CONTINUOUS_M3_HA).period == "year"
    with pytest.raises(thresholds.ThresholdMissing):  # named, not seeded: the commercialista's
        thresholds.value(thresholds.AGRI_COMPENSATION_OLIVE_OIL)
    assert thresholds.AGRI_COMPENSATION_OLIVE_OIL not in thresholds.CODES
    assert set(thresholds.WAVE_G_CODES) <= set(thresholds.CODES)


@pytest.mark.django_db
def test_the_seeded_table_a_proposes_the_categories_of_the_opinion():
    _reseed()
    rows = {(row.parameter, row.category): row for row in OilQualityLimit.objects.filter(valid_from=date(2022, 11, 24))}
    assert len(rows) == 17
    # fix round of wave G (Q-1): the decimals the table prints (note a): ΔK "≤ 0,01", the virgin's and the
    # lampante's acidity "2,0"
    expected = {
        ("free_acidity", "evo"): ("lte", "0.800", 2), ("peroxide_value", "evo"): ("lte", "20.000", 1),
        ("k232", "evo"): ("lte", "2.500", 2), ("k_ext", "evo"): ("lte", "0.220", 2), ("delta_k", "evo"): ("lte", "0.010", 2),
        ("median_defect", "evo"): ("eq", "0.000", 1), ("median_fruity", "evo"): ("gt", "0.000", 1),
        ("ethyl_esters", "evo"): ("lte", "35.000", 0), ("free_acidity", "virgin"): ("lte", "2.000", 1),
        ("peroxide_value", "virgin"): ("lte", "20.000", 1), ("k232", "virgin"): ("lte", "2.600", 2),
        ("k_ext", "virgin"): ("lte", "0.250", 2), ("delta_k", "virgin"): ("lte", "0.010", 2),
        ("median_defect", "virgin"): ("lte", "3.500", 1), ("median_fruity", "virgin"): ("gt", "0.000", 1),
        ("free_acidity", "lampante"): ("gt", "2.000", 1), ("median_defect", "lampante"): ("gt", "3.500", 1),
    }
    assert {key: (row.comparison, str(row.value), row.decimals) for key, row in rows.items()} == expected
    assert all(row.verified for row in rows.values())  # note 3 read in the text of 2026/2358 (Q-6)
    assert "Nota 3" in rows[("median_defect", "lampante")].notes
    assert not OilQualityLimit.objects.filter(parameter="waxes", valid_from=date(2022, 11, 24)).exists()  # table B
    assert all("2022/2104" in row.source and row.valid_to == date(2026, 10, 23) for row in rows.values())
    # Q-6: from 24/10/2026 the annex I of Reg. delegato UE 2026/2358, the same values and the waxes (purity)
    current = {(row.parameter, row.category): row for row in OilQualityLimit.objects.filter(valid_from=date(2026, 10, 24))}
    assert len(current) == 20
    assert {key: (row.comparison, str(row.value), row.decimals) for key, row in current.items() if key in rows} == expected
    assert {key: (row.comparison, str(row.value), row.decimals) for key, row in current.items() if key not in rows} == {
        ("waxes", "evo"): ("lte", "150.000", 0), ("waxes", "virgin"): ("lte", "150.000", 0),
        ("waxes_c40_c46", "lampante"): ("lte", "300.000", 0)}
    assert all("2026/2358" in row.source and row.valid_to is None and row.verified for row in current.values())


@pytest.mark.django_db
def test_the_seeded_pomace_codes_rule_sets_series_and_registers():
    _reseed()
    codes = {row.code: row for row in SianOperationCode.objects.filter(code__in=G_CODES | TG_CODES)}
    assert set(codes) == G_CODES | TG_CODES
    assert all(row.unit == "kg" and not row.verified and not row.requires_tank and row.valid_from == date(2014, 1, 1)
               for row in codes.values())
    assert {code for code, row in codes.items() if row.third_party} == TG_CODES
    assert {code for code, row in codes.items() if row.valid_to is not None} == {"G8", "TG8"}
    assert codes["G8"].valid_to == codes["G8"].valid_from  # out of force: the pomace extraction plant's
    assert {code for code, row in codes.items() if row.requires_document} == {"G3", "G4", "G5", "TG3", "TG4", "TG5"}
    assert codes["G9"].description == "Scarico sansa non destinata alla produzione di olio"
    assert "§8.12.2, p. 74" in codes["G3"].source and "§8.13.12, pp. 81-82" in codes["TG3"].source
    national = SpreadingRuleSet.objects.get(region="national")
    assert (national.av_traditional_m3_ha, national.av_continuous_m3_ha, national.av_mixed_m3_ha,
            national.wet_pomace_traditional_m3_ha, national.wet_pomace_continuous_m3_ha, national.notice_lead_days,
            national.storage_max_days, national.year_mode, national.verified) == (
        D("50.000"), D("80.000"), D("50.000"), None, None, 30, 30, "rolling_365", False)
    campania = SpreadingRuleSet.objects.get(region="campania")
    assert (campania.wet_pomace_traditional_m3_ha, campania.wet_pomace_continuous_m3_ha, campania.year_mode,
            campania.year_start_month, campania.year_start_day) == (D("10.000"), D("15.000"), "fixed", 9, 1)
    assert spreading.rule_set_in_force("national") == national
    series = {row.code: row for row in EInvoiceSeries.objects.filter(code__in=["A", "AF"])}
    assert (series["A"].self_invoice, series["A"].document_types, series["AF"].self_invoice, series["AF"].document_types) == (
        False, ["TD01", "TD02", "TD04", "TD24"], True, ["TD01"])
    registers = list(HaccpRegisterType.objects.filter(code__in=[row[0] for row in SEED_HACCP.REGISTERS]).order_by("position"))
    assert [row.code for row in registers] == [row[0] for row in SEED_HACCP.REGISTERS]
    assert {row.code for row in registers if row.is_active} == {
        "self_control_plan", "training", "drinking_water", "pest_control", "non_conformity"}
    assert {row.code for row in registers if row.obligation == "obligation"} == {row.code for row in registers if row.is_active}
    assert not any(row.verified or row.expected_frequency_days for row in registers)


# --- migrations ---------------------------------------------------------------------------------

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


# --- wipe ----------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_the_wipe_removes_the_wave_g_data_children_first(client, settings):
    settings.ENABLE_DEBUG_ENDPOINTS = True
    _reseed()
    line = ProcessingLineFactory()
    reading = MillingTemperatureReadingFactory(line=line)
    analysis = OilAnalysisFactory(certificate=ProtectedFileFactory(), sample__ticket=reading.milling_batch.ticket,
                                  sample__milling_batch=reading.milling_batch)
    OilClassification.objects.create(tank=analysis.sample.tank, owner=analysis.sample.owner, classified_on=timezone.localdate(),
                                     category_from="pending", category_to="evo", kg=D("500.00"), reason="Analisi",
                                     analysis=analysis)
    OilSampleFactory(tank=None, owner=None, bottling_run=BottlingRunFactory())
    production = PomaceMovementFactory()
    PomaceMovementFactory(kind="reversal", direction=-1, reverses=production)
    PomaceMovementFactory(exit=True, weighing=WeighingFactory(), delivery_note=DeliveryNoteFactory(kind="pomace"),
                          fiscal_document=FiscalDocumentFactory(), fir_file=ProtectedFileFactory(kind="fir"))
    PomaceMovementFactory(kind="loss", direction=-1, ticket=None, inventory=PomaceInventoryFactory(report_file=ProtectedFileFactory()))
    container = VegetationWaterContainerFactory()
    water = VegetationWaterMovementFactory(container=container, ticket=QueueTicketFactory())
    VegetationWaterMovementFactory(container=container, kind="reversal", direction=-1, reverses=water)
    spread = VegetationWaterMovementFactory(container=container, kind="spreading", direction=-1)
    event = SpreadingEventFactory(container=container, water_movement=spread,
                                  notice__report_file=ProtectedFileFactory(kind="technical_report"))
    SpreadingNoticePlotFactory(notice=event.notice, parcel=event.parcel)
    ReconciliationItemFactory(vegetation_water_container=container)
    invoice = EInvoiceFactory(generated=True)
    EInvoiceLineFactory(einvoice=invoice, ticket=QueueTicketFactory(), charge=PartitaChargeFactory(),
                        delivery_note=DeliveryNoteFactory())
    EInvoiceReceiptFactory(einvoice=invoice)
    EInvoiceFactory(document_type="TD04", corrects=invoice, customer=invoice.customer)
    sale = FiscalDocumentFactory(rt_document_kind="sale")
    FiscalDocumentFactory(rt_document_kind="void", rt_original=sale)
    nc = NonConformityFactory()
    nc.tanks.add(StorageTankFactory())
    nc.bottling_runs.add(BottlingRunFactory())
    HaccpEntryFactory(non_conformity=nc, tank=StorageTankFactory(), attachment=ProtectedFileFactory())
    ComplianceDocumentFactory(file=ProtectedFileFactory(), register_type=HaccpRegisterType.objects.get(code="training"))
    SianOperationFactory(code=SianOperationCode.objects.get(code="G3", valid_from=date(2014, 1, 1)), pomace_kg=D("10.00"))
    lab, panel, limit = LaboratoryFactory(), TastingPanelFactory(), OilQualityLimitFactory()
    rule_set, register, series = SpreadingRuleSetFactory(), HaccpRegisterTypeFactory(), EInvoiceSeriesFactory()
    regime, nature, reference = FiscalRegimeCodeFactory(), VatNatureCodeFactory(), TaxLegalReferenceFactory()
    client.force_login(UserFactory(role="superuser"))

    assert client.post("/api/v1/debug/reset-production-clean/").status_code == 200

    from oilmill import models

    for name in ("EInvoice", "EInvoiceLine", "EInvoiceReceipt", "SpreadingEvent", "SpreadingNotice", "SpreadingNoticePlot",
                 "SpreadingParcel", "VegetationWaterMovement", "VegetationWaterContainer", "PomaceMovement",
                 "PomaceInventory", "HaccpEntry", "NonConformity", "ComplianceDocument", "MillingTemperatureReading",
                 "OilAnalysis", "OilSample", "OilClassification", "ProtectedFile", "FiscalDocument", "SianOperation",
                 "ReconciliationItem", "DeliveryNote", "MillingBatch", "QueueTicket", "Customer", "StorageTank"):
        assert not getattr(models, name).objects.exists(), name
    # reference data and configuration stay
    for kept in (line, lab, panel, limit, rule_set, register, series, regime, nature, reference):
        assert type(kept).objects.filter(pk=kept.pk).exists(), type(kept).__name__
    assert ProcessingLine.objects.filter(code="L1").exists() and HaccpRegisterType.objects.filter(code="training").exists()
    assert SpreadingRuleSet.objects.filter(region="national").exists() and EInvoiceSeries.objects.filter(code="AF").exists()


# --- seams ---------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_the_milling_hooks_run_before_the_sian_draft(monkeypatch):
    from oilmill.services import queue

    AdminPolicyFactory(oil_edit_lock="delivery")
    calls = []
    for module, name in ((quality, "quality"), (pomace, "pomace"), (sian_hooks, "sian")):
        for hook in ("on_milling_completed", "on_milling_reopened"):
            original = getattr(module, hook)

            def recorder(batch, *, actor, _name=name, _hook=hook, _original=original):
                calls.append((_name, _hook, batch.pk, actor.pk))
                return _original(batch, actor=actor)

            monkeypatch.setattr(module, hook, recorder)
    actor = UserFactory(role="office")
    batch = MillingBatchFactory()
    queue.transition(batch.ticket_id, QueueTicket.STATUS_COMPLETED, actor=actor, oil_kg=D("48.00"))
    assert calls == [("quality", "on_milling_completed", batch.pk, actor.pk), ("pomace", "on_milling_completed", batch.pk, actor.pk),
                     ("sian", "on_milling_completed", batch.pk, actor.pk)]
    calls.clear()
    queue.transition(batch.ticket_id, QueueTicket.STATUS_MILLING, actor=actor)
    assert calls == [("quality", "on_milling_reopened", batch.pk, actor.pk), ("pomace", "on_milling_reopened", batch.pk, actor.pk),
                     ("sian", "on_milling_reopened", batch.pk, actor.pk)]
    calls.clear()
    # the tablet's advance completes the running milling the same way
    queue.advance(actor=actor, oil_kg=D("50.00"))
    assert [(name, hook) for name, hook, *_ in calls] == [
        ("quality", "on_milling_completed"), ("pomace", "on_milling_completed"), ("sian", "on_milling_completed")]
    # WG-Q: no reading, so not eligible to the "a freddo" (test_quality_cold.py); the mill's only active line is stored
    from oilmill.models import ProcessingLine

    batch.refresh_from_db()
    assert (batch.cold_status, batch.cold_max_c, batch.line_id) == ("not_eligible", None, ProcessingLine.for_batch(None).id)
    assert "no_readings" in batch.cold_reasons
    assert not PomaceMovement.objects.exists()


@pytest.mark.django_db
def test_the_wave_g_placeholders_are_neutral():
    _reseed()
    analysis = OilAnalysisFactory()
    assert quality.category_for(analysis)["category"] == "evo"  # WG-Q: the factory's values are within table A
    assert quality.on_milling_completed(MillingBatchFactory(), actor=None) is None
    assert pomace.on_milling_completed(MillingBatchFactory(), actor=None) is None
    assert set(pomace.ESTIMATES) == {"press", "centrifuge_2ph", "centrifuge_3ph", "centrifuge_2_5ph"}
    assert pomace.ESTIMATES["centrifuge_3ph"] == (D("1.000"), D("0.550"))  # S-07: r = 1.00
    assert spreading.detect_items() == [] and haccp.document_alerts() == []
    # WG-F registered its manual adapter (the default of the policy); an unknown name has none
    assert set(einvoicing.ADAPTERS) == {"manual_xml_v1"} and einvoicing.adapter().name == "manual_xml_v1"
    assert einvoicing.adapter("nope") is None
    adapter = einvoicing.EInvoiceAdapter()
    for method, argument in (("build", None), ("validate", b""), ("submit", None), ("import_receipt", None)):
        with pytest.raises(NotImplementedError):
            getattr(adapter, method)(argument)
    assert adapter.fetch_receipts() == []
    assert milling_hooks.on_milling_completed(MillingBatchFactory(), actor=None) is None


def test_the_wave_g_view_modules_are_mounted():
    from django.urls import resolve

    from config import urls

    for module, section in (("quality", "quality"), ("pomace", "spreading"), ("einvoicing", "einvoicing"), ("haccp", "haccp")):
        assert module in urls.FEATURE_URL_MODULES
        patterns = importlib.import_module(f"oilmill.views.{module}").urlpatterns
        assert isinstance(patterns, list)
        assert resolve(f"/api/v1/admin-policy/{section}/").url_name == f"admin-policy-{section}"
    assert resolve("/api/v1/admin-policy/byproducts/").url_name == "admin-policy-byproducts"
    for module in ("quality", "pomace", "spreading", "haccp", "einvoicing", "archive", "milling_hooks", "policy_sections"):
        importlib.import_module(f"oilmill.services.{module}")
    for module in ("archive", "policy_sections"):
        assert not hasattr(importlib.import_module(f"oilmill.views.{module}"), "urlpatterns")  # helpers, not URL modules
