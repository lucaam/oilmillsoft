"""The register view of the stock per (tank, owner, category), what the SIAN would see: the base at
``sian_registry_start_date`` (no category), then the effective revision of each key in the order
(operation date, moment of the fact, ``registration_seq``, id), each line moving the kg by its code
(DM 23/12/2013 art. 5 c. 4: in the chronological order of the operations)."""

from collections import defaultdict
from datetime import datetime, time
from decimal import Decimal

from django.db.models import Q, Sum
from django.utils import timezone

from ...models import SianOperation, TankMovement
from ..common import start_of
from . import CANCEL, CANCELLED, CHANGE_CODES, LOAD_CODES, TRANSFER_CODES, UNLOAD_CODES, ZERO, quantize

TM = TankMovement
BASE_KINDS = (TM.KIND_OPENING_BALANCE, TM.KIND_LEGACY)
# the packaged oil of a lot in litres (guida v6 §8.11.6-7, §8.13.9): its packaging and a return load it, the exits of its
# packages (S0-S6, S9, the T9 of a customer's lot, the emptying X) unload it; the labelling (L2, TL2) moves nothing
PACKAGING_CODES = ("L", "L1", "TL", "TL1")
LOT_LOAD_CODES = frozenset({*PACKAGING_CODES, "C8"})
LOT_UNLOAD_CODES = frozenset({"S0", "S1", "S2", "S3", "S4", "S5", "S6", "S9", "T9", "X"})


def code_of(line) -> str:
    """The code string of ``line`` ("" without a code: a draft whose code is still to choose)."""
    return line.code.code if line.code_id else ""


def line_owner(line):
    """Whose oil a line moves: the customer of a third-party line, the mill (None) for the others:
    a line of the own account names its counterparty (the supplier of a C0, the buyer of an S1) as
    ``customer``, never the oil's owner."""
    return line.customer_id if line.is_third_party else None


def effects(line) -> list:
    """``[(tank_id, owner_id, category, signed kg)]`` of ``line`` on the register's stock."""
    if line.action == CANCEL:
        return []
    code = code_of(line)
    kg = quantize(line.oil_kg or ZERO)
    if kg <= 0:
        return []
    owner = line_owner(line)
    category = line.category or ""
    end = line.category_end or category
    if code == "X" and line.tank_id:
        # the packaged oil emptied back to bulk loads the tank with its category at the end
        return [(line.tank_id, owner, end, kg)]
    if code in LOAD_CODES and line.tank_id:
        return [(line.tank_id, owner, category, kg)]
    if code in UNLOAD_CODES and line.tank_id:
        return [(line.tank_id, owner, category, -kg)]
    if code in TRANSFER_CODES and line.tank_id:
        moves = [(line.tank_id, owner, category, -kg)]
        if line.tank_to_id:
            moves.append((line.tank_to_id, owner, end, kg))
        return moves
    if code in CHANGE_CODES and line.tank_id:
        return [(line.tank_id, owner, category, -kg), (line.tank_id, owner, end, kg)]
    return []


def lot_effects(line) -> list:
    """``[(bottling_run_id, category, signed litres)]`` of ``line`` on the register's stock of its lot (the packaged oil)."""
    if line.action == CANCEL or not line.bottling_run_id:
        return []
    liters = quantize(line.oil_liters or ZERO)
    if liters <= 0:
        return []
    code = code_of(line)
    category = line.category or ""
    if code in LOT_LOAD_CODES:
        return [(line.bottling_run_id, category, liters)]
    if code in LOT_UNLOAD_CODES:
        return [(line.bottling_run_id, category, -liters)]
    if code in CHANGE_CODES and not line.tank_id:  # the classification of a lot in litres
        return [(line.bottling_run_id, category, -liters), (line.bottling_run_id, line.category_end or category, liters)]
    return []


def end_of_day(day):
    """The last instant of the local day ``day``: the moment of a fact known by its day only."""
    return timezone.make_aware(datetime.combine(day, time.max))


def fact_moment(line):
    return line.fact_at or end_of_day(line.operation_date)


def order_key(line):
    seq = line.registration_seq
    return (line.operation_date, fact_moment(line), 0 if seq is not None else 1, seq or 0, line.id or 0)


def up_to(day, moment) -> Q:
    """The lines not after ``moment`` of ``day`` in the register's order (``order_key``)."""
    same_day = Q(operation_date=day, fact_at__lte=moment)
    if end_of_day(day) <= moment:
        same_day |= Q(operation_date=day, fact_at__isnull=True)
    return Q(operation_date__lt=day) | same_day


def base_stock(tank_ids, policy) -> dict:
    """``{(tank_id, owner_id): kg}`` of the base of the register (module doc)."""
    ids = sorted({tank_id for tank_id in tank_ids if tank_id is not None})
    if not ids:
        return {}
    from ..stock import SIGNED_KG

    condition = Q(kind__in=BASE_KINDS) | Q(kind=TM.KIND_REVERSAL, reverses__kind__in=BASE_KINDS)
    start = policy.sian_registry_start_date
    if start is not None:
        moment = start_of(start)
        condition |= (Q(moved_at__lt=moment) & ~Q(kind=TM.KIND_REVERSAL)) | Q(kind=TM.KIND_REVERSAL, reverses__moved_at__lt=moment)
    rows = (
        TM.objects.filter(storage_tank_id__in=ids).filter(condition).order_by()
        .values("storage_tank_id", "owner_id").annotate(kg=Sum(SIGNED_KG))
    )
    return {(row["storage_tank_id"], row["owner_id"]): quantize(row["kg"] or ZERO) for row in rows}


def effective(rows) -> list:
    """The effective line of each source key among ``rows``: the highest revision, unless it is a
    cancellation (the key then moves nothing)."""
    best = {}
    for row in rows:
        current = best.get(row.source_key)
        if current is None or row.revision > current.revision:
            best[row.source_key] = row
    return [row for row in best.values() if row.action != CANCEL]


def candidate_rows(tank_ids, *, statuses, include_ids=(), exclude_keys=(), until=None, at=None):
    """The rows of the tanks ``tank_ids`` (as ``tank`` or ``tank_to``) in ``statuses`` or among
    ``include_ids``, without the source keys ``exclude_keys``, up to the date ``until`` (its moment ``at``)."""
    ids = sorted({tank_id for tank_id in tank_ids if tank_id is not None})
    if not ids:
        return []
    queryset = (
        SianOperation.objects.filter(Q(tank_id__in=ids) | Q(tank_to_id__in=ids))
        .filter(Q(status__in=statuses) | Q(pk__in=list(include_ids)))
        .select_related("code")
    )
    if exclude_keys:
        queryset = queryset.exclude(source_key__in=list(exclude_keys))
    if until is not None:
        queryset = queryset.filter(up_to(until, at or end_of_day(until)))
    return list(queryset)


def lot_rows(run_ids, *, statuses, include_ids=()) -> list:
    """The rows of the lots ``run_ids`` with a packaging line (a lot bottled before the register has no stock there),
    in ``statuses`` or among ``include_ids``."""
    ids = sorted({run_id for run_id in run_ids if run_id is not None})
    packaged = set(SianOperation.objects.filter(bottling_run_id__in=ids, code__code__in=PACKAGING_CODES)
                   .exclude(status=CANCELLED).values_list("bottling_run_id", flat=True))
    if not packaged:
        return []
    return list(SianOperation.objects.filter(bottling_run_id__in=packaged).filter(Q(status__in=statuses) | Q(pk__in=list(include_ids)))
                .select_related("code"))


class Simulation:
    """The lines applied in order on the base (module doc). ``violations``: ``[{line_id, kind,
    tank_id, owner_id, category, available_kg, required_kg, categories}]``, ``kind``
    ``negative`` (more out than in the stock) or ``category`` (an unload of a category the stock
    does not have, while it has another one and no base)."""

    def __init__(self, base):
        self.pools = dict(base)
        self.buckets = defaultdict(lambda: defaultdict(lambda: ZERO))
        self.violations = []
        self.touched = defaultdict(set)  # (tank, owner) -> ids of the lines that moved it

    def present(self, tank_id, owner_id) -> dict:
        """``{category: kg}`` with a positive stock in (tank, owner)."""
        return {category: kg for category, kg in self.buckets[(tank_id, owner_id)].items() if kg > 0}

    def apply(self, line, moves=None):
        """``moves`` (``effects`` by default): ``[(key, owner, category, signed quantity)]``."""
        for tank_id, owner_id, category, kg in effects(line) if moves is None else moves:
            key = (tank_id, owner_id)
            self.touched[key].add(line.id)
            bucket = self.buckets[key]
            if kg > 0:
                bucket[category] += kg
                continue
            need = -kg
            have = max(bucket[category], ZERO)
            pool = self.pools.get(key, ZERO)
            others = {name: value for name, value in self.present(*key).items() if name != category}
            if have <= 0 and pool <= 0 and others:
                self.violations.append({
                    "line_id": line.id, "kind": "category", "tank_id": tank_id, "owner_id": owner_id, "category": category,
                    "categories": sorted(others),
                })
            available = have + max(pool, ZERO)
            if need > available:
                self.violations.append({
                    "line_id": line.id, "kind": "negative", "tank_id": tank_id, "owner_id": owner_id, "category": category,
                    "available_kg": quantize(available), "required_kg": quantize(need),
                })
            take = min(need, have)
            bucket[category] -= take
            self.pools[key] = pool - (need - take)

    def run(self, lines):
        for line in sorted(lines, key=order_key):
            self.apply(line)
        return self


def lot_violations(rows) -> list:
    """``rows`` applied on the stock of their lots, which start from nothing (their packaging loads them): the
    ``violations`` of ``Simulation``, with ``bottling_run_id`` and the litres."""
    simulation = Simulation({})
    for line in sorted(rows, key=order_key):
        simulation.apply(line, moves=[(run_id, None, category, liters) for run_id, category, liters in lot_effects(line)])
    names = {"tank_id": "bottling_run_id", "available_kg": "available_liters", "required_kg": "required_liters"}
    return [{names.get(key, key): value for key, value in violation.items() if key != "owner_id"}
            for violation in simulation.violations]


def derived_category(tank_id, owner_id, *, on, at=None, exclude_key, policy) -> str:
    """The category of the stock of (tank, owner) in the register at the moment ``at`` of the day ``on``
    (its end by default), before the line of ``exclude_key``: the one with the most kg among every live line
    (drafts included, so a T6 drafted after its T0B takes the T0B's), "" when the register has none (the base only)."""
    from . import OPEN_STATUSES, SENT_STATUSES

    rows = candidate_rows([tank_id], statuses=OPEN_STATUSES + SENT_STATUSES, exclude_keys=[exclude_key], until=on, at=at)
    simulation = Simulation(base_stock([tank_id], policy)).run(effective(rows))
    present = simulation.present(tank_id, owner_id)
    if not present:
        return ""
    return sorted(present.items(), key=lambda item: (-item[1], item[0]))[0][0]


def owner_balance_after(movement) -> Decimal:
    """The kg of the movement's owner in its tank right after it (the movements up to it)."""
    from ..stock import SIGNED_KG

    queryset = TM.objects.filter(storage_tank_id=movement.storage_tank_id)
    queryset = queryset.filter(owner__isnull=True) if movement.owner_id is None else queryset.filter(owner_id=movement.owner_id)
    queryset = queryset.filter(Q(moved_at__lt=movement.moved_at) | Q(moved_at=movement.moved_at, id__lte=movement.id))
    return quantize(queryset.order_by().aggregate(total=Sum(SIGNED_KG))["total"] or ZERO)
