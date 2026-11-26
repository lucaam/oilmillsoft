"""ADM-3, bottling on request, lots and delivery notes (docs/specs/amministrazione-sian-pacchetti.md
§8.4, with the domain opinion docs/specs/amministrazione-parere-ondata-f.md §1).

Included by config/urls.py under /api/v1/ before the router (FEATURE_URL_MODULES): the paths are
relative to it. Permissions are declarative (oilmill.permissions); the rules are in
services.bottling and services.delivery_notes; errors ``{detail, code, ...}`` (400 validation,
403 role, 404, 405 on an issued DDT, 409 rules).

- ``packaging-formats/`` GET (STAFF, ``?active=1``), POST (ADMINS); ``packaging-formats/{id}/``
  GET (STAFF), PATCH and DELETE (ADMINS; 409 ``format_in_use``).
- ``bottling/orders/`` GET (STAFF, ``?customer_id=&status=``), POST ``{customer_id, lines:
  [{format_id, quantity}], preferred_tank_id?, notes?}`` (201 ``{order, warnings}``).
- ``bottling/orders/{id}/`` GET, PATCH ``{lines?, preferred_tank_id?, notes?}`` (STAFF);
  ``cancel/`` ``{reason}``, ``runs/`` (the TL: ``{tank_id, bulk_kg, lines: [{format_id, units}],
  performed_at?, category, labelled?, best_before?, harvest_campaign?, origin_code?, notes?,
  reason?, acknowledge?}`` → 201 ``{run, lot_code, warnings, order}``; ``category`` ``evo``,
  ``virgin``, or ``pending`` with ``acknowledge: ["tl_unclassified"]``, else 409
  ``confirmation_required``), ``close/`` (STAFF).
- ``bottling/runs/{id}/reverse/`` ``{reason}`` (policy ``stock_adjustment_roles``);
  ``bottling/runs/{id}/labelled/`` POST ``{labelled_on?, reason?}`` (STAFF): the TL2 of a TL1
  lot → ``{run, warnings, order}``; ``bottling/runs/{id}/sign/`` GET (STAFF): the PDF sign of an
  unlabelled lot (TL1) until its TL2.
- ``bottling/lots/`` GET (STAFF, ``?customer_id=&order_id=&open=1``): the balance per lot and format.
- ``delivery-notes/`` GET (STAFF, ``?customer_id=&year=&status=``), POST (STAFF): 201 ``{note,
  warnings, closed_order_ids}``; ``delivery-notes/{id}/`` GET only (PUT, PATCH, DELETE 405);
  ``delivery-notes/{id}/pdf/`` POST (STAFF): ``application/pdf``, ``Cache-Control: no-store``,
  ``X-DDT-Number``; ``delivery-notes/{id}/void/`` POST ``{reason}`` (ADMINS); the DDT's answers (list,
  detail, issue, void) are ``Cache-Control: no-store``;
  ``delivery-notes/bulk-candidates/`` GET (STAFF, ``?customer_id=``): the withdrawals a DDT may carry.
- ``admin-policy/bottling/`` GET (STAFF), PATCH (ADMINS; 400 ``invalid_lot_format``,
  ``invalid_policy``).

The writes of TL, DDT, requests and their reversals accept an ``Idempotency-Key``; what is stored
of an answer leaves out names and free texts (``without_personal``). The PDFs are not idempotent:
every print is a print.
"""

from django.db.models import F, IntegerField, OuterRef, Subquery, Sum
from django.db.models.functions import Coalesce
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.urls import path
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import (
    AdminPolicy,
    BottlingOrder,
    BottlingRun,
    BottlingRunLine,
    DeliveryNote,
    DeliveryNoteLine,
    PackagingFormat,
)
from ..pagination import StandardPagination
from ..permissions import ADMINS, STAFF, policy_roles, roles_required
from ..services import bottling, delivery_notes, stock
from ..services.bottling import DENSITY_PLACES, MILLI, BottlingError, as_id, text

# --- shared ---------------------------------------------------------------------------------------

PERSONAL_OR_FREE = frozenset({
    "full_name", "recipient", "recipient_name", "carrier_name", "notes", "reason", "cancel_reason", "void_reason",
    "reverse_reason", "backdate", "backdate_reason", "description",
    # the mill's legal data of a DDT (its tax code, VAT number, addresses): read again from the DDT
    "sender",
})


def without_personal(data):
    """What ``@idempotent`` keeps of an answer: everything but names and free texts (the client
    reads the record again after every write)."""
    if isinstance(data, dict):
        return {key: without_personal(value) for key, value in data.items() if key not in PERSONAL_OR_FREE}
    if isinstance(data, list):
        return [without_personal(item) for item in data]
    return data


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


class NoStoreMixin:
    """``Cache-Control: no-store`` on every answer of the view, the replays of ``@idempotent``
    and the refusals included: a DDT carries the names and addresses of recipient and sender."""

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


def _acknowledge(data):
    value = data.get("acknowledge") or []
    return [str(code) for code in value] if isinstance(value, list) else []


def _bad(detail, code, **extra):
    return Response({"detail": detail, "code": code, **extra}, status=status.HTTP_400_BAD_REQUEST)


def _body(request):
    return request.data if isinstance(request.data, dict) else {}


def _datetime(value):
    return timezone.localtime(value).isoformat() if value else None


def _paginate(view, request, queryset, serialize):
    paginator = StandardPagination()
    page = paginator.paginate_queryset(queryset, request, view=view)
    return paginator.get_paginated_response(serialize(page))


def _int_param(request, name):
    raw = request.query_params.get(name)
    if raw in (None, ""):
        return None
    value = as_id(raw)
    if value is None:
        raise BottlingError(400, "invalid_parameter", f"{name}: un id.", field=name)
    return value


def _flag(request, name):
    return (request.query_params.get(name) or "").strip().lower() in {"1", "true", "yes"}


def parse_moment(value, field="performed_at"):
    """A day (``YYYY-MM-DD``) or a moment (``YYYY-MM-DDTHH:MM[:SS]``, local time without an
    offset); None when absent; 400 ``invalid_date`` otherwise."""
    if value in (None, ""):
        return None
    raw = value.strip() if isinstance(value, str) else ""
    try:
        parsed = parse_date(raw) if len(raw) == 10 else parse_datetime(raw)
    except ValueError:
        parsed = None
    if parsed is None:
        raise BottlingError(400, "invalid_date", f"{field}: una data AAAA-MM-GG, con l'ora facoltativa (AAAA-MM-GGTHH:MM).",
                            field=field)
    if hasattr(parsed, "tzinfo") and hasattr(parsed, "hour") and timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed)
    return parsed


def tank_ref(tank):
    return {"id": tank.id, "code": tank.code, "sian_code": tank.sian_code, "name": tank.name} if tank else None


def format_ref(fmt):
    if fmt is None:
        return None
    return {"id": fmt.id, "code": fmt.code, "name": fmt.name, "kind": fmt.kind, "capacity_liters": text(fmt.capacity_liters, MILLI),
            "for_catering": fmt.for_catering, "is_active": fmt.is_active}


def _username(user):
    return user.username if user else None


# --- formats --------------------------------------------------------------------------------------


def format_payload(fmt, *, policy, used):
    return {
        **format_ref(fmt),
        "price_list_item_code": fmt.price_list_item_code,
        "position": fmt.position,
        "packaged": bottling.is_packaged(fmt, policy),
        "max_liters": text(bottling.packaged_limit(fmt, policy)),
        "in_use": fmt.id in used,
        # wave H (WH-E, §4.2 point 9): the label data of the format
        "anti_refill_closure": fmt.anti_refill_closure,
        "environmental_label": fmt.environmental_label or [],
        "warnings": ([{"code": "catering_closure_missing", "severity": "warning"}]
                     if fmt.for_catering and not fmt.anti_refill_closure else []),
    }


def _formats(formats):
    formats = list(formats)
    policy = AdminPolicy.get_current()
    used = bottling.formats_in_use([fmt.id for fmt in formats])
    return [format_payload(fmt, policy=policy, used=used) for fmt in formats]


class PackagingFormatsView(APIView):
    """GET (STAFF, ``?active=1``: the active formats only), POST (ADMINS)."""

    permission_classes = [roles_required(*ADMINS, read=STAFF)]

    def get(self, request):
        queryset = PackagingFormat.objects.order_by("position", "id")
        if _flag(request, "active"):
            queryset = queryset.filter(is_active=True)
        return _paginate(self, request, queryset, _formats)

    def post(self, request):
        try:
            fmt = bottling.create_format(_body(request), actor=request.user)
        except BottlingError as exc:
            return _error(exc)
        return Response(_formats([fmt])[0], status=status.HTTP_201_CREATED)


class PackagingFormatDetailView(APIView):
    permission_classes = [roles_required(*ADMINS, read=STAFF)]

    def get(self, request, pk):
        return Response(_formats([get_object_or_404(PackagingFormat, pk=pk)])[0])

    def patch(self, request, pk):
        try:
            fmt = bottling.update_format(pk, _body(request), actor=request.user)
        except BottlingError as exc:
            return _error(exc)
        return Response(_formats([fmt])[0])

    def delete(self, request, pk):
        try:
            bottling.delete_format(pk, actor=request.user)
        except BottlingError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


# --- requests and lots ----------------------------------------------------------------------------

RUN_RELATED = ("owner", "tank", "performed_by", "reversed_by", "labelled_by")
RUN_PREFETCH = ("lines__format",)


def run_payload(run, balance):
    lines = [
        {"format": format_ref(item["format"]), "units": item["units"], "liters": text(item["liters"]),
         "delivered_units": item["delivered_units"], "available_units": item["available_units"]}
        for item in balance["lines"]
    ]
    has_ddt = any(item["delivered_units"] for item in balance["lines"])
    live = run.reversed_at is None
    unlabelled = not run.labelled and run.labelled_at is None  # a TL1 not labelled yet (no TL2)
    return {
        "id": run.id,
        "order_id": run.order_id,
        # wave H (H0-11, WH-E): a lot of the mill has no owner (L/L1 instead of TL/TL1)
        "customer": {"id": run.owner_id, "customer_number": run.owner.customer_number} if run.owner_id else None,
        "mill_lot": run.owner_id is None,
        "tank": tank_ref(run.tank),
        "lot_code": run.lot_code,
        "lot_year": run.lot_year,
        "lot_number": run.lot_number,
        "operation": ("TL" if run.labelled else "TL1") if run.owner_id else ("L" if run.labelled else "L1"),
        "cold_extraction": run.cold_extraction,
        "first_cold_pressing": run.first_cold_pressing,
        "labelled": run.labelled,
        "performed_on": run.performed_on.isoformat(),
        "performed_at": _datetime(run.performed_at),
        "performed_by": _username(run.performed_by),
        "bulk_kg": text(run.bulk_kg),
        "liters_obtained": text(run.liters_obtained),
        "density_implied": text(run.density_implied, DENSITY_PLACES),
        "category": run.category,
        "is_organic": run.is_organic,
        "certification": run.certification,
        "certification_name": run.certification_name,
        "designation": bottling.designation(run),
        "best_before": run.best_before.isoformat() if run.best_before else None,
        "harvest_campaign": run.harvest_campaign,
        "origin_code": run.origin_code,
        "origin_label": bottling.origin_label(run.origin_code, bottling.origin_specific(run)),
        "labelled_at": _datetime(run.labelled_at),
        "labelled_by": _username(run.labelled_by),
        "movement_id": run.tank_movement_id,
        "notes": run.notes,
        "reversed_at": _datetime(run.reversed_at),
        "reversed_by": _username(run.reversed_by),
        "reverse_reason": run.reverse_reason,
        "lines": lines,
        "delivered_liters": text(balance["delivered_liters"]),
        "residual_liters": text(balance["residual_liters"]),
        "open": live and not balance["zero"],
        "has_ddt": has_ddt,
        "reversible": live and not has_ddt,
        "sign_available": live and unlabelled,
        # the TL2 may be recorded: a live TL1 not labelled yet, with units still at the mill
        "labellable": live and unlabelled and not balance["zero"],
    }


def runs_payload(runs):
    runs = list(runs)
    computed = bottling.balances(runs)
    return [run_payload(run, computed[run.id]) for run in runs]


ORDER_RELATED = ("customer", "campaign", "preferred_tank", "requested_by", "closed_by")


def _order_queryset():
    return BottlingOrder.objects.select_related(*ORDER_RELATED).prefetch_related("lines__format")


def orders_payload(orders):
    orders = list(orders)
    runs = list(BottlingRun.objects.filter(order_id__in=[order.id for order in orders]).select_related(*RUN_RELATED)
                .prefetch_related(*RUN_PREFETCH).order_by("id"))
    computed = bottling.balances(runs)
    by_order = {}
    for run in runs:
        by_order.setdefault(run.order_id, []).append(run)
    payloads = []
    for order in orders:
        lines = list(order.lines.all())
        own = by_order.get(order.id, [])
        live = [run for run in own if run.reversed_at is None]
        expected = sum((bottling.line_liters(line.format, line.quantity) for line in lines), bottling.ZERO)
        bottled = sum((run.liters_obtained for run in live), bottling.ZERO)
        returned = sum((computed[run.id]["delivered_liters"] for run in live), bottling.ZERO)
        payloads.append({
            "id": order.id,
            "status": order.status,
            "customer": {"id": order.customer_id, "customer_number": order.customer.customer_number,
                         "full_name": order.customer.full_name},
            "campaign": {"id": order.campaign_id, "label": order.campaign.label},
            "preferred_tank": tank_ref(order.preferred_tank),
            "requested_at": _datetime(order.requested_at),
            "requested_by": _username(order.requested_by),
            "closed_at": _datetime(order.closed_at),
            "closed_by": _username(order.closed_by),
            "cancel_reason": order.cancel_reason,
            "notes": order.notes,
            "lines": [{"id": line.id, "format": format_ref(line.format), "quantity": line.quantity,
                       "liters": text(bottling.line_liters(line.format, line.quantity))} for line in lines],
            "expected_liters": text(expected),
            "bottled_liters": text(bottled),
            "returned_liters": text(returned),
            "residual_liters": text(sum((computed[run.id]["residual_liters"] for run in live), bottling.ZERO)),
            "runs": [run_payload(run, computed[run.id]) for run in own],
            "can_edit_lines": order.status == BottlingOrder.STATUS_OPEN and not own,
        })
    return payloads


def order_payload(order_id):
    return orders_payload([_order_queryset().get(pk=order_id)])[0]


ORDER_STATUSES = tuple(value for value, _label in BottlingOrder.STATUS_CHOICES)


class BottlingOrdersView(APIView):
    """GET (``?customer_id=&status=``), POST a request."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            queryset = _order_queryset().order_by("-requested_at", "-id")
            customer_id = _int_param(request, "customer_id")
            if customer_id is not None:
                queryset = queryset.filter(customer_id=customer_id)
            wanted = request.query_params.get("status")
            if wanted:
                if wanted not in ORDER_STATUSES:
                    raise BottlingError(400, "invalid_parameter", f"status: {', '.join(ORDER_STATUSES)}.", field="status")
                queryset = queryset.filter(status=wanted)
        except BottlingError as exc:
            return _error(exc)
        return _paginate(self, request, queryset, orders_payload)

    @idempotent(projection=without_personal)
    def post(self, request):
        data = _body(request)
        try:
            order, warnings = bottling.create_order(customer=data.get("customer_id"), lines=data.get("lines"),
                                                    preferred_tank_id=data.get("preferred_tank_id"), notes=data.get("notes"),
                                                    actor=request.user)
        except BottlingError as exc:
            return _error(exc)
        return Response({"order": order_payload(order.id), "warnings": warnings}, status=status.HTTP_201_CREATED)


class BottlingOrderDetailView(APIView):
    """GET, PATCH ``{lines?, preferred_tank_id?, notes?}`` (lines only without TL: 409
    ``order_has_runs``)."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        get_object_or_404(BottlingOrder, pk=pk)
        return Response(order_payload(pk))

    def patch(self, request, pk):
        try:
            order, warnings = bottling.update_order(pk, _body(request), actor=request.user)
        except BottlingError as exc:
            return _error(exc)
        return Response({**order_payload(order.id), "warnings": warnings})


class BottlingOrderCancelView(APIView):
    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=without_personal)
    def post(self, request, pk):
        try:
            order = bottling.cancel_order(pk, reason=_body(request).get("reason"), actor=request.user)
        except (BottlingError, stock.StockError) as exc:
            return _error(exc)
        return Response(order_payload(order.id))


class BottlingOrderCloseView(APIView):
    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=without_personal)
    def post(self, request, pk):
        try:
            order = bottling.close_order(pk, actor=request.user)
        except BottlingError as exc:
            return _error(exc)
        return Response(order_payload(order.id))


class BottlingOrderRunsView(APIView):
    """POST the TL of a request: 201 ``{run, lot_code, warnings, order}``."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=without_personal)
    def post(self, request, pk):
        data = _body(request)
        try:
            run, warnings = bottling.record_run(
                pk, tank_id=data.get("tank_id"), bulk_kg=data.get("bulk_kg"), lines=data.get("lines"),
                performed_at=parse_moment(data.get("performed_at")), category=data.get("category"), labelled=data.get("labelled"),
                best_before=data.get("best_before"), harvest_campaign=data.get("harvest_campaign"),
                origin_code=data.get("origin_code"), notes=data.get("notes"), reason=data.get("reason"),
                acknowledge=_acknowledge(data), actor=request.user,
            )
        except (BottlingError, stock.StockError) as exc:
            return _error(exc)
        run = BottlingRun.objects.select_related(*RUN_RELATED).prefetch_related(*RUN_PREFETCH).get(pk=run.pk)
        return Response({"run": runs_payload([run])[0], "lot_code": run.lot_code, "warnings": warnings,
                         "order": order_payload(run.order_id)}, status=status.HTTP_201_CREATED)


class BottlingRunReverseView(APIView):
    """POST ``{reason}``: the reversal of a TL without DDT (policy ``stock_adjustment_roles``)."""

    permission_classes = [policy_roles("stock_adjustment_roles")]

    @idempotent(projection=without_personal)
    def post(self, request, pk):
        try:
            run = bottling.reverse_run(pk, reason=_body(request).get("reason"), actor=request.user)
        except (BottlingError, stock.StockError) as exc:
            return _error(exc)
        run = BottlingRun.objects.select_related(*RUN_RELATED).prefetch_related(*RUN_PREFETCH).get(pk=run.pk)
        return Response({"run": runs_payload([run])[0], "order": order_payload(run.order_id)})


class BottlingRunLabelledView(APIView):
    """POST ``{labelled_on?, reason?}``: the TL2 of a TL1 lot, "etichettato il <data>" (STAFF):
    ``{run, warnings, order}``; after it the sign of the lot is no longer due."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=without_personal)
    def post(self, request, pk):
        data = _body(request)
        try:
            run, warnings = bottling.record_labelling(pk, labelled_on=parse_moment(data.get("labelled_on"), "labelled_on"),
                                                      reason=data.get("reason"), actor=request.user)
        except (BottlingError, stock.StockError) as exc:
            return _error(exc)
        run = BottlingRun.objects.select_related(*RUN_RELATED).prefetch_related(*RUN_PREFETCH).get(pk=run.pk)
        return Response({"run": runs_payload([run])[0], "warnings": warnings, "order": order_payload(run.order_id)})


class BottlingRunSignView(APIView):
    """GET: the PDF sign (cartello) of an unlabelled lot (TL1) while it is in stock."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        try:
            run, document = bottling.sign_pdf(pk)
        except BottlingError as exc:
            return _error(exc)
        response = HttpResponse(document, content_type="application/pdf")
        response["Content-Disposition"] = f'inline; filename="cartello-{run.lot_code.replace("/", "-")}.pdf"'
        response["Cache-Control"] = "no-store"
        return response


def _lot_queryset():
    produced = (BottlingRunLine.objects.filter(run=OuterRef("pk")).order_by().values("run")
                .annotate(total=Sum("units")).values("total"))
    given = (DeliveryNoteLine.objects.filter(run=OuterRef("pk"), note__status=DeliveryNote.STATUS_ISSUED).order_by()
             .values("run").annotate(total=Sum("units")).values("total"))
    return (BottlingRun.objects.select_related(*RUN_RELATED).prefetch_related(*RUN_PREFETCH)
            .annotate(produced_units=Coalesce(Subquery(produced, output_field=IntegerField()), 0),
                      delivered_units=Coalesce(Subquery(given, output_field=IntegerField()), 0)))


class BottlingLotsView(APIView):
    """GET (``?customer_id=&order_id=&open=1``): the lots with their balance per format (``open``:
    not reversed and with units still to give back)."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            queryset = _lot_queryset().order_by("-performed_at", "-id")
            for name, field in (("customer_id", "owner_id"), ("order_id", "order_id")):
                value = _int_param(request, name)
                if value is not None:
                    queryset = queryset.filter(**{field: value})
            if _flag(request, "open"):
                queryset = queryset.filter(reversed_at__isnull=True, produced_units__gt=F("delivered_units"))
        except BottlingError as exc:
            return _error(exc)
        return _paginate(self, request, queryset, runs_payload)


# --- delivery notes -------------------------------------------------------------------------------

NOTE_RELATED = ("customer", "issued_by", "voided_by")
NOTE_PREFETCH = ("lines__format", "lines__run", "lines__tank_movement__storage_tank")


def note_payload(note, *, detail=False):
    snapshot = note.snapshot or {}
    described = {}
    for line in snapshot.get("lines", []):
        identity = ("packaged", line.get("run_id"), line.get("format_code")) if line["kind"] == "packaged" else ("bulk", line.get("movement_id"))
        described[identity] = line.get("description", "")
    lines = []
    for line in note.lines.all():
        if line.kind == DeliveryNoteLine.KIND_POMACE:  # wave G (WG-S): the DDT of the pomace
            pomace = next((item for item in snapshot.get("lines", []) if item.get("kind") == "pomace"), {})
            lines.append({"id": line.id, "kind": line.kind, "movement_id": pomace.get("movement_id"),
                          "weighing_id": line.weighing_id, "kg": text(line.kg), "description": pomace.get("description", "")})
        elif line.kind == DeliveryNoteLine.KIND_PACKAGED:
            lines.append({"id": line.id, "kind": line.kind, "run_id": line.run_id, "lot_code": line.run.lot_code,
                          "order_id": line.run.order_id, "format": format_ref(line.format), "units": line.units,
                          "liters": text(line.liters), "description": described.get(("packaged", line.run_id, line.format.code), "")})
        else:
            tank = line.tank_movement.storage_tank
            lines.append({"id": line.id, "kind": line.kind, "movement_id": line.tank_movement_id, "tank": tank_ref(tank),
                          "kg": text(line.kg), "description": described.get(("bulk", line.tank_movement_id), "")})
    totals = snapshot.get("totals", {})
    data = {
        "id": note.id,
        "kind": note.kind,
        "year": note.year,
        "number": note.number,
        "label": f"{note.number}/{note.year}",
        "issued_on": note.issued_on.isoformat(),
        # null for a DDT of the pomace to the mill's own site (WG-S, S-8)
        "customer": {"id": note.customer_id, "customer_number": note.customer.customer_number} if note.customer_id else None,
        "recipient_name": (snapshot.get("recipient") or {}).get("name", ""),
        "reason": note.reason,
        "transport_by": note.transport_by,
        "carrier_name": note.carrier_name,
        "packages_count": note.packages_count,
        "notes": note.notes,
        "status": note.status,
        "issued_by": _username(note.issued_by),
        "created_at": _datetime(note.created_at),
        "voided_at": _datetime(note.voided_at),
        "voided_by": _username(note.voided_by),
        "void_reason": note.void_reason,
        "print_count": note.print_count,
        "copies": snapshot.get("copies", list(delivery_notes.COPIES)),
        "catering_note": bool(snapshot.get("catering_note")),
        "backdate": snapshot.get("backdate"),
        "lines": lines,
        "order_ids": sorted({line["order_id"] for line in lines if line["kind"] == DeliveryNoteLine.KIND_PACKAGED}),
        "total_units": totals.get("units", 0),
        "total_liters": totals.get("liters", "0.00"),
        "total_kg": totals.get("kg", "0.00"),
    }
    if detail:
        data["recipient"] = snapshot.get("recipient")
        data["sender"] = snapshot.get("sender")
    return data


def notes_payload(notes):
    return [note_payload(note) for note in notes]


def _note_queryset():
    return DeliveryNote.objects.select_related(*NOTE_RELATED).prefetch_related(*NOTE_PREFETCH)


NOTE_STATUSES = tuple(value for value, _label in DeliveryNote.STATUS_CHOICES)


class DeliveryNotesView(NoStoreMixin, APIView):
    """GET (``?customer_id=&year=&status=``), POST a DDT: 201 ``{note, warnings,
    closed_order_ids}``."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            queryset = _note_queryset().order_by("-year", "-number")
            customer_id = _int_param(request, "customer_id")
            if customer_id is not None:
                queryset = queryset.filter(customer_id=customer_id)
            year = _int_param(request, "year")
            if year is not None:
                queryset = queryset.filter(year=year)
            wanted = request.query_params.get("status")
            if wanted:
                if wanted not in NOTE_STATUSES:
                    raise BottlingError(400, "invalid_parameter", f"status: {', '.join(NOTE_STATUSES)}.", field="status")
                queryset = queryset.filter(status=wanted)
        except BottlingError as exc:
            return _error(exc)
        return _paginate(self, request, queryset, notes_payload)

    @idempotent(projection=without_personal)
    def post(self, request):
        data = _body(request)
        try:
            note, warnings, closed = delivery_notes.issue(
                customer=data.get("customer_id"), lines=data.get("lines"), issued_on=data.get("issued_on"),
                backdate_reason=data.get("backdate_reason"), reason=data.get("reason"), transport_by=data.get("transport_by"),
                carrier_name=data.get("carrier_name"), packages_count=data.get("packages_count"), notes=data.get("notes"),
                actor=request.user,
            )
        except (BottlingError, stock.StockError) as exc:
            return _error(exc)
        note = _note_queryset().get(pk=note.pk)
        return Response({"note": note_payload(note, detail=True), "warnings": warnings, "closed_order_ids": closed},
                        status=status.HTTP_201_CREATED)


class DeliveryNoteDetailView(NoStoreMixin, APIView):
    """GET only: an issued DDT is immutable (PUT, PATCH, DELETE: 405)."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        return Response(note_payload(get_object_or_404(_note_queryset(), pk=pk), detail=True))


class DeliveryNotePdfView(APIView):
    """POST: one print (``print_count`` + 1, audit ``ddt.printed``)."""

    permission_classes = [roles_required(*STAFF)]

    def post(self, request, pk):
        try:
            note, document = delivery_notes.print_note(pk, actor=request.user)
        except BottlingError as exc:
            return _error(exc)
        response = HttpResponse(document, content_type="application/pdf")
        response["Content-Disposition"] = f'inline; filename="ddt-{note.year}-{note.number}.pdf"'
        response["Cache-Control"] = "no-store"
        response["X-DDT-Number"] = f"{note.number}/{note.year}"
        response["X-DDT-Print-Count"] = str(note.print_count)
        return response


class DeliveryNoteVoidView(NoStoreMixin, APIView):
    """POST ``{reason}`` (ADMINS): void a DDT, reopen the requests its lots had closed."""

    permission_classes = [roles_required(*ADMINS)]

    @idempotent(projection=without_personal)
    def post(self, request, pk):
        try:
            note, reopened = delivery_notes.void(pk, reason=_body(request).get("reason"), actor=request.user)
        except (BottlingError, stock.StockError) as exc:
            return _error(exc)
        return Response({"note": note_payload(_note_queryset().get(pk=note.pk), detail=True), "reopened_order_ids": reopened})


class BulkCandidatesView(APIView):
    """GET ``?customer_id=``: the withdrawals (``return_bulk``) of the customer not reversed and in
    no issued DDT."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            customer_id = _int_param(request, "customer_id")
            if customer_id is None:
                raise BottlingError(400, "invalid_customer", "Indica il cliente.", field="customer_id")
            movements = delivery_notes.bulk_candidates(customer_id)
        except BottlingError as exc:
            return _error(exc)
        return Response({"results": [
            {"movement_id": movement.id, "tank": tank_ref(movement.storage_tank), "kg": text(movement.kg),
             "liters": text(movement.liters), "moved_at": _datetime(movement.moved_at), "document_ref": movement.document_ref}
            for movement in movements
        ]})


# --- the "bottling" section of the administrative policies (§1.3) --------------------------------


def policy_payload(policy):
    data = bottling.policy_snapshot(policy)
    data["updated_at"] = _datetime(policy.updated_at)
    data["updated_by"] = _username(policy.updated_by) if policy.updated_by_id else None
    data["next_lot"] = bottling.peek_lot(policy)
    data["categories"] = list(bottling.CATEGORIES)
    data["not_packageable_categories"] = sorted(bottling.NOT_PACKAGEABLE)
    data["confirm_categories"] = [bottling.CATEGORY_PENDING]  # packaged with acknowledge ["tl_unclassified"]
    data["default_origin_code"] = policy.sian_default_origin_code or "1"
    data["origin_codes"] = list(bottling.ORIGIN_CODES)
    # the SIAN term of the late registrations of a TL (stock.registration_days, B3)
    data["sian_reg_days"] = stock.registration_days()
    return data


class BottlingPolicyView(APIView):
    """GET (STAFF: the TL form reads its density range, its default and the next lot) and PATCH
    (ADMINS) of the ``bottling`` section."""

    permission_classes = [roles_required(*ADMINS, read=STAFF)]

    def get(self, request):
        return Response(policy_payload(AdminPolicy.get_current()))

    def patch(self, request):
        try:
            policy = bottling.update_policy(request.data, actor=request.user)
        except BottlingError as exc:
            return _error(exc)
        return Response(policy_payload(policy))


urlpatterns = [
    path("packaging-formats/", PackagingFormatsView.as_view(), name="packaging-formats"),
    path("packaging-formats/<int:pk>/", PackagingFormatDetailView.as_view(), name="packaging-format-detail"),
    path("bottling/orders/", BottlingOrdersView.as_view(), name="bottling-orders"),
    path("bottling/orders/<int:pk>/", BottlingOrderDetailView.as_view(), name="bottling-order-detail"),
    path("bottling/orders/<int:pk>/cancel/", BottlingOrderCancelView.as_view(), name="bottling-order-cancel"),
    path("bottling/orders/<int:pk>/runs/", BottlingOrderRunsView.as_view(), name="bottling-order-runs"),
    path("bottling/orders/<int:pk>/close/", BottlingOrderCloseView.as_view(), name="bottling-order-close"),
    path("bottling/runs/<int:pk>/reverse/", BottlingRunReverseView.as_view(), name="bottling-run-reverse"),
    path("bottling/runs/<int:pk>/labelled/", BottlingRunLabelledView.as_view(), name="bottling-run-labelled"),
    path("bottling/runs/<int:pk>/sign/", BottlingRunSignView.as_view(), name="bottling-run-sign"),
    path("bottling/lots/", BottlingLotsView.as_view(), name="bottling-lots"),
    path("delivery-notes/", DeliveryNotesView.as_view(), name="delivery-notes"),
    path("delivery-notes/bulk-candidates/", BulkCandidatesView.as_view(), name="delivery-notes-bulk-candidates"),
    path("delivery-notes/<int:pk>/", DeliveryNoteDetailView.as_view(), name="delivery-note-detail"),
    path("delivery-notes/<int:pk>/pdf/", DeliveryNotePdfView.as_view(), name="delivery-note-pdf"),
    path("delivery-notes/<int:pk>/void/", DeliveryNoteVoidView.as_view(), name="delivery-note-void"),
    path("admin-policy/bottling/", BottlingPolicyView.as_view(), name="admin-policy-bottling"),
]

