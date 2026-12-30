"""The delivery of a partita's oil and the molenda: preview, record (with an ``Idempotency-Key``), read
and undo, for the STAFF. A warning whose severity is not ``info`` is confirmed in ``acknowledge`` or in
``confirmations`` (with a reason when it requires one); a refusal is never confirmed. An own partita
(conto proprio) answers 409 ``own_partita_not_supported`` on every path.
"""

from django.shortcuts import get_object_or_404
from django.urls import path
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import OilSettlement, QueueTicket, TankMovement
from ..permissions import STAFF, roles_required
from ..services import molenda, partita
from ..services.common import text
from ..services.molenda import DeliveryError
from .common import error_response
from .stock import parse_moment
from .tanks import MOVEMENT_RELATED, movement_data, tank_ref, without_free_texts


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
        raise DeliveryError(400, "invalid_tank", "La botte indicata non è valida.")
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
        # the real date of a delivery registered later (a day, or a local moment)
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
        "oil_kg": text(result["oil_kg"]),
        "oil_liters": text(result["oil_liters"]),
        "yield_percent": text(result["yield_percent"]),
        "payment_mode": result["payment_mode"],
        "molenda_mode": result["molenda_mode"],
        "molenda_rate": str(result["molenda_rate"]) if result["molenda_rate"] is not None else None,
        "molenda_available": result["molenda_available"],
        "lines": [
            {key: line.get(key) for key in ("key", "id", "kind", "description", "quantity", "unit", "amount", "covered",
                                            "vat_included", "vat_rate", "amount_gross")}
            for line in result["lines"]
        ],
        "total": text(result["total"]),
        "covered_amount": text(result["covered_amount"]),
        "covered_selectable": result["covered_selectable"],
        "molenda_kg_computed": text(result["molenda_kg_computed"]),
        "molenda_kg": text(result["molenda_kg"]),
        "oil_returned_kg": text(result["oil_returned_kg"]),
        "withdraw_kg": text(result["withdraw_kg"]),
        "oil_kept_in_stock_kg": text(result["oil_kept_in_stock_kg"]),
        "amount_settled_in_oil": text(result["amount_settled_in_oil"]),
        "amount_due_cash": text(result["amount_due_cash"]),
        # what the customer pays is gross: with prices without VAT the list amounts above are net
        **{key: value if isinstance(value, bool) else text(value) for key, value in molenda.gross_of_plan(result).items()},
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
        # the undo reopens the charges this delivery closed (those closed before stay closed)
        "charges_closed_by_delivery": settlement.charges_closed_by_delivery,
        "covered_line_ids": list(settlement.ticket.charges.filter(settled_in_oil=True).order_by("id").values_list("id", flat=True)),
        "movement_ids": list(TankMovement.objects.filter(settlement=settlement).order_by("id").values_list("id", flat=True)),
    }


def _rows(movements):
    rows = {row.id: row for row in TankMovement.objects.select_related(*MOVEMENT_RELATED).filter(pk__in=[m.id for m in movements])}
    return [movement_data(rows[movement.id]) for movement in movements]


class DeliveryPreviewView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        result = molenda.preview(pk, **_options(request.query_params, query=True))
        return Response({**plan_data(result), "blockers": result["blockers"]})


class DeliveryView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        ticket = partita.require_third_party(get_object_or_404(QueueTicket, pk=pk))
        settlement = OilSettlement.objects.select_related("ticket", "delivered_by").filter(ticket=ticket).first()
        if settlement is None:
            return error_response("La partita non ha una consegna registrata.", code="no_delivery", http_status=status.HTTP_404_NOT_FOUND)
        return Response(settlement_data(settlement))

    @idempotent(projection=without_free_texts)
    def post(self, request, pk):
        get_object_or_404(QueueTicket, pk=pk)
        data = request.data
        acknowledge = data.get("acknowledge") or []
        notes = data.get("notes")
        options = _options(data)
        settlement, movements, warnings = molenda.record(
            pk, actor=request.user, acknowledge=acknowledge if isinstance(acknowledge, list) else [],
            confirmations=data.get("confirmations"), notes=notes if isinstance(notes, str) else "", **options,
        )
        settlement = OilSettlement.objects.select_related("ticket", "delivered_by").get(pk=settlement.pk)
        return Response({"settlement": settlement_data(settlement), "movements": _rows(movements), "warnings": warnings},
                        status=status.HTTP_201_CREATED)


class DeliveryUndoView(APIView):
    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=without_free_texts)
    def post(self, request, pk):
        get_object_or_404(QueueTicket, pk=pk)
        ticket, reversals, reopened = molenda.undo(pk, actor=request.user)
        # the charges as they are now, not as a device last read them
        return Response({"ticket_id": ticket.id, "status": ticket.status, "reversals": _rows(reversals),
                         "charges_reopened": reopened, "charges_closed": ticket.charges_closed_at is not None})


urlpatterns = [
    path("queue-tickets/<int:pk>/delivery/preview/", DeliveryPreviewView.as_view(), name="delivery-preview"),
    path("queue-tickets/<int:pk>/delivery/undo/", DeliveryUndoView.as_view(), name="delivery-undo"),
    path("queue-tickets/<int:pk>/delivery/", DeliveryView.as_view(), name="delivery"),
]
