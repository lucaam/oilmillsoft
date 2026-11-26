"""The courtesy copy of an e-invoice (WG-F, docs/specs/parere-ondata-g.md §3.3, §3.5): a PDF in read
only, drawn on request from what the file says (the parties of ``recipient_snapshot``, the lines,
the summary, the stamp duty), for the customer without a recipient code or PEC, after an MC, or for
the producer of a self-invoice. It is **not** the fiscal document: the e-invoice is the XML sent to
the SdI, and the copy says so. Never stored: it can always be drawn again, identical, from the
immutable data.

``courtesy_copy(einvoice) -> (filename, bytes)``; the view audits ``einvoice.copy_printed``.
"""

from io import BytesIO
from itertools import zip_longest

from ...models import AppConfiguration, EInvoice
from .. import pdf
from . import amounts, drafts
from .common import price_text, quantity_text, rate_text, text

NOTICE = ("Copia di cortesia, priva di valore fiscale. La fattura elettronica è il file XML trasmesso al Sistema di "
          "Interscambio ed è disponibile nell'area riservata «Fatture e Corrispettivi» dell'Agenzia delle Entrate.")
LINES_PER_PAGE = 22
TYPES = {"TD01": "Fattura", "TD02": "Acconto/anticipo su fattura", "TD04": "Nota di credito", "TD24": "Fattura differita"}


def _party_lines(party):
    if not party:
        return []
    name = party.get("name") or {}
    lines = [name.get("denomination") or " ".join(part for part in (name.get("first_name"), name.get("last_name")) if part)]
    seat = party.get("seat") or {}
    street = " ".join(part for part in (seat.get("address"), seat.get("street_number")) if part)
    lines.append(street)
    lines.append(" ".join(part for part in (seat.get("postal_code"), seat.get("city"),
                                            f"({seat['province']})" if seat.get("province") else "") if part))
    if party.get("vat_number"):
        lines.append(f"P.IVA {party.get('vat_country', 'IT')}{party['vat_number']}")
    if party.get("tax_code"):
        lines.append(f"C.F. {party['tax_code']}")
    return [line for line in lines if line]


def courtesy_copy(einvoice):
    if einvoice.status == EInvoice.STATUS_DRAFT or not einvoice.recipient_snapshot:
        raise ValueError("A draft has no copy")
    from reportlab.lib.units import mm

    config = AppConfiguration.get_current()
    number = drafts.number_text(einvoice)
    buffer = BytesIO()
    canvas = pdf.new_canvas(buffer, title=f"Copia di cortesia {number}", author=config.mill_name)
    page_w, _page_h = canvas._pagesize
    margin = pdf.HEADER_MARGIN_MM * mm
    usable = page_w - 2 * margin
    kind = TYPES.get(einvoice.document_type, einvoice.document_type)
    if einvoice.self_invoice:
        kind = "Autofattura"
    title = f"{kind} n. {number} del {einvoice.issued_on.strftime('%d/%m/%Y')} ({einvoice.document_type})"
    snapshot = einvoice.recipient_snapshot or {}
    customer = snapshot.get("customer") or {}
    mill = {"name": {"denomination": config.legal_name}, "vat_country": "IT", "vat_number": config.vat_number,
            "tax_code": config.tax_code if config.tax_code != config.vat_number else "",
            "seat": {"address": config.seat_address, "street_number": config.seat_street_number,
                     "postal_code": config.seat_postal_code, "city": config.seat_city, "province": config.seat_province}}
    seller, buyer = (customer, mill) if einvoice.self_invoice else (mill, customer)
    lines = list(einvoice.lines.order_by("line_number"))
    rows = [["#", "Descrizione", "Q.tà", "U.m.", "Prezzo unit.", "Imponibile", "IVA"]]
    for line in lines:
        rows.append([str(line.line_number), line.description, quantity_text(line.quantity) or "", line.unit_of_measure,
                     price_text(line.unit_price), text(line.total_price),
                     line.vat_nature or f"{rate_text(line.vat_rate)} %"])
    chunks = [rows[1:][index:index + LINES_PER_PAGE] for index in range(0, max(len(rows) - 1, 1), LINES_PER_PAGE)]
    widths = [8 * mm, usable - 8 * mm - 20 * mm - 12 * mm - 26 * mm - 24 * mm - 16 * mm, 20 * mm, 12 * mm, 26 * mm, 24 * mm,
              16 * mm]
    for page, chunk in enumerate(chunks):
        y = pdf.mill_header(canvas, config, title=title)
        y = pdf.draw_table(canvas, [[NOTICE]], x=margin, y=y, widths=[usable], font_size=8) - 3 * mm
        if page == 0:
            heading = ["Cedente / prestatore", "Cessionario / committente"]
            body = [list(pair) for pair in zip_longest(_party_lines(seller), _party_lines(buyer), fillvalue="")]
            y = pdf.draw_table(canvas, [heading, *body], x=margin, y=y, widths=[usable / 2, usable / 2], header=True) - 4 * mm
            if einvoice.corrects_id:
                y = pdf.draw_table(canvas, [[f"Rettifica la fattura n. {drafts.number_text(einvoice.corrects)} del "
                                             f"{einvoice.corrects.issued_on.strftime('%d/%m/%Y')}"]], x=margin, y=y,
                                   widths=[usable]) - 2 * mm
        y = pdf.draw_table(canvas, [rows[0], *chunk], x=margin, y=y, widths=widths, header=True, font_size=8) - 4 * mm
        if page == len(chunks) - 1:
            summary = [["Aliquota / natura", "Imponibile", "Imposta"]]
            for row in amounts.summary(lines):
                summary.append([row["nature"] or f"{rate_text(row['vat_rate'])} %", text(row["taxable"]), text(row["vat"])])
            y = pdf.draw_table(canvas, summary, x=margin, y=y, widths=[usable / 2, usable / 4, usable / 4], header=True) - 3 * mm
            totals = [["Totale documento", f"{text(einvoice.total_amount)} EUR"]]
            if einvoice.stamp_duty_virtual:
                totals.append(["Imposta di bollo assolta in modo virtuale", f"{text(einvoice.stamp_duty_amount)} EUR"])
            channel = snapshot.get("channel") or {}
            totals.append(["Codice destinatario", channel.get("recipient_code") or ""])
            if einvoice.sdi_id:
                totals.append(["Identificativo SdI", einvoice.sdi_id])
            pdf.draw_table(canvas, totals, x=margin, y=y, widths=[usable * 3 / 4, usable / 4])
        canvas.showPage()
    canvas.save()
    filename = f"copia-cortesia-{number.replace('/', '-')}-{einvoice.issued_on.isoformat()}.pdf"
    return filename, buffer.getvalue()
