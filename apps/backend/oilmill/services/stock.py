"""Stock of oil per tank and owner, immutable movements, T0A/T0B (F6+ADM-2,
docs/specs/amministrazione-sian-pacchetti.md §4.3).

Every litre and kilo in a tank has an owner: a customer, or the mill (``owner`` None). The
stock of (tank, owner) is Σ kg × direction of its movements, reversals included, and never
goes below zero. ``move`` (here ``_move``) is the only writer of ``TankMovement``: the API never
edits or deletes one (405 ``movement_immutable``), a mistake is reversed with a reason.

Contract (signatures of §1.5, final)
- ``on_milling_completed(batch, *, destination=None, tank_id=None, actor)``: ``queue.transition``
  (milling → completed) and ``queue.advance``, after the batch is saved. The destination is the
  body's, else the batch's previous one (a reopened milling completed again, e.g. the undo of
  the reopening), else the policy's ``default_milling_destination``. T0B loads the oil into the
  tank (``milling_load`` of the customer); a milling without oil records the destination only.
  400 ``invalid_destination``, ``tank_required``, ``invalid_tank``; 409 ``tank_retired``,
  ``tank_capacity_exceeded``, ``tank_multiple_owners`` (block policy), ``tank_mixed_origin``.
- ``on_milling_reopened(batch, *, actor)``: reverses the live T0B movements of the milling
  ("Molitura riaperta"); the batch keeps its destination for the next completion.
- ``on_oil_corrected(batch, correction, *, actor)``: with a live T0B load, a ``correction``
  movement of the delta (direction from its sign); 409 ``stock_negative``.
- ``move(...) -> (movement, warnings)``; ``reverse(movement, *, reason, actor) -> (reversal,
  warnings)`` (a transfer's other half is reversed too: ``reversal.companions``);
  ``balance(tank=None, *, owner=ANY_OWNER, on=None) -> Decimal``.
- For ADM-3 and the views: ``lock_tanks``, ``owners_with_stock``, ``tank_summaries``,
  ``tank_origins``, ``withdraw``, ``transfer``, ``record_loss``, ``opening_balance``,
  ``change_destination``, ``destination_info``, ``statement``, ``source_action``.

Checks of a movement, under the lock of its tank, in this order: retired tank (no load), kilos
> 0, stock of (tank, owner) ≥ 0 after an outflow, capacity after an inflow, several owners after
a load (warn or block, ``multi_owner_tank_policy``), mixed origin after a load of a partita
(BIO or DOP/IGP with other oil: a confirmation, or a warning only, by the policy
``mixed_origin_tank_policy``). Litres are kg / the
density given, else the batch's, else the configured one: they only measure the tank's volume.

Wave G (WG-Q): every load also records the "a freddo" of the tank after it (``cold_after``,
services.quality_cold.cold_after_load; ``cold_lost_mixing`` an information), and
``refresh_cold_after`` recomputes it after a load reversed or a movement dated before others.

Lock order (§1.4): capacity, weighings, tickets, batches, corrections, charges and delivery,
then the tanks by increasing id (``lock_tanks``). Audit ``stock.movement_recorded`` with the
actor (ids, customer number, kg, litres, codes and the reason only), the SIAN hooks, and
``stock.updated`` on the staff group once committed.
"""

import logging
from collections import defaultdict
from datetime import datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import Case, DecimalField, ExpressionWrapper, F, Q, Sum, Value, When
from django.db.models.functions import Coalesce
from django.utils import timezone

from ..models import (
    AdminPolicy,
    AppConfiguration,
    Campaign,
    Customer,
    DeliveryNote,
    DeliveryNoteLine,
    MillingBatch,
    OilCorrection,
    OilSettlement,
    QueueTicket,
    StorageTank,
    TankMovement,
    Weighing,
)
from . import sian_hooks, staff_alerts, thresholds
from .audit import record as audit
from .oil import DEFAULT_DENSITY
from .partita import customer_number_of, is_third_party, partita_group_key, require_third_party

logger = logging.getLogger(__name__)

TM = TankMovement
ANY_OWNER = object()  # balance(): every owner (owner=None is the mill)
CENT = Decimal("0.01")
ZERO = Decimal("0.00")
T0A = MillingBatch.SIAN_MODE_T0A
T0B = MillingBatch.SIAN_MODE_T0B
DESTINATIONS = (T0A, T0B)

# the direction of each kind (a correction takes the sign of its kilos, a reversal the opposite
# of what it reverses; ``legacy`` rows are never written any more)
DIRECTIONS = {
    TM.KIND_MILLING_LOAD: TM.DIRECTION_IN,
    TM.KIND_MOLENDA_LOAD: TM.DIRECTION_IN,
    TM.KIND_TRANSFER_IN: TM.DIRECTION_IN,
    TM.KIND_OPENING_BALANCE: TM.DIRECTION_IN,
    TM.KIND_MOLENDA_UNLOAD: TM.DIRECTION_OUT,
    TM.KIND_RETURN_BULK: TM.DIRECTION_OUT,
    TM.KIND_TRANSFER_OUT: TM.DIRECTION_OUT,
    TM.KIND_LOSS: TM.DIRECTION_OUT,
    TM.KIND_BOTTLING_UNLOAD: TM.DIRECTION_OUT,
    TM.KIND_EMPTYING_LOAD: TM.DIRECTION_IN,  # wave H (WH-E): packaged oil of the mill back to bulk (X)
    # wave H, WH-P (services.purchases, services.bulk_oil): the mill's own oil
    TM.KIND_OWN_MILLING_LOAD: TM.DIRECTION_IN,
    TM.KIND_PURCHASE_LOAD: TM.DIRECTION_IN,
    TM.KIND_SOLD_TO_MILL_UNLOAD: TM.DIRECTION_OUT,
    TM.KIND_SALE_UNLOAD: TM.DIRECTION_OUT,
}
# the real loads: refused by a retired tank, checked for several owners and mixed origin
LOAD_KINDS = frozenset(kind for kind, direction in DIRECTIONS.items() if direction == TM.DIRECTION_IN)
# the loads whose oil comes from a partita (its provenance is the oil's origin); WH-P: an own milling's,
# and the bulk oil bought (its provenance in ``origin_keys``); the domain fix of wave H (A-1): the
# packaged oil of a lot emptied back to bulk (X), with the lot's provenance
ORIGIN_KINDS = (TM.KIND_MILLING_LOAD, TM.KIND_MOLENDA_LOAD, TM.KIND_TRANSFER_IN, TM.KIND_OWN_MILLING_LOAD,
                TM.KIND_PURCHASE_LOAD, TM.KIND_EMPTYING_LOAD)
# the loads without a partita that carry the provenance of their oil (``origin_keys``)
KEYED_KINDS = (TM.KIND_TRANSFER_IN, TM.KIND_PURCHASE_LOAD, TM.KIND_EMPTYING_LOAD)
DELIVERY_KINDS = (TM.KIND_MOLENDA_UNLOAD, TM.KIND_MOLENDA_LOAD, TM.KIND_RETURN_BULK)
# movements generated by another action: reversed through that action (§4.3)
SOURCE_ACTIONS = {
    TM.KIND_MILLING_LOAD: "change_destination",
    TM.KIND_CORRECTION: "new_correction",
    TM.KIND_BOTTLING_UNLOAD: "reverse_bottling",
    TM.KIND_EMPTYING_LOAD: "reverse_finished_goods",  # wave H (WH-E): through its emptying
    # WH-P: the own milling is reopened, a purchase or a sale voided
    TM.KIND_OWN_MILLING_LOAD: "reopen_milling",
    TM.KIND_PURCHASE_LOAD: "void_oil_purchase",
    TM.KIND_SOLD_TO_MILL_UNLOAD: "void_oil_purchase",
    TM.KIND_SALE_UNLOAD: "void_bulk_sale",
}
# the movements of a milling's own oil (WH-P: an own milling's load)
BATCH_KINDS = (TM.KIND_MILLING_LOAD, TM.KIND_CORRECTION, TM.KIND_OWN_MILLING_LOAD)
# the destinations whose tank holds the milling's oil: T0B, and the own milling (WH-P)
TANK_MODES = (MillingBatch.SIAN_MODE_T0B, MillingBatch.SIAN_MODE_OWN)

REASON_MIN, REASON_MAX = 10, 200
REASON_REOPENED = "Molitura riaperta"
REASON_DESTINATION = "Destinazione cambiata"
REASON_DELIVERY_UNDONE = "Annullamento consegna"
# a withdrawal (T6), a delivery, a transfer or a loss dated more than the SIAN term back is a late
# registration: accepted with a reason and the ``late_registration`` warning (coordinator decision
# of 19/11/2026; the term is the threshold SIAN_REG_DAYS since the domain review, B3, and this
# value only its fallback); never in the future, never more than a year back
LATE_DAYS = 6
MAX_BACK_DAYS = 365

MIXED_ORIGIN_CONFIRM = AdminPolicy.MIXED_ORIGIN_CONFIRM
MIXED_ORIGIN_WARN = AdminPolicy.MIXED_ORIGIN_WARN

KG_FIELD = DecimalField(max_digits=14, decimal_places=2)
SIGNED_KG = ExpressionWrapper(Coalesce(F("kg"), Value(Decimal("0"))) * F("direction"), output_field=KG_FIELD)
# the litres with their sign, as TankMovement.signed_liters: legacy rows keep it in the type
SIGNED_LITERS = Case(
    When(movement_type=TM.TYPE_LOAD, then=F("liters")),
    When(movement_type=TM.TYPE_UNLOAD, then=ExpressionWrapper(F("liters") * Value(Decimal("-1")), output_field=KG_FIELD)),
    default=ExpressionWrapper(F("liters") * F("direction"), output_field=KG_FIELD),
    output_field=KG_FIELD,
)


class StockError(Exception):
    """A stock operation refused: HTTP ``status``, a stable ``code``, ``extra`` data (ids,
    kg and litres as strings). The queue view answers ``{"detail", "code", **extra}``."""

    def __init__(self, status, code, detail=None, **extra):
        super().__init__(detail or "Operazione sulle giacenze non consentita.")
        self.status = status
        self.code = code
        self.extra = extra

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


# --- quantities, owners, dates ------------------------------------------------------------------


def quantize(value) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def text(value):
    """A quantity as the API gives it: a string with 2 decimals (None stays None)."""
    return None if value is None else str(quantize(value))


def _pk(value):
    return getattr(value, "pk", value)


def config_density() -> Decimal:
    return AppConfiguration.get_current().oil_density_kg_per_l or DEFAULT_DENSITY


def mixed_origin_policy(policy=None) -> str:
    """``confirm`` (default) or ``warn``: whether loading oil of another origin (BIO, DOP/IGP)
    into a tank needs a confirmation. Coordinator decision of 19/11/2026: configurable in the
    stock policy, ``AdminPolicy.mixed_origin_tank_policy`` (migration 0068)."""
    policy = policy or AdminPolicy.get_current()
    value = policy.mixed_origin_tank_policy
    return value if value in (MIXED_ORIGIN_CONFIRM, MIXED_ORIGIN_WARN) else MIXED_ORIGIN_CONFIRM


def parse_quantity(value, field="kg"):
    """A positive quantity from the API (string or number, at most 2 decimals), else 400
    ``invalid_quantity`` (``invalid_decimal`` with more decimals than the column)."""
    if value is None or value == "" or isinstance(value, bool):
        raise StockError(400, "invalid_quantity", f"{field}: indica una quantità maggiore di zero.", field=field)
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, TypeError, ValueError):
        raise StockError(400, "invalid_quantity", f"{field}: quantità non valida.", field=field) from None
    if not number.is_finite():
        raise StockError(400, "invalid_quantity", f"{field}: quantità non valida.", field=field)
    if number != number.quantize(CENT):
        raise StockError(400, "invalid_decimal", f"{field}: al massimo due decimali.", field=field)
    if number <= 0 or number > Decimal("99999999.99"):
        raise StockError(400, "invalid_quantity", f"{field}: indica una quantità maggiore di zero.", field=field)
    return number.quantize(CENT)


def clean_reason(reason, *, required=True, code="reason_required"):
    """A reason of 10 to 200 characters after the trim (``""`` when optional and empty)."""
    value = reason.strip() if isinstance(reason, str) else ""
    if not value and not required:
        return ""
    if len(value) < REASON_MIN or len(value) > REASON_MAX:
        raise StockError(400, code, f"Indica un motivo da {REASON_MIN} a {REASON_MAX} caratteri.",
                         min_length=REASON_MIN, max_length=REASON_MAX)
    return value


def _customer(owner):
    """The Customer of ``owner`` (an instance or an id), or None for the mill; 400
    ``invalid_customer`` for an id that does not exist."""
    if owner is None:
        return None
    if isinstance(owner, Customer):
        return owner
    customer = Customer.objects.filter(pk=owner).first()
    if customer is None:
        raise StockError(400, "invalid_customer", "Cliente non trovato.", customer_id=owner)
    return customer


def _owner_filter(queryset, owner):
    if owner is ANY_OWNER:
        return queryset
    if owner is None:
        return queryset.filter(owner__isnull=True)
    return queryset.filter(owner_id=_pk(owner))


def start_of(day):
    """The first instant of the local day ``day`` (Europe/Rome)."""
    return timezone.make_aware(datetime.combine(day, time.min))


# --- reading the stock --------------------------------------------------------------------------


def balance(tank=None, *, owner=ANY_OWNER, on=None):
    """Σ kg × direction of the movements of ``tank`` (None: every tank) and ``owner`` (None:
    the mill; ANY_OWNER: everyone), up to the end of the local day ``on`` (None: now)."""
    queryset = TM.objects.all()
    if tank is not None:
        queryset = queryset.filter(storage_tank_id=_pk(tank))
    queryset = _owner_filter(queryset, owner)
    if on is not None:
        queryset = queryset.filter(moved_at__lt=start_of(on + timedelta(days=1)))
    return quantize(queryset.order_by().aggregate(total=Sum(SIGNED_KG))["total"] or 0)


def available_since(tank, owner, moment) -> Decimal:
    """The kg of ``owner`` (None: the mill) in ``tank`` that an outflow at ``moment`` may take:
    the lowest balance from that moment on (the later movements included)."""
    queryset = _owner_filter(TM.objects.filter(storage_tank_id=_pk(tank)), owner)
    running = quantize(queryset.filter(moved_at__lte=moment).order_by().aggregate(total=Sum(SIGNED_KG))["total"] or 0)
    lowest = running
    later = queryset.filter(moved_at__gt=moment).order_by("moved_at", "id").annotate(amount=SIGNED_KG).values_list("amount", flat=True)
    for amount in later:
        running += amount or 0
        lowest = min(lowest, running)
    return quantize(lowest)


def available(tank, owner, occurred_at=None) -> Decimal:
    """The kg an outflow of ``owner`` (None: the mill) from ``tank`` may take: the stock now, or
    for an outflow dated ``occurred_at`` the lowest balance from then on (``available_since``).
    The rule of ``move``'s check, for the previews that must predict it (the delivery's)."""
    return balance(tank, owner=owner) if occurred_at is None else available_since(tank, owner, occurred_at)


def stock_negative(tank, available_kg) -> "StockError":
    """409 ``stock_negative {tank_id, available_kg}``: an outflow above the stock."""
    return StockError(409, "stock_negative", f"Giacenza insufficiente nella botte {tank.code}: disponibili {text(available_kg)} kg.",
                      tank_id=tank.id, available_kg=text(max(available_kg, ZERO)))


def tank_liters(tank) -> Decimal:
    """The litres in ``tank`` (Σ signed litres, every owner)."""
    total = TM.objects.filter(storage_tank_id=_pk(tank)).order_by().aggregate(total=Sum(SIGNED_LITERS))["total"]
    return quantize(total or 0)


def owners_with_stock(tank) -> dict:
    """``{owner_id (None = the mill): kg}`` of the owners with a positive stock in ``tank``."""
    rows = TM.objects.filter(storage_tank_id=_pk(tank)).order_by().values("owner_id").annotate(kg=Sum(SIGNED_KG))
    return {row["owner_id"]: quantize(row["kg"]) for row in rows if (row["kg"] or 0) > 0}


def lock_tanks(*tanks) -> dict:
    """Lock the tanks (instances or ids; None is skipped) by increasing id: ``{id: tank}``."""
    ids = sorted({_pk(tank) for tank in tanks if tank is not None})
    if not ids:
        return {}
    return {tank.id: tank for tank in StorageTank.objects.select_for_update().filter(pk__in=ids).order_by("id")}


def tank_summaries(tank_ids) -> dict:
    """``{tank_id: {current_kg, current_liters, owners, warnings}}`` of many tanks in one query:
    ``owners`` ``[{customer_id, customer_number, kg, liters}]`` (None = the mill, non-zero
    only, the mill first), ``warnings`` ``tank_multiple_owners {count}`` and, for the negative
    stock of the old data (not corrected, §4.2), ``stock_negative_legacy``."""
    ids = list(tank_ids)
    summaries = {tank_id: {"current_kg": ZERO, "current_liters": ZERO, "owners": [], "warnings": []} for tank_id in ids}
    rows = (
        TM.objects.filter(storage_tank_id__in=ids).order_by()
        .values("storage_tank_id", "owner_id", "owner__customer_number")
        .annotate(kg=Sum(SIGNED_KG), liters=Sum(SIGNED_LITERS))
    )
    for row in rows:
        summary = summaries[row["storage_tank_id"]]
        kg, liters = quantize(row["kg"] or 0), quantize(row["liters"] or 0)
        summary["current_kg"] += kg
        summary["current_liters"] += liters
        if kg != 0 or liters != 0:
            summary["owners"].append({"customer_id": row["owner_id"], "customer_number": row["owner__customer_number"],
                                      "kg": kg, "liters": liters})
    for summary in summaries.values():
        summary["owners"].sort(key=lambda owner: (owner["customer_id"] is not None, owner["customer_number"] or ""))
        stocked = [owner for owner in summary["owners"] if owner["kg"] > 0]
        if len(stocked) > 1:
            summary["warnings"].append({"code": "tank_multiple_owners", "severity": "info", "count": len(stocked)})
        for owner in summary["owners"]:
            if owner["kg"] < 0:
                summary["warnings"].append({"code": "stock_negative_legacy", "severity": "warning", "customer_id": owner["customer_id"],
                                            "customer_number": owner["customer_number"], "kg": text(owner["kg"])})
    return summaries


def _origin_keys(ticket_ids) -> dict:
    """``{ticket_id: (is_organic, certification, certification_name)}``, the provenance group
    of each partita (F2; a partita typed by hand is conventional), in one query."""
    ids = {ticket_id for ticket_id in ticket_ids if ticket_id is not None}
    keys = {ticket_id: (False, "", "") for ticket_id in ids}
    seen = set()
    weighings = (
        Weighing.objects.filter(queue_ticket_id__in=ids).order_by("queue_ticket_id", "occurred_at", "id")
        .only("queue_ticket_id", "is_organic", "certification", "certification_name")
    )
    for weighing in weighings:
        if weighing.queue_ticket_id not in seen:  # the partita's deliveries share one group
            seen.add(weighing.queue_ticket_id)
            keys[weighing.queue_ticket_id] = partita_group_key(weighing)
    return keys


def stored_keys(keys):
    """Provenance groups as ``TankMovement.origin_keys`` keeps them (a sorted JSON list), None
    for none."""
    groups = sorted({tuple(key) for key in keys or ()})
    return [list(group) for group in groups] or None


def _origin_state(tank_ids, *, owners=None, exclude_ticket=None):
    """``(present, mixed)``: ``present`` ``{tank_id: {(is_organic, certification,
    certification_name)}}``, the provenance (F2) of the oil still in each tank, and ``mixed``
    ``{tank_id: movement_id}``, the tanks whose oil is the qualification of a mix (B5).

    For each owner with a positive stock there (only those of ``owners[tank_id]`` when given),
    the origins of its live loads since its stock there last went down to zero: the partita of
    a load, or what a transfer carried (``origin_keys``: a transfer has no partita). So the oil a
    transfer moved keeps its provenance in the new tank, and a tank emptied by an owner no longer
    shows that owner's old loads. A live load that mixed oil of different provenance
    (``qualification_after``) gives that qualification to the oil of every owner in the tank at
    that moment: what comes later adds to it. Reversed loads and those of ``exclude_ticket`` do
    not count. Two queries whatever the tanks."""
    ids = [_pk(tank_id) for tank_id in tank_ids]
    rows = (
        TM.objects.filter(storage_tank_id__in=ids).order_by("storage_tank_id", "moved_at", "id")
        .values_list("id", "storage_tank_id", "owner_id", "kind", "direction", "kg", "ticket_id", "origin_keys", "reversed_by",
                     "qualification_after")
    )
    state = {}  # (tank_id, owner_id) -> [stock, [(ticket_id, stored keys, mix movement id or None)]]
    for movement_id, tank_id, owner_id, kind, direction, kg, ticket_id, keys, reversed_by, qualification in rows:
        entry = state.setdefault((tank_id, owner_id), [ZERO, []])
        entry[0] += (kg or ZERO) * direction
        live_load = direction == TM.DIRECTION_IN and kind in ORIGIN_KINDS and reversed_by is None
        if live_load and (ticket_id is not None or keys) and not (exclude_ticket is not None and ticket_id == exclude_ticket):
            entry[1].append((ticket_id, keys, None))
        if entry[0] <= 0:
            entry[1] = []  # the owner's oil left the tank: what comes later is new oil
        if qualification and live_load:
            # the oil in the tank is one mix now: its qualification for every owner still there
            for (other_tank, _other_owner), other in state.items():
                if other_tank == tank_id and other[0] > 0:
                    other[1] = [(None, qualification, movement_id)]
    wanted = {key: loads for key, (stock_kg, loads) in state.items()
              if stock_kg > 0 and (owners is None or key[1] in owners.get(key[0], ()))}
    by_ticket = _origin_keys({ticket_id for loads in wanted.values() for ticket_id, keys, _mix in loads if not keys})
    present = defaultdict(set)
    mixed = {}
    for (tank_id, _owner_id), loads in wanted.items():
        for ticket_id, keys, mix in loads:
            if keys:
                present[tank_id].update(tuple(group) for group in keys)
            else:
                present[tank_id].add(by_ticket[ticket_id])
            if mix is not None:
                mixed[tank_id] = max(mix, mixed.get(tank_id, 0))
    return present, mixed


def _present_origins(tank_ids, *, owners=None, exclude_ticket=None) -> dict:
    """``{tank_id: {(is_organic, certification, certification_name)}}`` of ``_origin_state``."""
    return _origin_state(tank_ids, owners=owners, exclude_ticket=exclude_ticket)[0]


def tank_provenance(tank_ids) -> tuple:
    """``(origins, mixes)`` of many tanks: ``origins`` ``{tank_id: [{is_organic, certification,
    certification_name}]}``, the provenance of the oil in each tank (F2), from the partite and the
    transfers still in it; ``mixes`` ``{tank_id: {movement_id} | None}``, the load whose mix gave
    the whole tank its present qualification (B5). Two queries whatever the tanks."""
    ids = list(tank_ids)
    present, mixed = _origin_state(ids)
    origins = {
        tank_id: [{"is_organic": organic, "certification": certification, "certification_name": name}
                  for organic, certification, name in sorted(present.get(tank_id, ()))]
        for tank_id in ids
    }
    return origins, {tank_id: {"movement_id": mixed[tank_id]} if tank_id in mixed else None for tank_id in ids}


def tank_origins(tank_ids) -> dict:
    """The ``origins`` of ``tank_provenance``."""
    return tank_provenance(tank_ids)[0]


def merged_qualification(keys) -> tuple:
    """The provenance a mix of oil of ``keys`` keeps (B5): organic only when every oil is, a
    certification (DOP/IGP and its name) only when every oil has the same one."""
    keys = [tuple(key) for key in keys]
    certifications = {(key[1], key[2]) for key in keys}
    certification, name = next(iter(certifications)) if len(certifications) == 1 else ("", "")
    return (all(key[0] for key in keys), certification, name)


def origin_mix(tank, incoming_keys, *, exclude_ticket=None):
    """The qualification of ``tank``'s oil after a load of oil of ``incoming_keys`` (provenance
    groups) when it would mix with oil of another origin (``merged_qualification``), else None."""
    incoming = {tuple(key) for key in incoming_keys or ()}
    if not incoming:
        return None
    present = _present_origins([_pk(tank)], exclude_ticket=exclude_ticket).get(_pk(tank), set())
    if not present or len(present | incoming) <= 1:
        return None
    return merged_qualification(present | incoming)


def _origin_conflict(tank, incoming_keys, *, exclude_ticket=None) -> bool:
    """Whether oil of ``incoming_keys`` (provenance groups) would mix with oil of another
    origin already in ``tank``."""
    return origin_mix(tank, incoming_keys, exclude_ticket=exclude_ticket) is not None


def owner_origin_keys(tank, owner) -> set:
    """The provenance groups of ``owner``'s oil in ``tank`` (what a transfer carries)."""
    return set(_present_origins([_pk(tank)], owners={_pk(tank): {_pk(owner)}}).get(_pk(tank), set()))


# --- the only writer ----------------------------------------------------------------------------


def _batch_of(ticket_id):
    if ticket_id is None:
        return None
    return MillingBatch.objects.filter(ticket_id=ticket_id).first()


def _snapshot(movement, owner):
    return {
        "movement_id": movement.id,
        "kind": movement.kind,
        "direction": movement.direction,
        "tank_id": movement.storage_tank_id,
        "customer_number": owner.customer_number if owner is not None else None,
        "kg": text(movement.kg),
        "liters": text(movement.liters),
        "ticket_id": movement.ticket_id,
        "settlement_id": movement.settlement_id,
        "correction_id": movement.correction_id,
        "reverses_id": movement.reverses_id,
        "pair_id": movement.pair_id,
        "qualification_after": movement.qualification_after,
        **({"opening_category": movement.opening_category} if movement.opening_category else {}),
    }


def move(*, kind, tank, owner, kg, liters=None, density=None, actor, ticket=None, settlement=None, correction=None,
         reason="", document_ref="", occurred_at=None, reverses=None):
    """The only writer of tank movements (§4.3): returns ``(movement, warnings)``. ``owner``
    None is the mill; ``kg`` > 0 (signed only for a ``correction``); ``liters`` default to kg /
    density. Raises ``StockError`` (the transaction of the caller rolls back)."""
    return _move(kind=kind, tank=tank, owner=owner, kg=kg, liters=liters, density=density, actor=actor, ticket=ticket,
                 settlement=settlement, correction=correction, reason=reason, document_ref=document_ref,
                 occurred_at=occurred_at, reverses=reverses)


def _move(*, kind, tank, owner, kg, liters=None, density=None, actor, ticket=None, settlement=None, correction=None,
          reason="", document_ref="", occurred_at=None, reverses=None, notes="", pair=None, acknowledge=None,
          origin_keys=None, opening_category=""):
    """``move`` with the internal options: ``notes`` (free text, never audited), ``pair`` (the
    other half of a transfer), ``acknowledge`` (the confirmed warning codes; None: the caller
    has no confirmation, so a confirmation needed is a 409 ``tank_mixed_origin``),
    ``origin_keys`` (the provenance of oil without a partita, a transfer's) and
    ``opening_category`` (the registered category of an opening balance)."""
    if kind == TM.KIND_REVERSAL:
        if reverses is None:
            raise ValueError("a reversal needs the movement it reverses")
        direction = -reverses.direction
    elif kind == TM.KIND_CORRECTION:
        kg = Decimal(kg)
        direction = TM.DIRECTION_IN if kg > 0 else TM.DIRECTION_OUT
        kg = abs(kg)
    elif kind in DIRECTIONS:
        direction = DIRECTIONS[kind]
    else:
        raise ValueError(f"unknown movement kind {kind!r}")
    kg = quantize(kg)
    if kg <= 0:
        raise StockError(400, "invalid_quantity", "La quantità deve essere maggiore di zero.")

    with transaction.atomic():
        tank_id = _pk(tank)
        tank = lock_tanks(tank_id).get(tank_id)
        if tank is None:
            raise StockError(400, "invalid_tank", "Botte non trovata.", tank_id=tank_id)
        owner = _customer(owner)
        ticket_id = _pk(ticket)
        batch = _batch_of(ticket_id)
        if density:
            density = Decimal(density)
        elif batch is not None and batch.oil_density_kg_per_l:
            density = batch.oil_density_kg_per_l
        else:
            density = config_density()
        liters = quantize(kg / density) if liters is None else quantize(abs(Decimal(liters)))

        warnings = []
        is_load = direction == TM.DIRECTION_IN and kind in LOAD_KINDS
        # 1. a retired tank takes no loads (reversals and corrections fix the record)
        if is_load and tank.retired_at is not None:
            raise StockError(409, "tank_retired", f"La botte {tank.code} è ritirata: non riceve carichi.", tank_id=tank.id)
        if direction == TM.DIRECTION_OUT:
            # 3. the stock of (tank, owner) never goes below zero, at no time from the movement on
            # (a withdrawal dated in the past must find the oil there on that day already)
            available_kg = available(tank, owner, occurred_at)
            if available_kg - kg < 0:
                raise stock_negative(tank, available_kg)
        else:
            # 4. the capacity
            free = quantize(tank.capacity_liters) - tank_liters(tank)
            if liters > free:
                raise StockError(409, "tank_capacity_exceeded", f"La botte {tank.code} non ha spazio: liberi {text(max(free, ZERO))} L.",
                                 tank_id=tank.id, free_liters=text(max(free, ZERO)))
        if is_load:
            # 5. several owners (guida §8.13.6, T16)
            stocked = owners_with_stock(tank)
            others = {owner_id for owner_id in stocked if owner_id != _pk(owner)}
            if others:
                # block: a load that brings in another owner (one already there may load again)
                block = AdminPolicy.get_current().multi_owner_tank_policy == AdminPolicy.MULTI_OWNER_BLOCK
                if block and _pk(owner) not in stocked:
                    raise StockError(409, "tank_multiple_owners", f"La botte {tank.code} contiene olio di un altro proprietario.",
                                     tank_id=tank.id, count=len(others) + 1)
                warnings.append({"code": "tank_multiple_owners", "severity": "info", "tank_id": tank.id, "count": len(others) + 1})
            # 6. mixed origin (F2: BIO, DOP/IGP): the oil would lose its status
            if origin_keys is None and ticket_id is not None and kind in ORIGIN_KINDS:
                origin_keys = set(_origin_keys([ticket_id]).values())
            qualification = origin_mix(tank, origin_keys, exclude_ticket=ticket_id) if kind in ORIGIN_KINDS else None
            if qualification is not None:
                warning = {"code": "tank_mixed_origin", "severity": "info", "tank_id": tank.id,
                           "qualification": dict(zip(("is_organic", "certification", "certification_name"), qualification,
                                                     strict=True))}
                if mixed_origin_policy() == MIXED_ORIGIN_CONFIRM:
                    warning["severity"] = "warning"
                    if acknowledge is None:
                        raise StockError(409, "tank_mixed_origin",
                                         f"La botte {tank.code} contiene olio di altra provenienza (biologico, DOP/IGP): scegli un'altra botte "
                                         "oppure conferma il cambio di destinazione.", tank_id=tank.id)
                    if warning["code"] not in acknowledge:
                        raise StockError(409, "confirmation_required", "Conferma gli avvisi per proseguire.", warnings=[warning])
                warnings.append(warning)
        else:
            qualification = None
        moment = occurred_at or timezone.now()
        # 7. wave G (WG-Q): the "a freddo" of the tank after a load (services.quality_cold)
        cold_after = None
        if is_load:
            cold_after, cold_warnings = _cold_after(kind, tank.id, batch, pair, moment)
            warnings.extend(cold_warnings)
        user = actor if getattr(actor, "pk", None) else None
        try:
            with transaction.atomic():
                movement = TM.objects.create(
                    storage_tank=tank,
                    milling_batch=batch,
                    movement_type=TM.TYPE_LOAD if direction == TM.DIRECTION_IN else TM.TYPE_UNLOAD,
                    liters=liters,
                    moved_at=moment,
                    notes=notes or "",
                    kind=kind,
                    direction=direction,
                    owner=owner,
                    kg=kg,
                    density_kg_per_l=density,
                    ticket_id=ticket_id,
                    settlement_id=_pk(settlement),
                    correction_id=_pk(correction),
                    reverses=reverses,
                    pair_id=_pk(pair),
                    reason=(reason or "")[:REASON_MAX],
                    document_ref=(document_ref or "")[:60],
                    # a transfer has no partita: it carries the provenance of the oil it moves (WH-P: the
                    # bulk oil bought too)
                    origin_keys=stored_keys(origin_keys) if kind in KEYED_KINDS and ticket_id is None and origin_keys else None,
                    # B5: the mix confirmed (or only warned) leaves the tank its new qualification
                    qualification_after=stored_keys([qualification]) if qualification is not None else None,
                    cold_after=cold_after,
                    opening_category=opening_category if kind == TM.KIND_OPENING_BALANCE else "",
                    created_by=user,
                )
        except IntegrityError:
            if reverses is not None:  # a concurrent reversal of the same movement got there first
                raise StockError(409, "already_reversed", "Il movimento è già stato stornato.", movement_id=reverses.id) from None
            raise
        snapshot = _snapshot(movement, owner)
        audit("stock.movement_recorded", {**snapshot, "tank_code": tank.code, "reason": movement.reason,
                                          "has_document_ref": bool(movement.document_ref)},
              actor=actor, target=movement, after=snapshot)
        # a load reversed, or a movement dated before others of the tank: the later "a freddo" follow
        if (reverses is not None and reverses.direction == TM.DIRECTION_IN) or (
                occurred_at is not None and TM.objects.filter(storage_tank_id=tank.id, moved_at__gt=movement.moved_at).exists()):
            refresh_cold_after(tank.id)
        if reverses is not None:
            sian_hooks.on_movement_reversed(reverses, movement, actor=actor)
        else:
            sian_hooks.on_tank_movement(movement, actor=actor)
        staff_alerts.publish("stock.updated", tank_id=tank.id, movement_id=movement.id)
        return movement, warnings


def _cold_after(kind, tank_id, batch, pair, moment):
    from . import quality_cold  # services.quality_cold reads the stock

    return quality_cold.cold_after_load(kind=kind, tank_id=tank_id, batch=batch, pair=pair, moment=moment)


def refresh_cold_after(tank_id) -> list:
    """The ``cold_after`` of the tank's loads recomputed in order (wave G, WG-Q: a load reversed, a
    movement dated before others, a milling whose "a freddo" changed after its load), under the
    tank's lock taken by the caller. Only the derived ``cold_after`` is written, never the oil of a
    movement; the rows written before wave G (null) stay as they are. Returns the ids changed."""
    from . import quality_cold

    values = quality_cold.cold_after_values(tank_id)
    current = dict(TM.objects.filter(pk__in=list(values)).values_list("id", "cold_after"))
    changed = []
    for movement_id, value in values.items():
        stored = current.get(movement_id)
        if stored is not None and stored != value:
            TM.objects.filter(pk=movement_id).update(cold_after=value)
            changed.append(movement_id)
    return changed


# --- reversals ----------------------------------------------------------------------------------


def source_action(movement):
    """The action that reverses a movement generated by it (None: reversible here)."""
    if movement.kind in SOURCE_ACTIONS:
        return SOURCE_ACTIONS[movement.kind]
    if movement.kind in DELIVERY_KINDS and movement.settlement_id is not None:
        return "undo_delivery"
    return None


def _is_reversed(movement) -> bool:
    return TM.objects.filter(reverses_id=movement.id).exists()


def _reverse(movement, *, reason, actor):
    """The reversal of ``movement`` (same tank, owner, kg and litres, opposite direction), with
    the checks of every movement (409 ``stock_negative``, ``tank_capacity_exceeded``)."""
    return _move(
        kind=TM.KIND_REVERSAL, tank=movement.storage_tank_id, owner=movement.owner_id, kg=movement.kg,
        liters=movement.liters, density=movement.density_kg_per_l, actor=actor, ticket=movement.ticket_id,
        settlement=movement.settlement_id, correction=movement.correction_id, reason=reason, reverses=movement,
    )


def _pair_of(movement):
    if movement.kind not in (TM.KIND_TRANSFER_OUT, TM.KIND_TRANSFER_IN):
        return None
    if movement.pair_id is not None:
        return TM.objects.filter(pk=movement.pair_id).first()
    return TM.objects.filter(pair_id=movement.id).first()


def _refuse_in_ddt(movement):
    """409 ``movement_in_ddt`` for a withdrawal an issued DDT carries (ADM-3): the DDT is voided
    first. The movement's row is locked as the DDT's issue locks it (services.delivery_notes),
    so an issue and a reversal of the same withdrawal never both succeed."""
    TM.objects.select_for_update().filter(pk=movement.id).values_list("id", flat=True).first()
    note_id = (DeliveryNoteLine.objects.filter(tank_movement_id=movement.id, note__status=DeliveryNote.STATUS_ISSUED)
               .values_list("note_id", flat=True).first())
    if note_id is not None:
        raise StockError(409, "movement_in_ddt", "Il ritiro è in un DDT emesso: annulla prima il DDT.", movement_id=movement.id,
                         note_id=note_id)


def reverse(movement, *, reason, actor):
    """A reversal of ``movement`` with a reason (§4.3): returns ``(reversal, warnings)``; the
    other half of a transfer is reversed with it (``reversal.companions``). The role (policy
    ``stock_adjustment_roles``) is the view's. 400 ``reason_required``; 409 ``not_reversible``
    (a reversal, or a row without kilos), ``already_reversed``, ``use_source_action`` (with
    ``action``), ``movement_in_ddt`` (a withdrawal in an issued DDT), ``stock_negative``,
    ``tank_capacity_exceeded``."""
    reason = clean_reason(reason)
    with transaction.atomic():
        movement = TM.objects.filter(pk=_pk(movement)).first()
        if movement is None:
            raise StockError(404, "not_found", "Movimento non trovato.")
        pair = _pair_of(movement)
        lock_tanks(movement.storage_tank_id, pair.storage_tank_id if pair is not None else None)
        if movement.kind == TM.KIND_REVERSAL:
            raise StockError(409, "not_reversible", "Uno storno non si storna: registra un nuovo movimento.", movement_id=movement.id)
        if _is_reversed(movement):
            raise StockError(409, "already_reversed", "Il movimento è già stato stornato.", movement_id=movement.id)
        action = source_action(movement)
        if action is not None:
            raise StockError(409, "use_source_action", "Questo movimento si annulla dall'operazione che lo ha generato.",
                             movement_id=movement.id, action=action)
        if movement.kind == TM.KIND_RETURN_BULK:
            _refuse_in_ddt(movement)
        if not movement.kg or movement.kg <= 0:
            raise StockError(409, "not_reversible", "Il movimento non ha una quantità in kg da stornare.", movement_id=movement.id)
        # a transfer: the load of the destination first (its stock), then the unload of the source
        ordered = [movement]
        if pair is not None and not _is_reversed(pair):
            ordered = [pair, movement] if pair.direction == TM.DIRECTION_IN else [movement, pair]
        reversals, warnings = [], []
        for item in ordered:
            reversal, item_warnings = _reverse(item, reason=reason, actor=actor)
            reversals.append(reversal)
            warnings.extend(item_warnings)
        main = next(reversal for reversal in reversals if reversal.reverses_id == movement.id)
        main.companions = [reversal for reversal in reversals if reversal is not main]
        return main, warnings


def reverse_all(movements, *, reason, actor):
    """Reverse the live ``movements`` (newest first) for an action of their source: no role,
    reason or ``use_source_action`` check (the caller is the source). Returns the reversals."""
    reversals = []
    for movement in sorted(movements, key=lambda item: (item.moved_at, item.id), reverse=True):
        reversal, _warnings = _reverse(movement, reason=reason, actor=actor)
        reversals.append(reversal)
    return reversals


def live(queryset):
    """The movements of ``queryset`` not reversed (reversals left out)."""
    return list(queryset.exclude(kind=TM.KIND_REVERSAL).filter(reversed_by__isnull=True).order_by("moved_at", "id"))


# --- the destination of a milling -------------------------------------------------------------


def _batch_oil(batch):
    """(kg, litres) of a batch's oil, (0, 0) without oil; kg from the litres and the batch's
    density for batches recorded only in litres."""
    liters = batch.oil_liters or ZERO
    kg = batch.oil_kg
    if kg is None and liters > 0:
        kg = quantize(liters * (batch.oil_density_kg_per_l or config_density()))
    return (kg or ZERO), liters


def _resolve_destination(sian_mode, tank_id):
    if sian_mode not in DESTINATIONS:
        raise StockError(400, "invalid_destination", "Destinazione: 't0a' (restituzione immediata) o 't0b' (in deposito).")
    if sian_mode == T0A:
        return T0A, None
    if tank_id is None:
        raise StockError(400, "tank_required", "Indica la botte di destinazione dell'olio in deposito.")
    tank = StorageTank.objects.filter(pk=tank_id).first()
    if tank is None:
        raise StockError(400, "invalid_tank", "Botte non trovata.", tank_id=tank_id)
    return T0B, tank


def _batch_movements(batch):
    """The live movements of a milling's own oil: its T0B load and the corrections."""
    return live(TM.objects.filter(ticket_id=batch.ticket_id, kind__in=BATCH_KINDS))


def _load_batch(batch, tank, *, actor, acknowledge=None):
    """The load of a milling's oil into its tank: the customer's ``milling_load`` (T0B), or the mill's
    ``own_milling_load`` for an own partita (WH-P, ``owner`` null)."""
    kg, liters = _batch_oil(batch)
    if kg <= 0:
        return [], []  # a milling without oil records the destination only
    ticket = QueueTicket.objects.only("id", "customer_id", "account").get(pk=batch.ticket_id)
    kind = TM.KIND_MILLING_LOAD if is_third_party(ticket) else TM.KIND_OWN_MILLING_LOAD
    movement, warnings = _move(kind=kind, tank=tank, owner=ticket.customer_id, kg=kg, liters=liters,
                               density=batch.oil_density_kg_per_l, actor=actor, ticket=ticket.id, acknowledge=acknowledge)
    return [movement], warnings


def load_milling(batch, tank, *, actor, acknowledge=None):
    """``_load_batch`` for services.purchases (the own milling's load, WH-P)."""
    return _load_batch(batch, tank, actor=actor, acknowledge=acknowledge)


def on_milling_completed(batch, *, destination=None, tank_id=None, actor):
    """The destination of a completed milling (§4.3): the body's, else the batch's previous
    one (reopened and completed again, the undo of a reopening included), else the policy's.
    T0B loads the oil into the tank. Returns ``(movements, warnings)``. Wave H (H0-1): the milling
    of an own partita is the own account's (``purchases.on_own_milling_completed``, WH-P)."""
    if not is_third_party(batch.ticket):
        from . import purchases  # at call time: WH-P's services move the oil through this module

        return purchases.on_own_milling_completed(batch, destination=destination, tank_id=tank_id, actor=actor)
    if destination is None:
        if batch.sian_mode in DESTINATIONS:
            destination = batch.sian_mode
            if tank_id is None:
                tank_id = batch.storage_tank_id
        else:
            destination = AdminPolicy.get_current().default_milling_destination
    mode, tank = _resolve_destination(destination, tank_id)
    movements, warnings = [], []
    if mode == T0B:
        movements, warnings = _load_batch(batch, tank, actor=actor)
    batch.sian_mode = mode
    batch.storage_tank = tank
    # part of the completion, whose save already gave the batch its new version: one move,
    # one version (test_preconditions); a later change of destination is a save of its own
    MillingBatch.objects.filter(pk=batch.pk).update(sian_mode=mode, storage_tank=tank)
    return movements, warnings


def on_milling_reopened(batch, *, actor):
    """Reverse the live T0B movements of the milling ("Molitura riaperta"). The batch keeps
    ``sian_mode`` and ``storage_tank``: the next completion without a destination reuses them.
    Wave H (H0-1): an own milling's load is the own account's (``purchases.on_own_milling_reopened``)."""
    if not is_third_party(batch.ticket):
        from . import purchases

        return purchases.on_own_milling_reopened(batch, actor=actor)
    movements = _batch_movements(batch)
    if not movements:
        return []
    lock_tanks(*(movement.storage_tank_id for movement in movements))
    return reverse_all(movements, reason=REASON_REOPENED, actor=actor)


def on_oil_corrected(batch, correction, *, actor):
    """With a live T0B load (or an own milling's, WH-P), a ``correction`` movement of the delta in kg
    and litres, linked to the correction (409 ``stock_negative`` rolls the correction back). Returns
    it or None."""
    if batch.sian_mode not in TANK_MODES or batch.storage_tank_id is None:
        return None
    if not live(TM.objects.filter(ticket_id=batch.ticket_id, kind__in=[TM.KIND_MILLING_LOAD, TM.KIND_OWN_MILLING_LOAD])):
        return None  # completed without oil: nothing was loaded
    delta_kg = quantize(correction.after_kg) - quantize(correction.before_kg)
    if delta_kg == 0:
        return None
    delta_liters = abs(quantize(correction.after_liters) - quantize(correction.before_liters))
    ticket = QueueTicket.objects.only("id", "customer_id").get(pk=batch.ticket_id)
    movement, _warnings = _move(
        kind=TM.KIND_CORRECTION, tank=batch.storage_tank_id, owner=ticket.customer_id, kg=delta_kg, liters=delta_liters,
        density=correction.density, actor=actor, ticket=ticket.id, correction=correction,
        reason=f"Correzione dell'olio n. {correction.id}",
    )
    return movement


def stock_gap(batch):
    """(kg, litres) of the milling's oil not in its T0B tank: the batch's oil minus its live
    load and corrections (negative: more in the tank than the batch says). (0, 0) for T0A."""
    if batch.sian_mode not in TANK_MODES or batch.storage_tank_id is None:
        return ZERO, ZERO
    kg, liters = _batch_oil(batch)
    movements = _batch_movements(batch)
    return (quantize(kg - sum((signed(movement) for movement in movements), ZERO)),
            quantize(liters - sum((quantize(movement.liters * movement.direction) for movement in movements), ZERO)))


def on_oil_recorded(batch, *, actor, acknowledge=None):
    """Bring the T0B stock back to the batch's oil after the oil changed outside a correction
    (recorded after a completion without oil, or edited before the lock): the missing load, or
    a ``correction`` of the delta (409 ``stock_negative``). Returns the new movements.
    Called by ``queue.record_oil`` (the PATCH of a completed milling's oil) and by the PUT of
    the same destination. WH-P: an own milling's tank as well (its ``own_milling_load``)."""
    if batch.sian_mode not in TANK_MODES or batch.storage_tank_id is None:
        return []
    lock_tanks(batch.storage_tank_id)
    loads = (TM.KIND_MILLING_LOAD, TM.KIND_OWN_MILLING_LOAD)
    if not any(movement.kind in loads for movement in _batch_movements(batch)):
        return _load_batch(batch, batch.storage_tank_id, actor=actor, acknowledge=acknowledge)[0]
    delta_kg, delta_liters = stock_gap(batch)
    if delta_kg == 0:
        return []
    ticket = QueueTicket.objects.only("id", "customer_id").get(pk=batch.ticket_id)
    movement, _warnings = _move(kind=TM.KIND_CORRECTION, tank=batch.storage_tank_id, owner=ticket.customer_id, kg=delta_kg,
                                liters=abs(delta_liters), density=batch.oil_density_kg_per_l, actor=actor, ticket=ticket.id,
                                reason="Olio della molitura registrato di nuovo")
    return [movement]


def destination_lock(ticket, batch):
    """None when the destination of the milling may change, else why not: ``not_completed``,
    ``delivered``, ``correction_pending``."""
    if ticket.status != QueueTicket.STATUS_COMPLETED:
        return "not_completed"
    if OilSettlement.objects.filter(ticket_id=ticket.id).exists():
        return "delivered"
    if OilCorrection.objects.filter(batch_id=batch.id, status=OilCorrection.STATUS_PENDING).exists():
        return "correction_pending"
    return None


def destination_info(batch, *, ticket=None):
    """The destination of a milling for the API (ids, codes and states)."""
    ticket = ticket or QueueTicket.objects.get(pk=batch.ticket_id)
    tank = batch.storage_tank if batch.storage_tank_id else None
    return {
        "batch_id": batch.id,
        "ticket_id": batch.ticket_id,
        "sian_mode": batch.sian_mode,
        "storage_tank": {"id": tank.id, "code": tank.code, "sian_code": tank.sian_code, "name": tank.name} if tank else None,
        "locked": destination_lock(ticket, batch) is not None,
        # T0B: whether the tank holds the milling's oil (else the same destination saves again)
        "in_sync": stock_gap(batch)[0] == 0,
        "default_destination": AdminPolicy.get_current().default_milling_destination,
    }


def change_destination(batch_id, *, sian_mode, tank_id=None, actor, acknowledge=()):
    """PUT /milling-batches/{id}/destination/ (§4.3): only for a ``completed`` partita without a
    delivery and without a pending correction (409 ``destination_locked``). T0A → T0B loads,
    T0B → T0A reverses ("Destinazione cambiata"), another tank reverses and loads again; the
    same destination only loads what is missing (a T0B completed before its oil was recorded).
    Returns ``(batch, movements, warnings)``."""
    from .queue import publish_ticket_updated  # services.queue imports this module

    with transaction.atomic():
        ticket_id = MillingBatch.objects.filter(pk=batch_id).values_list("ticket_id", flat=True).first()
        if ticket_id is None:
            raise StockError(404, "not_found", "Molitura non trovata.")
        ticket = QueueTicket.objects.select_for_update(of=("self",)).select_related("customer").get(pk=ticket_id)
        # wave H (H0-1): T0A/T0B are the third-party destinations; an own milling's tank is WH-P's
        require_third_party(ticket)
        batch = MillingBatch.objects.select_for_update(of=("self",)).filter(pk=batch_id).first()
        if batch is None:
            raise StockError(404, "not_found", "Molitura non trovata.")
        why = destination_lock(ticket, batch)
        if why is not None:
            raise StockError(409, "destination_locked", "La destinazione non si cambia più: la partita è consegnata, non pronta o ha una correzione in attesa.",
                             reason=why, current_status=ticket.status)
        mode, tank = _resolve_destination(sian_mode, tank_id)
        current = _batch_movements(batch)
        lock_tanks(*(movement.storage_tank_id for movement in current), tank)
        before = {"sian_mode": batch.sian_mode, "tank_id": batch.storage_tank_id}
        new_tank_id = tank.id if tank is not None else None
        same = mode == batch.sian_mode and new_tank_id == batch.storage_tank_id
        movements, warnings = [], []
        if same and mode == T0B:
            # the same tank: only what the tank misses of the milling's oil (or holds too much)
            movements.extend(on_oil_recorded(batch, actor=actor, acknowledge=list(acknowledge or ())))
        elif not same:
            movements.extend(reverse_all(current, reason=REASON_DESTINATION, actor=actor))
            if mode == T0B:
                loads, warnings = _load_batch(batch, tank, actor=actor, acknowledge=list(acknowledge or ()))
                movements.extend(loads)
        if not same:
            batch.sian_mode = mode
            batch.storage_tank = tank
            batch.save(update_fields=["sian_mode", "storage_tank"])
        if movements or not same:
            after = {"sian_mode": batch.sian_mode, "tank_id": batch.storage_tank_id}
            audit("milling.destination_changed",
                  {"batch_id": batch.id, "ticket_id": ticket.id, "queue_number": ticket.queue_number,
                   "customer_number": customer_number_of(ticket), "movement_ids": [movement.id for movement in movements]},
                  actor=actor, target=ticket, before=before, after=after)
            sian_hooks.on_destination_changed(batch, actor=actor)
            publish_ticket_updated(ticket, actor=actor, batch_id=batch.id)
        return batch, movements, warnings


# --- withdrawals and the other movements of the deposit -----------------------------------------


def _amounts(kg, liters):
    """(kg, litres or None, density or None) of a request with exactly one quantity: litres
    become kg with the configured density (an estimate: the kg are the legal unit)."""
    if (kg is None) == (liters is None):
        raise StockError(400, "invalid_quantity", "Indica i kg oppure i litri (uno solo).")
    if kg is not None:
        return quantize(kg), None, None
    density = config_density()
    return quantize(Decimal(liters) * density), quantize(liters), density


def registration_days(on=None) -> int:
    """The SIAN term of registration in days (B3): the threshold ``SIAN_REG_DAYS`` in force on
    ``on`` (the day of the fact), or ``SIAN_REG_DAYS_NO_BROADBAND`` while the stock policy says
    the mill is in an area without broadband (``sian_no_broadband``, guida v6 §7.3). A new law
    (the 3 days announced on 9/10/2026) is a new version of the threshold. Without the
    threshold: the 6 days of DM 23/12/2013 art. 5 c. 4, logged."""
    no_broadband = AdminPolicy.objects.filter(pk=1).values_list("sian_no_broadband", flat=True).first()
    code = thresholds.SIAN_REG_DAYS_NO_BROADBAND if no_broadband else thresholds.SIAN_REG_DAYS
    try:
        return int(thresholds.value(code, on=on))
    except thresholds.ThresholdMissing:
        logger.error("SIAN registration term %s missing: %s days", code, LATE_DAYS)
        return LATE_DAYS


# the subject of the date errors of each operation
MOMENT_SUBJECTS = {
    "withdrawal": "Il ritiro",
    "transfer": "Il travaso",
    "loss": "La perdita",
    "delivery": "La consegna",
}


def registration_moment(when, reason, *, operation="withdrawal", not_before=None, check_reason=True):
    """(moment, reason, warnings) of an operation of the deposit dated ``when``: None (now), a
    local day, or an aware datetime (the time of the fact). Never in the future nor more than a
    year back, nor before ``not_before`` (400 ``invalid_date``); more than the SIAN term back
    (``registration_days`` of that day: D+6 in time, D+7 late) it is a late registration with
    the real date, a reason (400 ``late_reason_required``) and the warning ``late_registration
    {days, term_days}``. A past day without a time is dated at the end of that local day
    (23:59:59, Europe/Rome): the stock check also looks at the later movements, so the oil
    loaded that day counts; today without a time is now. ``operation``: ``withdrawal``,
    ``transfer``, ``loss``, ``delivery`` (B4). Without ``check_reason`` (a preview) the
    reason is not checked (the client asks it on ``late_registration``)."""
    subject = MOMENT_SUBJECTS.get(operation, "L'operazione")
    now = timezone.now()
    today = timezone.localdate(now)
    if isinstance(when, datetime):
        if when > now + timedelta(minutes=2):  # the clock of the client may be a little ahead
            raise StockError(400, "invalid_date", f"{subject} non può essere nel futuro.", field="occurred_on")
        moment, day = min(when, now), timezone.localtime(when).date()
    elif when is None or when == today:
        moment, day = now, today
    else:
        moment, day = timezone.make_aware(datetime.combine(when, time(23, 59, 59))), when
    if day > today or day < today - timedelta(days=MAX_BACK_DAYS):
        raise StockError(400, "invalid_date", f"{subject}: la data non può essere futura né più vecchia di un anno.",
                         field="occurred_on")
    if not_before is not None and moment < not_before:
        if timezone.localtime(not_before).date() > day:
            raise StockError(400, "invalid_date", f"{subject} non può precedere la fine della molitura.", field="occurred_on",
                             not_before=timezone.localtime(not_before).date().isoformat())
        moment = not_before  # the same day: never before the completion
    warnings = []
    term = registration_days(day)
    late = (today - day).days > term
    if late:
        warnings.append({"code": "late_registration", "severity": "info", "days": (today - day).days, "term_days": term})
    if not check_reason:
        return moment, reason.strip() if isinstance(reason, str) else "", warnings
    reason = clean_reason(reason, code="late_reason_required") if late else clean_reason(reason, required=False)
    return moment, reason, warnings


def withdrawal_moment(when, reason):
    """``registration_moment`` of a withdrawal (the name before B4)."""
    return registration_moment(when, reason, operation="withdrawal")


def withdraw(*, customer, tank, kg=None, liters=None, occurred_on=None, document_ref="", notes="", reason="", actor):
    """A withdrawal (T6) of ``customer``'s oil from ``tank``: ``(movement, warnings)``.
    ``occurred_on``: None (now), a local day or an aware datetime (``registration_moment``)."""
    kg, liters, density = _amounts(kg, liters)
    moved_at, reason, warnings = registration_moment(occurred_on, reason, operation="withdrawal")
    with transaction.atomic():
        movement, move_warnings = _move(kind=TM.KIND_RETURN_BULK, tank=tank, owner=_customer(customer), kg=kg, liters=liters,
                                        density=density, actor=actor, reason=reason, document_ref=document_ref, notes=notes,
                                        occurred_at=moved_at)
    return movement, warnings + move_warnings


def transfer(*, from_tank, to_tank, owner, kg=None, liters=None, reason, actor, acknowledge=(), occurred_on=None):
    """A transfer of ``owner``'s oil (None: the mill's) between two tanks: ``transfer_out`` and
    ``transfer_in`` linked by ``pair``, both dated ``occurred_on`` (B4, ``registration_moment``).
    Returns ``([out, in], warnings)``."""
    reason = clean_reason(reason)
    if _pk(from_tank) == _pk(to_tank):
        raise StockError(400, "same_tank", "Scegli due botti diverse.")
    kg, liters, density = _amounts(kg, liters)
    moment, reason, late = registration_moment(occurred_on, reason, operation="transfer")
    with transaction.atomic():
        lock_tanks(from_tank, to_tank)
        owner = _customer(owner)
        keys = owner_origin_keys(from_tank, owner)
        out, warnings = _move(kind=TM.KIND_TRANSFER_OUT, tank=from_tank, owner=owner, kg=kg, liters=liters, density=density,
                              actor=actor, reason=reason, occurred_at=moment)
        into, in_warnings = _move(kind=TM.KIND_TRANSFER_IN, tank=to_tank, owner=owner, kg=kg, liters=out.liters,
                                  density=out.density_kg_per_l, actor=actor, reason=reason, pair=out,
                                  acknowledge=list(acknowledge or ()), origin_keys=keys, occurred_at=moment)
    return [out, into], late + warnings + in_warnings


def record_loss(*, tank, owner, kg, reason, actor, occurred_on=None):
    """A real loss (TP1 for third-party oil; the SIAN code of the mill's own oil is ADM-4's
    mapping, an open question), dated ``occurred_on`` (B4): ``(movement, warnings)``."""
    reason = clean_reason(reason)
    moment, reason, late = registration_moment(occurred_on, reason, operation="loss")
    movement, warnings = _move(kind=TM.KIND_LOSS, tank=tank, owner=_customer(owner), kg=quantize(kg), actor=actor,
                               reason=reason, occurred_at=moment)
    return movement, late + warnings


def opening_balance(*, tank, owner, kg, liters=None, reason, actor, category=""):
    """The stock at the start of the register (excluded from the SIAN drafts, §9.3); ``category``
    the one the register had for it (oil_categories; "" not said: "in attesa", fix round of wave G,
    Q-4), 400 ``invalid_category``."""
    from .. import oil_categories

    reason = clean_reason(reason)
    category = oil_categories.normalize(category if isinstance(category, str) else "")
    if category and not oil_categories.is_known(category):
        raise StockError(400, "invalid_category", f"Categorie ammesse: {', '.join(oil_categories.CODES)}.", field="category")
    return _move(kind=TM.KIND_OPENING_BALANCE, tank=tank, owner=_customer(owner), kg=quantize(kg), liters=liters,
                 actor=actor, reason=reason, opening_category=category)


# --- the statement of a customer's deposit ------------------------------------------------------

CATEGORIES = {
    TM.KIND_MILLING_LOAD: "loaded",
    TM.KIND_OPENING_BALANCE: "loaded",
    TM.KIND_TRANSFER_IN: "transfers",
    TM.KIND_TRANSFER_OUT: "transfers",
    TM.KIND_MOLENDA_UNLOAD: "molenda",
    TM.KIND_MOLENDA_LOAD: "molenda",
    TM.KIND_RETURN_BULK: "withdrawn",
    TM.KIND_BOTTLING_UNLOAD: "bottled",
    TM.KIND_LOSS: "losses",
    TM.KIND_CORRECTION: "adjustments",
    TM.KIND_LEGACY: "adjustments",
}
# shown as positive amounts: what went out (their signed sum is negative)
OUTFLOW_CATEGORIES = ("molenda", "withdrawn", "bottled", "losses")


def _category(movement):
    kind = movement.reverses.kind if movement.kind == TM.KIND_REVERSAL and movement.reverses_id else movement.kind
    return CATEGORIES.get(kind, "adjustments")


def signed(movement) -> Decimal:
    return quantize((movement.kg or 0) * movement.direction)


def statement(customer, *, campaign=None, tank=None):
    """The deposit of ``customer`` in ``campaign`` (default: the current one; the movements
    whose local date falls in it), optionally one ``tank``: ``{campaign, tanks, movements,
    totals, balance_kg}``. Each movement carries ``running_kg``, the balance of its tank after
    it, from the stock at the start of the campaign (``opening_kg``). A reversal counts in the
    category of what it reverses, so a reversed withdrawal leaves "withdrawn" as it was."""
    campaign = campaign or Campaign.current()
    start, end = start_of(campaign.start_date), start_of(campaign.end_date + timedelta(days=1))
    queryset = TM.objects.filter(owner_id=_pk(customer))
    if tank is not None:
        queryset = queryset.filter(storage_tank_id=_pk(tank))
    opening = {
        row["storage_tank_id"]: quantize(row["kg"] or 0)
        for row in queryset.filter(moved_at__lt=start).order_by().values("storage_tank_id").annotate(kg=Sum(SIGNED_KG))
    }
    closing_liters = {
        row["storage_tank_id"]: quantize(row["liters"] or 0)
        for row in queryset.filter(moved_at__lt=end).order_by().values("storage_tank_id").annotate(liters=Sum(SIGNED_LITERS))
    }
    rows = list(
        queryset.filter(moved_at__gte=start, moved_at__lt=end)
        .select_related("storage_tank", "owner", "ticket", "created_by", "reversed_by", "reverses")
        .order_by("moved_at", "id")
    )
    running = dict(opening)
    totals = defaultdict(lambda: ZERO)
    for movement in rows:
        amount = signed(movement)
        running[movement.storage_tank_id] = running.get(movement.storage_tank_id, ZERO) + amount
        movement.running_kg = running[movement.storage_tank_id]
        totals[_category(movement)] += amount
    tank_ids = sorted(set(opening) | set(running) | set(closing_liters))
    tanks = {item.id: item for item in StorageTank.objects.filter(pk__in=tank_ids)}
    opening_total = sum(opening.values(), ZERO)
    balance_total = sum(running.values(), ZERO)
    return {
        "campaign": campaign,
        "tanks": [
            {"tank_id": tank_id, "code": tanks[tank_id].code, "sian_code": tanks[tank_id].sian_code,
             "opening_kg": opening.get(tank_id, ZERO), "balance_kg": running.get(tank_id, ZERO),
             "balance_liters": closing_liters.get(tank_id, ZERO)}
            for tank_id in tank_ids if tank_id in tanks
        ],
        "movements": rows,
        "totals": {
            "opening_kg": opening_total,
            "loaded_kg": totals["loaded"],
            "transfers_kg": totals["transfers"],
            **{f"{category}_kg": -totals[category] for category in OUTFLOW_CATEGORIES},
            "adjustments_kg": totals["adjustments"],
            "balance_kg": balance_total,
        },
        "balance_kg": balance_total,
    }


def owner_filter_q(owner_param):
    """The ``owner`` filter of the movements list: a customer id, or ``mill``."""
    if owner_param == "mill":
        return Q(owner__isnull=True)
    return Q(owner_id=int(owner_param))
