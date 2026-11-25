"""PDF building blocks shared by the printed documents (F0, docs/specs/amministrazione-sian-
pacchetti.md §2 F0): extracted from services.receipts (F4), whose output does not change, for
the delivery notes of ADM-3 (services.delivery_notes) and the documents after them.

- ``register_fonts()``: DejaVu Sans and DejaVu Sans Bold (``FONT``, ``FONT_BOLD``), the fonts of
  every document (they carry the Italian accents and the euro sign); idempotent.
- ``page_width(fmt)`` and ``page_size(fmt, *, height=None)``: ``a4`` (portrait), or a thermal
  roll ``t80``/``t58`` as wide as the roll and ``height`` points tall (the content's height,
  which only the caller knows: a roll without it is a ``ValueError``).
- ``new_canvas(buffer, *, fmt="a4", title, author)``: a reportlab canvas of that page with the
  fonts registered and the page compression of ``PAGE_COMPRESSION`` (1; the tests set 0 to read
  the text in the bytes), for the documents drawn on a canvas (``mill_header``, ``draw_table``).
- ``mill_header(canvas, config, *, title)``: the mill's logo (when it is a readable raster
  image) and name (``AppConfiguration``) and the document's title at the top of the current
  page; returns the y below it.
- ``draw_table(canvas, rows, *, x, y, widths)``: rows of text cells drawn from (``x``, ``y``),
  the top left corner, down, each cell wrapped in its column; returns the y below the table.
  ``header=True`` sets the first row in bold with a rule under it.
- ``logo_data(config)``: ``(bytes, width, height)`` of the mill's logo, ``None`` without one or
  when it cannot be read (an SVG, a missing file): a document prints without it.
- ``paragraph_style(...)`` and ``TABLE_STYLE``: the paragraph and table styles of the receipts,
  shared with ``draw_table``.

Coordinates are reportlab points from the bottom left corner of the page. Every text is escaped:
a name with ``&`` or ``<`` prints as typed. Nothing here writes to the database or stores a file.
"""

from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
FONT = "DejaVuSans"
FONT_BOLD = "DejaVuSans-Bold"
# 1 in production; the tests set 0 to read the text of the page in the PDF bytes (new_canvas;
# services.receipts keeps its own switch)
PAGE_COMPRESSION = 1

FORMATS = ("a4", "t80", "t58")
THERMAL_WIDTH_MM = {"t80": 80, "t58": 58}

HEADER_MARGIN_MM = 18  # the A4 margin of the receipts
HEADER_LOGO_MAX_MM = (50, 18)  # width, height
HEADER_NAME_SIZE = 16
HEADER_TITLE_SIZE = 14
TABLE_FONT_SIZE = 10

# the cells of a table flush with its frame, as on the receipts
TABLE_STYLE = (
    ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ("LEFTPADDING", (0, 0), (-1, -1), 0),
    ("RIGHTPADDING", (0, 0), (-1, -1), 2),
    ("TOPPADDING", (0, 0), (-1, -1), 1),
    ("BOTTOMPADDING", (0, 0), (-1, -1), 1),
)


def register_fonts():
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    registered = pdfmetrics.getRegisteredFontNames()
    if FONT not in registered:
        pdfmetrics.registerFont(TTFont(FONT, str(FONT_DIR / "DejaVuSans.ttf")))
    if FONT_BOLD not in registered:
        pdfmetrics.registerFont(TTFont(FONT_BOLD, str(FONT_DIR / "DejaVuSans-Bold.ttf")))


def _check_format(fmt):
    if fmt not in FORMATS:
        raise ValueError(f"Unknown page format {fmt!r}: one of {', '.join(FORMATS)}")


def page_width(fmt) -> float:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm

    _check_format(fmt)
    return A4[0] if fmt == "a4" else THERMAL_WIDTH_MM[fmt] * mm


def page_size(fmt, *, height=None) -> tuple:
    """``(width, height)`` in points: A4 portrait, or the roll's width and ``height``."""
    from reportlab.lib.pagesizes import A4

    _check_format(fmt)
    if fmt == "a4":
        return A4
    if height is None:
        raise ValueError(f"A {fmt} roll is as tall as its content: pass its height")
    return (page_width(fmt), height)


def paragraph_style(name, *, size, font=FONT, align=0, leading=None, space=0):
    from reportlab.lib.styles import ParagraphStyle

    return ParagraphStyle(name, fontName=font, fontSize=size, leading=leading or size * 1.25, alignment=align, spaceAfter=space)


def logo_data(config):
    """``(bytes, width, height)`` of ``config.mill_logo``, or ``None`` (no logo, unreadable file,
    SVG or broken image)."""
    from reportlab.lib.utils import ImageReader

    if not config.mill_logo:
        return None
    try:
        with config.mill_logo.open("rb") as handle:
            data = handle.read()
        width, height = ImageReader(BytesIO(data)).getSize()  # raster images only (no SVG)
    except Exception:  # missing file, SVG, broken image: the document prints without the logo
        return None
    return data, width, height


def new_canvas(buffer, *, fmt="a4", height=None, title="", author=""):
    from reportlab.pdfgen.canvas import Canvas

    register_fonts()
    canvas = Canvas(buffer, pagesize=page_size(fmt, height=height), pageCompression=PAGE_COMPRESSION, invariant=0)
    canvas.setTitle(title)
    canvas.setAuthor(author)
    return canvas


def _paragraph(text, style):
    from reportlab.platypus import Paragraph

    return Paragraph(escape("" if text is None else str(text)), style)


def mill_header(canvas, config, *, title, margin=None) -> float:
    """Logo, mill name and ``title`` at the top left of the canvas' current page, within
    ``margin`` points (default 18 mm); returns the y under the title."""
    from reportlab.lib.units import mm
    from reportlab.lib.utils import ImageReader

    register_fonts()
    page_w, page_h = canvas._pagesize
    margin = HEADER_MARGIN_MM * mm if margin is None else margin
    usable = page_w - 2 * margin
    y = page_h - margin
    logo = logo_data(config)
    if logo is not None:
        data, width, height = logo
        max_w, max_h = (value * mm for value in HEADER_LOGO_MAX_MM)
        scale = min(max_w / width, max_h / height, 1)
        try:
            canvas.drawImage(ImageReader(BytesIO(data)), margin, y - height * scale, width=width * scale,
                             height=height * scale, mask="auto")
            y -= height * scale + 2 * mm
        except Exception:  # an image reportlab sizes but cannot draw: no logo
            pass
    for text, size in ((config.mill_name, HEADER_NAME_SIZE), (title, HEADER_TITLE_SIZE)):
        paragraph = _paragraph(text, paragraph_style(f"header_{size}", size=size, font=FONT_BOLD))
        _, h = paragraph.wrap(usable, page_h)
        paragraph.drawOn(canvas, margin, y - h)
        y -= h + 2 * mm
    return y


def draw_table(canvas, rows, *, x, y, widths, header=False, font_size=TABLE_FONT_SIZE) -> float:
    """``rows`` (sequences of cell texts, one per column of ``widths``) from (``x``, ``y``), the
    table's top left corner, down; returns the y under the table. Long texts wrap in their cell."""
    from reportlab.lib import colors
    from reportlab.platypus import Table, TableStyle

    register_fonts()
    rows = [list(row) for row in rows]
    if not rows:
        return y
    if any(len(row) != len(widths) for row in rows):
        raise ValueError("Every row needs one cell per column width")
    normal = paragraph_style("table_cell", size=font_size)
    bold = paragraph_style("table_header", size=font_size, font=FONT_BOLD)
    data = [
        [_paragraph(cell, bold if header and index == 0 else normal) for cell in row]
        for index, row in enumerate(rows)
    ]
    commands = list(TABLE_STYLE)
    if header:
        commands.append(("LINEBELOW", (0, 0), (-1, 0), 0.5, colors.black))
    table = Table(data, colWidths=list(widths), hAlign="LEFT")
    table.setStyle(TableStyle(commands))
    _, height = table.wrapOn(canvas, sum(widths), canvas._pagesize[1])
    table.drawOn(canvas, x, y - height)
    return y - height
