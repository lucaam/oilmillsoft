"""The labels: the articles, the texts (never seeded, unverified until confirmed), the templates
(versioned), the composition with its refusals and warnings (mandatory statements, organic logo, maxima at
the TMC, figures of the quantity), the legibility from the font's metric, the prints frozen in their
snapshot, the lots of third parties, the permissions by role."""

import struct
import threading
from datetime import date, timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import close_old_connections, connection
from django.test import Client
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AppConfiguration,
    AuditEvent,
    BottlingRun,
    CategoryLabelText,
    DopCertification,
    LabelPrint,
    LabelTemplate,
    OriginLabelText,
    ProductArticle,
    ProtectedFile,
    SianOperationCode,
)
from oilmill.services import bottling, labels, pdf
from oilmill.tests.bottling_helpers import ROLES, STAFF, criteria_lot, login, patch, post
from oilmill.tests.factories import (
    LaboratoryFactory,
    OilAnalysisFactory,
    OilSampleFactory,
    PackagingFormatFactory,
    PriceListFactory,
    SianOperationFactory,
    TastingPanelFactory,
)
from oilmill.tests.label_helpers import (
    ARTICLES,
    CATEGORY_TEXTS,
    COLD,
    ORIGIN_TEXTS,
    POLICY,
    PREVIEW,
    PRINTS,
    TEMPLATES,
    D,
    R,
    article,
    bomb_png,
    mill_data,
    mill_lot,
    mill_oil,
    organic_logo,
    png_bytes,
    print_body,
    ready,
    template,
    texts,
    three_quarter,
)

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def plain_pdf(monkeypatch):
    monkeypatch.setattr(pdf, "PAGE_COMPRESSION", 0)  # the text of the page readable in the bytes


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin():
    return login(Client(), R.ROLE_ADMIN)  # its own session: a test may use the office's too


def _compose(run, fmt, item, layout, **options):
    run = BottlingRun.objects.prefetch_related("lines__format").select_related("owner").get(pk=run.pk)
    return labels.compose(run, fmt, item, layout, **options)


def _refused(call, status, code):
    with pytest.raises(labels.LabelError) as refused:
        call()
    assert (refused.value.status, refused.value.code) == (status, code), refused.value.as_dict()
    return refused.value


def _lines(content, panel=None):
    panels = [panel] if panel else ["front", "back"]
    return [line for name in panels for block in content["panels"][name] for line in block["lines"]]


def _codes(warnings):
    return {warning["code"] for warning in warnings}


# --- E-01: the TMC ----------------------------------------------------------------------------------


def test_e01_the_proposed_tmc_is_the_bottling_day_plus_18_months_and_prints_with_the_campaign():
    assert bottling.tmc_proposal(date(2026, 11, 20)) == date(2028, 5, 20)
    assert bottling.add_months(date(2026, 1, 31), 1) == date(2026, 2, 28)  # the day clamped to the month
    run, fmt, item, layout = ready(best_before="2028-05-20", harvest_campaign="2026/2027")
    content, _warnings = _compose(run, fmt, item, layout)
    back = _lines(content, "back")
    assert back.index("Campagna di raccolta 2026/2027") + 1 == back.index("Da consumarsi preferibilmente entro il 20/05/2028")
    # without the campaign (a lot not all of one harvest): no line
    other, _w, _f = mill_lot(fmt=fmt, best_before="2028-05-20")
    content, _warnings = _compose(other, fmt, item, layout)
    assert not [line for line in _lines(content) if line.startswith("Campagna di raccolta")]
    assert "Da consumarsi preferibilmente entro il 20/05/2028" in _lines(content)
    # "entro fine" when the day is not said (L. 9/2013 art. 7 c. 1)
    content, _warnings = _compose(other, fmt, item, layout, best_before_style="month")
    assert "Da consumarsi preferibilmente entro fine 05/2028" in _lines(content)


def test_the_tmc_proposal_endpoint_follows_the_policy(office):
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(tmc_default_months=12, tmc_warning_months=20)
    body = office.get("/api/v1/labels/tmc-proposal/", {"performed_on": "2026-11-20"}).json()
    assert body == {"performed_on": "2026-11-20", "best_before": "2027-11-20", "tmc_default_months": 12, "tmc_warning_months": 20,
                    "warning_after": "2028-07-20"}
    assert office.get("/api/v1/labels/tmc-proposal/", {"performed_on": "20/11/2026"}).json()["code"] == "invalid_date"


@pytest.mark.parametrize(("value", "expected"), [
    (None, None), ("", None), (date(2026, 11, 20), date(2026, 11, 20)), (" 2026-11-20 ", date(2026, 11, 20)),
    ("20261120", date(2026, 11, 20)), ("2099-01-31", date(2099, 1, 31)),
])
def test_a_day_of_the_labels_is_an_iso_date_and_may_be_in_the_future(value, expected):
    assert labels.parse_day(value, "performed_on") == expected


@pytest.mark.parametrize("value", ["20/11/2026", "2026-1-5", "2026-02-30", "2026-11-20 10:00:00", "domani"])
def test_a_day_of_the_labels_that_is_not_a_zero_padded_iso_date_is_refused(value):
    with pytest.raises(labels.LabelError) as refused:
        labels.parse_day(value, "performed_on")
    assert (refused.value.status, refused.value.code, refused.value.detail, refused.value.extra) == (
        400, "invalid_date", "Indica una data AAAA-MM-GG.", {"field": "performed_on"})


def test_a_tmc_before_the_bottling_day_is_refused_and_beyond_24_months_only_warns():
    storage = mill_oil()
    fmt = three_quarter()
    with pytest.raises(bottling.BottlingError) as refused:
        bottling.record_mill_run(tank_id=storage.id, bulk_kg="8.24", lines=[{"format_id": fmt.id, "units": 12}], category="evo",
                                 best_before=(timezone.localdate() - timedelta(days=1)).isoformat(), actor=None)
    assert (refused.value.status, refused.value.code) == (400, "tmc_before_bottling")
    # E-07: 30 months is allowed (no legal maximum), with the warning tmc_long
    late = bottling.add_months(timezone.localdate(), 30)
    run, warnings, _fmt = mill_lot(storage, kg="8.24", units=12, fmt=fmt, best_before=late.isoformat())
    assert run.best_before == late
    (tmc,) = [warning for warning in warnings if warning["code"] == "tmc_long"]
    assert (tmc["months"], tmc["warning_months"]) == (30, 24)


# --- texts, templates, articles --------------------------------------------------------------------


def test_no_legal_text_is_seeded():
    assert not CategoryLabelText.objects.exists() and not OriginLabelText.objects.exists()
    assert not LabelTemplate.objects.exists()


def test_a_text_is_entered_unverified_confirmed_by_an_admin_and_loses_its_verification_when_it_changes(office, admin):
    created = post(office, CATEGORY_TEXTS, {"category": "evo", "text": "Olio extra vergine di oliva", "source": "Reg. UE 2022/2104"})
    assert created.status_code == 201, created.content
    body = created.json()
    assert (body["verified"], body["category_label"], body["is_active"]) == (False, "Olio extra vergine di oliva", True)
    again = post(office, CATEGORY_TEXTS, {"category": "evo", "text": "Altro"})
    assert (again.status_code, again.json()["code"]) == (409, "label_text_exists")
    url = f"{CATEGORY_TEXTS}{body['id']}/"
    assert patch(office, url, {"verified": True}).status_code == 403  # the confirmation is the ADMINS'
    verified = patch(admin, url, {"verified": True})
    assert verified.status_code == 200 and verified.json()["verified"] is True and verified.json()["verified_by"] == admin.user.username
    changed = patch(office, url, {"text": "Olio extra vergine di oliva, categoria superiore"})
    assert changed.status_code == 200 and changed.json()["verified"] is False and changed.json()["verified_at"] is None
    types = list(AuditEvent.objects.filter(event_type__startswith="label_text.").order_by("id").values_list("event_type", flat=True))
    assert types == ["label_text.created", "label_text.verified", "label_text.updated"]
    assert all("text" not in event.payload for event in AuditEvent.objects.filter(event_type__startswith="label_text."))
    origin = post(office, ORIGIN_TEXTS, {"origin_code": "1", "text": "Prodotto in Italia"})
    assert origin.status_code == 201 and origin.json()["origin_label"] == "Italia"
    wrong = post(office, ORIGIN_TEXTS, {"origin_code": "15", "text": "Altrove"})
    assert wrong.status_code == 400 and wrong.json()["code"] == "invalid_label_text"


@pytest.mark.django_db(transaction=True)
def test_two_simultaneous_active_texts_of_one_category_give_one_text_and_a_409(monkeypatch):
    barrier = threading.Barrier(2)
    original = CategoryLabelText.save

    def save_together(row, *args, **kwargs):
        # both past the check of the active text before either inserts: only the unique index decides
        barrier.wait(timeout=10)
        return original(row, *args, **kwargs)

    monkeypatch.setattr(CategoryLabelText, "save", save_together)
    outcomes, errors = [], []

    def create(text):
        close_old_connections()
        try:
            labels.save_text("category", {"category": "evo", "text": text}, actor=None)
            outcomes.append("created")
        except labels.LabelError as exc:
            outcomes.append((exc.status, exc.code))
        except Exception as exc:  # an IntegrityError left to the caller: a 500
            errors.append(exc)
        finally:
            connection.close()

    threads = [threading.Thread(target=create, args=(text,)) for text in ("Olio extra vergine di oliva", "Altro")]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)

    assert errors == []
    assert sorted(outcomes, key=str) == [(409, "label_text_exists"), "created"]
    assert CategoryLabelText.objects.filter(category="evo", is_active=True).count() == 1


def test_a_template_keeps_the_denomination_on_the_front_and_a_printed_one_changes_into_a_new_version(office):
    refused = post(office, TEMPLATES, {"code": "std", "name": "Standard", "width_mm": "70", "height_mm": "50",
                                       "fields": {"denomination": {"panel": "back", "size_pt": "8"}}})
    assert refused.status_code == 400 and refused.json()["code"] == "invalid_template"
    too_big = post(office, TEMPLATES, {"code": "BIG", "name": "Troppo grande", "width_mm": "200", "height_mm": "50", "margin_mm": "10"})
    assert too_big.status_code == 400 and too_big.json()["code"] == "invalid_template"
    created = post(office, TEMPLATES, {"code": "lbl", "name": "Standard", "width_mm": "70", "height_mm": "50",
                                       "fields": {"origin": {"panel": "front", "size_pt": "9"}}})
    assert created.status_code == 201, created.content
    body = created.json()
    assert (body["code"], body["version"], body["columns"], body["rows"], body["fields"]["origin"]) == (
        "LBL", 1, 2, 5, {"panel": "front", "size_pt": "9.0"})
    taken = post(office, TEMPLATES, {"code": "LBL", "name": "Doppio", "width_mm": "70", "height_mm": "50"})
    assert (taken.status_code, taken.json()["code"]) == (409, "code_taken")
    url = f"{TEMPLATES}{body['id']}/"
    in_place = patch(office, url, {"height_mm": "45"})
    assert in_place.status_code == 200 and (in_place.json()["id"], in_place.json()["version"], in_place.json()["rows"]) == (
        body["id"], 1, 6)
    run, _fmt, item, _layout = ready()
    made = post(office, PRINTS, print_body(run, item, LabelTemplate.objects.get(pk=body["id"]), units=2))
    assert made.status_code == 201, made.content
    new = patch(office, url, {"fields": {"origin": {"panel": "front", "size_pt": "10"}}})
    assert new.status_code == 200 and new.json()["version"] == 2 and new.json()["supersedes_id"] == body["id"]
    assert LabelTemplate.objects.get(pk=body["id"]).is_active is False  # the print still names v1
    assert LabelPrint.objects.get().template_id == body["id"]


def test_articles_validate_their_fields_and_refuse_the_lampante(office):
    fmt = three_quarter()
    lampante = post(office, ARTICLES, {"code": "L1", "name": "Lampante", "category": "lampante", "format_id": fmt.id})
    assert lampante.status_code == 409 and lampante.json()["code"] == "category_not_packageable"
    for body, field in (({"name": "Senza codice", "category": "evo", "format_id": fmt.id}, "code"),
                        ({"code": "E1", "name": "EVO", "category": "evo", "format_id": fmt.id, "ean": "8001234567891"}, "ean"),
                        ({"code": "E1", "name": "EVO", "category": "evo", "format_id": fmt.id, "fbo_mode": "x"}, "fbo_mode"),
                        ({"code": "E1", "name": "EVO", "category": "evo", "format_id": fmt.id, "nutrition_basis": "exempt"},
                         "nutrition_exempt_reason"),
                        ({"code": "E1", "name": "EVO", "category": "evo", "format_id": fmt.id, "nutrition": {"vitamins": "1"}},
                         "nutrition"),
                        ({"code": "E1", "name": "EVO", "category": "evo", "format_id": fmt.id, "claim_cold": "si"}, "claim_cold")):
        answer = post(office, ARTICLES, body)
        assert answer.status_code == 400 and answer.json()["code"] == "invalid_article", (field, answer.content)
        assert answer.json().get("field") == field
    created = post(office, ARTICLES, {"code": "evo075", "name": "Olio del Frantoio", "brand": "Frantoio Prova", "category": "evo",
                                      "format_id": fmt.id, "ean": "8001234567897", "claim_cold": True})
    assert created.status_code == 201, created.content
    body = created.json()
    assert (body["code"], body["format"]["id"], body["ean"], body["claim_cold"]) == ("EVO075", fmt.id, "8001234567897", True)
    assert {"nutrition_missing", "environmental_label_missing"} <= _codes(body["warnings"])
    taken = post(office, ARTICLES, {"code": "EVO075", "name": "Doppio", "category": "evo", "format_id": fmt.id})
    assert taken.status_code == 409 and taken.json()["code"] == "code_taken"
    changed = patch(office, f"{ARTICLES}{body['id']}/", {"is_active": False})
    assert changed.status_code == 200 and changed.json()["is_active"] is False
    event = AuditEvent.objects.get(event_type="product_article.created")
    assert event.actor == office.user and event.payload["code"] == "EVO075" and "name" not in event.payload


def test_an_article_shows_its_finished_product_prices(office):
    item = article(three_quarter(), code="EVO075")
    PriceListFactory(valid_from=timezone.localdate() - timedelta(days=3)).items.create(
        kind="finished_product", code="EVO075", name="EVO 0,75", unit="piece", price_member=D("8.5000"),
        price_non_member=D("9.0000"), vat_rate=D("4.00"), product_article=item)
    (row,) = office.get(ARTICLES).json()["results"]
    assert [(price["code"], price["price_member"], price["price_non_member"], price["vat_rate"]) for price in row["prices"]] == [
        ("EVO075", "8.50", "9.00", "4.00")]


# --- E-02: the legibility from the font's metric ---------------------------------------------------


def _font(tmp_path, *, version, x_height, units_per_em=1000):
    """A minimal font file with a head and an OS/2 table (the metric only)."""
    head = bytearray(54)
    head[18:20] = struct.pack(">H", units_per_em)
    os2 = bytearray(96)
    os2[0:2] = struct.pack(">H", version)
    os2[86:88] = struct.pack(">h", x_height)
    tables = [(b"OS/2", bytes(os2)), (b"head", bytes(head))]
    offset = 12 + 16 * len(tables)
    directory, body = b"", b""
    for tag, data in tables:
        directory += struct.pack(">4sIII", tag, 0, offset + len(body), len(data))
        body += data
    path = tmp_path / f"font-{version}-{x_height}.ttf"
    path.write_bytes(struct.pack(">IHHHH", 0x00010000, len(tables), 0, 0, 0) + directory + body)
    return str(path)


def test_e02_the_least_body_comes_from_the_font_x_height(tmp_path):
    assert labels.min_body_pt(D("0.52"), D("1.20")) == D("6.55")
    assert labels.font_x_height_em(_font(tmp_path, version=4, x_height=520)) == D("0.5200")
    # the print font (DejaVu Sans) has an OS/2 of version 1: the top of its glyph "x" (1120/2048 em)
    assert labels.font_x_height_em(str(pdf.FONT_DIR / "DejaVuSans.ttf")) == D("0.5469")
    legible = labels.legibility()
    assert (legible["threshold_mm"], legible["x_height_em"], legible["min_body_pt"]) == ("1.20", "0.5469", "6.22")


def test_e02_an_origin_below_the_minimum_is_refused_unless_as_big_as_the_denomination(monkeypatch):
    monkeypatch.setattr(labels, "font_x_height_em", lambda path: D("0.52"))
    run, fmt, item, _layout = ready()
    small = template(code="SMALL", fields={"origin": {"panel": "front", "size_pt": "6.0"}})
    refused = _refused(lambda: _compose(run, fmt, item, small), 409, "origin_text_too_small")
    assert (refused.extra["size_pt"], refused.extra["min_body_pt"], refused.extra["x_height_em"]) == ("6.0", "6.55", "0.52")
    ok = template(code="OK", fields={"origin": {"panel": "front", "size_pt": "6.6"}})
    content, _warnings = _compose(run, fmt, item, ok)
    assert content["legibility"]["min_body_pt"] == "6.55"
    same = template(code="SAME", fields={"origin": {"panel": "front", "size_pt": "6.0"}, "denomination": {"panel": "front", "size_pt": "6.0"}})
    content, warnings = _compose(run, fmt, item, same)
    assert "Prodotto in Italia da olive raccolte in Italia" in _lines(content, "front")
    # the denomination under the minimum warns only (Reg. 1169/2011 art. 13 not reread)
    (below,) = [warning for warning in warnings if warning["code"] == "text_below_1169_minimum"]
    assert "denomination" in below["fields"]
    back = template(code="BACK", fields={"origin": {"panel": "back", "size_pt": "9.0"}})
    _refused(lambda: _compose(run, fmt, item, back), 409, "origin_not_front")


# --- E-03…E-06: the statements the lot must support ------------------------------------------------


def test_e03_the_cold_statement_needs_the_flag_of_the_lot():
    run, fmt, _item, layout = ready()
    cold_article = article(fmt, claim_cold=True)
    assert (run.cold_extraction, run.first_cold_pressing) == (False, False)
    _refused(lambda: _compose(run, fmt, cold_article, layout), 409, "cold_claim_not_supported")
    # a tank whose oil came "a freddo" from a centrifuge line: the lot keeps the flag
    cold_run, _warnings, _fmt = mill_lot(mill_oil(cold=COLD), fmt=fmt, best_before=run.best_before.isoformat())
    assert (cold_run.cold_extraction, cold_run.first_cold_pressing) == (True, False)
    content, _warnings = _compose(cold_run, fmt, cold_article, layout)
    assert "Estratto a freddo" in _lines(content, "front") and "Prima spremitura a freddo" not in _lines(content)


def test_the_vintage_statement_needs_the_harvest_campaign():
    run, fmt, _item, layout = ready()
    vintage = article(fmt, claim_vintage=True)
    _refused(lambda: _compose(run, fmt, vintage, layout), 409, "vintage_claim_not_supported")
    BottlingRun.objects.filter(pk=run.pk).update(harvest_campaign="2026/2027")
    content, _warnings = _compose(run, fmt, vintage, layout)
    assert "Raccolta 2026/2027" in _lines(content, "front")


def test_e04_the_acidity_needs_peroxides_waxes_and_the_uv_of_an_analysis():
    run, fmt, _item, layout = ready()
    acid = article(fmt, claim_acidity=True)
    sample = OilSampleFactory(tank=None, owner=None, bottling_run=run, sampled_at=timezone.now())
    OilAnalysisFactory(sample=sample, free_acidity=D("0.25"), peroxide_value=None, waxes=None, k232=None, k_ext=None, k_ext_wavelength="")
    refused = _refused(lambda: _compose(run, fmt, acid, layout), 409, "acidity_claim_incomplete")
    assert refused.extra["missing"] == ["peroxide_value", "waxes", "k232", "k_ext"]
    OilAnalysisFactory(sample=sample, free_acidity=D("0.25"), peroxide_value=D("7.5"), waxes=D("90"), k232=D("1.85"),
                       k_ext=D("0.12"), k_ext_wavelength="270", report_number="RP-77", report_date=timezone.localdate())
    # the domain fix of wave H (A-5, Reg. UE 2022/2104 art. 10 lett. d): the maximum values foreseen at the TMC, the
    # lot's, entered by the user; the analysis stays the evidence and none of them goes below it
    refused = _refused(lambda: _compose(run, fmt, acid, layout), 409, "label_data_missing")
    assert refused.extra["fields"] == ["tmc_max_acidity", "tmc_max_peroxides", "tmc_max_waxes", "tmc_max_k232", "tmc_max_k270"]
    maxima = {"tmc_max_acidity": "0.40", "tmc_max_peroxides": "12.0", "tmc_max_waxes": "150", "tmc_max_k232": "2.20",
              "tmc_max_k270": "0.18"}
    refused = _refused(lambda: labels.update_lot_data(run.id, {**maxima, "tmc_max_acidity": "0.20"}, actor=None), 409,
                       "tmc_max_below_analysis")
    assert (refused.extra["field"], refused.extra["analysis_value"]) == ("tmc_max_acidity", "0.25")
    labels.update_lot_data(run.id, maxima, actor=None)
    content, _warnings = _compose(run, fmt, acid, layout)
    (line,) = [block for block in content["panels"]["back"] if block["field"] == "acidity"][0]["lines"]
    assert line == ("Valori massimi previsti alla data del termine minimo di conservazione: acidità 0,40 %; numero di perossidi "
                    "12,0 meq O2/kg; cere 150 mg/kg; K232 2,20; K270 0,18")
    assert "Rapporto di prova" not in " ".join(_lines(content))


def test_organoleptic_terms_need_a_panel_and_always_warn():
    run, fmt, _item, layout = ready()
    fruity = article(fmt, organoleptic_terms="Fruttato medio, note di carciofo")
    _refused(lambda: _compose(run, fmt, fruity, layout), 409, "organoleptic_claim_not_supported")
    sample = OilSampleFactory(tank=None, owner=None, bottling_run=run, sampled_at=timezone.now())
    OilAnalysisFactory(sample=sample, panel=TastingPanelFactory(), median_fruity=D("4.5"), median_defect=D("0.0"),
                       laboratory=LaboratoryFactory())
    content, warnings = _compose(run, fmt, fruity, layout)
    assert "Fruttato medio, note di carciofo" in _lines(content, "back") and "organoleptic_terms_unverified" in _codes(warnings)


def test_e05_organic_and_dop_only_on_a_lot_that_carries_them():
    run, fmt, _item, layout = ready()
    organic = article(fmt, claim_organic=True, organic_control_code="IT-BIO-009")
    organic_logo(organic)
    organic.refresh_from_db()
    _refused(lambda: _compose(run, fmt, organic, layout), 409, "organic_claim_not_supported")
    no_code = article(fmt, claim_organic=True)
    # the domain fix of wave H (A-4, Reg. UE 2018/848 art. 32): the EU logo is required with the code
    assert _refused(lambda: _compose(run, fmt, no_code, layout), 409, "label_data_missing").extra["fields"] == [
        "organic_control_code", "organic_logo"]
    BottlingRun.objects.filter(pk=run.pk).update(is_organic=True)
    content, _warnings = _compose(run, fmt, organic, layout)
    assert "Biologico" in _lines(content, "front")
    (block,) = [block for block in content["panels"]["front"] if block["field"] == "organic"]
    # the code and the place of farming (from the lot's origin "1") in the same visual field as the logo
    assert block["lines"] == ["IT-BIO-009", "Agricoltura Italia"] and block["image"]["file_id"] == organic.organic_logo_id
    OriginLabelText.objects.create(origin_code="3", text="Miscela di oli di oliva comunitari", verified=True, verified_at=timezone.now())
    BottlingRun.objects.filter(pk=run.pk).update(origin_code="3")
    content, _warnings = _compose(run, fmt, organic, layout)
    assert [block for block in content["panels"]["front"] if block["field"] == "organic"][0]["lines"][1] == "Agricoltura UE"
    BottlingRun.objects.filter(pk=run.pk).update(origin_code="1")
    # DOP: "atto a divenire" until the C9 of its oil is registered (guida v6 p. 104)
    dop = article(fmt, claim_dop=True)
    BottlingRun.objects.filter(pk=run.pk).update(certification="dop", certification_name="Terra di Bari", origin_code="13")
    OriginLabelText.objects.create(origin_code="13", text="DOP Terra di Bari", verified=True, verified_at=timezone.now())
    _refused(lambda: _compose(run, fmt, dop, layout), 409, "dop_claim_not_certified")
    # the domain fix of wave H (A-2): a C9 line alone does not certify; the certification of the tank's oil after
    # its last load and before the bottling does (test_sian_qualifications.py records it through the service)
    c9 = SianOperationCode.objects.filter(code="C9").first()  # seeded by 0111 (H0-5)
    SianOperationFactory(code=c9, source_key="manual:" + "c" * 32, status="confirmed", tank=run.tank, operation_date=run.performed_on,
                         customer=None, is_third_party=False, olives_kg=None, oil_kg=D("100.00"))
    _refused(lambda: _compose(run, fmt, dop, layout), 409, "dop_claim_not_certified")
    DopCertification.objects.create(tank=run.tank, certified_at=run.performed_at - timedelta(days=1), kg=D("100.00"),
                                    certification="dop", certification_name="Terra di Bari", certificate_number="C-1",
                                    certificate_date=run.performed_on - timedelta(days=1), certifying_body="OdC")
    content, _warnings = _compose(run, fmt, dop, layout)
    assert "DOP Terra di Bari" in _lines(content, "front")


def test_e06_an_article_without_texts_is_refused_and_unverified_texts_only_warn():
    mill_data()
    run, _warnings, fmt = mill_lot(best_before=(timezone.localdate() + timedelta(days=500)).isoformat())
    item, layout = article(fmt), template()
    refused = _refused(lambda: _compose(run, fmt, item, layout), 409, "label_data_missing")
    assert refused.extra["fields"] == ["category_text", "origin_text"]
    category_text, origin_text = texts(verified=False)
    content, warnings = _compose(run, fmt, item, layout)
    (unverified,) = [warning for warning in warnings if warning["code"] == "label_text_unverified"]
    assert unverified["texts"] == ["category_text", "origin_text"]
    assert set(unverified["text_ids"]) == {category_text.id, origin_text.id}
    assert category_text.text in _lines(content, "front")


def test_the_data_of_the_label_are_required():
    run, fmt, item, layout = ready()
    BottlingRun.objects.filter(pk=run.pk).update(best_before=None)
    assert _refused(lambda: _compose(run, fmt, item, layout), 409, "label_data_missing").extra["fields"] == ["best_before"]
    BottlingRun.objects.filter(pk=run.pk).update(best_before=timezone.localdate() + timedelta(days=400), category="pending")
    assert _refused(lambda: _compose(run, fmt, item, layout), 409, "label_data_missing").extra["fields"] == ["category"]
    BottlingRun.objects.filter(pk=run.pk).update(category="virgin")
    _refused(lambda: _compose(run, fmt, item, layout), 409, "article_category_mismatch")
    BottlingRun.objects.filter(pk=run.pk).update(category="lampante")
    _refused(lambda: _compose(run, fmt, item, layout), 409, "category_not_packageable")
    BottlingRun.objects.filter(pk=run.pk).update(category="evo")
    mill_data(legal_name="")
    assert _refused(lambda: _compose(run, fmt, item, layout), 409, "label_data_missing").extra["fields"] == ["fbo"]
    mill_data()
    other = article(PackagingFormatFactory(capacity_liters=D("0.500"), kind="bottle"))
    _refused(lambda: _compose(run, other.format, other, layout), 409, "article_format_mismatch")
    ProductArticle.objects.filter(pk=item.pk).update(is_active=False)
    _refused(lambda: _compose(run, fmt, ProductArticle.objects.get(pk=item.pk), layout), 409, "article_inactive")
    BottlingRun.objects.filter(pk=run.pk).update(reversed_at=timezone.now())
    _refused(lambda: _compose(run, fmt, item, layout), 409, "lot_reversed")


def test_the_optional_data_only_warn():
    run, fmt, _item, layout = ready()
    bare = article(fmt, nutrition_basis="", nutrition={})
    _content, warnings = _compose(run, fmt, bare, layout)
    assert {"nutrition_missing", "environmental_label_missing"} <= _codes(warnings)
    exempt = article(fmt, nutrition_basis="exempt", nutrition_exempt_reason="Allegato V punto 19 (da verificare)")
    _content, warnings = _compose(run, fmt, exempt, layout)
    assert "nutrition_exempt_declared" in _codes(warnings) and "nutrition_missing" not in _codes(warnings)
    fmt.environmental_label = [{"component": "Bottiglia", "material_code": "GL 70", "disposal": "Raccolta vetro"}]
    fmt.save()
    content, warnings = _compose(run, fmt, article(fmt), layout)
    assert "environmental_label_missing" not in _codes(warnings)
    assert "Bottiglia - GL 70 - Raccolta vetro" in _lines(content, "back")
    assert any(line.startswith("Dichiarazione nutrizionale per 100 ml: Energia 3404,0 kJ; 828,0 kcal; Grassi 92,00 g")
               for line in _lines(content, "back"))
    assert "label_text_unverified" not in _codes(warnings)


# --- E-11: catering, third parties, the audit without names ---------------------------------------


def test_e11_a_catering_format_without_the_anti_refill_closure_warns(admin):
    catering = PackagingFormatFactory(code="LAT10R", capacity_liters=D("10.000"), for_catering=True)
    row = admin.get(f"/api/v1/packaging-formats/{catering.id}/").json()
    assert row["warnings"] == [{"code": "catering_closure_missing", "severity": "warning"}] and row["anti_refill_closure"] is False
    fixed = patch(admin, f"/api/v1/packaging-formats/{catering.id}/", {
        "anti_refill_closure": True, "environmental_label": [{"component": "Latta", "material_code": "FE 40", "disposal": "Metalli"}]})
    assert fixed.status_code == 200, fixed.content
    assert (fixed.json()["warnings"], fixed.json()["environmental_label"][0]["material_code"]) == ([], "FE 40")
    bad = patch(admin, f"/api/v1/packaging-formats/{catering.id}/", {"environmental_label": [{"component": "Latta"}]})
    assert bad.status_code == 400 and bad.json()["code"] == "invalid_format"
    run, fmt, item, layout = ready()
    fmt.for_catering = True
    fmt.save()
    _content, warnings = _compose(run, fmt, item, layout)
    assert "catering_closure_missing" in _codes(warnings)


def test_a_third_party_lot_prints_only_lot_tmc_and_campaign_by_default(office):
    customer, _storage, _order, run, five, _one = criteria_lot(bottles=0, best_before=(timezone.localdate() + timedelta(days=500)).isoformat(),
                                                               harvest_campaign="2026/2027")
    layout = template()
    made = post(office, PRINTS, print_body(run, layout=layout, units=29))
    assert made.status_code == 201, made.content
    content = made.json()["print"]["content"]
    assert (content["mode"], content["article"], content["panels"]["back"]) == ("lot_only", None, [])
    assert _lines(content) == [run.lot_code, "Campagna di raccolta 2026/2027",
                               f"Da consumarsi preferibilmente entro il {run.best_before:%d/%m/%Y}"]
    # the full label with the customer as the operator: a warning (Q-H-ICQRF-9), the name on the label only
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(third_party_label_mode="full")
    mill_data()
    texts(verified=True)
    customer.full_name = "Maria Rossi"
    customer.address = "Via Roma 1"
    customer.city = "Corato"
    customer.save()
    item = article(five, fbo_mode="packed_for")
    made = post(office, PRINTS, print_body(run, item, layout, units=29))
    assert made.status_code == 201, made.content
    assert "fbo_is_customer" in _codes(made.json()["warnings"])
    assert any("per Maria Rossi" in line for line in _lines(made.json()["print"]["content"], "back"))
    for event in AuditEvent.objects.filter(event_type__startswith="labels."):
        assert "Maria" not in str(event.payload) and "Rossi" not in str(event.payload)


def test_a_lot_bottled_without_its_tmc_gets_it_until_its_first_print(office):
    _customer, _storage, _order, run, _five, _one = criteria_lot(bottles=0)
    layout = template()
    refused = post(office, PRINTS, print_body(run, layout=layout, units=29))
    assert (refused.status_code, refused.json()["code"], refused.json()["fields"]) == (409, "label_data_missing", ["best_before"])
    url = f"/api/v1/labels/lots/{run.id}/label-data/"
    tmc = (timezone.localdate() + timedelta(days=500)).isoformat()
    for bad, code in (("2026-02-30", "invalid_best_before"), (None, "invalid_best_before"),
                      (timezone.localdate().isoformat(), "invalid_best_before"),
                      ((timezone.localdate() - timedelta(days=1)).isoformat(), "tmc_before_bottling")):
        answer = patch(office, url, {"best_before": bad})
        assert (answer.status_code, answer.json()["code"], answer.json()["field"]) == (400, code, "best_before"), bad
    saved = patch(office, url, {"best_before": tmc})
    assert (saved.status_code, saved.json()["best_before"]) == (200, tmc)
    assert BottlingRun.objects.get(pk=run.pk).best_before.isoformat() == tmc
    event = AuditEvent.objects.get(event_type="labels.lot_data_updated")
    assert (event.payload["fields"], event.before["best_before"], event.after["best_before"]) == (["best_before"], None, tmc)
    made = post(office, PRINTS, print_body(run, layout=layout, units=29))
    assert made.status_code == 201, made.content
    # printed: the TMC on the labels stays the lot's
    later = patch(office, url, {"best_before": (timezone.localdate() + timedelta(days=400)).isoformat()})
    assert (later.status_code, later.json()["code"], later.json()["run_id"]) == (409, "lot_has_prints", run.id)
    assert BottlingRun.objects.get(pk=run.pk).best_before.isoformat() == tmc


# --- E-08: prints and reprints ---------------------------------------------------------------------


def test_e08_a_reprint_is_identical_after_the_article_and_its_texts_changed(office):
    run, fmt, item, layout = ready()
    preview = post(office, PREVIEW, print_body(run, item, layout, spare=4))
    assert preview.status_code == 200, preview.content
    assert preview.json()["counts"] == {"units": 120, "spare": 4, "labels": 124, "grid": [2, 5]}
    assert not LabelPrint.objects.exists()  # a preview saves nothing
    made = post(office, PRINTS, print_body(run, item, layout, units=10, spare=2))
    assert made.status_code == 201, made.content
    printed = made.json()["print"]
    assert (printed["units"], printed["spare"], printed["labels"], printed["print_count"]) == (10, 2, 12, 0)
    first = post(office, f"{PRINTS}{printed['id']}/pdf/")
    assert first.status_code == 200 and first["Content-Type"] == "application/pdf"
    assert first["Cache-Control"] == "no-store" and first["X-Content-Type-Options"] == "nosniff"
    assert first["Content-Disposition"].startswith("inline; filename=")
    assert b"Prodotto in Italia" in first.content and run.lot_code.encode() in first.content
    ProductArticle.objects.filter(pk=item.pk).update(name="Nome cambiato")
    CategoryLabelText.objects.update(text="Testo cambiato")
    BottlingRun.objects.filter(pk=run.pk).update(best_before=run.best_before + timedelta(days=30))
    second = post(office, f"{PRINTS}{printed['id']}/pdf/")
    assert second.content == first.content and second["X-Print-Count"] == "2"
    events = AuditEvent.objects.filter(event_type="labels.pdf_generated").order_by("id")
    assert [event.payload["print_count"] for event in events] == [1, 2]
    printed_event = AuditEvent.objects.get(event_type="labels.printed")
    assert printed_event.actor == office.user and printed_event.payload["lot_code"] == run.lot_code
    listed = office.get(PRINTS, {"run_id": run.id}).json()["results"]
    assert [row["id"] for row in listed] == [printed["id"]] and "content" not in listed[0]


def test_a_print_validates_its_body(office):
    run, fmt, item, layout = ready()
    for body, code in (({"article_id": item.id, "template_id": layout.id}, "invalid_print"),
                       (print_body(run, item), "invalid_print"),
                       (print_body(run, item, layout, units=0), "invalid_print"),
                       (print_body(run, item, layout, units=6000), "invalid_print"),
                       (print_body(run, item, layout, best_before_style="year"), "invalid_print"),
                       (print_body(run, None, layout), "article_required")):
        answer = post(office, PRINTS, body)
        assert answer.status_code == 400 and answer.json()["code"] == code, (body, answer.content)


@pytest.mark.parametrize("role", ROLES)
def test_the_labels_api_by_role(role):
    run, fmt, item, layout = ready()
    client = login(Client(), role)
    staff = role in STAFF
    assert client.get(ARTICLES).status_code == (200 if staff else 403)
    assert post(client, ARTICLES, {"code": f"A{role}", "name": "Articolo", "category": "evo", "format_id": fmt.id}).status_code == (
        201 if staff else 403)
    assert post(client, PREVIEW, print_body(run, item, layout)).status_code == (200 if staff else 403)
    assert post(client, PRINTS, print_body(run, item, layout, units=1)).status_code == (201 if staff else 403)
    assert client.get(TEMPLATES).status_code == (200 if staff else 403)
    assert client.get(POLICY).status_code == (200 if staff else 403)
    allowed = 200 if role in (R.ROLE_SUPERUSER, R.ROLE_ADMIN) else 403
    assert patch(client, POLICY, {"tmc_default_months": 20}).status_code == allowed


def test_anonymous_users_are_refused():
    client = Client()
    for url in (ARTICLES, TEMPLATES, PRINTS, CATEGORY_TEXTS, "/api/v1/labels/legibility/", "/api/v1/finished-goods/stock/"):
        assert client.get(url).status_code in (401, 403), url


def test_the_labels_policy_section(admin):
    body = admin.get(POLICY).json()
    assert (body["tmc_default_months"], body["tmc_warning_months"], body["third_party_label_mode"]) == (18, 24, "lot_only")
    refused = patch(admin, POLICY, {"tmc_warning_months": 12})
    assert refused.status_code == 400 and "tmc_warning_months" in refused.json()["errors"]
    saved = patch(admin, POLICY, {"third_party_label_mode": "full", "tmc_default_months": 20})
    assert saved.status_code == 200 and (saved.json()["third_party_label_mode"], saved.json()["tmc_default_months"]) == ("full", 20)


# --- the mandatory statements, the organic logo, the maxima at the TMC, the figures of the quantity ---


def test_the_storage_conditions_are_mandatory():
    run, fmt, item, layout = ready()
    no_storage = article(fmt, storage_text="")
    assert _refused(lambda: _compose(run, fmt, no_storage, layout), 409, "label_data_missing").extra["fields"] == ["storage"]
    assert "storage_missing" in _codes(labels.article_warnings(no_storage))
    content, warnings = _compose(run, fmt, item, layout)
    (storage,) = [block for block in content["panels"]["back"] if block["field"] == "storage"]
    assert storage["lines"] == [item.storage_text]
    assert "storage" in labels.MANDATORY
    small = type(layout).objects.create(code="SMALL", name="Piccolo", width_mm=D("70.0"), height_mm=D("50.0"),
                                        fields={"storage": {"panel": "back", "size_pt": "4.0"}})
    _content, warnings = _compose(run, fmt, item, small)
    (below,) = [warning for warning in warnings if warning["code"] == "text_below_1169_minimum"]
    assert "storage" in below["fields"]


def test_the_organic_logo_is_uploaded_and_printed_with_the_code_and_the_place(client):
    run, fmt, _item, layout = ready()
    BottlingRun.objects.filter(pk=run.pk).update(is_organic=True)
    organic = article(fmt, claim_organic=True, organic_control_code="IT-BIO-009")
    office = login(client, R.ROLE_OFFICE)
    url = f"{ARTICLES}{organic.id}/organic-logo/"
    assert office.post(url, {}).status_code == 400  # no file
    refused = office.post(url, {"file": SimpleUploadedFile("logo.pdf", b"%PDF-1.4 x", content_type="application/pdf")})
    assert (refused.status_code, refused.json()["code"]) == (400, "invalid_logo")
    made = office.post(url, {"file": SimpleUploadedFile("logo-bio.png", png_bytes(), content_type="image/png")})
    assert made.status_code == 201, made.content
    assert made.json()["organic_logo"]["content_type"] == "image/png"
    organic.refresh_from_db()
    assert organic.organic_logo.kind == "label_asset"
    payload = AuditEvent.objects.get(event_type="product_article.logo_attached").payload
    assert payload["file_id"] == organic.organic_logo_id and "logo-bio" not in str(payload)
    download = office.get(url)
    assert download.status_code == 200 and download["Cache-Control"] == "no-store" and download.content == png_bytes()
    printed = post(office, PRINTS, print_body(run, organic, layout, units=2))
    assert printed.status_code == 201, printed.content
    label_print = LabelPrint.objects.get(pk=printed.json()["print"]["id"])
    (block,) = [block for block in label_print.snapshot["panels"]["front"] if block["field"] == "organic"]
    assert block["lines"] == ["IT-BIO-009", "Agricoltura Italia"] and block["image"]["sha256"] == organic.organic_logo.sha256
    document = office.post(f"{PRINTS}{label_print.id}/pdf/")
    assert document.status_code == 200 and b"/Subtype /Image" in document.content
    # an origin without a place of farming the regulation names is refused, not guessed
    from oilmill.models import OriginLabelText

    OriginLabelText.objects.create(origin_code="14", text="DOP estera", verified=True, verified_at=timezone.now())
    BottlingRun.objects.filter(pk=run.pk).update(origin_code="14")
    assert _refused(lambda: _compose(run, fmt, organic, layout), 409, "label_data_missing").extra["fields"] == ["organic_place"]


@pytest.mark.parametrize(("width", "height"), [(20000, 20000), (4097, 300)])
def test_an_organic_logo_too_large_to_decode_is_refused_before_the_archive(client, width, height):
    _run, fmt, item, _layout = ready()
    office = login(client, R.ROLE_OFFICE)
    files = ProtectedFile.objects.count()
    upload = SimpleUploadedFile("logo-bio.png", bomb_png(width, height), content_type="image/png")
    assert upload.size < 100_000
    refused = office.post(f"{ARTICLES}{item.id}/organic-logo/", {"file": upload})
    assert (refused.status_code, refused.json()) == (400, {"detail": "L'immagine è troppo grande: al massimo 4096 pixel per lato.",
                                                           "code": "image_too_large", "field": "file", "max_side": 4096})
    item.refresh_from_db()
    assert (item.organic_logo_id, ProtectedFile.objects.count()) == (None, files)
    assert office.post(f"{ARTICLES}{item.id}/organic-logo/",
                       {"file": SimpleUploadedFile("l.png", bomb_png(4096, 4096), content_type="image/png")}).status_code == 201


@pytest.mark.parametrize("role", ROLES)
def test_the_organic_logo_upload_by_role(role):
    _run, fmt, item, _layout = ready()
    client = login(Client(), role)
    answer = client.post(f"{ARTICLES}{item.id}/organic-logo/", {"file": SimpleUploadedFile("l.png", png_bytes(), content_type="image/png")})
    assert answer.status_code == (201 if role in STAFF else 403)


def test_the_maxima_at_the_tmc_are_the_lots_data_through_the_api(client):
    run, fmt, _item, layout = ready()
    office = login(client, R.ROLE_OFFICE)
    url = f"/api/v1/labels/lots/{run.id}/label-data/"
    assert office.get(url).json() == {"run_id": run.id, "lot_code": run.lot_code, "best_before": run.best_before.isoformat(),
                                      "tmc_max_acidity": None, "tmc_max_peroxides": None, "tmc_max_waxes": None, "tmc_max_k232": None,
                                      "tmc_max_k270": None, "analysis": None, "best_before_editable": True}
    assert patch(office, url, {"tmc_max_acidity": "0.123"}).status_code == 400  # two decimals at most
    assert patch(office, url, {"other": "1"}).status_code == 400
    sample = OilSampleFactory(tank=None, owner=None, bottling_run=run, sampled_at=timezone.now())
    OilAnalysisFactory(sample=sample, free_acidity=D("0.25"), peroxide_value=D("7.5"), waxes=D("90"), k232=D("1.85"), k_ext=D("0.12"),
                       k_ext_wavelength="270", report_number="RP-78", report_date=timezone.localdate())
    below = patch(office, url, {"tmc_max_peroxides": "7.0"})
    assert (below.status_code, below.json()["code"], below.json()["field"]) == (409, "tmc_max_below_analysis", "tmc_max_peroxides")
    saved = patch(office, url, {"tmc_max_acidity": "0.40", "tmc_max_peroxides": "12.0", "tmc_max_waxes": "150", "tmc_max_k232": "2.20",
                                "tmc_max_k270": "0.18"})
    assert saved.status_code == 200, saved.content
    assert (saved.json()["tmc_max_acidity"], saved.json()["tmc_max_waxes"], saved.json()["analysis"]["free_acidity"]) == ("0.40", "150", "0.25")
    event = AuditEvent.objects.get(event_type="labels.lot_data_updated")
    assert event.payload["tmc_max_acidity"] == "0.40" and event.payload["run_id"] == run.id
    acid = article(fmt, claim_acidity=True)
    content, _warnings = _compose(run, fmt, acid, layout)
    (block,) = [block for block in content["panels"]["back"] if block["field"] == "acidity"]
    assert len(block["lines"]) == 1 and "acidità 0,40 %" in block["lines"][0] and "K270 0,18" in block["lines"][0]
    viewer = login(Client(), R.ROLE_VIEWER)
    assert patch(viewer, url, {"tmc_max_acidity": "0.30"}).status_code == 403


def test_the_figures_of_the_quantity_under_the_threshold_warn_only():
    run, fmt, item, layout = ready()
    _content, warnings = _compose(run, fmt, item, layout)
    assert "quantity_digits_below_minimum" not in _codes(warnings)  # no threshold by default
    AdminPolicy.objects.filter(pk=1).update(label_quantity_min_digit_mm=D("4.00"))
    _content, warnings = _compose(run, fmt, item, layout)  # 9 pt: about 2.3 mm
    (warning,) = [warning for warning in warnings if warning["code"] == "quantity_digits_below_minimum"]
    assert (warning["size_pt"], warning["min_digit_mm"], warning["severity"]) == ("9.0", "4.00", "warning")
    assert D(warning["digit_height_mm"]) == labels.digit_height_mm(D("9.0")) and D(warning["digit_height_mm"]) < D("4.00")
    big = type(layout).objects.create(code="BIG", name="Grande", width_mm=D("100.0"), height_mm=D("120.0"),
                                      fields={"quantity": {"panel": "front", "size_pt": "18.0"}})
    _content, warnings = _compose(run, fmt, item, big)
    assert "quantity_digits_below_minimum" not in _codes(warnings)
    assert labels.font_digit_height_em(str(pdf.FONT_DIR / "DejaVuSans.ttf")) > D("0.6")  # read from the font


def test_without_the_plants_address_the_label_warns():
    run, fmt, item, layout = ready()
    _content, warnings = _compose(run, fmt, item, layout)
    assert "fbo_plant_address_missing" not in _codes(warnings)
    AppConfiguration.objects.update(plant_address="")
    content, warnings = _compose(run, fmt, item, layout)
    assert "fbo_plant_address_missing" in _codes(warnings)
    (fbo,) = [block for block in content["panels"]["back"] if block["field"] == "fbo"]
    assert AppConfiguration.get_current().registered_office in fbo["lines"][0]


def test_the_policy_section_takes_the_quantity_threshold(client):
    admin = login(client, R.ROLE_ADMIN)
    url = "/api/v1/admin-policy/labels/"
    assert patch(admin, url, {"label_quantity_min_digit_mm": "0.10"}).status_code == 400
    saved = patch(admin, url, {"label_quantity_min_digit_mm": "4.00"})
    assert saved.status_code == 200 and saved.json()["label_quantity_min_digit_mm"] == "4.00"
    assert patch(admin, url, {"label_quantity_min_digit_mm": None}).json()["label_quantity_min_digit_mm"] is None
