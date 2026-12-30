"""The pomace and vegetation water endpoints (summary, movements, exits, returns, opening balance,
inventories, partite, containers, transfers) and the spreading's paths (views.spreading).
Movements are reversed, never edited; the reversals and the opening balances follow ``stock_adjustment_roles``,
but the measure of a milling's water is also reversed by who records it, until the milling is confirmed at the SIAN.
"""

from django.db.models import OuterRef, Q, Subquery, Sum
from django.urls import path
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import SAFE_METHODS
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import (
    AdminPolicy,
    Campaign,
    PomaceInventory,
    PomaceMovement,
    QueueTicket,
    SianOperation,
    SpreadingEvent,
    VegetationWaterContainer,
    VegetationWaterMovement,
)
from ..permissions import STAFF, capability, policy_roles
from ..services import pomace, spreading, vegetation_water
from ..services.common import iso, start_of, text, username
from ..services.pomace import PomaceError, m3_text
from .archive import ProtectedFileView
from .bottling import _note_queryset, note_payload
from .common import error_response, flag, form_body, int_param, paginate, paginate_rows
from .spreading import urlpatterns as spreading_urlpatterns

PM = PomaceMovement
VWM = VegetationWaterMovement
POMACE = capability("byproducts.pomace")
ADJUST = policy_roles("stock_adjustment_roles")
ADJUST_WRITES = policy_roles("stock_adjustment_roles", read=STAFF)


class WaterOpeningBalance(ADJUST):
    """``stock_adjustment_roles`` for an opening balance of the water, as for the pomace's."""

    def has_permission(self, request, view):
        if request.method in SAFE_METHODS or form_body(request).get("kind") != VWM.KIND_OPENING_BALANCE:
            return True
        return super().has_permission(request, view)


class WaterReversal(ADJUST):
    """``stock_adjustment_roles`` for a reversal of the water; the measure of a milling also for who records it
    (``byproducts.pomace``), refused by the service once the milling is confirmed at the SIAN."""

    def has_permission(self, request, view):
        # kind and measured never change on a movement: read here, before the service's locks
        return super().has_permission(request, view) or VWM.objects.filter(
            pk=view.kwargs.get("pk"), kind=VWM.KIND_PRODUCTION, measured=True).exists()


MOVEMENT_PROJECTION = ("id", "kind", "direction", "kg", "m3", "destination", "reverses_id", "container_id", "warnings")


def date_param(request, name):
    value = request.query_params.get(name)
    if value in (None, ""):
        return None
    return pomace.parse_day(value, name, allow_future=True)


def customer_ref(customer):
    if customer is None:
        return None
    return {"id": customer.id, "customer_number": customer.customer_number, "full_name": customer.full_name,
            "has_vat_number": bool(customer.vat_number), "has_subject_code": bool(customer.sian_subject_code)}


def sian_heads(keys) -> dict:
    """``{source_key: {id, status, code, needs_code, revision}}`` of the head line of each key."""
    heads = {}
    for row in SianOperation.objects.filter(source_key__in=list(keys)).select_related("code").order_by("source_key", "revision"):
        heads[row.source_key] = {"id": row.id, "status": row.status, "code": row.code.code if row.code_id else None,
                                 "needs_code": row.needs_code, "revision": row.revision}
    return heads


# --- pomace -------------------------------------------------------------------------------------


def _movements_queryset():
    live_event = SpreadingEvent.objects.filter(pomace_movement_id=OuterRef("pk"), voided_at__isnull=True).values("id")[:1]
    return (PM.objects.select_related("owner", "counterparty", "ticket__campaign", "delivery_note", "campaign", "created_by",
                                      "reversed_by")
            .annotate(live_event_id=Subquery(live_event)))


def movement_payloads(rows):
    keys = {pomace.movement_key(row.id): row.id for row in rows if row.kind in (PM.KIND_EXIT, PM.KIND_CUSTOMER_RETURN)}
    keys.update({pomace.inventory_key(row.inventory_id): row.id for row in rows if row.inventory_id})
    heads = sian_heads(keys)
    return [movement_payload(row, heads=heads) for row in rows]


def movement_payload(movement, *, heads=None):
    reversal = getattr(movement, "reversed_by", None) if movement.kind != PM.KIND_REVERSAL else None
    note = movement.delivery_note
    key = (pomace.movement_key(movement.id) if movement.kind in (PM.KIND_EXIT, PM.KIND_CUSTOMER_RETURN)
           else pomace.inventory_key(movement.inventory_id) if movement.inventory_id else None)
    if heads is None and key:
        heads = sian_heads([key])
    live = reversal is None and movement.kind != PM.KIND_REVERSAL
    note_issued = note is not None and note.status == "issued"
    in_event = movement.live_event_id is not None
    ticket = movement.ticket
    return {
        "id": movement.id,
        "kind": movement.kind,
        "direction": movement.direction,
        "kg": text(movement.kg),
        "signed_kg": text(movement.kg * movement.direction),
        "occurred_at": iso(movement.occurred_at),
        "campaign": movement.campaign.label,
        "owner": customer_ref(movement.owner),
        "destination": movement.destination or None,
        "code": (f"G{pomace.DESTINATION_SUFFIX[movement.destination]}"
                 if movement.kind == PM.KIND_EXIT and movement.owner_id is None and pomace.DESTINATION_SUFFIX.get(movement.destination)
                 else None),
        "counterparty": customer_ref(movement.counterparty),
        "ticket": {"id": ticket.id, "queue_number": ticket.queue_number, "campaign": ticket.campaign.label} if ticket else None,
        "milling_batch_id": movement.milling_batch_id,
        "weighing_id": movement.weighing_id,
        "delivery_note": {"id": note.id, "number": note.number, "year": note.year, "label": f"{note.number}/{note.year}",
                          "status": note.status, "issued_on": note.issued_on.isoformat()} if note else None,
        "inventory_id": movement.inventory_id,
        "eer_code": movement.eer_code,
        "fir_number": movement.fir_number,
        "has_fir": bool(movement.fir_file_id),
        "carrier_text": movement.carrier_text,
        "delay_reason": movement.delay_reason,
        "reason": movement.reason,
        "reverses_id": movement.reverses_id,
        "reversed_by_id": reversal.id if reversal is not None else None,
        "reversible": live and movement.kind in pomace.REVERSIBLE_KINDS and not note_issued and not in_event,
        "spreading_event_id": movement.live_event_id,
        "source_action": pomace.SOURCE_ACTIONS.get(movement.kind),
        "ddt_allowed": live and movement.kind in (PM.KIND_EXIT, PM.KIND_CUSTOMER_RETURN) and not note_issued
        and movement.destination != PM.DESTINATION_WASTE,
        "sian": (heads or {}).get(key) if key else None,
        "created_by": username(movement.created_by),
        "created_at": iso(movement.created_at),
    }


def _movement_body(pk, **extra):
    return {**movement_payload(_movements_queryset().get(pk=pk)), **extra}


class SummaryView(APIView):
    permission_classes = [POMACE]

    def get(self, request):
        return Response(pomace.summary())


class MovementsView(APIView):
    """GET the pomace movements, newest first; ``spreadable``: the exits a spreading may take."""

    permission_classes = [POMACE]

    def get(self, request):
        queryset = _movements_queryset().order_by("-occurred_at", "-id")
        kind = request.query_params.get("kind")
        if kind:
            if kind not in dict(PM.KIND_CHOICES):
                raise PomaceError(400, "invalid_parameter", "Tipo di movimento non valido.", field="kind")
            queryset = queryset.filter(kind=kind)
        owner = request.query_params.get("owner")
        if owner == "mill":
            queryset = queryset.filter(owner__isnull=True)
        elif owner == "customers":
            queryset = queryset.filter(owner__isnull=False)
        elif owner:
            queryset = queryset.filter(owner_id=int_param(request, "owner"))
        date_from, date_to = date_param(request, "date_from"), date_param(request, "date_to")
        if date_from:
            queryset = queryset.filter(occurred_at__gte=start_of(date_from))
        if date_to:
            queryset = queryset.filter(occurred_at__lte=pomace.end_of(date_to))
        if flag(request, "spreadable"):
            queryset = spreading.spreadable_exits(queryset)
        return paginate(self, request, queryset, movement_payloads)


class MovementDetailView(APIView):
    permission_classes = [POMACE]

    def get(self, request, pk):
        movement = _movements_queryset().filter(pk=pk).first()
        if movement is None:
            return error_response("Movimento non trovato.", code="not_found", http_status=status.HTTP_404_NOT_FOUND)
        return Response(movement_payload(movement))


class ExitsView(APIView):
    permission_classes = [POMACE]

    @idempotent(projection=MOVEMENT_PROJECTION)
    def post(self, request):
        movement, warnings = pomace.record_exit(form_body(request), request.FILES, actor=request.user)
        return Response(_movement_body(movement.pk, warnings=warnings), status=status.HTTP_201_CREATED)


class CustomerReturnsView(APIView):
    permission_classes = [POMACE]

    @idempotent(projection=MOVEMENT_PROJECTION)
    def post(self, request):
        movement, warnings = pomace.record_customer_return(form_body(request), actor=request.user)
        return Response(_movement_body(movement.pk, warnings=warnings), status=status.HTTP_201_CREATED)


class OpeningBalanceView(APIView):
    permission_classes = [POMACE, ADJUST]

    @idempotent(projection=MOVEMENT_PROJECTION)
    def post(self, request):
        movement = pomace.record_opening_balance(form_body(request), actor=request.user)
        return Response(_movement_body(movement.pk, warnings=[]), status=status.HTTP_201_CREATED)


class MovementReverseView(APIView):
    permission_classes = [POMACE, ADJUST]

    @idempotent(projection=MOVEMENT_PROJECTION)
    def post(self, request, pk):
        reversal = pomace.reverse_movement(pk, form_body(request), actor=request.user)
        return Response(_movement_body(reversal.pk), status=status.HTTP_201_CREATED)


class MovementDdtView(APIView):
    """The DDT of a pomace exit: 201 ``{note, warnings}`` (the note as ``delivery-notes/`` gives it)."""

    permission_classes = [POMACE]

    @idempotent(projection=lambda data: {"note_id": (data.get("note") or {}).get("id"), "warnings": data.get("warnings")})
    def post(self, request, pk):
        note, warnings = pomace.issue_ddt(pk, form_body(request), actor=request.user)
        response = Response({"note": note_payload(_note_queryset().get(pk=note.pk), detail=True), "warnings": warnings},
                            status=status.HTTP_201_CREATED)
        response["Cache-Control"] = "no-store"
        return response


class MovementFirView(ProtectedFileView):
    permission_classes = [POMACE]

    def get_file(self, request, pk=None, **kwargs):
        movement = PM.objects.select_related("fir_file").filter(pk=pk).first()
        return movement.fir_file if movement is not None else None


# --- inventories --------------------------------------------------------------------------------


def inventory_payloads(rows):
    heads = sian_heads([pomace.inventory_key(row.id) for row in rows])
    return [inventory_payload(row, heads=heads) for row in rows]


def inventory_payload(inventory, *, heads=None):
    movement = next((row for row in inventory.movements.all() if row.kind in (PM.KIND_LOSS, PM.KIND_SURPLUS)), None)
    key = pomace.inventory_key(inventory.id)
    heads = heads if heads is not None else sian_heads([key])
    difference = inventory.physical_kg - inventory.theoretical_kg
    return {
        "id": inventory.id,
        "campaign": inventory.campaign.label,
        "counted_on": inventory.counted_on.isoformat(),
        "theoretical_kg": text(inventory.theoretical_kg),
        "physical_kg": text(inventory.physical_kg),
        "difference_kg": text(difference),
        "code": None if not difference else ("G6" if difference < 0 else "G7"),
        "movement_id": movement.id if movement is not None else None,
        "has_report": bool(inventory.report_file_id),
        "notes": inventory.notes,
        "sian": heads.get(key),
        "voided_at": iso(inventory.voided_at),
        "voided_by": username(inventory.voided_by),
        "void_reason": inventory.void_reason,
        "created_by": username(inventory.created_by),
        "created_at": iso(inventory.created_at),
    }


def _inventories_queryset():
    return PomaceInventory.objects.select_related("campaign", "created_by", "voided_by").prefetch_related("movements")


class InventoriesView(APIView):
    permission_classes = [POMACE]

    def get(self, request):
        return paginate(self, request, _inventories_queryset().order_by("-counted_on", "-id"), inventory_payloads)

    @idempotent(projection=("id", "counted_on", "theoretical_kg", "physical_kg", "difference_kg", "movement_id", "code"))
    def post(self, request):
        inventory, _movement = pomace.record_inventory(form_body(request), request.FILES, actor=request.user)
        return Response(inventory_payload(_inventories_queryset().get(pk=inventory.pk)), status=status.HTTP_201_CREATED)


class InventoryPreviewView(APIView):
    """The book stock of the mill's pomace at the moment of a count on ``counted_on`` (default today)."""

    permission_classes = [POMACE]

    def get(self, request):
        day = pomace.parse_day(request.query_params.get("counted_on"), "counted_on", default=timezone.localdate())
        return Response({"counted_on": day.isoformat(), "theoretical_kg": text(pomace.book_stock(None, until=pomace.count_moment(day))),
                         "percent_configured": AdminPolicy.get_current().sian_pomace_percent is not None})


class InventoryVoidView(APIView):
    permission_classes = [POMACE, ADJUST]

    @idempotent(projection=("id", "voided_at"))
    def post(self, request, pk):
        inventory = pomace.void_inventory(pk, form_body(request), actor=request.user)
        return Response(inventory_payload(_inventories_queryset().get(pk=inventory.pk)))


class InventoryReportView(ProtectedFileView):
    permission_classes = [POMACE]

    def get_file(self, request, pk=None, **kwargs):
        inventory = PomaceInventory.objects.select_related("report_file").filter(pk=pk).first()
        return inventory.report_file if inventory is not None else None


# --- partite ------------------------------------------------------------------------------------


def _partite_totals(ticket_ids):
    """``({ticket_id: {kind: kg}}, {ticket_id: {kind: kg}})``: every movement, and the live production and returns."""
    every, live = {}, {}
    for row in PM.objects.filter(ticket_id__in=ticket_ids).order_by().values("ticket_id", "kind").annotate(total=Sum("kg")):
        every.setdefault(row["ticket_id"], {})[row["kind"]] = row["total"]
    for row in (PM.objects.filter(ticket_id__in=ticket_ids, reversed_by__isnull=True,
                                  kind__in=(PM.KIND_THEORETICAL_PRODUCTION, PM.KIND_CUSTOMER_RETURN))
                .order_by().values("ticket_id", "kind").annotate(total=Sum("kg"))):
        live.setdefault(row["ticket_id"], {})[row["kind"]] = row["total"]
    return every, live


def partita_payloads(tickets, policy):
    every, live = _partite_totals([ticket.id for ticket in tickets])
    return [partita_payload(ticket, policy, totals=every.get(ticket.id, {}), live=live.get(ticket.id, {}))
            for ticket in tickets]


def partita_payload(ticket, policy, *, totals=None, live=None):
    if totals is None:
        every, alive = _partite_totals([ticket.id])
        totals, live = every.get(ticket.id, {}), alive.get(ticket.id, {})
    produced = live.get(PM.KIND_THEORETICAL_PRODUCTION)
    returned = live.get(PM.KIND_CUSTOMER_RETURN)
    credit = getattr(ticket, "credit", None)
    warning = pomace.value_warning(ticket, cash_amount=getattr(credit, "amount_due", None), policy=policy)
    return {
        "ticket_id": ticket.id,
        "queue_number": ticket.queue_number,
        "campaign": ticket.campaign.label,
        "status": ticket.status,
        "customer": customer_ref(ticket.customer),
        "olives_kg": text(ticket.olives_kg),
        "customer_keeps_pomace": ticket.customer_keeps_pomace,
        "customer_keeps": pomace.customer_keeps(ticket, policy),
        "production_kg": text(produced or 0),
        "returned_kg": text(returned or 0),
        "kinds": {kind: text(total) for kind, total in totals.items()},
        "warnings": [warning] if warning else [],
    }


class PartiteView(APIView):
    """The partite of the current campaign with a pomace production (``customer_keeps=true``: the
    customer's; ``search``: a queue or customer number), newest first."""

    permission_classes = [POMACE]

    def get(self, request):
        policy = AdminPolicy.get_current()
        produced = PM.objects.filter(kind=PM.KIND_THEORETICAL_PRODUCTION, reversed_by__isnull=True)
        if (request.query_params.get("customer_keeps") or "").lower() in ("1", "true"):
            produced = produced.filter(owner__isnull=False)
        ids = produced.filter(campaign=Campaign.current()).values_list("ticket_id", flat=True)
        queryset = (QueueTicket.objects.filter(pk__in=ids).select_related("customer", "campaign", "credit")
                    .order_by("-queue_number"))
        term = (request.query_params.get("search") or "").strip()
        if term:
            found = Q(customer__customer_number__iexact=term)
            if term.isdigit() and len(term) <= 9:  # a queue number (a longer one would overflow the column)
                found |= Q(queue_number=int(term))
            queryset = queryset.filter(found)
        return paginate(self, request, queryset, lambda rows: partita_payloads(rows, policy))


class PartitaView(APIView):
    """GET a partita's pomace; PATCH ``{customer_keeps_pomace}`` (who keeps it)."""

    permission_classes = [POMACE]

    def get(self, request, ticket_id):
        ticket = QueueTicket.objects.select_related("customer", "campaign").filter(pk=ticket_id).first()
        if ticket is None:
            return error_response("Partita non trovata.", code="not_found", http_status=status.HTTP_404_NOT_FOUND)
        return Response(partita_payload(ticket, AdminPolicy.get_current()))

    @idempotent(projection=("ticket_id", "customer_keeps_pomace", "customer_keeps"))
    def patch(self, request, ticket_id):
        data = form_body(request)
        if "customer_keeps_pomace" not in data:
            raise PomaceError(400, "invalid_value", "Indica customer_keeps_pomace.", field="customer_keeps_pomace")
        ticket = pomace.set_ownership(ticket_id, data.get("customer_keeps_pomace"), actor=request.user)
        ticket = QueueTicket.objects.select_related("customer", "campaign").get(pk=ticket.pk)
        return Response(partita_payload(ticket, AdminPolicy.get_current()))


class MissingProductionsView(APIView):
    """GET: the completed millings of the campaign without their pomace; POST ``{milling_batch_id, reason}``
    (stock_adjustment_roles): their production recorded now, dated at the completion."""

    permission_classes = [POMACE, ADJUST_WRITES]

    def get(self, request):
        percent = AdminPolicy.get_current().sian_pomace_percent
        return paginate_rows(self, request, pomace.missing_productions(), lambda batch: {
            "milling_batch_id": batch.id, "ticket_id": batch.ticket_id, "queue_number": batch.ticket.queue_number,
            "completed_at": iso(batch.completed_at), "olives_kg": text(batch.ticket.olives_kg),
            "theoretical_kg": text(pomace.theoretical_kg(batch.ticket.olives_kg, percent)) if percent is not None else None,
        })

    @idempotent(projection=MOVEMENT_PROJECTION)
    def post(self, request):
        movement = pomace.record_missing_production(form_body(request), actor=request.user)
        return Response(_movement_body(movement.pk), status=status.HTTP_201_CREATED)


# --- vegetation water ---------------------------------------------------------------------------


def container_payloads(rows):
    stocks = vegetation_water.stocks()
    ages = vegetation_water.ages()
    policy = AdminPolicy.get_current()
    limits = vegetation_water.storage_limits(policy)
    return [container_payload(row, stocks=stocks, ages=ages, limits=limits) for row in rows]


def container_payload(container, *, stocks=None, ages=None, limits=None):
    stocks = stocks if stocks is not None else vegetation_water.stocks()
    ages = ages if ages is not None else vegetation_water.ages()
    limits = limits or vegetation_water.storage_limits()
    age = ages.get(container.id)
    return {
        "id": container.id,
        "code": container.code,
        "name": container.name,
        "volume_m3": m3_text(container.volume_m3),
        "comune_code": container.comune_code,
        "location": container.location,
        "storage_notice_ref": container.storage_notice_ref,
        "storage_notice_date": container.storage_notice_date.isoformat() if container.storage_notice_date else None,
        # L. 574/1996 art. 6: the storage is notified to the mayor beforehand
        "storage_notice_missing": not (container.storage_notice_ref or "").strip(),
        "is_default": container.is_default,
        "is_active": container.is_active,
        "notes": container.notes,
        "stock_m3": m3_text(stocks.get(container.id, 0)),
        "oldest_on": age["oldest_on"] if age else None,
        "age_days": age["age_days"] if age else None,
        "age_state": vegetation_water.age_state(age["age_days"] if age else None, limits=limits),
        "warning_days": limits[0],
        "storage_max_days": limits[1],
    }


class ContainersView(APIView):
    permission_classes = [POMACE]

    def get(self, request):
        queryset = VegetationWaterContainer.objects.order_by("code")
        if (request.query_params.get("include_inactive") or "true").lower() in ("0", "false"):
            queryset = queryset.filter(is_active=True)
        return Response(container_payloads(list(queryset)))

    @idempotent(projection=("id", "code", "is_default", "is_active"))
    def post(self, request):
        container = vegetation_water.create_container(form_body(request), actor=request.user)
        return Response(container_payload(container), status=status.HTTP_201_CREATED)


class ContainerDetailView(APIView):
    permission_classes = [POMACE]

    def get(self, request, pk):
        container = VegetationWaterContainer.objects.filter(pk=pk).first()
        if container is None:
            return error_response("Contenitore non trovato.", code="not_found", http_status=status.HTTP_404_NOT_FOUND)
        return Response(container_payload(container))

    @idempotent(projection=("id", "code", "is_default", "is_active"))
    def patch(self, request, pk):
        container = vegetation_water.update_container(pk, form_body(request), actor=request.user)
        return Response(container_payload(container))


def water_payloads(rows):
    return [water_payload(row) for row in rows]


def water_payload(movement):
    reversal = getattr(movement, "reversed_by", None) if movement.kind != VWM.KIND_REVERSAL else None
    live = reversal is None and movement.kind != VWM.KIND_REVERSAL
    reversible = live and movement.kind not in (VWM.KIND_SPREADING,) and not (movement.kind == VWM.KIND_PRODUCTION
                                                                             and not movement.measured)
    ticket = movement.ticket
    return {
        "id": movement.id,
        "container": {"id": movement.container_id, "code": movement.container.code},
        "kind": movement.kind,
        "direction": movement.direction,
        "m3": m3_text(movement.m3),
        "signed_m3": m3_text(movement.m3 * movement.direction),
        "measured": movement.measured,
        "occurred_at": iso(movement.occurred_at),
        "campaign": movement.campaign.label,
        "milling_batch_id": movement.milling_batch_id,
        "ticket": {"id": ticket.id, "queue_number": ticket.queue_number} if ticket else None,
        "counterparty": customer_ref(movement.counterparty),
        "eer_code": movement.eer_code,
        "fir_number": movement.fir_number,
        "has_fir": bool(movement.fir_file_id),
        "carrier_text": movement.carrier_text,
        "transport_document": movement.transport_document,
        "pair_id": movement.pair_id,
        "reverses_id": movement.reverses_id,
        "reversed_by_id": reversal.id if reversal is not None else None,
        "reversible": reversible,
        "milling_sian_confirmed": movement.milling_sian_confirmed,
        "reason": movement.reason,
        "created_by": username(movement.created_by),
        "created_at": iso(movement.created_at),
    }


def _water_queryset():
    return (VWM.objects.select_related("container", "ticket", "counterparty", "campaign", "created_by", "reversed_by")
            .annotate(milling_sian_confirmed=vegetation_water.sian_settled(OuterRef("milling_batch_id"))))


class WaterMovementsView(APIView):
    permission_classes = [POMACE, WaterOpeningBalance]

    def get(self, request):
        queryset = _water_queryset().order_by("-occurred_at", "-id")
        container_id = int_param(request, "container_id")
        if container_id is not None:
            queryset = queryset.filter(container_id=container_id)
        return paginate(self, request, queryset, water_payloads)

    @idempotent(projection=MOVEMENT_PROJECTION)
    def post(self, request):
        movement, warnings = vegetation_water.record_movement(form_body(request), request.FILES, actor=request.user)
        return Response({**water_payload(_water_queryset().get(pk=movement.pk)), "warnings": warnings},
                        status=status.HTTP_201_CREATED)


class WaterTransfersView(APIView):
    permission_classes = [POMACE]

    @idempotent(projection=lambda data: {"out_id": (data.get("out") or {}).get("id"), "in_id": (data.get("in") or {}).get("id")})
    def post(self, request):
        out, into, warnings = vegetation_water.transfer(form_body(request), actor=request.user)
        return Response({"out": water_payload(_water_queryset().get(pk=out.pk)), "in": water_payload(_water_queryset().get(pk=into.pk)),
                         "warnings": warnings}, status=status.HTTP_201_CREATED)


class WaterReverseView(APIView):
    permission_classes = [POMACE, WaterReversal]

    @idempotent(projection=MOVEMENT_PROJECTION)
    def post(self, request, pk):
        reversal = vegetation_water.reverse_movement(pk, form_body(request), actor=request.user)
        return Response(water_payload(_water_queryset().get(pk=reversal.pk)), status=status.HTTP_201_CREATED)


class WaterFirView(ProtectedFileView):
    permission_classes = [POMACE]

    def get_file(self, request, pk=None, **kwargs):
        movement = VWM.objects.select_related("fir_file").filter(pk=pk).first()
        return movement.fir_file if movement is not None else None


urlpatterns = [
    path("pomace/summary/", SummaryView.as_view(), name="pomace-summary"),
    path("pomace/movements/", MovementsView.as_view(), name="pomace-movements"),
    path("pomace/movements/<int:pk>/", MovementDetailView.as_view(), name="pomace-movement"),
    path("pomace/movements/<int:pk>/reverse/", MovementReverseView.as_view(), name="pomace-movement-reverse"),
    path("pomace/movements/<int:pk>/ddt/", MovementDdtView.as_view(), name="pomace-movement-ddt"),
    path("pomace/movements/<int:pk>/fir/", MovementFirView.as_view(), name="pomace-movement-fir"),
    path("pomace/exits/", ExitsView.as_view(), name="pomace-exits"),
    path("pomace/customer-returns/", CustomerReturnsView.as_view(), name="pomace-customer-returns"),
    path("pomace/opening-balance/", OpeningBalanceView.as_view(), name="pomace-opening-balance"),
    path("pomace/inventories/", InventoriesView.as_view(), name="pomace-inventories"),
    path("pomace/inventories/preview/", InventoryPreviewView.as_view(), name="pomace-inventory-preview"),
    path("pomace/inventories/<int:pk>/void/", InventoryVoidView.as_view(), name="pomace-inventory-void"),
    path("pomace/inventories/<int:pk>/report/", InventoryReportView.as_view(), name="pomace-inventory-report"),
    path("pomace/partite/", PartiteView.as_view(), name="pomace-partite"),
    path("pomace/partite/<int:ticket_id>/", PartitaView.as_view(), name="pomace-partita"),
    path("pomace/missing-productions/", MissingProductionsView.as_view(), name="pomace-missing-productions"),
    path("vegetation-water/containers/", ContainersView.as_view(), name="vegetation-water-containers"),
    path("vegetation-water/containers/<int:pk>/", ContainerDetailView.as_view(), name="vegetation-water-container"),
    path("vegetation-water/movements/", WaterMovementsView.as_view(), name="vegetation-water-movements"),
    path("vegetation-water/movements/<int:pk>/reverse/", WaterReverseView.as_view(), name="vegetation-water-movement-reverse"),
    path("vegetation-water/movements/<int:pk>/fir/", WaterFirView.as_view(), name="vegetation-water-movement-fir"),
    path("vegetation-water/transfers/", WaterTransfersView.as_view(), name="vegetation-water-transfers"),
    *spreading_urlpatterns,
]
