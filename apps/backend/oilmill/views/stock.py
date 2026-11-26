"""F6+ADM-2, stock per tank and owner (docs/specs/amministrazione-sian-pacchetti.md §4.4).

Paths (under /api/v1/, before the router):
- ``stock/withdrawals/`` (STAFF), ``stock/transfers/`` (STAFF), ``stock/losses/`` and
  ``stock/opening-balances/`` (policy ``stock_adjustment_roles``): 201 ``{movement|movements,
  warnings}``;
- ``customers/{id}/stock-statement/`` (STAFF): the deposit of a customer in a campaign;
- ``milling-batches/{id}/destination/`` (QUEUE_OPERATORS): GET, and PUT ``{sian_mode,
  tank_id?, acknowledge?}`` (the undo of the UI is the opposite PUT);
- ``admin-policy/stock/``: GET for the QUEUE_OPERATORS (the STAFF the whole section, the tablet
  only the default destination of "Completa"), PATCH for the ADMINS, audited ``policy.changed``.
The tanks and their movements are in views/tanks.py. Every write goes through services.stock
(locks, checks, audit, SIAN hooks, staff events) and accepts an ``Idempotency-Key``. Errors
``{detail, code, ...}``: 400 validation, 403 role, 404, 409 stock rules.
"""

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.urls import path
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import AdminPolicy, Campaign, Customer, MillingBatch, StorageTank, TankMovement
from ..permissions import ADMINS, QUEUE_OPERATORS, STAFF, policy_roles, roles_required, user_role
from ..services import stock
from ..services.audit import record as audit
from .tanks import MOVEMENT_RELATED, movement_data, movements_of, without_free_texts


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _bad(detail, code, **extra):
    return Response({"detail": detail, "code": code, **extra}, status=status.HTTP_400_BAD_REQUEST)


def _id(value):
    """A positive integer id from the body, else None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip()) or None
    return None


def _owner(data, *, required):
    """The ``customer_id`` of the body: a Customer, or None for the mill (``null``/absent
    when not ``required``). Raises StockError 400 ``invalid_customer``."""
    raw = data.get("customer_id")
    if raw in (None, ""):
        if required:
            raise stock.StockError(400, "invalid_customer", "Indica il cliente.")
        return None
    customer_id = _id(raw)
    customer = Customer.objects.filter(pk=customer_id).first() if customer_id else None
    if customer is None:
        raise stock.StockError(400, "invalid_customer", "Cliente non trovato.")
    return customer


def _tank(data, field="tank_id"):
    tank_id = _id(data.get(field))
    tank = StorageTank.objects.filter(pk=tank_id).first() if tank_id else None
    if tank is None:
        raise stock.StockError(400, "invalid_tank", "Botte non trovata.", field=field)
    return tank


def _quantities(data, *, liters_allowed=True):
    """``(kg, liters)`` of the body, each parsed or None (services.stock wants exactly one)."""
    kg = stock.parse_quantity(data["kg"], "kg") if data.get("kg") not in (None, "") else None
    liters = None
    if liters_allowed and data.get("liters") not in (None, ""):
        liters = stock.parse_quantity(data["liters"], "liters")
    return kg, liters


def _acknowledge(data):
    value = data.get("acknowledge") or []
    return [str(code) for code in value] if isinstance(value, list) else []


def _text_field(data, field, limit):
    value = data.get(field)
    return value.strip()[:limit] if isinstance(value, str) else ""


def _movement_rows(movements):
    rows = {row.id: row for row in TankMovement.objects.select_related(*MOVEMENT_RELATED).filter(pk__in=[m.id for m in movements])}
    return [movement_data(rows[movement.id]) for movement in movements]


def parse_moment(value, field="occurred_at"):
    """A day (``YYYY-MM-DD``) or a moment (ISO 8601, ``YYYY-MM-DDTHH:MM[:SS]``, local time
    Europe/Rome without an offset) from the body; None when absent. StockError 400
    ``invalid_date`` otherwise, an impossible date ("2026-02-30") included."""
    if value in (None, ""):
        return None
    text_value = value.strip() if isinstance(value, str) else ""
    try:
        if len(text_value) == 10:
            parsed = parse_date(text_value)
        else:
            parsed = parse_datetime(text_value)
            if parsed is not None and timezone.is_naive(parsed):
                parsed = timezone.make_aware(parsed)
    except ValueError:
        parsed = None
    if parsed is None:
        raise stock.StockError(400, "invalid_date", f"{field}: una data AAAA-MM-GG, con l'ora facoltativa (AAAA-MM-GGTHH:MM).",
                               field=field)
    return parsed


def _occurred(data):
    """The real date of an operation of the deposit (B4): ``occurred_on``, or ``occurred_at`` (the
    name of the withdrawal before the domain review)."""
    if data.get("occurred_on") not in (None, ""):
        return parse_moment(data.get("occurred_on"), "occurred_on")
    return parse_moment(data.get("occurred_at"))


class WithdrawalView(APIView):
    """POST ``{customer_id, tank_id, kg | liters, occurred_on? (or occurred_at: YYYY-MM-DD, or
    YYYY-MM-DDTHH:MM in local time), document_ref?, notes?, reason?}``: a withdrawal (T6) from the
    customer's deposit. A past day without a time is dated at the end of that day; a date more than
    the SIAN term back (the threshold SIAN_REG_DAYS, B3) needs a ``reason`` and answers the
    warning ``late_registration``."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=without_free_texts)
    def post(self, request):
        data = request.data
        try:
            customer = _owner(data, required=True)
            tank = _tank(data)
            kg, liters = _quantities(data)
            day = _occurred(data)
            movement, warnings = stock.withdraw(
                customer=customer, tank=tank, kg=kg, liters=liters, occurred_on=day, actor=request.user,
                document_ref=_text_field(data, "document_ref", 60), notes=_text_field(data, "notes", 2000),
                reason=data.get("reason"),
            )
        except stock.StockError as exc:
            return _error(exc)
        (row,) = _movement_rows([movement])
        return Response({"movement": row, "balance_kg": stock.text(stock.balance(tank, owner=customer)), "warnings": warnings},
                        status=status.HTTP_201_CREATED)


class TransferView(APIView):
    """POST ``{from_tank_id, to_tank_id, customer_id|null, kg | liters, reason, acknowledge?,
    occurred_on?}``: ``occurred_on`` the real date (B4), the rule of the withdrawals."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=without_free_texts)
    def post(self, request):
        data = request.data
        try:
            source = _tank(data, "from_tank_id")
            target = _tank(data, "to_tank_id")
            owner = _owner(data, required=False)
            kg, liters = _quantities(data)
            movements, warnings = stock.transfer(from_tank=source, to_tank=target, owner=owner, kg=kg, liters=liters,
                                                 reason=data.get("reason"), actor=request.user, acknowledge=_acknowledge(data),
                                                 occurred_on=_occurred(data))
        except stock.StockError as exc:
            return _error(exc)
        return Response({"movements": _movement_rows(movements), "warnings": warnings}, status=status.HTTP_201_CREATED)


class LossView(APIView):
    """POST ``{tank_id, customer_id|null, kg, reason, occurred_on?}``: a real loss (TP1 for
    third-party oil), ``occurred_on`` its real date (B4)."""

    permission_classes = [policy_roles("stock_adjustment_roles")]

    @idempotent(projection=without_free_texts)
    def post(self, request):
        data = request.data
        try:
            tank = _tank(data)
            owner = _owner(data, required=False)
            kg = stock.parse_quantity(data.get("kg"), "kg")
            movement, warnings = stock.record_loss(tank=tank, owner=owner, kg=kg, reason=data.get("reason"), actor=request.user,
                                                   occurred_on=_occurred(data))
        except stock.StockError as exc:
            return _error(exc)
        (row,) = _movement_rows([movement])
        return Response({"movement": row, "warnings": warnings}, status=status.HTTP_201_CREATED)


class OpeningBalanceView(APIView):
    """POST ``{tank_id, customer_id|null, kg, liters?, reason, category?}``: the stock at the start of
    the register (excluded from the SIAN drafts); ``category`` the one the register had for it (""
    or absent: "in attesa"; 400 ``invalid_category``)."""

    permission_classes = [policy_roles("stock_adjustment_roles")]

    @idempotent(projection=without_free_texts)
    def post(self, request):
        data = request.data
        try:
            tank = _tank(data)
            owner = _owner(data, required=False)
            kg = stock.parse_quantity(data.get("kg"), "kg")
            liters = stock.parse_quantity(data["liters"], "liters") if data.get("liters") not in (None, "") else None
            movement, warnings = stock.opening_balance(tank=tank, owner=owner, kg=kg, liters=liters, reason=data.get("reason"),
                                                       actor=request.user, category=data.get("category") or "")
        except stock.StockError as exc:
            return _error(exc)
        (row,) = _movement_rows([movement])
        return Response({"movement": row, "warnings": warnings}, status=status.HTTP_201_CREATED)


def _campaign_ref(campaign):
    return {"id": campaign.id, "label": campaign.label, "start_date": campaign.start_date.isoformat(),
            "end_date": campaign.end_date.isoformat()}


class StockStatementView(APIView):
    """GET ``?campaign=<id or label>&tank=<id>``: the deposit of a customer (default: the
    current campaign), with the running balance per tank and the totals per kind."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        customer = get_object_or_404(Customer, pk=pk)
        raw = request.query_params.get("campaign", "").strip()
        campaign = None
        if raw:
            campaign = (Campaign.objects.filter(pk=int(raw)).first() if raw.isdigit() else None) or Campaign.objects.filter(label=raw).first()
            if campaign is None:
                return _bad("Campagna non trovata.", "invalid_campaign")
        tank = None
        if request.query_params.get("tank", "").isdigit():
            tank = int(request.query_params["tank"])
        result = stock.statement(customer, campaign=campaign, tank=tank)
        return Response({
            "customer_id": customer.id,
            "customer_number": customer.customer_number,
            "campaign": _campaign_ref(result["campaign"]),
            "tanks": [
                {**row, "opening_kg": stock.text(row["opening_kg"]), "balance_kg": stock.text(row["balance_kg"]),
                 "balance_liters": stock.text(row["balance_liters"])}
                for row in result["tanks"]
            ],
            "balance_kg": stock.text(result["balance_kg"]),
            "totals": {key: stock.text(value) for key, value in result["totals"].items()},
            "movements": movements_of(result["movements"]),
        })


class MillingDestinationView(APIView):
    """GET the destination of a milling; PUT ``{sian_mode, tank_id?, acknowledge?}`` changes it
    (only a ``completed`` partita without delivery nor pending correction)."""

    permission_classes = [roles_required(*QUEUE_OPERATORS)]

    def get(self, request, pk):
        batch = get_object_or_404(MillingBatch.objects.select_related("storage_tank", "ticket"), pk=pk)
        return Response(stock.destination_info(batch, ticket=batch.ticket))

    @idempotent(projection=without_free_texts)
    def put(self, request, pk):
        get_object_or_404(MillingBatch, pk=pk)
        data = request.data
        sian_mode = data.get("sian_mode", data.get("destination"))
        sian_mode = sian_mode.strip().lower() if isinstance(sian_mode, str) else sian_mode
        raw_tank = data.get("tank_id")
        tank_id = None
        if raw_tank not in (None, ""):
            tank_id = _id(raw_tank)
            if tank_id is None:
                return _bad("tank_id: l'id di una botte.", "invalid_tank")
        try:
            batch, movements, warnings = stock.change_destination(pk, sian_mode=sian_mode, tank_id=tank_id, actor=request.user,
                                                                  acknowledge=_acknowledge(data))
        except stock.StockError as exc:
            return _error(exc)
        batch = MillingBatch.objects.select_related("storage_tank", "ticket").get(pk=batch.pk)
        return Response({**stock.destination_info(batch, ticket=batch.ticket), "movements": _movement_rows(movements),
                         "warnings": warnings})


# --- the "stock" section of the administrative policies (§1.3) ----------------------------------

SECTION = "stock"
CHOICES = {
    "default_milling_destination": tuple(value for value, _label in AdminPolicy.DESTINATION_CHOICES),
    "multi_owner_tank_policy": tuple(value for value, _label in AdminPolicy.MULTI_OWNER_CHOICES),
    "stock_adjustment_roles": tuple(value for value, _label in AdminPolicy.ROLE_GROUP_CHOICES),
    "mixed_origin_tank_policy": tuple(value for value, _label in AdminPolicy.MIXED_ORIGIN_CHOICES),
}
# what the tablet reads (the default destination of "Completa"): never the office's rules
TABLET_FIELDS = ("default_milling_destination",)


def _policy_data(policy):
    data = {field: getattr(policy, field) for field in AdminPolicy.SECTIONS[SECTION]}
    data["updated_at"] = policy.updated_at.isoformat() if policy.updated_at else None
    data["updated_by"] = policy.updated_by.username if policy.updated_by_id else None
    # the SIAN term in force today with this policy (B3): the late registrations start after it
    data["sian_reg_days"] = stock.registration_days()
    return data


def _tablet_policy_data(policy):
    return {field: getattr(policy, field) for field in TABLET_FIELDS}


def _policy_errors(body):
    errors = {}
    fields = AdminPolicy.SECTIONS[SECTION]
    for key, value in body.items():
        if key not in fields:
            errors[key] = "Campo non di questa sezione."
        elif key in CHOICES and value not in CHOICES[key]:
            errors[key] = f"Valori ammessi: {', '.join(CHOICES[key])}."
        elif key in ("molenda_tank_required", "sian_no_broadband") and not isinstance(value, bool):
            errors[key] = "Vero o falso."
    return errors


class StockPolicyView(APIView):
    """GET (QUEUE_OPERATORS) and PATCH (ADMINS) of the ``stock`` section. The STAFF read the
    whole section; the tablet only ``default_milling_destination`` (its "Completa" dialog)."""

    def get_permissions(self):
        roles = QUEUE_OPERATORS if self.request.method in ("GET", "HEAD", "OPTIONS") else ADMINS
        return [roles_required(*roles)()]

    def get(self, request):
        policy = AdminPolicy.get_current()
        if user_role(request.user) not in STAFF:
            return Response(_tablet_policy_data(policy))
        return Response(_policy_data(policy))

    def patch(self, request):
        body = request.data if isinstance(request.data, dict) else {}
        errors = _policy_errors(body)
        if errors or not body:
            return Response({"detail": "Regole delle giacenze non valide.", "code": "invalid_policy", "errors": errors},
                            status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            AdminPolicy.get_current()
            policy = AdminPolicy.objects.select_for_update().get(pk=1)
            before = {field: getattr(policy, field) for field in AdminPolicy.SECTIONS[SECTION]}
            for key, value in body.items():
                setattr(policy, key, value)
            policy.updated_by = request.user if getattr(request.user, "pk", None) else None
            policy.save()
            after = {field: getattr(policy, field) for field in AdminPolicy.SECTIONS[SECTION]}
            if before != after:
                audit("policy.changed", {"section": SECTION, "fields": sorted(key for key in after if after[key] != before[key])},
                      actor=request.user, target=policy, before=before, after=after)
        return Response(_policy_data(policy))


urlpatterns = [
    path("stock/withdrawals/", WithdrawalView.as_view(), name="stock-withdrawals"),
    path("stock/transfers/", TransferView.as_view(), name="stock-transfers"),
    path("stock/losses/", LossView.as_view(), name="stock-losses"),
    path("stock/opening-balances/", OpeningBalanceView.as_view(), name="stock-opening-balances"),
    path("customers/<int:pk>/stock-statement/", StockStatementView.as_view(), name="customer-stock-statement"),
    path("milling-batches/<int:pk>/destination/", MillingDestinationView.as_view(), name="milling-batch-destination"),
    path("admin-policy/stock/", StockPolicyView.as_view(), name="admin-policy-stock"),
]
