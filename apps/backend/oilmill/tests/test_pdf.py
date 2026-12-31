"""services.pdf (F0, docs/specs/amministrazione-sian-pacchetti.md §2 F0): the PDF building blocks
extracted from the receipts (F4) for the delivery notes of ADM-3: the DejaVu fonts, the page
sizes, the mill's header and the tables drawn on a canvas. The receipts' own output is covered by
test_receipts (unchanged by the extraction)."""

import logging
import re
from io import BytesIO
from types import SimpleNamespace

import pytest
from PIL import Image as PILImage
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics

from oilmill.models import AppConfiguration
from oilmill.services import pdf, receipts


@pytest.fixture
def plain(monkeypatch):
    """Pages uncompressed: the text drawn is readable in the bytes."""
    monkeypatch.setattr(pdf, "PAGE_COMPRESSION", 0)


class _Logo:
    """A stored logo as ``AppConfiguration.mill_logo`` exposes it (truthy, ``open``)."""

    def __init__(self, data):
        self.data = data

    def __bool__(self):
        return True

    def open(self, mode="rb"):
        return BytesIO(self.data)


def _config(name="Frantoio Prova", logo=None):
    return SimpleNamespace(mill_name=name, mill_logo=_Logo(logo) if logo is not None else None)


def _png(width=400, height=100):
    buffer = BytesIO()
    PILImage.new("RGB", (width, height), (20, 120, 40)).save(buffer, format="PNG")
    return buffer.getvalue()


def _document(draw, **canvas_options):
    buffer = BytesIO()
    canvas = pdf.new_canvas(buffer, **{"title": "Prova", "author": "Frantoio Prova", **canvas_options})
    result = draw(canvas)
    canvas.showPage()
    canvas.save()
    return buffer.getvalue(), result


def _media_box(document: bytes):
    match = re.search(rb"/MediaBox \[\s*([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)\s*\]", document)
    return [float(value) for value in match.groups()]


# --- fonts and pages -----------------------------------------------------------------------------


def test_the_dejavu_fonts_are_registered_once():
    pdf.register_fonts()
    regular, bold = pdfmetrics.getFont(pdf.FONT), pdfmetrics.getFont(pdf.FONT_BOLD)
    pdf.register_fonts()  # idempotent: the registered fonts stay the same objects
    assert pdfmetrics.getFont(pdf.FONT) is regular and pdfmetrics.getFont(pdf.FONT_BOLD) is bold
    assert regular.face.filename.endswith("DejaVuSans.ttf") and bold.face.filename.endswith("DejaVuSans-Bold.ttf")
    # the receipts print with the same fonts
    assert (receipts.FONT, receipts.FONT_BOLD) == (pdf.FONT, pdf.FONT_BOLD) == ("DejaVuSans", "DejaVuSans-Bold")


def test_page_sizes():
    assert pdf.page_size("a4") == A4
    assert pdf.page_width("a4") == pytest.approx(595.28, abs=0.01)
    assert pdf.page_size("t80", height=500) == (pytest.approx(80 * mm), 500)
    assert pdf.page_size("t58", height=320.5) == (pytest.approx(164.41, abs=0.01), 320.5)
    with pytest.raises(ValueError):
        pdf.page_size("t80")  # a roll is as tall as its content: the caller gives the height
    with pytest.raises(ValueError):
        pdf.page_size("a5")
    with pytest.raises(ValueError):
        pdf.page_width("letter")
    assert receipts.FORMATS == pdf.FORMATS == ("a4", "t80", "t58")


def test_a_new_canvas_has_the_page_and_the_metadata(plain):
    document, _ = _document(lambda canvas: None, title="DDT 12/2026", author="Frantoio Prova")
    assert document.startswith(b"%PDF")
    assert _media_box(document)[2:] == [pytest.approx(595.28, abs=0.01), pytest.approx(841.89, abs=0.01)]
    assert b"DDT 12/2026" in document and b"Frantoio Prova" in document
    roll, _ = _document(lambda canvas: None, fmt="t80", height=400)
    assert _media_box(roll)[2:] == [pytest.approx(226.77, abs=0.01), 400]


def test_the_page_compression_follows_the_switch(monkeypatch):
    def draw(canvas):
        canvas.setFont(pdf.FONT, 10)
        canvas.drawString(100, 100, "Testo leggibile")

    monkeypatch.setattr(pdf, "PAGE_COMPRESSION", 0)
    assert b"Testo leggibile" in _document(draw)[0]
    monkeypatch.setattr(pdf, "PAGE_COMPRESSION", 1)
    assert b"Testo leggibile" not in _document(draw)[0]


# --- header --------------------------------------------------------------------------------------


def test_the_mill_header_prints_the_name_and_the_title_at_the_top(plain):
    document, below = _document(lambda canvas: pdf.mill_header(canvas, _config(), title="Documento di trasporto n. 12/2026"))
    assert b"Frantoio Prova" in document
    assert b"Documento di trasporto n. 12/2026" in document
    top = A4[1] - 18 * mm
    # two lines (16 and 14 points, leading 1.25) and their spacing, under the top margin
    assert top - 70 < below < top - 40
    assert b"/Subtype /Image" not in document  # no logo configured


def test_the_mill_header_draws_a_raster_logo_and_skips_an_unreadable_one(plain):
    with_logo, below_logo = _document(lambda canvas: pdf.mill_header(canvas, _config(logo=_png()), title="Titolo"))
    assert b"/Subtype /Image" in with_logo
    without, below = _document(lambda canvas: pdf.mill_header(canvas, _config(logo=b"<svg xmlns='x'/>"), title="Titolo"))
    assert b"/Subtype /Image" not in without and b"Frantoio Prova" in without
    # the logo (400 x 100 px: 50 mm wide at most, so 12.5 mm tall) pushes the text down
    assert below - below_logo == pytest.approx(12.5 * mm + 2 * mm, abs=0.5)


def test_logo_data_reads_the_configured_logo():
    data = _png(200, 50)
    assert pdf.logo_data(_config(logo=data)) == (data, 200, 50)
    assert pdf.logo_data(_config()) is None
    assert pdf.logo_data(_config(logo=b"not an image")) is None


@pytest.mark.django_db
@pytest.mark.parametrize(("width", "height"), [(4097, 300), (20000, 20000)])  # under and over Pillow's own limit
def test_a_stored_logo_over_the_side_limit_prints_no_logo_and_is_never_decoded(plain, settings, tmp_path, monkeypatch,
                                                                                caplog, width, height):
    from django.core.files.base import ContentFile
    from PIL import ImageFile

    from oilmill.tests.label_helpers import bomb_png

    settings.MEDIA_ROOT = tmp_path
    # stored without the upload's check, as a logo uploaded before it
    AppConfiguration.get_current().mill_logo.save("logo.png", ContentFile(bomb_png(width, height)))
    decoded = []
    load = ImageFile.ImageFile.load
    monkeypatch.setattr(ImageFile.ImageFile, "load", lambda image: decoded.append(image.size) or load(image))
    with caplog.at_level(logging.WARNING, logger="oilmill.services.pdf"):
        document, _ = _document(lambda canvas: pdf.mill_header(canvas, AppConfiguration.get_current(), title="Copia cliente"))
    assert b"/Subtype /Image" not in document and b"Copia cliente" in document
    assert decoded == []
    assert [record.getMessage() for record in caplog.records] == [
        "The mill's logo is over 4096 pixels per side: the documents print without it"
    ]


@pytest.mark.django_db
def test_the_header_reads_the_app_configuration(plain):
    config = AppConfiguration.get_current()
    config.mill_name = "Oleificio Sociale & C."
    config.save(update_fields=["mill_name"])
    document, _ = _document(lambda canvas: pdf.mill_header(canvas, AppConfiguration.get_current(), title="Copia cliente"))
    assert b"Oleificio Sociale & C." in document and b"Copia cliente" in document


# --- tables --------------------------------------------------------------------------------------


def test_a_table_draws_its_cells_and_returns_the_y_below(plain):
    rows = [("Formato", "Confezioni", "Litri", "Lotto"), ("Latta 5 L", "29", "145,00", "L26-0007"), ("Bottiglia 1 L", "5", "5,00", "L26-0007")]
    document, below = _document(lambda canvas: pdf.draw_table(canvas, rows, x=50, y=700, widths=[200, 80, 80, 100], header=True))
    for text in (b"Formato", b"Latta 5 L", b"145,00", b"Bottiglia 1 L", b"L26-0007"):
        assert text in document
    # three rows of 10-point text (leading 12.5) with 1 + 1 points of padding
    assert below == pytest.approx(700 - 3 * 14.5, abs=0.5)
    assert pdf.FONT_BOLD.encode() in document  # the header row


def test_long_text_wraps_in_its_column_and_is_escaped(plain):
    short, below_short = _document(lambda canvas: pdf.draw_table(canvas, [("Causale", "Restituzione")], x=50, y=700, widths=[80, 120]))
    long_reason = "Restituzione olio di proprieta in conto deposito come da richiesta del cliente"
    wrapped, below_long = _document(lambda canvas: pdf.draw_table(canvas, [("Causale", long_reason)], x=50, y=700, widths=[80, 120]))
    assert below_long < below_short - 20  # several lines
    assert b"Restituzione olio di" in wrapped and b"cliente" in wrapped
    # printed as typed, not read as markup (reportlab splits the text run at the "<")
    named, _ = _document(lambda canvas: pdf.draw_table(canvas, [("Rossi & Figli <srl>",)], x=50, y=700, widths=[300]))
    assert b"(Rossi & Figli <) Tj (srl) Tj (>) Tj" in named and b"&amp;" not in named and b"&lt;" not in named


def test_a_table_needs_one_cell_per_column():
    with pytest.raises(ValueError):
        _document(lambda canvas: pdf.draw_table(canvas, [("a", "b", "c")], x=50, y=700, widths=[100, 100]))
    _, below = _document(lambda canvas: pdf.draw_table(canvas, [], x=50, y=700, widths=[100]))
    assert below == 700


def test_header_and_table_compose_a_two_page_document(plain):
    def draw(canvas):
        for copy in ("Copia frantoio", "Copia cliente"):
            y = pdf.mill_header(canvas, _config(), title=f"DDT n. 12/2026 - {copy}")
            pdf.draw_table(canvas, [("Lotto", "L26-0007")], x=18 * mm, y=y, widths=[60 * mm, 60 * mm])
            canvas.showPage()

    buffer = BytesIO()
    canvas = pdf.new_canvas(buffer, title="DDT 12/2026")
    draw(canvas)
    canvas.save()
    document = buffer.getvalue()
    assert b"/Count 2" in document
    assert b"Copia frantoio" in document and b"Copia cliente" in document and document.count(b"L26-0007") == 2
