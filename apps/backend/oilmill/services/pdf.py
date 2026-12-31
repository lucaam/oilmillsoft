"""PDF building blocks of the printed documents: the fonts, the pages (A4, thermal rolls), the canvas,
the mill's header with its logo, wrapped tables. Coordinates are points from the bottom left corner;
every text is escaped. Nothing here writes to the database.
"""

import logging
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

from . import images

logger = logging.getLogger(__name__)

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
    """``(bytes, width, height)`` of the mill's logo, or None (none, unreadable, SVG, broken or too large)."""
    from reportlab.lib.utils import ImageReader

    if not config.mill_logo:
        return None
    try:
        with config.mill_logo.open("rb") as handle:
            data = handle.read()
        # a logo stored before the upload's check would be decoded, hundreds of MB, at every print
        images.check_size(BytesIO(data), field="mill_logo")
        width, height = ImageReader(BytesIO(data)).getSize()  # raster images only (no SVG)
    except images.ImageError:
        logger.warning("The mill's logo is over %s pixels per side: the documents print without it", images.MAX_SIDE)
        return None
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
    """Logo, mill name and ``title`` at the top left of the current page: the y under the title."""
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
        except Exception:  # noqa: S110 (an image reportlab sizes but cannot draw: no logo)
            pass
    for text, size in ((config.mill_name, HEADER_NAME_SIZE), (title, HEADER_TITLE_SIZE)):
        paragraph = _paragraph(text, paragraph_style(f"header_{size}", size=size, font=FONT_BOLD))
        _, h = paragraph.wrap(usable, page_h)
        paragraph.drawOn(canvas, margin, y - h)
        y -= h + 2 * mm
    return y


def draw_table(canvas, rows, *, x, y, widths, header=False, font_size=TABLE_FONT_SIZE) -> float:
    """``rows`` of cells, one per column of ``widths``, from the top left corner (``x``, ``y``) down: the y under it."""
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
