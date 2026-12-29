"""ADM-3, the printed documents: the DDT (two copies, a third for the carrier, frozen at the issue)
and the sign of an unlabelled lot (TL1) (docs/specs/amministrazione-sian-pacchetti.md §8.3
"Stampa", §8.6: ADM3-P10; domain opinion amministrazione-parere-ondata-f.md §1, decisions 1, 6,
8, 10: ADM3-P17)."""

import json
import re

import pytest
from django.utils import timezone

from oilmill.models import AuditEvent, DeliveryNote
from oilmill.services import bottling, delivery_notes, pdf
from oilmill.tests.bottling_helpers import (
    DDT,
    R,
    bottle_run,
    can,
    certified_deposit,
    criteria_lot,
    ddt,
    deposit,
    login,
    mill_data,
    post,
    request,
)
from oilmill.tests.factories import CustomerFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def plain(monkeypatch):
    """Pages uncompressed: the text drawn is readable in the bytes."""
    monkeypatch.setattr(pdf, "PAGE_COMPRESSION", 0)
    mill_data()


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


def _pdf(text: str) -> bytes:
    """``text`` as a PDF string writes it: the parentheses escaped."""
    return text.replace("(", "\\(").replace(")", "\\)").encode()


def _pages(document: bytes) -> int:
    """The page count of the document's page tree (reportlab writes no outline)."""
    return int(re.search(rb"/Count (\d+)", document).group(1))


def test_p10_the_ddt_prints_two_copies_with_number_lot_and_reason_and_its_audit_has_no_name(office):
    customer = CustomerFactory(full_name="Leonarda Sgaramella", street_name="Garibaldi", street_number="12", city="Corato")
    _c, storage, order, run, five, one = criteria_lot(customer, cans=30, bottles=0)
    from oilmill.models import Counter

    Counter.objects.create(key=delivery_notes.key(timezone.localdate().year), value=11)
    note, _warnings, _closed = ddt(customer, [(run, five, 30)])
    answer = post(office, f"{DDT}{note.id}/pdf/")
    assert answer.status_code == 200
    assert answer["Content-Type"] == "application/pdf" and answer["Cache-Control"] == "no-store"
    year = timezone.localdate().year
    assert answer["X-DDT-Number"] == f"12/{year}"
    document = answer.content
    assert document.startswith(b"%PDF") and _pages(document) == 2
    for text in (b"Copia frantoio", b"Copia cliente", f"n. 12/{year}".encode(), run.lot_code.encode(), b"Restituzione olio ottenuto",
                 _pdf("Mittente (frantoio)"), _pdf("Destinatario (proprietario dell'olio)"), b"Frantoio Oleario Prova s.r.l.",
                 b"P. IVA 01234567897", b"Sgaramella", b"Via Garibaldi 12", b"150,00", b"Firma del destinatario"):
        assert text in document, text
    assert b"Copia vettore" not in document
    assert document.count(run.lot_code.encode()) == 2  # once per copy
    note.refresh_from_db()
    assert note.print_count == 1
    event = AuditEvent.objects.get(event_type="ddt.printed")
    assert event.actor == office.user and event.payload == {"note_id": note.id, "year": year, "number": 12, "print_count": 1,
                                                            "status": "issued"}
    assert "Sgaramella" not in json.dumps([event.payload, event.before, event.after])
    assert post(office, f"{DDT}{note.id}/pdf/")["X-DDT-Print-Count"] == "2"


def test_p17_a_reprint_keeps_the_address_and_the_sender_of_the_issue(office):
    customer = CustomerFactory(full_name="Nicoletta Tarantini", street_name="Cavour", street_number="3", city="Andria")
    _c, storage, order, run, five, one = criteria_lot(customer)
    note, _warnings, _closed = ddt(customer, [(run, five, 1)])
    customer.street_name, customer.street_number, customer.city, customer.full_name = "Mazzini", "40", "Trani", "Nicoletta Diaz"
    customer.save()
    mill_data(legal_name="Nuova Ragione Sociale s.p.a.", registered_office="Piazza Nuova 1")
    document = post(office, f"{DDT}{note.id}/pdf/").content
    assert b"Via Cavour 3" in document and b"Andria" in document and b"Tarantini" in document
    assert b"Mazzini" not in document and b"Trani" not in document and b"Diaz" not in document
    assert b"Frantoio Oleario Prova s.r.l." in document and b"Nuova Ragione" not in document
    assert office.get(f"{DDT}{note.id}/").json()["recipient"]["address"] == "Via Cavour 3"


def test_a_carrier_adds_its_copy_and_its_signature(office):
    customer, storage, order, run, five, one = criteria_lot()
    note, _warnings, _closed = ddt(customer, [(run, five, 1)], transport_by="carrier", carrier_name="Trasporti Rapidi")
    document = post(office, f"{DDT}{note.id}/pdf/").content
    assert _pages(document) == 3
    assert b"Copia vettore" in document and b"Firma del vettore" in document and b"Vettore: Trasporti Rapidi" in document


def test_a_catering_format_prints_the_kitchen_only_note(office):
    customer = CustomerFactory()
    storage = deposit(customer)
    big = can("10.000", for_catering=True, name="Latta 10 L ristorazione")
    order = request(customer, [(big, 2)])
    run, _warnings = bottle_run(order, storage, "18.32", [(big, 2)])
    note, _w, _c = ddt(customer, [(run, big, 2)])
    assert note.snapshot["catering_note"] is True
    document = post(office, f"{DDT}{note.id}/pdf/").content
    assert b"solo uso cucina" in document


def test_a_voided_ddt_prints_as_voided(client):
    login(client, R.ROLE_ADMIN)
    customer, storage, order, run, five, one = criteria_lot()
    note, _w, _c = ddt(customer, [(run, five, 1)])
    post(client, f"{DDT}{note.id}/void/", {"reason": "Formati scambiati nel documento"})
    document = post(client, f"{DDT}{note.id}/pdf/").content
    assert b"ANNULLATO" in document
    assert DeliveryNote.objects.get(pk=note.pk).print_count == 1


def test_a_long_ddt_continues_on_more_pages_per_copy(office):
    customer = CustomerFactory()
    storage = deposit(customer, "900.00")
    formats = [can("0.500", kind="bottle", name=f"Bottiglia {index}") for index in range(25)]
    order = request(customer, [(formats[0], 1)])
    runs = [bottle_run(order, storage, "0.46", [(fmt, 1)])[0] for fmt in formats]
    note, _w, _c = ddt(customer, [(run, fmt, 1) for run, fmt in zip(runs, formats, strict=True)])
    document = post(office, f"{DDT}{note.id}/pdf/").content
    assert _pages(document) == 4 and _pdf("(segue)") in document
    for run in runs:
        assert document.count(run.lot_code.encode()) == 2, run.lot_code


def test_the_sign_of_an_unlabelled_lot(office):
    customer, storage, order, run, five, one = criteria_lot(labelled=False, best_before=timezone.localdate().replace(year=timezone.localdate().year + 2),
                                                            harvest_campaign="2026/2027")
    ddt(customer, [(run, five, 9)])
    answer = office.get(f"/api/v1/bottling/runs/{run.id}/sign/")
    assert answer.status_code == 200 and answer["Content-Type"] == "application/pdf" and answer["Cache-Control"] == "no-store"
    document = answer.content
    assert document.startswith(b"%PDF") and _pages(document) == 1
    for text in (f"Lotto {run.lot_code}".encode(), b"Olio extra vergine di oliva", b"Italia", b"2026/2027",
                 b"Da consumarsi preferibilmente entro il", customer.customer_number.encode()):
        assert text in document, text
    assert customer.full_name.encode() not in document
    # in stock: 20 cans of 29 and the 5 bottles
    assert b"(20) Tj" in document and b"(29) Tj" in document
    assert bottling.designation(run) == "Olio extra vergine di oliva" and b"macro-area" not in document
    # a reversed lot has no sign
    other_customer, _s, _o, reversed_run, _f, _b = criteria_lot(labelled=False)
    bottling.reverse_run(reversed_run.id, reason="Confezioni contate due volte", actor=office.user)
    refused = office.get(f"/api/v1/bottling/runs/{reversed_run.id}/sign/")
    assert refused.status_code == 409 and refused.json()["code"] == "lot_reversed"


# --- fix round of wave F ---------------------------------------------------------------------------


def test_the_sign_words_the_origin_as_the_guide_does(office):
    _c, storage, order, run, five, one = criteria_lot(labelled=False, origin_code="5")
    document = office.get(f"/api/v1/bottling/runs/{run.id}/sign/").content
    assert b"miscela di oli di oliva originari dell'Unione Europea" in document.replace(b"\\'", b"'")
    assert b"macro-area" not in document
    assert bottling.origin_label("13", "Terra di Bari") == "atto a divenire DOP/IGP (Italia), Terra di Bari"
    assert bottling.origin_label("1") == "Italia" and bottling.origin_label("") == "-"


def test_a_tl1_lot_labelled_since_has_no_sign(office):
    _c, storage, order, run, five, one = criteria_lot(labelled=False)
    bottling.record_labelling(run.id, actor=office.user)
    refused = office.get(f"/api/v1/bottling/runs/{run.id}/sign/")
    assert refused.status_code == 409 and refused.json()["code"] == "sign_not_required"


def test_the_catering_note_says_the_closure_must_prevent_the_reuse(office):
    customer = CustomerFactory()
    storage = deposit(customer)
    big = can("10.000", for_catering=True, name="Latta 10 L ristorazione")
    order = request(customer, [(big, 2)])
    run, _warnings = bottle_run(order, storage, "18.32", [(big, 2)])
    note, _w, _c = ddt(customer, [(run, big, 2)])
    document = post(office, f"{DDT}{note.id}/pdf/").content
    assert b"antirabbocco" in document and b"riutilizzo" in document
    assert "L. 9/2013 art. 7 c. 2" in delivery_notes.CATERING_NOTE


def test_a_dop_lot_prints_atto_a_divenire_with_its_denomination(office):
    customer = CustomerFactory()
    storage = certified_deposit(customer, name="Terra di Bari")
    five = can(name="Latta 5 L")
    order = request(customer, [(five, 4)])
    run, _warnings = bottle_run(order, storage, "18.32", [(five, 4)])
    note, _w, _c = ddt(customer, [(run, five, 4)])
    document = post(office, f"{DDT}{note.id}/pdf/").content
    # the description wraps in its column: the lines of text drawn, joined
    drawn = b" ".join(re.findall(rb"\((.*?)\) Tj", document))
    assert b"Olio extra vergine di oliva, atto a divenire DOP/IGP Terra di Bari - Latta 5 L" in drawn
    assert document.count(b"Terra di Bari") == 2  # once per copy
