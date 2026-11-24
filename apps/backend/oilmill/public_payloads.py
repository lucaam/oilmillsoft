"""Allow-listed payloads for the anonymous public endpoints (TV queue, QR landing page, the
customer portal behind the receipt's PIN).

Public screens are visible to anybody in the mill yard and ticket/weighing ids are
sequential, so nothing built here may contain a customer's full name, tax code, VAT
number, phone or address. Add fields only by extending the allow-lists below.
"""

from decimal import ROUND_HALF_UP, Decimal

from django.conf import settings
from django.utils import timezone

from .services.oil import yield_percent

# Quantities as decimal strings quantized like their columns (CLAUDE.md: never floats):
# weighings in kg to the gram, a partita's olives and the oil to the hundredth.
WEIGHING_KG = Decimal("0.001")
HUNDREDTHS = Decimal("0.01")


def decimal_text(value, quantum) -> str:
    """``value`` (None: zero) as a string with the decimals of ``quantum``: "410.500"."""
    return str(Decimal(value or 0).quantize(quantum, rounding=ROUND_HALF_UP))


def public_absolute_url(request, path: str) -> str:
    """Absolute URL for public links/QR codes: PUBLIC_BASE_URL when configured, otherwise
    the request host (forwarded host behind the proxy, see USE_X_FORWARDED_HOST)."""
    base = getattr(settings, "PUBLIC_BASE_URL", "")
    if base:
        return f"{base}{path}"
    return request.build_absolute_uri(path)


PUBLIC_PREDICTION_FIELDS = (
    "ticket_id",
    "queue_number",
    "estimated_wait_minutes",
    "estimated_start_at",
    "estimated_end_at",
)
PUBLIC_KPI_FIELDS = ("avg_milling_minutes",)
PUBLIC_SNAPSHOT_FIELDS = ("queued", "milling", "free_milling_slots", "predicted_next_start_in_minutes")


def mask_customer_name(customer) -> str:
    """'Mario Rossi' -> 'M*** R***'. Robust to extra/trailing spaces and missing names."""
    if customer is None:
        return "Cliente"
    raw = customer.full_name or f"{customer.first_name or ''} {customer.last_name or ''}"
    parts = raw.split()
    if len(parts) >= 2:
        return f"{parts[0][0]}*** {parts[-1][0]}***"
    if parts:
        return f"{parts[0][0]}***"
    number = str(customer.customer_number or "").strip()
    return f"{number[0]}***" if number else "Cliente"


def public_prediction(prediction):
    if not prediction:
        return None
    return {key: prediction.get(key) for key in PUBLIC_PREDICTION_FIELDS}


def public_insights(insights) -> dict:
    insights = insights or {}
    kpis = insights.get("kpis") or {}
    snapshot = insights.get("queue_snapshot") or {}
    return {
        "kpis": {key: kpis.get(key) for key in PUBLIC_KPI_FIELDS},
        "queue_snapshot": {key: snapshot.get(key) for key in PUBLIC_SNAPSHOT_FIELDS},
        "predictions": [public_prediction(item) for item in insights.get("predictions", [])],
    }


# --- Customer portal (F5: docs/specs/fase-2-funzioni-competitor.md, amministrazione-sian-
# pacchetti.md §6) -------------------------------------------------------------------------------
# What the receipt's PIN opens (services.portal): the partita of one customer. The rule above
# holds with the PIN too: never full name, tax code, VAT number, phone, e-mail, address or
# parcels. Wave E excludes, explicitly: credit, residual, payments, fiscal documents,
# reconciliation; compliance (fascicolo, CUAA, warnings); oil corrections (the portal shows the
# oil in force on the batch, no history); tanks and their owners. Decimals are strings
# quantized like their columns.

PORTAL_ETA_FIELDS = ("estimated_wait_minutes", "estimated_start_at", "estimated_end_at")
PORTAL_CHARGE_LINE_FIELDS = (
    "description", "unit", "quantity", "unit_price", "amount", "settled_in_oil", "vat_rate", "amount_gross",
)
DESTINATION_IMMEDIATE = "immediate"  # T0A, or a batch from before wave E (sian_mode "")
DESTINATION_DEPOSIT = "deposit"  # T0B: the customer's oil stays in the mill


def _local_iso(moment):
    return timezone.localtime(moment).isoformat() if moment else None


def _optional_text(value, quantum):
    return decimal_text(value, quantum) if value is not None else None


def portal_branding(request, config) -> dict:
    return {
        "mill_name": config.mill_name,
        "mill_logo_url": public_absolute_url(request, config.mill_logo.url) if config.mill_logo else "",
    }


def portal_customer(customer):
    """Customer number and masked name, as on the TV (None for a weighing without customer)."""
    if customer is None:
        return None
    return {"customer_number": customer.customer_number, "masked": mask_customer_name(customer)}


def portal_partita(ticket, prediction=None):
    """Number, campaign, state and kilos of the partita, with the public ETA while it waits or
    mills; None for a delivery not yet in a partita."""
    if ticket is None:
        return None
    return {
        "queue_number": ticket.queue_number,
        "campaign": ticket.campaign.label,
        "status": ticket.status,
        "olives_kg": decimal_text(ticket.olives_kg, HUNDREDTHS),
        "eta": {key: prediction.get(key) for key in PORTAL_ETA_FIELDS} if prediction else None,
    }


def portal_receipt(receipt):
    if receipt is None:
        return None
    return {"number": receipt.number, "campaign": receipt.campaign.label}


def portal_weighing(weighing) -> dict:
    """A delivery of the partita: weights, crates, the state and the provenance that labels the
    oil (cultivar, organic, DOP/IGP, harvest date); never the parcels."""
    return {
        "occurred_at": _local_iso(weighing.occurred_at),
        "gross_kg": _optional_text(weighing.gross_kg, WEIGHING_KG),
        "tare_kg": decimal_text(weighing.tare_kg, WEIGHING_KG),
        "box_count": weighing.box_count,
        "net_kg": decimal_text(weighing.net_kg, WEIGHING_KG),
        "is_validated": weighing.is_validated,
        "cultivar": weighing.cultivar.name if weighing.cultivar_id else None,
        "is_organic": weighing.is_organic,
        "certification": weighing.certification or None,
        "certification_name": weighing.certification_name or None,
        "harvest_date": weighing.harvest_date.isoformat() if weighing.harvest_date else None,
    }


def portal_oil(batch, olives_kg):
    """Kilos, litres and yield % of the oil in force on the batch (an applied correction is
    already there), and when the milling ended; None before any oil is recorded."""
    if batch is None or not ((batch.oil_kg or 0) > 0 or (batch.oil_liters or 0) > 0):
        return None
    percent = yield_percent(batch.oil_kg, olives_kg)
    return {
        "oil_kg": _optional_text(batch.oil_kg, HUNDREDTHS),
        "oil_liters": decimal_text(batch.oil_liters, HUNDREDTHS),
        "yield_percent": _optional_text(percent, HUNDREDTHS),
        "completed_at": _local_iso(batch.completed_at),
    }


def portal_charges(summary):
    """The lines of ``services.pricing.summary`` (description, quantity, prices, amount, paid
    with the molenda, VAT rate and gross amount), their total and whether they are closed; None
    without lines. Review C2/D2: the consumer sees the gross amount and whether the list's prices
    include VAT: ``total`` is gross (``vat_included: true``), ``vat_amount`` the VAT in it (None
    when a rate is unknown), ``prices_include_vat`` how the unit prices read."""
    lines = (summary or {}).get("lines") or []
    if not lines:
        return None
    return {
        "lines": [{key: line.get(key) for key in PORTAL_CHARGE_LINE_FIELDS} for line in lines],
        "total": summary.get("total_gross"),
        "vat_amount": summary.get("vat_total"),
        "vat_included": True,
        "prices_include_vat": bool(summary.get("prices_include_vat")),
        "closed": bool(summary.get("closed")),
    }


def portal_delivery(settlement, batch, amounts=None):
    """The delivery (F6): molenda, oil given back, the cash amount of the delivery (gross, VAT
    included: ``amounts`` of ``services.pricing.delivery_amounts``, review D2) and its date;
    ``destination`` ``immediate`` (T0A, or no mode) or ``deposit`` (T0B), and for T0B the kilos
    left in deposit. Nothing about tanks, credits or what has been paid since. None before the
    delivery."""
    if settlement is None:
        return None
    deposit = batch is not None and batch.sian_mode == batch.SIAN_MODE_T0B
    cash = (amounts or {}).get("cash") if amounts is not None else settlement.amount_due_cash
    delivery = {
        "delivered_at": _local_iso(settlement.delivered_at),
        "molenda_kg": decimal_text(settlement.molenda_kg, HUNDREDTHS),
        "oil_returned_kg": _optional_text(settlement.oil_returned_kg, HUNDREDTHS),
        "amount_due_cash": _optional_text(cash, HUNDREDTHS),
        "vat_included": True,
        "destination": DESTINATION_DEPOSIT if deposit else DESTINATION_IMMEDIATE,
    }
    if deposit:
        delivery["oil_kept_in_stock_kg"] = decimal_text(settlement.oil_kept_in_stock_kg, HUNDREDTHS)
    return delivery
