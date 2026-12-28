"""The domain fix of wave H, the labels (the esperto-frantoio's review of wave H; Reg. UE 2022/2104, Reg. UE
2018/848, L. 690/1978):

- A-3: the storage conditions are mandatory (``label_data_missing {fields: ["storage"]}``) and warn under
  the minimum body like the other mandatory statements;
- A-4: the organic label needs the EU logo's image (uploaded to the archive, drawn by the PDF in the same
  panel as the control body's code and the place of farming);
- A-5: the maximum values at the TMC are the lot's data (``labels/lots/{id}/label-data/``), never below the
  analysis, printed as one block;
- M-7: the figures of the nominal quantity under the configured height warn
  (``quantity_digits_below_minimum``), never block; none without the threshold;
- B-9: without the plant's address the label names the registered office and warns."""


import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from django.utils import timezone

from oilmill.models import AdminPolicy, AppConfiguration, AuditEvent, BottlingRun, LabelPrint
from oilmill.services import labels, pdf
from oilmill.tests.adm3_helpers import ROLES, STAFF, login, patch, post
from oilmill.tests.factories import OilAnalysisFactory, OilSampleFactory
from oilmill.tests.whe_helpers import ARTICLES, PRINTS, D, R, article, png_bytes, print_body, ready

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def plain_pdf(monkeypatch):
    monkeypatch.setattr(pdf, "PAGE_COMPRESSION", 0)


def _compose(run, fmt, item, layout):
    return labels.compose(BottlingRun.objects.prefetch_related("lines__format").select_related("owner").get(pk=run.pk), fmt, item, layout)


def _refused(call, status, code):
    with pytest.raises(labels.LabelError) as refused:
        call()
    assert (refused.value.status, refused.value.code) == (status, code), refused.value.as_dict()
    return refused.value


def _codes(warnings):
    return {warning["code"] for warning in warnings}


def test_a3_the_storage_conditions_are_mandatory():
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


def test_a4_the_organic_logo_is_uploaded_and_printed_with_the_code_and_the_place(client):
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


@pytest.mark.parametrize("role", ROLES)
def test_a4_the_logo_upload_by_role(role):
    _run, fmt, item, _layout = ready()
    client = login(Client(), role)
    answer = client.post(f"{ARTICLES}{item.id}/organic-logo/", {"file": SimpleUploadedFile("l.png", png_bytes(), content_type="image/png")})
    assert answer.status_code == (201 if role in STAFF else 403)


def test_a5_the_maxima_at_the_tmc_are_the_lots_data_through_the_api(client):
    run, fmt, _item, layout = ready()
    office = login(client, R.ROLE_OFFICE)
    url = f"/api/v1/labels/lots/{run.id}/label-data/"
    assert office.get(url).json() == {"run_id": run.id, "lot_code": run.lot_code, "best_before": run.best_before.isoformat(),
                                      "tmc_max_acidity": None, "tmc_max_peroxides": None, "tmc_max_waxes": None, "tmc_max_k232": None,
                                      "tmc_max_k270": None, "analysis": None}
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


def test_m7_the_figures_of_the_quantity_under_the_threshold_warn_only():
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


def test_b9_without_the_plants_address_the_label_warns():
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
