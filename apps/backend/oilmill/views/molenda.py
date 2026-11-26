"""F6, molenda and oil delivery, as extended by ADM-2 (docs/specs/fase-2-funzioni-competitor.md §4
F6; amministrazione-sian-pacchetti.md §4.3, §4.4): /queue-tickets/{id}/delivery/....

- ``GET  queue-tickets/{id}/delivery/preview/?payment=&covered=&molenda_kg=&withdraw_kg=&tank_id=``:
  the computation without saving (lines with their ``key``, molenda, oil returned and kept,
  amounts, warnings, reconciliation blockers), with the refusals the record would give: 409
  ``correction_pending {correction_id}`` (an oil correction waits for its second approval),
  ``stock_negative {tank_id, available_kg}`` (T0B: molenda and withdrawal above the customer's
  stock in the tank);
- ``POST queue-tickets/{id}/delivery/`` ``{payment_mode, covered_line_ids?, molenda_kg?,
  override_reason?, tank_id?, withdraw_kg?, notes?, acknowledge?, confirmations?}``: 201
  ``{settlement, movements, warnings}``, with an ``Idempotency-Key``. One confirmation for both
  packages, open to any code: 409 ``confirmation_required {warnings}`` lists every warning whose
  severity is not ``info`` while one is not confirmed (today ADM-1 with a molenda:
  ``SELF_INVOICE_REQUIRED``, ``FASCICOLO_NO_SALE``, with ``kind: "molenda"``; ADM-2:
  ``molenda_without_tank``, ``tank_mixed_origin``); the ``info`` ones (``OIL_PAYMENT_DOCUMENT``,
  ``tank_multiple_owners``...) are only returned. A code is confirmed in ``acknowledge: [code]``
  or ``confirmations: [{code, reason}]``; a warning with ``reason_required: true`` only in
  ``confirmations``, with a reason of 10-200 characters (``reason_invalid: true`` on the warning
  when the one given is not valid; 400 ``invalid_confirmations`` for a malformed list). A
  refusal is never confirmed: 400 ``molenda_tank_required``, 409 ``tank_multiple_owners`` (block
  policy), ``reconciliation_open``, and ADM-1's own refusals with their status and code;
- ``GET  queue-tickets/{id}/delivery/``: the delivery (404 ``no_delivery``);
- ``POST queue-tickets/{id}/delivery/undo/``: 200 ``{ticket_id, status, reversals}``; ``status``
  is ``completed``, or ``collected`` for a partita picked up before its delivery.

Included by config/urls.py under /api/v1/ before the router. STAFF only (tablet, forklift and
viewer: 403). The logic is services.molenda's; refusals ``{detail, code, ...}``. Wave H (H0-1): an
own partita (conto proprio) answers 409 ``own_partita_not_supported {ticket_id}`` on every path.
"""

from django.shortcuts import get_object_or_404
from django.urls import path
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import OilSettlement, QueueTicket, TankMovement
from ..permissions import STAFF, roles_required
from ..services import compliance, credits, molenda, partita, pricing, stock
from ..services.molenda import DeliveryError
from .stock import parse_moment
from .tanks import MOVEMENT_RELATED, movement_data, tank_ref, without_free_texts

# a refusal of ADM-1 (compliance.ComplianceError) is a block: its status and code, never a
# warning to acknowledge
REFUSALS = (DeliveryError, stock.StockError, credits.CreditError, pricing.ChargesError, compliance.ComplianceError)


def _refused(exc):
    return Response(exc.as_dict(), status=exc.status)


def _text(value):
    return stock.text(value)


def _options(data, *, query=False):
    """The options of a delivery from the body (or the query string of the preview)."""
    payment = data.get("payment" if query else "payment_mode", data.get("payment_mode"))
    if query and payment in (None, ""):
        payment = OilSettlement.PAYMENT_CASH
    covered = data.get("covered" if query else "covered_line_ids")
    if query and covered is not None:
        covered = [part for part in covered.split(",") if part.strip()]
    tank_id = data.get("tank_id")
    if tank_id in (None, ""):
        tank_id = None
    elif isinstance(tank_id, bool) or not str(tank_id).strip().isdigit():
        raise DeliveryError(400, "invalid_tank", "tank_id: l'id di una botte.")
    else:
        tank_id = int(str(tank_id).strip())
    reason = data.get("override_reason")
    late_reason = data.get("late_reason")
    return {
        "payment_mode": payment.strip().lower() if isinstance(payment, str) else payment,
        "covered": covered,
        "molenda_kg": molenda.parse_kg(data.get("molenda_kg"), "molenda_kg"),
        "override_reason": reason if isinstance(reason, str) else "",
        "withdraw_kg": molenda.parse_kg(data.get("withdraw_kg"), "withdraw_kg"),
        "tank_id": tank_id,
        # B4: the real date of a delivery registered later (a day, or a local moment)
        "occurred_on": parse_moment(data.get("occurred_on"), "occurred_on"),
        "late_reason": late_reason if isinstance(late_reason, str) else "",
    }


def plan_data(result):
    tank = result["storage_tank"]
    return {
        "ticket_id": result["ticket_id"],
        "status": result["status"],
        "sian_mode": result["sian_mode"],
        "storage_tank": tank_ref(tank) if tank is not None else None,
        "oil_kg": _text(result["oil_kg"]),
        "oil_liters": _text(result["oil_liters"]),
        "yield_percent": _text(result["yield_percent"]),
        "payment_mode": result["payment_mode"],
        "molenda_mode": result["molenda_mode"],
        "molenda_rate": str(result["molenda_rate"]) if result["molenda_rate"] is not None else None,
        "molenda_available": result["molenda_available"],
        "lines": [
            {key: line.get(key) for key in ("key", "id", "kind", "description", "quantity", "unit", "amount", "covered",
                                            "vat_included", "vat_rate", "amount_gross")}
            for line in result["lines"]
        ],
        "total": _text(result["total"]),
        "covered_amount": _text(result["covered_amount"]),
        "molenda_kg_computed": _text(result["molenda_kg_computed"]),
        "molenda_kg": _text(result["molenda_kg"]),
        "oil_returned_kg": _text(result["oil_returned_kg"]),
        "withdraw_kg": _text(result["withdraw_kg"]),
        "oil_kept_in_stock_kg": _text(result["oil_kept_in_stock_kg"]),
        "amount_settled_in_oil": _text(result["amount_settled_in_oil"]),
        "amount_due_cash": _text(result["amount_due_cash"]),
        # what the customer pays is gross (review C2/D2): with prices without VAT the list amounts above are net
        **{key: value if isinstance(value, bool) else _text(value) for key, value in molenda.gross_of_plan(result).items()},
        "molenda_tank": tank_ref(result["molenda_tank"]) if result["molenda_tank"] is not None else None,
        "warnings": result["warnings"],
    }


def settlement_data(settlement):
    """The delivery for the office: kg and amounts as strings, ids, codes."""
    return {
        **molenda.settlement_snapshot(settlement),
        "id": settlement.id,
        "override_reason": settlement.override_reason,
        "late_reason": settlement.late_reason,
        "delivered_at": settlement.delivered_at.isoformat() if settlement.delivered_at else None,
        "delivered_by": settlement.delivered_by.username if settlement.delivered_by_id else None,
        "notes": settlement.notes,
        "covered_line_ids": list(settlement.ticket.charges.filter(settled_in_oil=True).order_by("id").values_list("id", flat=True)),
        "movement_ids": list(TankMovement.objects.filter(settlement=settlement).order_by("id").values_list("id", flat=True)),
    }


def _rows(movements):
    rows = {row.id: row for row in TankMovement.objects.select_related(*MOVEMENT_RELATED).filter(pk__in=[m.id for m in movements])}
    return [movement_data(rows[movement.id]) for movement in movements]


class DeliveryPreviewView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        try:
            result = molenda.preview(pk, **_options(request.query_params, query=True))
        except REFUSALS as exc:
            return _refused(exc)
        return Response({**plan_data(result), "blockers": result["blockers"]})


class DeliveryView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        ticket = partita.require_third_party(get_object_or_404(QueueTicket, pk=pk))
        settlement = OilSettlement.objects.select_related("ticket", "delivered_by").filter(ticket=ticket).first()
        if settlement is None:
            return Response({"detail": "La partita non ha una consegna registrata.", "code": "no_delivery"},
                            status=status.HTTP_404_NOT_FOUND)
        return Response(settlement_data(settlement))

    @idempotent(projection=without_free_texts)
    def post(self, request, pk):
        get_object_or_404(QueueTicket, pk=pk)
        data = request.data
        acknowledge = data.get("acknowledge") or []
        notes = data.get("notes")
        try:
            options = _options(data)
            settlement, movements, warnings = molenda.record(
                pk, actor=request.user, acknowledge=acknowledge if isinstance(acknowledge, list) else [],
                confirmations=data.get("confirmations"), notes=notes if isinstance(notes, str) else "", **options,
            )
        except REFUSALS as exc:
            return _refused(exc)
        settlement = OilSettlement.objects.select_related("ticket", "delivered_by").get(pk=settlement.pk)
        return Response({"settlement": settlement_data(settlement), "movements": _rows(movements), "warnings": warnings},
                        status=status.HTTP_201_CREATED)


class DeliveryUndoView(APIView):
    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=without_free_texts)
    def post(self, request, pk):
        get_object_or_404(QueueTicket, pk=pk)
        try:
            ticket, reversals = molenda.undo(pk, actor=request.user)
        except REFUSALS as exc:
            return _refused(exc)
        return Response({"ticket_id": ticket.id, "status": ticket.status, "reversals": _rows(reversals)})


urlpatterns = [
    path("queue-tickets/<int:pk>/delivery/preview/", DeliveryPreviewView.as_view(), name="delivery-preview"),
    path("queue-tickets/<int:pk>/delivery/undo/", DeliveryUndoView.as_view(), name="delivery-undo"),
    path("queue-tickets/<int:pk>/delivery/", DeliveryView.as_view(), name="delivery"),
]
