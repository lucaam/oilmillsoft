"""Delivery receipt of a weighing, with the QR of its public page and the PIN of the portal
(F4, docs/specs/fase-2-funzioni-competitor.md). Not a fiscal document.

- ``print_receipt(weighing_id, *, actor, fmt, copy, lang)``: one print. The first one gives the
  receipt its number in the campaign of the weighing's local date
  (``numbering.allocate("receipt:<campaign>")``); reprints keep it and count. The customer
  copy issues a new PIN (``services.pins``: only its hash is stored, the previous PIN stops
  working, decision C-2); the mill copy leaves the PIN alone. Everything (number, counter,
  PIN, audit ``receipt.printed`` and the PDF) happens in one transaction under the weighing's
  row lock: a PDF that fails to render consumes no number and changes no PIN.
- ``render_pdf(weighing, *, fmt, copy, lang, pin=None, masked=False) -> bytes``: the PDF alone,
  without writes but the weighing's public link (created when missing, for the QR). Also used
  by the customer portal (F5: ``copy="portal", masked=True``: masked name, never a PIN) and
  later by the PDF documents of Phase 3 (DDT).

The PIN is returned in clear once, to the caller, and is never logged, audited or stored.
"""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

from django.db import transaction
from django.db.models import Max
from django.utils import timezone

from config.current_user import get_current_request

from ..models import AppConfiguration, Campaign, DeliveryReceipt, PublicLink, Weighing
from ..public_payloads import mask_customer_name, public_absolute_url
from . import audit, numbering, pins

FORMATS = ("a4", "t80", "t58")
COPIES = ("customer", "mill")  # printable from the API; "portal" is render_pdf's only
RENDER_COPIES = COPIES + ("portal",)
LANGUAGES = ("it", "en")
SCALE_SOURCE = "scale_device"

FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
FONT = "DejaVuSans"
FONT_BOLD = "DejaVuSans-Bold"
# 1 in production; the tests set 0 to read the text of the page in the PDF bytes
PAGE_COMPRESSION = 1

KG = Decimal("0.001")


class ReceiptError(Exception):
    """A refused print: ``code`` for the client (``{detail, code}``), ``status`` for the view."""

    def __init__(self, code, detail, status=400):
        super().__init__(detail)
        self.code = code
        self.detail = detail
        self.status = status


@dataclass(frozen=True)
class PrintedReceipt:
    receipt: DeliveryReceipt
    pdf: bytes
    pin: str | None  # customer copy only: give it to the operator, never store it
    token: str  # of the public link in the QR


def receipt_key(campaign) -> str:
    return f"receipt:{campaign.label}"


def campaign_of(weighing):
    """The SIAN campaign of the weighing's local date (a 30 June weighing printed on 1 July
    stays in the previous campaign)."""
    return Campaign.for_date(timezone.localtime(weighing.occurred_at).date())


def check_options(fmt, copy, lang, *, copies=COPIES):
    if fmt not in FORMATS:
        raise ReceiptError("invalid_format", "Formato della ricevuta non valido (a4, t80 o t58).")
    if copy not in copies:
        raise ReceiptError("invalid_copy", "Copia della ricevuta non valida (customer o mill).")
    if lang not in LANGUAGES:
        raise ReceiptError("invalid_lang", "Lingua della ricevuta non valida (it o en).")


def print_receipt(weighing_id, *, actor, fmt="t80", copy="customer", lang="it") -> PrintedReceipt:
    """Print the receipt of a weighing (see the module doc). Raises ``Weighing.DoesNotExist``
    and ``ReceiptError`` (409 ``customer_required`` for a weighing without a customer)."""
    check_options(fmt, copy, lang)
    with transaction.atomic():
        # lock order (spec §3.3): the weighing, then its receipt, the counter and the link
        weighing = Weighing.objects.select_for_update().get(pk=weighing_id)
        if weighing.customer_id is None:
            raise ReceiptError(
                "customer_required", "Assegna un cliente alla pesata prima di stampare la ricevuta.", status=409
            )
        now = timezone.now()
        receipt = DeliveryReceipt.objects.select_for_update().filter(weighing=weighing).first()
        if receipt is None:
            campaign = campaign_of(weighing)
            floor = DeliveryReceipt.objects.filter(campaign=campaign).aggregate(m=Max("number"))["m"] or 0
            receipt = DeliveryReceipt.objects.create(
                weighing=weighing,
                campaign=campaign,
                number=numbering.allocate(receipt_key(campaign), floor=floor),
                print_count=1,
                last_printed_at=now,
            )
        else:
            receipt.print_count += 1
            receipt.last_printed_at = now
            receipt.save(update_fields=["print_count", "last_printed_at"])
        link = PublicLink.for_weighing(weighing)
        if not link.is_valid():  # revoked or expired: a new QR, or the paper would point nowhere
            link.reissue()
            audit.record("public_link.reissued", {"weighing_id": weighing.pk}, actor=actor, target=link)
        pin = pins.issue_pin(link) if copy == "customer" else None
        audit.record(
            "receipt.printed",
            {
                "weighing_id": weighing.pk,
                "number": receipt.number,
                "campaign": receipt.campaign.label,
                "copy": copy,
                "format": fmt,
                "print_count": receipt.print_count,
            },
            actor=actor,
            target=receipt,
        )
        pdf = render_pdf(weighing, fmt=fmt, copy=copy, lang=lang, pin=pin)
    return PrintedReceipt(receipt=receipt, pdf=pdf, pin=pin, token=link.token)


def receipt_status(weighing) -> dict:
    """``GET /weighings/{id}/receipt/``: the receipt so far (nulls before the first print)."""
    receipt = DeliveryReceipt.objects.select_related("campaign").filter(weighing=weighing).first()
    link = PublicLink.objects.filter(weighing=weighing).only("pin_issued_at").first()
    return {
        "number": receipt.number if receipt else None,
        "campaign": receipt.campaign.label if receipt else None,
        "print_count": receipt.print_count if receipt else 0,
        "last_printed_at": receipt.last_printed_at.isoformat() if receipt and receipt.last_printed_at else None,
        "pin_issued_at": link.pin_issued_at.isoformat() if link and link.pin_issued_at else None,
    }


# --- PDF ------------------------------------------------------------------------------------

TEXT = {
    "it": {
        "title": "Ricevuta di conferimento olive n. {number} – campagna {campaign}",
        "title_unnumbered": "Ricevuta di conferimento olive – campagna {campaign}",
        "copy_customer": "Copia cliente",
        "copy_mill": "Copia frantoio",
        "copy_portal": "Copia dal portale",
        "date": "Data e ora",
        "customer": "Cliente",
        "gross": "Lordo",
        "boxes": "Cassette",
        "tare": "Tara",
        "net": "Netto",
        "source": "Fonte",
        "status": "Stato",
        "validated": "Validata",
        "to_validate": "Da validare",
        "alibi": "ID alibi",
        "partita": "Partita",
        "partita_value": "n. {number}",
        "provenance": "Provenienza",
        "cultivar": "Cultivar",
        "harvest_date": "Raccolta",
        "harvest_method": "Metodo di raccolta",
        "organic": "Biologico",
        "yes": "sì",
        "certification": "Certificazione",
        "qr": "Inquadra il QR per seguire la lavorazione.",
        "pin": "PIN",
        "pin_help": "Serve per vedere i dettagli dal QR. Una ristampa lo sostituisce.",
        "signature": "Firma del conferente",
        "not_fiscal": "Documento non fiscale",
        "sources": {"scale_device": "Bilancia", "forklift.log": "Muletto", "manual": "Manuale"},
        "methods": {"hand": "a mano", "mechanical": "meccanica", "ground": "da terra"},
    },
    "en": {
        "title": "Olive delivery receipt no. {number} – campaign {campaign}",
        "title_unnumbered": "Olive delivery receipt – campaign {campaign}",
        "copy_customer": "Customer copy",
        "copy_mill": "Mill copy",
        "copy_portal": "Portal copy",
        "date": "Date and time",
        "customer": "Customer",
        "gross": "Gross",
        "boxes": "Crates",
        "tare": "Tare",
        "net": "Net",
        "source": "Source",
        "status": "Status",
        "validated": "Validated",
        "to_validate": "To be validated",
        "alibi": "Alibi ID",
        "partita": "Batch",
        "partita_value": "no. {number}",
        "provenance": "Provenance",
        "cultivar": "Cultivar",
        "harvest_date": "Harvest",
        "harvest_method": "Harvest method",
        "organic": "Organic",
        "yes": "yes",
        "certification": "Certification",
        "qr": "Scan the QR code to follow the processing.",
        "pin": "PIN",
        "pin_help": "Needed to see the details from the QR code. A reprint replaces it.",
        "signature": "Signature of the grower",
        "not_fiscal": "Not a fiscal document",
        "sources": {"scale_device": "Scale", "forklift.log": "Forklift", "manual": "Manual"},
        "methods": {"hand": "by hand", "mechanical": "mechanical", "ground": "from the ground"},
    },
}

# page width in points (mm * 72 / 25.4), margins and QR side in mm
LAYOUT = {
    "a4": {"margin": 18, "qr": 40, "title": 14, "body": 10, "pin": 22},
    "t80": {"margin": 4, "qr": 34, "title": 10, "body": 8, "pin": 18},
    "t58": {"margin": 3, "qr": 30, "title": 9, "body": 7, "pin": 15},
}
THERMAL_WIDTH_MM = {"t80": 80, "t58": 58}


def _register_fonts():
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    registered = pdfmetrics.getRegisteredFontNames()
    if FONT not in registered:
        pdfmetrics.registerFont(TTFont(FONT, str(FONT_DIR / "DejaVuSans.ttf")))
    if FONT_BOLD not in registered:
        pdfmetrics.registerFont(TTFont(FONT_BOLD, str(FONT_DIR / "DejaVuSans-Bold.ttf")))


def _kg(value, lang) -> str:
    if value is None:
        return "—"
    text = f"{Decimal(value).quantize(KG, rounding=ROUND_HALF_UP):,}"  # 1,234.500
    if lang == "it":
        text = text.replace(",", " ").replace(".", ",").replace(" ", ".")
    return f"{text} kg"


def _when(value, lang) -> str:
    local = timezone.localtime(value)
    return local.strftime("%d/%m/%Y %H:%M" if lang == "it" else "%Y-%m-%d %H:%M")


def _day(value, lang) -> str:
    return value.strftime("%d/%m/%Y" if lang == "it" else "%Y-%m-%d")


def _customer_label(customer, masked) -> str:
    if customer is None:
        return "—"
    name = mask_customer_name(customer) if masked else (
        customer.full_name or f"{customer.first_name} {customer.last_name}".strip()
    )
    return f"{customer.customer_number} – {name}" if name else customer.customer_number


def _qr_url(link) -> str:
    """The public page of the weighing (as the weighing page's "QR" link): PUBLIC_BASE_URL, or
    the host of the request being served; a relative path without either."""
    path = f"/public/weighing?t={link.token}"
    request = get_current_request()
    if request is not None:
        return public_absolute_url(request, path)
    from django.conf import settings

    base = getattr(settings, "PUBLIC_BASE_URL", "")
    return f"{base}{path}" if base else path


def _logo(max_width, max_height):
    from reportlab.lib.utils import ImageReader
    from reportlab.platypus import Image

    config = AppConfiguration.get_current()
    if not config.mill_logo:
        return None
    try:
        with config.mill_logo.open("rb") as handle:
            data = handle.read()
        width, height = ImageReader(BytesIO(data)).getSize()  # raster images only (no SVG)
        scale = min(max_width / width, max_height / height, 1)
        return Image(BytesIO(data), width=width * scale, height=height * scale)
    except Exception:  # missing file, SVG, broken image: the receipt prints without the logo
        return None


def _qr(url, side):
    from reportlab.graphics.barcode.qr import QrCodeWidget
    from reportlab.graphics.shapes import Drawing

    widget = QrCodeWidget(url, barLevel="M")
    x1, y1, x2, y2 = widget.getBounds()
    drawing = Drawing(side, side, transform=[side / (x2 - x1), 0, 0, side / (y2 - y1), 0, 0])
    drawing.add(widget)
    return drawing


def _rows(weighing, text, lang):
    """(label, value) of the delivery: weights, source, status, alibi, provenance, partita."""
    rows = [
        (text["gross"], _kg(weighing.gross_kg, lang)),
        (text["boxes"], str(weighing.box_count) if weighing.box_count is not None else "—"),
        (text["tare"], _kg(weighing.tare_kg, lang)),
        (text["net"], _kg(weighing.net_kg, lang)),
        (text["source"], text["sources"].get(weighing.source, weighing.source)),
        (text["status"], text["validated"] if weighing.is_validated else text["to_validate"]),
    ]
    alibi = str((weighing.raw or {}).get("alibi") or "").strip() if isinstance(weighing.raw, dict) else ""
    if weighing.source == SCALE_SOURCE and alibi:
        rows.append((text["alibi"], alibi))
    if weighing.queue_ticket_id:
        rows.append((text["partita"], text["partita_value"].format(number=weighing.queue_ticket.queue_number)))
    return rows


def _provenance_rows(weighing, text, lang):
    rows = []
    if weighing.cultivar_id:
        rows.append((text["cultivar"], weighing.cultivar.name))
    if weighing.harvest_date:
        rows.append((text["harvest_date"], _day(weighing.harvest_date, lang)))
    if weighing.harvest_method:
        rows.append((text["harvest_method"], text["methods"].get(weighing.harvest_method, weighing.harvest_method)))
    if weighing.is_organic:
        rows.append((text["organic"], text["yes"]))
    if weighing.certification:
        label = weighing.get_certification_display()
        rows.append((text["certification"], f"{label} {weighing.certification_name}".strip()))
    return rows


def page_width(fmt) -> float:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm

    return A4[0] if fmt == "a4" else THERMAL_WIDTH_MM[fmt] * mm


def render_pdf(weighing, *, fmt, copy, lang, pin=None, masked=False) -> bytes:
    """The receipt of ``weighing`` as PDF bytes (A4, or thermal 80/58 mm as tall as the content).

    ``copy``: "customer" (with the PIN box when ``pin`` is given), "mill" (no PIN, signature
    line) or "portal" (F5: never a PIN). ``masked``: the customer's name masked as on the public
    pages (the portal). Contains only: mill logo and name, number, campaign, date and time,
    customer number and name, weights and crates with their source, the state, the alibi id
    (scale weighings), the provenance, the partita number, the QR of the public page and the
    PIN box, and "Not a fiscal document"."""
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_CENTER
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    check_options(fmt, copy, lang, copies=RENDER_COPIES)
    if copy != "customer":
        pin = None  # the mill and portal copies never carry a PIN
    _register_fonts()
    text = TEXT[lang]
    layout = LAYOUT[fmt]
    width = page_width(fmt)
    margin = layout["margin"] * mm
    usable = width - 2 * margin
    body, title_size = layout["body"], layout["title"]

    def style(name, size=body, font=FONT, align=0, leading=None, space=0):
        return ParagraphStyle(
            name, fontName=font, fontSize=size, leading=leading or size * 1.25, alignment=align, spaceAfter=space
        )

    normal = style("body")
    bold = style("bold", font=FONT_BOLD)
    centered = style("centered", align=TA_CENTER)
    p = lambda value, st=normal: Paragraph(escape(str(value)), st)  # noqa: E731

    config = AppConfiguration.get_current()
    receipt = DeliveryReceipt.objects.select_related("campaign").filter(weighing=weighing).first()
    campaign = receipt.campaign.label if receipt else campaign_of(weighing).label
    link = PublicLink.for_weighing(weighing)

    story = []
    logo = _logo(usable if fmt != "a4" else 50 * mm, 18 * mm if fmt == "a4" else 14 * mm)
    if logo is not None:
        story += [logo, Spacer(1, 2 * mm)]
    story.append(p(config.mill_name, style("mill", size=title_size + 2, font=FONT_BOLD, space=2 * mm)))
    title = (text["title"] if receipt else text["title_unnumbered"]).format(
        number=receipt.number if receipt else "", campaign=campaign
    )
    story.append(p(title, style("title", size=title_size, font=FONT_BOLD, space=1 * mm)))
    story.append(p(text[f"copy_{copy}"], bold))
    story.append(Spacer(1, 2 * mm))

    label_width = usable * (0.4 if fmt == "a4" else 0.45)

    def table(rows):
        data = [[p(label, normal), p(value, bold)] for label, value in rows]
        grid = Table(data, colWidths=[label_width, usable - label_width], hAlign="LEFT")
        grid.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("RIGHTPADDING", (0, 0), (-1, -1), 2),
            ("TOPPADDING", (0, 0), (-1, -1), 1),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 1),
        ]))
        return grid

    story.append(table([
        (text["date"], _when(weighing.occurred_at, lang)),
        (text["customer"], _customer_label(weighing.customer, masked)),
    ]))
    story += [Spacer(1, 1.5 * mm), HRFlowable(width="100%", thickness=0.5, color=colors.grey), Spacer(1, 1.5 * mm)]
    story.append(table(_rows(weighing, text, lang)))
    provenance = _provenance_rows(weighing, text, lang)
    if provenance:
        story += [Spacer(1, 2 * mm), p(text["provenance"], bold), Spacer(1, 0.5 * mm), table(provenance)]

    qr = _qr(_qr_url(link), layout["qr"] * mm)
    qr.hAlign = "CENTER"
    story += [Spacer(1, 3 * mm), qr, p(text["qr"], centered)]

    if pin:
        pin_box = Table(
            [
                [p(text["pin"], style("pin_label", align=TA_CENTER, font=FONT_BOLD))],
                [p(pin, style("pin", size=layout["pin"], font=FONT_BOLD, align=TA_CENTER))],
                [p(text["pin_help"], style("pin_help", size=body - 1, align=TA_CENTER))],
            ],
            colWidths=[min(usable, 80 * mm)],
        )
        pin_box.setStyle(TableStyle([
            ("BOX", (0, 0), (-1, -1), 1.2, colors.black),
            ("TOPPADDING", (0, 0), (-1, -1), 2),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ]))
        story += [Spacer(1, 3 * mm), pin_box]
    if copy == "mill":
        story += [
            Spacer(1, 10 * mm),
            HRFlowable(width="80%", thickness=0.5, color=colors.black),
            p(text["signature"], centered),
        ]
    story += [Spacer(1, 4 * mm), p(text["not_fiscal"], style("footer", font=FONT_BOLD, align=TA_CENTER))]

    if fmt == "a4":
        pagesize = A4
    else:  # a roll: the page is as tall as the content (plus a margin for rounding)
        height = 2 * margin + 10 * mm
        for flowable in story:
            _, h = flowable.wrap(usable, A4[1] * 10)
            height += h + flowable.getSpaceBefore() + flowable.getSpaceAfter()
        pagesize = (width, height)

    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=pagesize,
        leftMargin=margin,
        rightMargin=margin,
        topMargin=margin,
        bottomMargin=margin,
        title=title,
        author=config.mill_name,
        pageCompression=PAGE_COMPRESSION,
        invariant=0,
    )
    doc.build(story)
    return buffer.getvalue()
