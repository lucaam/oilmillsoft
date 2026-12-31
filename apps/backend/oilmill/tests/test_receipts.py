"""Delivery receipt with QR and PIN (F4, services.receipts, views.receipts)."""

import json
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from django.db import connection
from django.utils import timezone

from oilmill.models import AppConfiguration, AuditEvent, Counter, DeliveryReceipt, PublicLink, UserProfile, Weighing
from oilmill.services import pins, receipts
from oilmill.tests.factories import (
    CultivarFactory,
    CustomerFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db

ROME = ZoneInfo("Europe/Rome")
ROLES_200 = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_FORKLIFT)
ROLES_403 = (UserProfile.ROLE_TABLET, UserProfile.ROLE_VIEWER)


@pytest.fixture
def plain_pdf(monkeypatch):
    """PDF pages uncompressed: the text of the receipt is readable in the bytes."""
    monkeypatch.setattr(receipts, "PAGE_COMPRESSION", 0)


@pytest.fixture
def office(client):
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    client.force_login(user)
    return user


def _url(weighing):
    return f"/api/v1/weighings/{weighing.pk}/receipt/"


def _print(client, weighing, **body):
    return client.post(_url(weighing), {"format": "t80", "copy": "customer", "lang": "it", **body}, content_type="application/json")


def _media_box(pdf: bytes):
    match = re.search(rb"/MediaBox \[\s*([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)\s*\]", pdf)
    return [float(value) for value in match.groups()]


# --- numbering ----------------------------------------------------------------------------------


def test_the_first_print_takes_number_one_and_the_next_weighing_two(client, office):
    first, second = WeighingFactory(), WeighingFactory()

    one = _print(client, first)
    two = _print(client, second)

    assert (one.status_code, two.status_code) == (200, 200)
    assert (one["X-Receipt-Number"], two["X-Receipt-Number"]) == ("1", "2")
    campaign = receipts.campaign_of(first)
    assert one["X-Receipt-Campaign"] == campaign.label
    assert Counter.objects.get(key=f"receipt:{campaign.label}").value == 2


def test_a_reprint_keeps_the_number_and_counts(client, office):
    weighing = WeighingFactory()
    _print(client, weighing)
    again = _print(client, weighing, copy="mill", format="a4")

    assert again["X-Receipt-Number"] == "1"
    receipt = DeliveryReceipt.objects.get(weighing=weighing)
    assert (receipt.number, receipt.print_count) == (1, 2)
    status = client.get(_url(weighing)).json()
    assert status["number"] == 1 and status["print_count"] == 2 and status["campaign"] == receipt.campaign.label
    assert status["last_printed_at"] is not None


def test_a_weighing_of_30_june_printed_on_1_july_belongs_to_the_previous_campaign(client, office):
    late = WeighingFactory(occurred_at=datetime(2026, 6, 30, 23, 30, tzinfo=ROME))  # 21:30 UTC
    printed = receipts.print_receipt(late.pk, actor=office)  # the weighing's local date counts, not today's
    assert printed.receipt.campaign.label == "2025/26"
    assert printed.receipt.number == 1
    july = WeighingFactory(occurred_at=datetime(2026, 7, 1, 0, 30, tzinfo=ROME))
    assert receipts.print_receipt(july.pk, actor=office).receipt.campaign.label == "2026/27"


def test_numbers_typed_directly_raise_the_floor(office):
    weighing = WeighingFactory()
    campaign = receipts.campaign_of(weighing)
    DeliveryReceipt.objects.create(weighing=WeighingFactory(), campaign=campaign, number=41, print_count=1)
    assert receipts.print_receipt(weighing.pk, actor=office).receipt.number == 42


@pytest.mark.django_db(transaction=True)
def test_concurrent_prints_of_different_weighings_never_share_a_number():
    workers = 6
    actor = UserFactory(role=UserProfile.ROLE_FORKLIFT)
    customer = CustomerFactory()
    weighings = [WeighingFactory(customer=customer) for _ in range(workers)]
    barrier = threading.Barrier(workers)

    def print_one(weighing):
        try:
            barrier.wait(timeout=10)
            return receipts.print_receipt(weighing.pk, actor=actor).receipt.number
        finally:
            connection.close()

    with ThreadPoolExecutor(max_workers=workers) as pool:
        numbers = list(pool.map(print_one, weighings))

    assert sorted(numbers) == list(range(1, workers + 1))
    assert DeliveryReceipt.objects.count() == workers


RECEIPT_HEADERS = ("X-Receipt-Number", "X-Receipt-Campaign", "X-Public-Token", "X-Receipt-Pin")


def test_the_receipt_headers_are_readable_cross_origin(client, office, settings):
    """A UI on another allowed origin reads the number, campaign, token and PIN of the PDF:
    the browser hides the headers not in Access-Control-Expose-Headers."""
    settings.CORS_ALLOW_ALL_ORIGINS = False
    settings.CORS_ALLOWED_ORIGINS = ["https://ufficio.example"]
    response = client.post(_url(WeighingFactory()), {"format": "t80", "copy": "customer", "lang": "it"},
                           content_type="application/json", HTTP_ORIGIN="https://ufficio.example")

    assert response.status_code == 200
    assert response["Access-Control-Allow-Origin"] == "https://ufficio.example"
    exposed = {name.strip().lower() for name in response["Access-Control-Expose-Headers"].split(",")}
    assert {name.lower() for name in RECEIPT_HEADERS} <= exposed
    assert {"etag", "idempotent-replayed", "date"} <= exposed  # the offline contract's, still there
    assert all(response.has_header(name) for name in RECEIPT_HEADERS)


# --- PIN ----------------------------------------------------------------------------------------


def test_the_customer_copy_gives_a_six_digit_pin_stored_only_as_hash(client, office):
    weighing = WeighingFactory()
    response = _print(client, weighing)

    pin = response["X-Receipt-Pin"]
    assert re.fullmatch(r"\d{6}", pin)
    assert response["Cache-Control"] == "no-store"
    assert response["Content-Type"] == "application/pdf"
    link = PublicLink.objects.get(weighing=weighing)
    assert response["X-Public-Token"] == link.token
    assert link.pin_hash and link.pin_hash != pin and pin not in link.pin_hash
    assert pins.check_pin(link, pin)
    assert client.get(_url(weighing)).json()["pin_issued_at"] == link.pin_issued_at.isoformat()


def test_a_reprint_issues_a_new_pin_and_the_old_one_fails(client, office):
    weighing = WeighingFactory()
    link = PublicLink.for_weighing(weighing)
    link.unlock_failures = 4
    link.save(update_fields=["unlock_failures"])
    first = _print(client, weighing)["X-Receipt-Pin"]
    second = _print(client, weighing)["X-Receipt-Pin"]

    link.refresh_from_db()
    assert pins.check_pin(link, second)
    if first != second:  # one chance in a million to draw the same PIN twice
        assert not pins.check_pin(link, first)
    assert link.unlock_failures == 0  # a new PIN restarts the attempts


def test_the_mill_copy_does_not_change_the_pin(client, office):
    weighing = WeighingFactory()
    pin = _print(client, weighing)["X-Receipt-Pin"]
    before = PublicLink.objects.get(weighing=weighing)

    mill = _print(client, weighing, copy="mill", format="a4")

    assert mill.status_code == 200
    assert not mill.has_header("X-Receipt-Pin")
    after = PublicLink.objects.get(weighing=weighing)
    assert (after.pin_hash, after.pin_issued_at) == (before.pin_hash, before.pin_issued_at)
    assert pins.check_pin(after, pin)
    assert client.get(_url(weighing)).json()["pin_issued_at"] == before.pin_issued_at.isoformat()


def test_a_revoked_link_gets_a_new_token_before_the_print(client, office):
    weighing = WeighingFactory()
    link = PublicLink.for_weighing(weighing)
    old_token = link.token
    link.revoked_at = timezone.now()
    link.save(update_fields=["revoked_at"])

    response = _print(client, weighing)

    link.refresh_from_db()
    assert link.revoked_at is None and link.token != old_token
    assert response["X-Public-Token"] == link.token
    assert pins.check_pin(link, response["X-Receipt-Pin"])
    event = AuditEvent.objects.get(event_type="public_link.reissued")
    assert event.actor_id == office.id and event.payload["weighing_id"] == weighing.pk


def test_reissuing_the_link_removes_the_pin(client, office):
    weighing = WeighingFactory()
    pin = _print(client, weighing)["X-Receipt-Pin"]
    link = PublicLink.objects.get(weighing=weighing)
    link.reissue()
    link.refresh_from_db()
    assert (link.pin_hash, link.pin_issued_at) == ("", None)
    assert not pins.check_pin(link, pin)
    assert client.get(_url(weighing)).json()["pin_issued_at"] is None


# --- PDF ----------------------------------------------------------------------------------------


def test_the_pdf_carries_number_customer_and_the_not_fiscal_notice(client, office, plain_pdf):
    customer = CustomerFactory(customer_number="R0007", first_name="Anna", last_name="Verdi", full_name="Anna Verdi")
    weighing = WeighingFactory(customer=customer)
    response = _print(client, weighing, format="a4")
    pdf = response.content

    assert pdf.startswith(b"%PDF")
    assert b"Documento non fiscale" in pdf
    assert b"Anna Verdi" in pdf and b"R0007" in pdf
    assert b"Ricevuta di conferimento olive n. 1 " in pdf
    assert response["X-Receipt-Pin"].encode() in pdf  # the PIN box
    assert b"Copia cliente" in pdf
    assert _media_box(pdf)[2] == pytest.approx(595.27, abs=0.01)  # A4


def test_the_mill_copy_has_no_pin_but_the_signature_line(client, office, plain_pdf):
    weighing = WeighingFactory()
    pin = _print(client, weighing)["X-Receipt-Pin"]
    pdf = _print(client, weighing, copy="mill", format="a4", lang="en").content
    assert b"Mill copy" in pdf and b"Signature of the grower" in pdf and b"Not a fiscal document" in pdf
    assert pin.encode() not in pdf and b"PIN" not in pdf


@pytest.mark.parametrize(("fmt", "width"), [("t80", 226.77), ("t58", 164.41)])
def test_thermal_formats_have_the_roll_width(office, fmt, width):
    weighing = WeighingFactory()
    pdf = receipts.print_receipt(weighing.pk, actor=office, fmt=fmt).pdf
    assert pdf.startswith(b"%PDF")
    box = _media_box(pdf)
    assert box[2] == pytest.approx(width, abs=0.01)
    assert 300 < box[3] < 842  # as tall as the content, on one page
    assert b"/Count 1" in pdf


def test_the_portal_copy_masks_the_name_and_never_shows_a_pin(office, plain_pdf):
    customer = CustomerFactory(first_name="Anna", last_name="Verdi", full_name="Anna Verdi")
    weighing = WeighingFactory(customer=customer)
    receipts.print_receipt(weighing.pk, actor=office)
    pdf = receipts.render_pdf(weighing, fmt="a4", copy="portal", lang="it", pin="123456", masked=True)
    assert b"Anna Verdi" not in pdf and b"Verdi" not in pdf
    assert b"A*** V***" in pdf
    assert b"123456" not in pdf


def test_the_pdf_shows_state_provenance_and_partita(office, plain_pdf):
    weighing = WeighingFactory(
        is_validated=False,
        cultivar=CultivarFactory(name="Coratina"),
        is_organic=True,
        certification=Weighing.CERTIFICATION_DOP,
        certification_name="Terra di Bari",
    )
    ticket = QueueTicketFactory(customer=weighing.customer, weighings=[weighing])
    weighing.refresh_from_db()
    pdf = receipts.print_receipt(weighing.pk, actor=office, fmt="a4").pdf
    assert b"Da validare" in pdf
    assert b"Coratina" in pdf and b"Biologico" in pdf and b"DOP Terra di Bari" in pdf
    assert f"n. {ticket.queue_number}".encode() in pdf


def test_the_pdf_counts_the_bins_as_cassoni_like_the_weighing_page(office, plain_pdf):
    weighing = WeighingFactory(box_count=7)
    italian = receipts.print_receipt(weighing.pk, actor=office, fmt="a4").pdf
    assert b"Cassoni" in italian and b"Cassette" not in italian
    assert b"Crates" in receipts.print_receipt(weighing.pk, actor=office, fmt="a4", lang="en").pdf


def test_the_alibi_is_printed_only_for_scale_weighings(office, plain_pdf):
    scale = WeighingFactory(source="scale_device", raw={"alibi": "A-778812"})
    forklift = WeighingFactory(source="forklift.log", raw={"alibi": "A-990001"})
    blank = WeighingFactory(source="scale_device", raw={"alibi": ""})

    assert b"A-778812" in receipts.print_receipt(scale.pk, actor=office).pdf
    assert b"A-990001" not in receipts.print_receipt(forklift.pk, actor=office).pdf
    assert b"ID alibi" not in receipts.print_receipt(blank.pk, actor=office).pdf


@pytest.mark.parametrize("fmt", ["a4", "t58"])
def test_the_receipt_prints_a_raster_logo_and_skips_an_svg_one(office, settings, tmp_path, fmt):
    from io import BytesIO

    from django.core.files.base import ContentFile
    from PIL import Image

    settings.MEDIA_ROOT = tmp_path
    weighing = WeighingFactory()
    assert b"/Subtype /Image" not in receipts.render_pdf(weighing, fmt=fmt, copy="mill", lang="it")
    png = BytesIO()
    Image.new("RGB", (400, 100), (20, 120, 40)).save(png, format="PNG")
    config = AppConfiguration.get_current()
    config.mill_logo.save("logo.png", ContentFile(png.getvalue()))
    assert b"/Subtype /Image" in receipts.render_pdf(weighing, fmt=fmt, copy="mill", lang="it")
    config.mill_logo.save("logo.svg", ContentFile(b"<svg xmlns='http://www.w3.org/2000/svg'/>"))
    assert b"/Subtype /Image" not in receipts.render_pdf(weighing, fmt=fmt, copy="mill", lang="it")


def test_a_failing_render_consumes_no_number_and_keeps_the_pin(office, monkeypatch):
    weighing = WeighingFactory()
    pin = receipts.print_receipt(weighing.pk, actor=office).pin
    other = WeighingFactory()

    def broken(*args, **kwargs):
        raise RuntimeError("render failed")

    monkeypatch.setattr(receipts, "render_pdf", broken)
    with pytest.raises(RuntimeError):
        receipts.print_receipt(weighing.pk, actor=office)
    with pytest.raises(RuntimeError):
        receipts.print_receipt(other.pk, actor=office)
    monkeypatch.undo()

    assert pins.check_pin(PublicLink.objects.get(weighing=weighing), pin)
    assert DeliveryReceipt.objects.get(weighing=weighing).print_count == 1
    assert receipts.print_receipt(other.pk, actor=office).receipt.number == 2


# --- audit --------------------------------------------------------------------------------------


def test_the_audit_records_the_print_but_never_the_pin(client, office):
    customer = CustomerFactory(full_name="Anna Verdi")
    weighing = WeighingFactory(customer=customer)
    pin = _print(client, weighing)["X-Receipt-Pin"]
    _print(client, weighing, copy="mill", format="a4")

    events = list(AuditEvent.objects.filter(event_type="receipt.printed").order_by("id"))
    assert len(events) == 2
    campaign = receipts.campaign_of(weighing).label
    assert events[0].payload == {
        "weighing_id": weighing.pk, "number": 1, "campaign": campaign, "copy": "customer", "format": "t80", "print_count": 1,
    }
    assert events[1].payload["copy"] == "mill" and events[1].payload["print_count"] == 2
    assert all(event.actor_id == office.id for event in events)
    assert events[0].target_type == "deliveryreceipt"
    dump = json.dumps([[e.payload, e.before, e.after] for e in AuditEvent.objects.all()])
    assert pin not in dump and "Anna Verdi" not in dump


# --- errors and roles ---------------------------------------------------------------------------


def test_without_a_customer_the_print_is_refused(client, office):
    weighing = WeighingFactory(customer=None)
    response = _print(client, weighing)
    assert (response.status_code, response.json()) == (400, {"detail": "Assegna un cliente alla pesata prima di stampare la ricevuta.",
                                                             "code": "customer_required"})
    assert not DeliveryReceipt.objects.exists() and not AuditEvent.objects.filter(event_type="receipt.printed").exists()


@pytest.mark.parametrize(
    ("body", "code", "detail"),
    [
        ({"format": "a5"}, "invalid_format", "Formato della ricevuta non valido (a4, t80 o t58)."),
        ({"copy": "portal"}, "invalid_copy", "Copia della ricevuta non valida (customer o mill)."),
        ({"lang": "fr"}, "invalid_lang", "Lingua della ricevuta non valida (it o en)."),
    ],
)
def test_invalid_options_are_refused(client, office, body, code, detail):
    response = _print(client, WeighingFactory(), **body)
    assert (response.status_code, response.json()) == (400, {"detail": detail, "code": code})
    assert not DeliveryReceipt.objects.exists()


def test_a_missing_weighing_is_404(client, office):
    response = client.post("/api/v1/weighings/999999/receipt/", {}, content_type="application/json")
    assert response.status_code == 404
    assert client.get("/api/v1/weighings/999999/receipt/").status_code == 404


def test_the_defaults_are_the_customer_copy_on_80_mm(client, office):
    response = client.post(_url(WeighingFactory()), {}, content_type="application/json")
    assert response.status_code == 200 and response.has_header("X-Receipt-Pin")
    assert _media_box(response.content)[2] == pytest.approx(226.77, abs=0.01)


def test_before_the_first_print_the_status_is_empty(client, office):
    assert client.get(_url(WeighingFactory())).json() == {
        "number": None, "campaign": None, "print_count": 0, "last_printed_at": None, "pin_issued_at": None,
    }


@pytest.mark.parametrize("role", ROLES_200)
def test_intake_roles_print_and_read_the_receipt(client, role):
    client.force_login(UserFactory(role=role))
    weighing = WeighingFactory()
    assert _print(client, weighing).status_code == 200
    assert client.get(_url(weighing)).status_code == 200


@pytest.mark.parametrize("role", ROLES_403)
def test_tablet_and_viewer_cannot_print_or_read(client, role):
    client.force_login(UserFactory(role=role))
    weighing = WeighingFactory()
    assert _print(client, weighing).status_code == 403
    assert client.get(_url(weighing)).status_code == 403
    assert not DeliveryReceipt.objects.exists()


def test_anonymous_cannot_print_or_read(client):
    weighing = WeighingFactory()
    assert _print(client, weighing).status_code == 403
    assert client.get(_url(weighing)).status_code == 403
    assert not PublicLink.objects.filter(weighing=weighing, pin_issued_at__isnull=False).exists()


def test_the_weighing_list_shows_the_receipt_number(client, office):
    weighing = WeighingFactory()
    _print(client, weighing)
    assert client.get(f"/api/v1/weighings/{weighing.pk}/").json()["receipt_number"] == 1


def test_printing_does_not_touch_the_weighing_version(office):
    weighing = WeighingFactory()
    version = Weighing.objects.get(pk=weighing.pk).version
    receipts.print_receipt(weighing.pk, actor=office)
    assert Weighing.objects.get(pk=weighing.pk).version == version
