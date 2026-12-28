"""Delivery notes (DDT) giving a customer's oil back, packaged by lot or bulk (ADM-3, wave F;
docs/specs/amministrazione-sian-pacchetti.md §8.3; domain opinion docs/specs/amministrazione-
parere-ondata-f.md §1, decisions 6-8 and 10; DPR 472/1996 art. 1 c. 3, DPR 441/1997 art. 1).

- **Issue** (``issue``): lines ``packaged`` (``run_id``, ``format_id``, ``units``; the litres
  from the format) or ``bulk`` (``movement_id`` of a ``return_bulk`` of the customer, with its
  kg). Every line is the customer's (400 ``ddt_customer_mismatch``); the units within the lot's
  balance per format (409 ``ddt_exceeds_lot {run_id, format_id, available_units}``); a reversed
  lot 409 ``lot_reversed``; a bulk movement in another issued DDT 409 ``movement_in_ddt``, and a
  DDT dated before its withdrawal 400 ``ddt_before_withdrawal``. A lot's goods are described
  with the guide's wording of its category, organic and "atto a divenire DOP/IGP <name>".
- **Sender and recipient**: "Mittente (frantoio)" from the mill's legal data
  (``AppConfiguration``: without the name, the registered office or the VAT number 409
  ``mill_data_missing``) and "Destinatario (proprietario dell'olio)": a return, not a sale. The
  reason (``causale``) is the request's or the default "Restituzione olio ottenuto da
  lavorazione conto terzi", "… in conto deposito" for the oil of a deposit (T0B: every DDT of
  this wave). Sender, recipient, carrier and the lines' descriptions are frozen in ``snapshot``
  at the issue: a reprint never changes when an address changes later. Without the plant's
  address the place of departure is the registered office: the issue warns
  ``plant_address_missing`` (info), right only if the plant is there.
- **Date and number**: ``issued_on`` today by default, never in the future; a past date needs a
  ``backdate_reason`` (400 ``backdate_reason_required``) and warns ``ddt_backdated {days}``;
  never before a lot's bottling day. The number is ``numbering.allocate("ddt:<year>")`` of the
  year of ``issued_on``, taken last; then a date earlier than the previous DDT of that year is a
  409 ``ddt_date_before_previous`` (numbers and dates stay in step, also across the new year:
  the counter row serialises the issues of a year, so the check sees every earlier one).
- **Immutable**: a DDT is never edited; a mistake is voided (ADMINS, with a reason; the number is
  never reused) and a new one issued. Voiding reopens the requests its lots had closed.
- **Copies**: two pages, "Copia frantoio" and "Copia cliente"; a third "Copia vettore" when the
  carrier transports (to be confirmed with the accountant). Each print increments
  ``print_count``; the PDF is never stored. A catering format adds the note "solo uso cucina",
  and at the table a tamper-evident closure that prevents the reuse (L. 9/2013 art. 7 c. 2).

Wave G (WG-S): ``issue_pomace``, the DDT of a pomace exit (kind ``pomace``, one ``pomace`` line with
its kg and weighing, the recipient the counterparty), in the same series per year; voided and
printed as the others (the PDF names the "Destinatario"). A G5 or G9 exit without a counterparty
goes to the mill's own site (``customer`` null, the recipient ``own_site_recipient``: S-8).

Lock order (§1.4): the tanks of the lots and of the bulk withdrawals (``bottling.lock_for_ddt``,
as a TL and its reversal: the SIAN lines the hooks write reference them, and the deferred foreign
keys are checked at the commit), the requests of the lots, the lots, the bulk movements' rows, the
DDT, then the counter. The SIAN hooks (``on_delivery_note``: the T9 of each lot and
the document of the T6 of the bulk lines; ``on_delivery_note_voided``) run after the writes;
``bottling.updated`` goes to the staff group once committed; the audit (``ddt.issued``,
``ddt.voided``, ``ddt.printed``) never names the customer.
"""

import logging
from datetime import date, datetime, timedelta
from decimal import Decimal
from io import BytesIO
from itertools import zip_longest
from types import SimpleNamespace

from django.db import transaction
from django.db.models import F, Max
from django.utils import timezone

from ..models import AppConfiguration, BottlingRun, DeliveryNote, DeliveryNoteLine, EInvoiceLine, TankMovement
from . import bottling, numbering, pdf, sian_hooks, staff_alerts, stock
from .audit import record as audit
from .bottling import BottlingError
from .common import MILLI, as_id, text

logger = logging.getLogger(__name__)

ZERO = Decimal("0.00")
REASON_PROCESSING = "Restituzione olio ottenuto da lavorazione conto terzi"
REASON_DEPOSIT = DeliveryNote.DEFAULT_REASON  # "… in conto deposito": the model's default too
REASON_MAX = 120
CARRIER_MAX = 120
NOTES_MAX = 1000
MAX_BACK_DAYS = 365
# the mill's legal data a DDT cannot be issued without (the "generalità del cedente")
REQUIRED_MILL_FIELDS = ("legal_name", "registered_office", "vat_number")
COPIES = ("mill", "customer")
COPY_LABELS = {"mill": "Copia frantoio", "customer": "Copia cliente", "carrier": "Copia vettore"}
TRANSPORT_LABELS = {
    DeliveryNote.TRANSPORT_SENDER: "Mittente",
    DeliveryNote.TRANSPORT_RECIPIENT: "Destinatario",
    DeliveryNote.TRANSPORT_CARRIER: "Vettore",
}
# L. 9/2013 art. 7 c. 2: at the table, labelled packages whose closure cannot be opened without
# showing it and whose protection prevents their reuse once empty (the "antirabbocco")
CATERING_NOTE = ("Formati per la ristorazione: solo uso cucina e preparazione dei pasti; per la tavola, confezioni "
                 "etichettate con chiusura antimanomissione e un sistema che ne impedisca il riutilizzo una volta "
                 "esaurite (antirabbocco, L. 9/2013 art. 7 c. 2).")
EVENT = bottling.EVENT


def default_reason(*, deposit=True) -> str:
    """The default causale (domain opinion §1, decision 6): the oil of a deposit (T0B) "…in conto
    deposito"; the plain one is for a return without deposit (a DDT of a T0A return, not in this
    wave)."""
    return REASON_DEPOSIT if deposit else REASON_PROCESSING


def missing_mill_fields(config=None) -> list:
    config = config or AppConfiguration.get_current()
    return [field for field in REQUIRED_MILL_FIELDS if not (getattr(config, field, "") or "").strip()]


def key(year) -> str:
    return f"ddt:{year}"


# --- what the request says ------------------------------------------------------------------------


def parse_day(value, field="issued_on"):
    if value in (None, ""):
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    try:
        return date.fromisoformat(str(value).strip())
    except ValueError:
        raise BottlingError(400, "invalid_date", f"{field}: una data AAAA-MM-GG.", field=field) from None


def issue_day(value, backdate_reason) -> tuple:
    """``(issued_on, backdate_reason, warnings)``: today by default, never in the future nor more
    than a year back; a past day with a reason (10 to 200 characters) and ``ddt_backdated``."""
    today = timezone.localdate()
    day = parse_day(value) or today
    if day > today:
        raise BottlingError(400, "invalid_date", "Il DDT non può avere una data futura.", field="issued_on")
    if day < today - timedelta(days=MAX_BACK_DAYS):
        raise BottlingError(400, "invalid_date", "Il DDT non può essere più vecchio di un anno.", field="issued_on")
    if day == today:
        return day, "", []
    try:
        reason = stock.clean_reason(backdate_reason, code="backdate_reason_required")
    except stock.StockError as exc:
        raise BottlingError(400, exc.code, "Una data passata richiede un motivo.", field="backdate_reason", **exc.extra) from None
    return day, reason, [{"code": "ddt_backdated", "severity": "warning", "days": (today - day).days}]


def _transport(transport_by, carrier_name):
    transport_by = transport_by or DeliveryNote.TRANSPORT_RECIPIENT
    if transport_by not in TRANSPORT_LABELS:
        raise BottlingError(400, "invalid_transport", "Trasporto a cura di: sender, recipient o carrier.", field="transport_by")
    carrier_name = carrier_name.strip() if isinstance(carrier_name, str) else ""
    if transport_by == DeliveryNote.TRANSPORT_CARRIER and not carrier_name:
        raise BottlingError(400, "carrier_required", "Indica il vettore.", field="carrier_name")
    if len(carrier_name) > CARRIER_MAX:
        raise BottlingError(400, "invalid_carrier", f"Vettore: al massimo {CARRIER_MAX} caratteri.", field="carrier_name")
    return transport_by, carrier_name if transport_by == DeliveryNote.TRANSPORT_CARRIER else ""


def _packages(value):
    if value in (None, ""):
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        value = as_id(value)
    if value is None or value <= 0 or value > 100000:
        raise BottlingError(400, "invalid_packages_count", "Numero di colli: un intero maggiore di zero.", field="packages_count")
    return value


def _raw_lines(raw):
    """``(packaged, bulk)`` of the body's lines: ``[(index, run_id, format_id, units)]`` and
    ``[(index, movement_id)]``; 400 ``lines_required``, ``invalid_line``, ``duplicate_line``."""
    if not isinstance(raw, list) or not raw:
        raise BottlingError(400, "lines_required", "Indica almeno una riga.")
    packaged, bulk, seen = [], [], set()
    for index, line in enumerate(raw):
        if not isinstance(line, dict):
            raise BottlingError(400, "invalid_line", "Riga non valida.", index=index)
        kind = line.get("kind") or DeliveryNoteLine.KIND_PACKAGED
        if kind == DeliveryNoteLine.KIND_PACKAGED:
            run_id, format_id = as_id(line.get("run_id")), as_id(line.get("format_id"))
            if run_id is None or format_id is None:
                raise BottlingError(400, "invalid_line", "Riga confezionata: run_id e format_id.", index=index)
            units = bottling.positive_int(line.get("units"), "units", index=index)
            identity = ("packaged", run_id, format_id)
            packaged.append((index, run_id, format_id, units))
        elif kind == DeliveryNoteLine.KIND_BULK:
            movement_id = as_id(line.get("movement_id"))
            if movement_id is None:
                raise BottlingError(400, "invalid_line", "Riga di sfuso: movement_id.", index=index)
            identity = ("bulk", movement_id)
            bulk.append((index, movement_id))
        else:
            raise BottlingError(400, "invalid_line", "Tipo di riga: packaged o bulk.", index=index)
        if identity in seen:
            raise BottlingError(400, "duplicate_line", "Ogni lotto e formato, o ritiro, una sola volta.", index=index)
        seen.add(identity)
    return packaged, bulk


# --- the snapshot ---------------------------------------------------------------------------------


def _join(*parts, sep=" "):
    return sep.join(str(part).strip() for part in parts if part and str(part).strip())


def recipient(customer) -> dict:
    """The recipient as printed (personal data: the DDT only, never audit or events)."""
    name = customer.full_name or _join(customer.first_name, customer.middle_name, customer.last_name)
    street = customer.address or _join(customer.street_type, customer.street_name,
                                       customer.street_number or ("snc" if customer.street_snc else ""))
    city = _join(customer.postal_code, customer.city, f"({customer.province})" if customer.province else "")
    country = customer.country_code if customer.country_code and customer.country_code != "IT" else ""
    return {"customer_number": customer.customer_number, "name": name, "address": street, "city": city, "country": country}


def sender(config) -> dict:
    return {
        "name": config.legal_name.strip(),
        "mill_name": config.mill_name,
        "registered_office": config.registered_office.strip(),
        "plant_address": config.plant_address.strip(),
        "vat_number": config.vat_number.strip(),
        "tax_code": config.tax_code.strip(),
    }


def describe_run(run, fmt) -> str:
    """"Olio extra vergine di oliva, biologico, atto a divenire DOP/IGP Terra di Bari - Latta 5 L (5 L)":
    nature and quality of the goods."""
    return f"{bottling.designation(run)} - {fmt.name} ({bottling.capacity_text(fmt.capacity_liters)} L)"


def format_number(value, places=2) -> str:
    """Italian decimals for the print: ``145,00``."""
    return f"{Decimal(value):,.{places}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _snapshot(note, config, customer, packaged, bulk, *, backdate):
    lines = []
    for run, fmt, units, line_l in packaged:
        lines.append({"kind": "packaged", "run_id": run.id, "lot_code": run.lot_code, "format_code": fmt.code,
                      "format_name": fmt.name, "capacity_liters": text(fmt.capacity_liters, MILLI), "units": units,
                      "liters": text(line_l), "category": run.category, "is_organic": run.is_organic,
                      "certification": run.certification, "certification_name": run.certification_name,
                      "for_catering": fmt.for_catering, "description": describe_run(run, fmt)})
    for movement in bulk:
        tank_label = movement.storage_tank.sian_code or movement.storage_tank.code
        lines.append({"kind": "bulk", "movement_id": movement.id, "tank_code": tank_label, "kg": text(movement.kg),
                      "description": f"Olio sfuso, botte {tank_label}"})
    return {
        "version": 1,
        "number": note.number,
        "year": note.year,
        "issued_on": note.issued_on.isoformat(),
        "sender": sender(config),
        "recipient": recipient(customer),
        "carrier": {"transport_by": note.transport_by, "name": note.carrier_name},
        "reason": note.reason,
        "packages_count": note.packages_count,
        "notes": note.notes,
        "lines": lines,
        "totals": {"units": sum(units for _run, _fmt, units, _l in packaged),
                   "liters": text(sum((line_l for *_rest, line_l in packaged), ZERO)),
                   "kg": text(sum((movement.kg for movement in bulk), ZERO))},
        "copies": list(COPIES) + (["carrier"] if note.transport_by == DeliveryNote.TRANSPORT_CARRIER else []),
        "catering_note": any(fmt.for_catering for _run, fmt, _units, _l in packaged),
        "backdate": backdate,
    }


# --- issue and void -------------------------------------------------------------------------------


def _audit_lines(packaged, bulk):
    return ([{"kind": "packaged", "run_id": run.id, "lot_code": run.lot_code, "format_code": fmt.code, "units": units,
              "liters": text(line_l)} for run, fmt, units, line_l in packaged]
            + [{"kind": "bulk", "movement_id": movement.id, "kg": text(movement.kg)} for movement in bulk])


def issue(*, customer, lines, issued_on=None, backdate_reason="", reason=None, transport_by=None, carrier_name="",
          packages_count=None, notes="", actor):
    """Issue a DDT of ``customer``: ``(note, warnings, closed_order_ids)``. See the module."""
    customer = bottling.customer_of(customer)
    raw_packaged, raw_bulk = _raw_lines(lines)
    day, backdate_reason, warnings = issue_day(issued_on, backdate_reason)
    transport_by, carrier_name = _transport(transport_by, carrier_name)
    packages_count = _packages(packages_count)
    causale = reason.strip() if isinstance(reason, str) else ""
    if len(causale) > REASON_MAX:
        raise BottlingError(400, "invalid_reason", f"Causale: al massimo {REASON_MAX} caratteri.", field="reason")
    causale = causale or default_reason(deposit=True)
    notes = notes.strip()[:NOTES_MAX] if isinstance(notes, str) else ""
    config = AppConfiguration.get_current()
    missing = missing_mill_fields(config)
    if missing:
        raise BottlingError(409, "mill_data_missing", "Mancano i dati del frantoio (mittente) nelle impostazioni.", fields=missing)
    if not (customer.full_name or customer.last_name or customer.first_name):
        raise BottlingError(409, "recipient_data_missing", "Il cliente non ha un nominativo.", customer_id=customer.id)

    run_ids = sorted({run_id for _index, run_id, _format, _units in raw_packaged})
    movement_ids = sorted({movement_id for _index, movement_id in raw_bulk})
    with transaction.atomic():
        # 7: the tanks of the lots and of the bulk (the SIAN lines reference them), 11: the requests
        bulk_tanks = TankMovement.objects.filter(pk__in=movement_ids).values_list("storage_tank_id", flat=True)
        bottling.lock_for_ddt(run_ids, tank_ids=list(bulk_tanks))
        runs = {run.id: run for run in BottlingRun.objects.select_for_update().filter(pk__in=run_ids).order_by("id")}  # the lots
        movements = {movement.id: movement for movement in TankMovement.objects.select_for_update().filter(pk__in=movement_ids).order_by("id")}
        runs = {run.id: run for run in BottlingRun.objects.filter(pk__in=list(runs)).select_related("tank").prefetch_related("lines__format")}
        computed = bottling.balances(runs.values())
        packaged, bulk = [], []
        for index, run_id, format_id, units in raw_packaged:
            run = runs.get(run_id)
            if run is None:
                raise BottlingError(400, "invalid_run", "Lotto non trovato.", index=index, run_id=run_id)
            if run.owner_id != customer.id:
                raise BottlingError(400, "ddt_customer_mismatch", f"Il lotto {run.lot_code} non è di questo cliente.", run_id=run.id)
            if run.reversed_at is not None:
                raise BottlingError(409, "lot_reversed", f"Il lotto {run.lot_code} è stato stornato.", run_id=run.id, lot_code=run.lot_code)
            if day < run.performed_on:
                raise BottlingError(400, "invalid_date", f"Il DDT non può precedere il confezionamento del lotto {run.lot_code}.",
                                    field="issued_on", run_id=run.id, not_before=run.performed_on.isoformat())
            item = next((item for item in computed[run.id]["lines"] if item["format"].id == format_id), None)
            if item is None:
                raise BottlingError(400, "format_not_in_lot", f"Il lotto {run.lot_code} non ha questo formato.", run_id=run.id,
                                    format_id=format_id)
            if units > item["available_units"]:
                raise BottlingError(409, "ddt_exceeds_lot", f"Il lotto {run.lot_code} ha {item['available_units']} confezioni disponibili.",
                                    run_id=run.id, format_id=format_id, available_units=item["available_units"])
            packaged.append((run, item["format"], units, bottling.delivery_liters(item, units)))
        if movements:
            movements = {movement.id: movement for movement in
                         TankMovement.objects.filter(pk__in=list(movements)).select_related("storage_tank")}
        reversed_ids = set(TankMovement.objects.filter(reverses_id__in=movement_ids).values_list("reverses_id", flat=True))
        in_ddt = dict(DeliveryNoteLine.objects.filter(tank_movement_id__in=movement_ids, note__status=DeliveryNote.STATUS_ISSUED)
                      .values_list("tank_movement_id", "note_id"))
        for index, movement_id in raw_bulk:
            movement = movements.get(movement_id)
            if movement is None or movement.kind != TankMovement.KIND_RETURN_BULK:
                raise BottlingError(400, "invalid_movement", "Il movimento non è un ritiro di sfuso.", index=index, movement_id=movement_id)
            if movement.owner_id != customer.id:
                raise BottlingError(400, "ddt_customer_mismatch", "Il ritiro non è di questo cliente.", movement_id=movement.id)
            if movement.id in reversed_ids:
                raise BottlingError(409, "movement_reversed", "Il ritiro è stato stornato.", movement_id=movement.id)
            if movement.id in in_ddt:
                raise BottlingError(409, "movement_in_ddt", "Il ritiro è già in un DDT emesso.", movement_id=movement.id,
                                    note_id=in_ddt[movement.id])
            withdrawn_on = timezone.localtime(movement.moved_at).date()
            if day < withdrawn_on:
                raise BottlingError(400, "ddt_before_withdrawal", f"Il DDT non può precedere il ritiro del {withdrawn_on:%d/%m/%Y}.",
                                    field="issued_on", movement_id=movement.id, not_before=withdrawn_on.isoformat())
            bulk.append(movement)

        # 13. the counter, then the date against the previous DDT of the year (all committed now)
        year = day.year
        floor = DeliveryNote.objects.filter(year=year).aggregate(top=Max("number"))["top"] or 0
        number = numbering.allocate(key(year), floor=floor)
        previous = DeliveryNote.objects.filter(year=year, number__lt=number).order_by("-number").first()
        if previous is not None and previous.issued_on > day:
            raise BottlingError(409, "ddt_date_before_previous",
                                f"Il DDT {previous.number}/{year} è del {previous.issued_on:%d/%m/%Y}: la data non può precederlo.",
                                previous_number=previous.number, previous_issued_on=previous.issued_on.isoformat())
        note = DeliveryNote(
            year=year, number=number, issued_on=day, customer=customer, reason=causale, transport_by=transport_by,
            carrier_name=carrier_name, packages_count=packages_count, notes=notes,
            issued_by=actor if getattr(actor, "pk", None) else None,
        )
        backdate = {"days": warnings[0]["days"], "reason": backdate_reason} if warnings else None
        note.snapshot = _snapshot(note, config, customer, packaged, bulk, backdate=backdate)
        note.save()
        DeliveryNoteLine.objects.bulk_create(
            [DeliveryNoteLine(note=note, kind=DeliveryNoteLine.KIND_PACKAGED, run=run, format=fmt, units=units, liters=line_l)
             for run, fmt, units, line_l in packaged]
            + [DeliveryNoteLine(note=note, kind=DeliveryNoteLine.KIND_BULK, tank_movement=movement, kg=movement.kg) for movement in bulk]
        )
        sian_hooks.on_delivery_note(note, actor=actor)
        order_ids = sorted({run.order_id for run, *_rest in packaged})
        closed = bottling.autoclose(order_ids, actor=actor)
        audit("ddt.issued", {
            "note_id": note.id, "year": year, "number": number, "issued_on": day.isoformat(),
            "customer_number": customer.customer_number, "lines": _audit_lines(packaged, bulk),
            "total_liters": note.snapshot["totals"]["liters"], "total_kg": note.snapshot["totals"]["kg"],
            "transport_by": transport_by, "has_carrier": bool(carrier_name), "order_ids": order_ids, "closed_order_ids": closed,
            "backdated_days": backdate["days"] if backdate else 0, "backdate_reason": backdate_reason,
        }, actor=actor, target=note)
        staff_alerts.publish(EVENT, note_id=note.id, order_ids=order_ids)
    if not recipient(customer)["address"]:
        warnings.append({"code": "recipient_address_missing", "severity": "info", "customer_id": customer.id})
    if not (config.plant_address or "").strip():
        # the place of departure printed is then the registered office: right only when the plant is there
        warnings.append({"code": "plant_address_missing", "severity": "info"})
    return note, warnings, closed


# --- wave H (WH-E): the sale of packaged oil of the mill's own lots --------------------------------

PRODUCT_SALE_RECIPIENT_TITLE = "Destinatario (acquirente)"


def issue_product_sale(*, customer, lines, issued_on=None, backdate_reason="", reason=None, transport_by=None, carrier_name="",
                       packages_count=None, notes="", actor):
    """The DDT ``product_sale`` of packages of the mill's own lots sold to ``customer`` (WH-E,
    docs/specs/parere-ondata-h.md §4.2 point 8): ``(note, warnings)``. Lines ``[{run_id, format_id,
    units}]`` of lots of the mill only (409 ``lot_not_of_mill``), labelled (409 ``lot_unlabelled``),
    within their stock in the warehouse (409 ``lot_stock_negative {run_id, format_id,
    available_units}``); the rules of ``issue`` for the date, the transport, the mill's data, the
    recipient and the number (the same series per year). The causale "Vendita olio confezionato" by
    default. Each line leaves the warehouse with a ``wholesale`` movement naming the DDT; the SIAN
    line is its ``ddt:<id>:run:<run id>`` (S1/S2/S3 by the buyer's area, never a T9). Locks: the
    tanks of the lots, the lots, the counter."""
    from . import finished_goods

    customer = bottling.customer_of(customer)
    raw_packaged, raw_bulk = _raw_lines(lines)
    if raw_bulk:
        raise BottlingError(400, "invalid_line", "La vendita di confezionato ha solo righe di lotti.", index=raw_bulk[0][0])
    day, backdate_reason, warnings = issue_day(issued_on, backdate_reason)
    transport_by, carrier_name = _transport(transport_by, carrier_name)
    packages_count = _packages(packages_count)
    causale = reason.strip() if isinstance(reason, str) else ""
    if len(causale) > REASON_MAX:
        raise BottlingError(400, "invalid_reason", f"Causale: al massimo {REASON_MAX} caratteri.", field="reason")
    causale = causale or DeliveryNote.PRODUCT_SALE_REASON
    notes = notes.strip()[:NOTES_MAX] if isinstance(notes, str) else ""
    config = AppConfiguration.get_current()
    missing = missing_mill_fields(config)
    if missing:
        raise BottlingError(409, "mill_data_missing", "Mancano i dati del frantoio (mittente) nelle impostazioni.", fields=missing)
    if not (customer.full_name or customer.last_name or customer.first_name):
        raise BottlingError(409, "recipient_data_missing", "Il cliente non ha un nominativo.", customer_id=customer.id)
    run_ids = sorted({run_id for _index, run_id, _format, _units in raw_packaged})
    today = timezone.localdate()
    moment = timezone.now() if day == today else timezone.make_aware(datetime.combine(day, datetime.min.time()).replace(hour=23, minute=59))
    with transaction.atomic():
        bottling.lock_for_ddt(run_ids)  # 7: the tanks of the lots (no request: lots of the mill)
        finished_goods.lock_runs(*run_ids)  # 11: the lots
        runs = {run.id: run for run in BottlingRun.objects.filter(pk__in=run_ids).select_related("tank").prefetch_related("lines__format")}
        packaged = []
        for index, run_id, format_id, units in raw_packaged:
            run = runs.get(run_id)
            if run is None:
                raise BottlingError(400, "invalid_run", "Lotto non trovato.", index=index, run_id=run_id)
            try:
                finished_goods.require_mill_lot(run)
                finished_goods.require_classified(run)
            except finished_goods.FinishedGoodsError as exc:
                raise BottlingError(exc.status, exc.code, str(exc), index=index, **exc.extra) from None
            if day < run.performed_on:
                raise BottlingError(400, "invalid_date", f"Il DDT non può precedere il confezionamento del lotto {run.lot_code}.",
                                    field="issued_on", run_id=run.id, not_before=run.performed_on.isoformat())
            line = next((line for line in run.lines.all() if line.format_id == format_id), None)
            if line is None:
                raise BottlingError(400, "format_not_in_lot", f"Il lotto {run.lot_code} non ha questo formato.", run_id=run.id,
                                    format_id=format_id)
            packaged.append((run, line.format, units, bottling.line_liters(line.format, units)))

        year = day.year
        floor = DeliveryNote.objects.filter(year=year).aggregate(top=Max("number"))["top"] or 0
        number = numbering.allocate(key(year), floor=floor)
        previous = DeliveryNote.objects.filter(year=year, number__lt=number).order_by("-number").first()
        if previous is not None and previous.issued_on > day:
            raise BottlingError(409, "ddt_date_before_previous",
                                f"Il DDT {previous.number}/{year} è del {previous.issued_on:%d/%m/%Y}: la data non può precederlo.",
                                previous_number=previous.number, previous_issued_on=previous.issued_on.isoformat())
        note = DeliveryNote(
            kind=DeliveryNote.KIND_PRODUCT_SALE, year=year, number=number, issued_on=day, customer=customer, reason=causale,
            transport_by=transport_by, carrier_name=carrier_name, packages_count=packages_count, notes=notes,
            issued_by=actor if getattr(actor, "pk", None) else None,
        )
        backdate = {"days": warnings[0]["days"], "reason": backdate_reason} if warnings else None
        note.snapshot = {**_snapshot(note, config, customer, packaged, [], backdate=backdate),
                         "recipient_title": PRODUCT_SALE_RECIPIENT_TITLE}
        note.save()
        DeliveryNoteLine.objects.bulk_create(
            [DeliveryNoteLine(note=note, kind=DeliveryNoteLine.KIND_PACKAGED, run=run, format=fmt, units=units, liters=line_l)
             for run, fmt, units, line_l in packaged]
        )
        for run, fmt, units, _line_l in packaged:
            try:
                finished_goods.record_movement(run, fmt, kind=finished_goods.FGM.KIND_WHOLESALE, units=units, occurred_at=moment,
                                               actor=actor, delivery_note=note, reason=f"DDT {number}/{year}")
            except finished_goods.FinishedGoodsError as exc:
                raise BottlingError(exc.status, exc.code, str(exc), **exc.extra) from None
        sian_hooks.on_delivery_note(note, actor=actor)
        audit("ddt.issued", {
            "note_id": note.id, "kind": note.kind, "year": year, "number": number, "issued_on": day.isoformat(),
            "customer_number": customer.customer_number, "lines": _audit_lines(packaged, []),
            "total_liters": note.snapshot["totals"]["liters"], "total_kg": note.snapshot["totals"]["kg"],
            "transport_by": transport_by, "has_carrier": bool(carrier_name), "order_ids": [], "closed_order_ids": [],
            "backdated_days": backdate["days"] if backdate else 0, "backdate_reason": backdate_reason,
        }, actor=actor, target=note)
        staff_alerts.publish(EVENT, note_id=note.id)
    if not recipient(customer)["address"]:
        warnings.append({"code": "recipient_address_missing", "severity": "info", "customer_id": customer.id})
    if not (config.plant_address or "").strip():
        warnings.append({"code": "plant_address_missing", "severity": "info"})
    return note, warnings


def void(note_id, *, reason, actor):
    """Void an issued DDT (ADMINS, the view's), with a reason: its number is never reused, its
    lots get their balance back and the requests they had closed reopen. 409 ``already_voided``.
    Audit ``ddt.voided``."""
    reason = stock.clean_reason(reason)
    found = DeliveryNote.objects.filter(pk=note_id).first()
    if found is None:
        raise BottlingError(404, "not_found", "DDT non trovato.")
    run_ids = sorted(set(found.lines.exclude(run__isnull=True).values_list("run_id", flat=True)))
    with transaction.atomic():
        # 7: the tanks of the lots and of the bulk; 11: the requests, the lots, the DDT
        bulk_tanks = found.lines.filter(tank_movement__isnull=False).values_list("tank_movement__storage_tank_id", flat=True)
        order_ids = bottling.lock_for_ddt(run_ids, tank_ids=list(bulk_tanks))
        list(BottlingRun.objects.select_for_update().filter(pk__in=run_ids).order_by("id").values_list("id", flat=True))
        # of=self: the customer is null for a DDT of the pomace to the mill's own site (an outer join)
        note = DeliveryNote.objects.select_for_update(of=("self",)).select_related("customer").get(pk=note_id)
        if note.status != DeliveryNote.STATUS_ISSUED:
            raise BottlingError(409, "already_voided", "Il DDT è già annullato.", note_id=note.id)
        # a deferred invoice (TD24) rests on the DDT it cites: a credit note TD04 frees it
        from .einvoicing.drafts import live_invoices

        invoice = (EInvoiceLine.objects.filter(delivery_note=note, einvoice__in=live_invoices())
                   .values_list("einvoice_id", flat=True).first())
        if invoice is not None:
            raise BottlingError(409, "ddt_invoiced", "Il DDT è in una fattura elettronica: elimina la bozza o stornala con una "
                                "nota di credito prima.", note_id=note.id, einvoice_id=invoice)
        note.status = DeliveryNote.STATUS_VOIDED
        note.voided_at = timezone.now()
        note.voided_by = actor if getattr(actor, "pk", None) else None
        note.void_reason = reason
        note.save(update_fields=["status", "voided_at", "voided_by", "void_reason"])
        if note.kind == DeliveryNote.KIND_PRODUCT_SALE:  # wave H (WH-E): its packages back to the warehouse
            from . import finished_goods

            finished_goods.on_sale_voided(note, reason=reason, actor=actor)
        sian_hooks.on_delivery_note_voided(note, actor=actor)
        reopened = bottling.reopen(order_ids, actor=actor, note_id=note.id)
        if note.kind == DeliveryNote.KIND_POMACE:  # wave G (WG-S): the pomace tab reloads
            staff_alerts.publish("pomace.updated", actor=actor, note_id=note.id)
        audit("ddt.voided", {"note_id": note.id, "year": note.year, "number": note.number,
                             "customer_number": note.customer.customer_number if note.customer_id else None, "reason": reason,
                             "order_ids": order_ids,
                             "reopened_order_ids": reopened}, actor=actor, target=note)
        staff_alerts.publish(EVENT, note_id=note.id, order_ids=order_ids)
    return note, reopened


# --- wave G (WG-S): the DDT of the pomace ------------------------------------------------------------

POMACE_REASONS = {
    "pomace_plant": DeliveryNote.POMACE_SALE_REASON,
    "foreign_company": DeliveryNote.POMACE_SALE_REASON,
    "biogas_third_party": "Cessione sansa vergine di oliva",
    "spreading_third_party": "Cessione sansa vergine di oliva",
    "own_establishment": "Trasferimento sansa vergine di oliva tra sedi",
    "own_reuse": "Trasferimento sansa vergine di oliva per il reimpiego nell'impresa",
}
POMACE_RETURN_REASON = "Restituzione sansa vergine di oliva della molitura conto terzi"
POMACE_DESCRIPTION = "Sansa vergine di oliva"
RECIPIENT_TITLE = "Destinatario"
# G5 (another establishment of the mill) and G9 (a reuse in the mill's company): without a
# counterparty the DDT goes to the mill's own site (the domain review, S-8)
OWN_SITE_DESTINATIONS = frozenset({"own_establishment", "own_reuse"})
OWN_SITE_LABEL = "Sede propria del mittente"


def own_site_recipient(config) -> dict:
    """The mill itself as the recipient of a DDT of the pomace to its own site (S-8): its legal
    name and the plant's address (else the registered office); no customer number. The place of
    destination, when it is another establishment, goes in the notes of the DDT."""
    return {"customer_number": None, "name": config.legal_name.strip(),
            "address": (config.plant_address or "").strip() or (config.registered_office or "").strip(), "city": "",
            "country": "", "own_site": True}


def issue_pomace(movement_id, *, issued_on=None, backdate_reason="", reason=None, transport_by=None, carrier_name="",
                 packages_count=None, notes="", actor):
    """The DDT of a pomace exit or return (WG-S, docs/specs/parere-ondata-g.md §2.2, §2.4): a
    ``DeliveryNote`` of kind ``pomace`` with one ``pomace`` line (the kg and the exit weighing) to
    the counterparty (the customer for a return), numbered in the same series per year as the oil's
    (``ddt:<year>``, to be verified with the commercialista), the causale by destination ("Vendita
    sansa vergine di oliva", "Cessione…", "Trasferimento… tra sedi"). The rules of ``issue`` for
    the date, the transport, the mill's data and the number; 409 ``ddt_not_applicable`` (a
    production, an inventory difference, a reversed movement, a waste: its FIR is the document),
    ``movement_in_ddt``, ``counterparty_required``; 400 ``ddt_before_exit``. The SIAN line of the
    exit (``pomace:<id>``) takes the DDT as its document. ``(note, warnings)``."""
    from ..models import PomaceMovement

    PM = PomaceMovement
    day, backdate_reason, warnings = issue_day(issued_on, backdate_reason)
    transport_by, carrier_name = _transport(transport_by, carrier_name)
    packages_count = _packages(packages_count)
    causale = reason.strip() if isinstance(reason, str) else ""
    if len(causale) > REASON_MAX:
        raise BottlingError(400, "invalid_reason", f"Causale: al massimo {REASON_MAX} caratteri.", field="reason")
    notes = notes.strip()[:NOTES_MAX] if isinstance(notes, str) else ""
    config = AppConfiguration.get_current()
    missing = missing_mill_fields(config)
    if missing:
        raise BottlingError(409, "mill_data_missing", "Mancano i dati del frantoio (mittente) nelle impostazioni.", fields=missing)
    with transaction.atomic():
        movement = PM.objects.select_for_update(of=("self",)).select_related("counterparty", "owner", "delivery_note").filter(
            pk=movement_id).first()
        if movement is None:
            raise BottlingError(404, "not_found", "Movimento di sansa non trovato.")
        if (movement.kind not in (PM.KIND_EXIT, PM.KIND_CUSTOMER_RETURN) or movement.destination == PM.DESTINATION_WASTE
                or PM.objects.filter(reverses_id=movement.pk).exists()):
            raise BottlingError(409, "ddt_not_applicable", "Questo movimento di sansa non ha un DDT.", movement_id=movement.pk)
        if movement.delivery_note is not None and movement.delivery_note.status == DeliveryNote.STATUS_ISSUED:
            raise BottlingError(409, "movement_in_ddt", "L'uscita è già in un DDT emesso.", movement_id=movement.pk,
                                note_id=movement.delivery_note_id)
        exit_day = timezone.localtime(movement.occurred_at).date()
        if day < exit_day:
            raise BottlingError(400, "ddt_before_exit", f"Il DDT non può precedere l'uscita del {exit_day:%d/%m/%Y}.",
                                field="issued_on", not_before=exit_day.isoformat())
        customer = movement.counterparty if movement.kind == PM.KIND_EXIT else movement.owner
        # S-8: a G5 transfer to another site of the mill, or a G9 reuse in its company, without a
        # counterparty goes to the mill itself: the recipient is the mill's own site
        own_site = customer is None and movement.kind == PM.KIND_EXIT and movement.destination in OWN_SITE_DESTINATIONS
        if customer is None and not own_site:
            raise BottlingError(409, "counterparty_required", "Il DDT richiede la controparte dell'uscita.", movement_id=movement.pk)
        if customer is not None and not (customer.full_name or customer.last_name or customer.first_name):
            raise BottlingError(409, "recipient_data_missing", "Il destinatario non ha un nominativo.", customer_id=customer.id)
        addressee = own_site_recipient(config) if own_site else recipient(customer)
        causale = causale or (POMACE_RETURN_REASON if movement.kind == PM.KIND_CUSTOMER_RETURN
                              else POMACE_REASONS.get(movement.destination, DeliveryNote.POMACE_SALE_REASON))
        year = day.year
        floor = DeliveryNote.objects.filter(year=year).aggregate(top=Max("number"))["top"] or 0
        number = numbering.allocate(key(year), floor=floor)
        previous = DeliveryNote.objects.filter(year=year, number__lt=number).order_by("-number").first()
        if previous is not None and previous.issued_on > day:
            raise BottlingError(409, "ddt_date_before_previous",
                                f"Il DDT {previous.number}/{year} è del {previous.issued_on:%d/%m/%Y}: la data non può precederlo.",
                                previous_number=previous.number, previous_issued_on=previous.issued_on.isoformat())
        note = DeliveryNote(
            kind=DeliveryNote.KIND_POMACE, year=year, number=number, issued_on=day, customer=customer, reason=causale,
            transport_by=transport_by, carrier_name=carrier_name, packages_count=packages_count, notes=notes,
            issued_by=actor if getattr(actor, "pk", None) else None,
        )
        backdate = {"days": warnings[0]["days"], "reason": backdate_reason} if warnings else None
        kg_text = text(movement.kg)
        note.snapshot = {
            "version": 1, "kind": DeliveryNote.KIND_POMACE, "number": number, "year": year, "issued_on": day.isoformat(),
            "sender": sender(config), "recipient": addressee, "recipient_title": RECIPIENT_TITLE,
            "carrier": {"transport_by": transport_by, "name": carrier_name}, "reason": causale,
            "packages_count": packages_count, "notes": notes,
            "lines": [{"kind": DeliveryNoteLine.KIND_POMACE, "movement_id": movement.pk, "weighing_id": movement.weighing_id,
                       "kg": kg_text, "description": POMACE_DESCRIPTION}],
            "totals": {"units": 0, "liters": text(ZERO), "kg": kg_text},
            "copies": list(COPIES) + (["carrier"] if transport_by == DeliveryNote.TRANSPORT_CARRIER else []),
            "catering_note": False, "backdate": backdate,
        }
        note.save()
        DeliveryNoteLine.objects.create(note=note, kind=DeliveryNoteLine.KIND_POMACE, kg=movement.kg, weighing_id=movement.weighing_id)
        movement.delivery_note = note
        movement.save(update_fields=["delivery_note"])
        sian_hooks.on_delivery_note(note, actor=actor)
        audit("ddt.issued", {
            "note_id": note.id, "kind": note.kind, "year": year, "number": number, "issued_on": day.isoformat(),
            "customer_number": customer.customer_number if customer is not None else None, "own_site": own_site,
            "movement_id": movement.pk,
            "lines": [{"kind": DeliveryNoteLine.KIND_POMACE, "movement_id": movement.pk, "kg": kg_text}],
            "total_liters": text(ZERO), "total_kg": kg_text, "transport_by": transport_by, "has_carrier": bool(carrier_name),
            "order_ids": [], "closed_order_ids": [], "backdated_days": backdate["days"] if backdate else 0,
            "backdate_reason": backdate_reason,
        }, actor=actor, target=note)
        staff_alerts.publish("pomace.updated", actor=actor, note_id=note.id, movement_id=movement.pk)
    if customer is not None and not addressee["address"]:
        warnings.append({"code": "recipient_address_missing", "severity": "info", "customer_id": customer.id})
    if not (config.plant_address or "").strip():
        warnings.append({"code": "plant_address_missing", "severity": "info"})
    return note, warnings


def bulk_candidates(customer):
    """The ``return_bulk`` movements of ``customer`` a DDT may still carry: not reversed, in no
    issued DDT (newest first)."""
    customer = bottling.customer_of(customer)
    return list(
        TankMovement.objects.filter(owner=customer, kind=TankMovement.KIND_RETURN_BULK, reversed_by__isnull=True)
        .exclude(delivery_note_lines__note__status=DeliveryNote.STATUS_ISSUED)
        .select_related("storage_tank").order_by("-moved_at", "-id")
    )


# --- print ----------------------------------------------------------------------------------------


def print_note(note_id, *, actor):
    """One print of a DDT: ``(note, pdf bytes)``. ``print_count`` + 1 and the audit ``ddt.printed``
    (ids and numbers only); the PDF is rendered from the snapshot and never stored."""
    with transaction.atomic():
        note = DeliveryNote.objects.select_for_update().filter(pk=note_id).first()
        if note is None:
            raise BottlingError(404, "not_found", "DDT non trovato.")
        DeliveryNote.objects.filter(pk=note.pk).update(print_count=F("print_count") + 1)
        note.refresh_from_db(fields=["print_count"])
        document = render_pdf(note)
        audit("ddt.printed", {"note_id": note.id, "year": note.year, "number": note.number, "print_count": note.print_count,
                              "status": note.status}, actor=actor, target=note)
    return note, document


def _rows_of(snapshot):
    rows = []
    for line in snapshot.get("lines", []):
        if line["kind"] == "packaged":
            rows.append((line["description"], line["lot_code"], str(line["units"]), format_number(line["liters"]), ""))
        else:
            rows.append((line["description"], "", "", "", format_number(line["kg"])))
    return rows


def _party_rows(snapshot):
    who = snapshot.get("sender", {})
    to = snapshot.get("recipient", {})
    left = [who.get("name"), f"Sede legale: {who['registered_office']}" if who.get("registered_office") else "",
            f"Stabilimento: {who['plant_address']}" if who.get("plant_address") else "",
            f"P. IVA {who['vat_number']}" if who.get("vat_number") else "",
            f"C.F. {who['tax_code']}" if who.get("tax_code") and who.get("tax_code") != who.get("vat_number") else ""]
    right = [to.get("name"), to.get("address"), to.get("city"), to.get("country"),
             OWN_SITE_LABEL if to.get("own_site") else f"Cliente n. {to.get('customer_number')}"]
    left = [item for item in left if item]
    right = [item for item in right if item]
    # wave G (WG-S): the DDT of the pomace names a recipient, not the owner of the oil
    title = snapshot.get("recipient_title") or "Destinatario (proprietario dell'olio)"
    return [("Mittente (frantoio)", title)] + [
        (a or "", b or "") for a, b in zip_longest(left, right)
    ]


def _day(value) -> str:
    return date.fromisoformat(value).strftime("%d/%m/%Y")


FIRST_PAGE_ROWS = 18
NEXT_PAGE_ROWS = 40


def render_pdf(note) -> bytes:
    """The DDT's PDF (A4), one copy per page group ("Copia frantoio", "Copia cliente", "Copia
    vettore" with a carrier), from ``note.snapshot`` only: what was issued, as it was."""
    from reportlab.lib.units import mm

    snapshot = note.snapshot or {}
    config = AppConfiguration.get_current()
    header = SimpleNamespace(mill_name=snapshot.get("sender", {}).get("mill_name") or config.mill_name, mill_logo=config.mill_logo)
    label = f"{snapshot.get('number', note.number)}/{snapshot.get('year', note.year)}"
    issued = _day(snapshot.get("issued_on", note.issued_on.isoformat()))
    voided = note.status == DeliveryNote.STATUS_VOIDED
    buffer = BytesIO()
    canvas = pdf.new_canvas(buffer, title=f"DDT {label}", author=snapshot.get("sender", {}).get("name", ""))
    width, height = pdf.page_size("a4")
    margin = pdf.HEADER_MARGIN_MM * mm
    usable = width - 2 * margin
    goods = _rows_of(snapshot)
    totals = snapshot.get("totals", {})
    carrier = snapshot.get("carrier", {})
    transport = TRANSPORT_LABELS.get(carrier.get("transport_by"), "")
    if carrier.get("name"):
        transport = f"{transport}: {carrier['name']}"
    sender_data = snapshot.get("sender", {})
    goods_widths = [usable - 94 * mm, 30 * mm, 22 * mm, 21 * mm, 21 * mm]
    goods_header = ("Descrizione dei beni (natura e qualità)", "Lotto", "Confezioni", "Litri", "Kg")
    chunks = [goods[:FIRST_PAGE_ROWS]] + [goods[start:start + NEXT_PAGE_ROWS] for start in range(FIRST_PAGE_ROWS, len(goods), NEXT_PAGE_ROWS)]

    for copy in snapshot.get("copies") or list(COPIES):
        copy_label = COPY_LABELS.get(copy, copy)
        for page, chunk in enumerate(chunks):
            title = f"Documento di trasporto (DDT) n. {label} del {issued}"
            if voided:
                title += " - ANNULLATO"
            if page:
                title += " (segue)"
            y = pdf.mill_header(canvas, header, title=title)
            y = pdf.draw_table(canvas, [(copy_label,)], x=margin, y=y, widths=[usable], header=True) - 3 * mm
            if page == 0:
                y = pdf.draw_table(canvas, _party_rows(snapshot), x=margin, y=y, widths=[usable / 2, usable / 2], header=True) - 3 * mm
                info = [
                    ("Causale del trasporto", snapshot.get("reason", note.reason)),
                    ("Trasporto a cura del", transport),
                    ("Luogo di partenza", sender_data.get("plant_address") or sender_data.get("registered_office", "")),
                    ("Numero di colli", str(snapshot["packages_count"]) if snapshot.get("packages_count") else "-"),
                ]
                y = pdf.draw_table(canvas, info, x=margin, y=y, widths=[45 * mm, usable - 45 * mm]) - 3 * mm
            rows = [goods_header] + list(chunk)
            if page == len(chunks) - 1:
                rows.append(("Totale", "", str(totals.get("units") or ""), format_number(totals.get("liters") or 0),
                             format_number(totals.get("kg") or 0)))
            y = pdf.draw_table(canvas, rows, x=margin, y=y, widths=goods_widths, header=True) - 3 * mm
            if page == len(chunks) - 1:
                extra = []
                if snapshot.get("notes"):
                    extra.append(("Note", snapshot["notes"]))
                if snapshot.get("catering_note"):
                    extra.append(("Ristorazione", CATERING_NOTE))
                if voided and note.voided_at:
                    extra.append(("Annullato", f"il {timezone.localtime(note.voided_at):%d/%m/%Y}"))
                if extra:
                    y = pdf.draw_table(canvas, extra, x=margin, y=y, widths=[30 * mm, usable - 30 * mm]) - 6 * mm
                signers = ["Firma del mittente", "Firma del destinatario"]
                if carrier.get("transport_by") == DeliveryNote.TRANSPORT_CARRIER:
                    signers.insert(1, "Firma del vettore")
                column = usable / len(signers)
                y = pdf.draw_table(canvas, [tuple(signers)], x=margin, y=y, widths=[column] * len(signers)) - 12 * mm
                canvas.setLineWidth(0.5)
                for position in range(len(signers)):
                    left = margin + position * column
                    canvas.line(left, y, left + column - 6 * mm, y)
            canvas.showPage()
    canvas.save()
    return buffer.getvalue()

