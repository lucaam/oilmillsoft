"""The register view of the stock (docs/specs/amministrazione-parere-ondata-f.md §2, check
``stock_non_negative``): what the SIAN would see of each (tank, owner, category).

- **Base**: the stock of each (tank, owner) at ``sian_registry_start_date`` from the tank
  movements, opening balances (``opening_balance``) and ``legacy`` rows included at any date
  (they have no draft: they are the base of the register). It has no category: an unload draws
  from its own category first, then from the base.
- **Lines**: the effective revision of each source key (the highest among the candidate rows,
  nothing when it is a ``cancel``), applied in the order (operation date, ``registration_seq``,
  id); a line without a progressive yet (a draft of the request) comes after the numbered ones
  of its day.

A line moves the stock by its code: a load (T0B, C4, SS) adds its kg to (tank, owner, category);
an unload (T6, TP1, SP, TL...) takes them; a transfer (T12, T16, M1, M2) takes them from ``tank``
and adds them to ``tank_to`` with ``category_end``; a change (T10/O0 a classification, T11/O1 a
change of category, T11/N a change of origin) moves them from ``category`` to ``category_end``
in the same tank, so the unloads after a classification draw from the new category. T0A (given
back at once), T9 (packaged oil) and the generic Z move nothing here; an X (wave H, WH-E: packaged oil
of the mill emptied back to bulk) loads its kg into the tank with ``category_end``. ``owner`` is the customer,
None the mill.
"""

from collections import defaultdict
from decimal import Decimal

from django.db.models import Q, Sum

from ...models import SianOperation, TankMovement
from . import CANCEL, CHANGE_CODES, LOAD_CODES, TRANSFER_CODES, UNLOAD_CODES, ZERO, quantize

TM = TankMovement
BASE_KINDS = (TM.KIND_OPENING_BALANCE, TM.KIND_LEGACY)


def code_of(line) -> str:
    """The code string of ``line`` ("" without a code: a draft whose code is still to choose)."""
    return line.code.code if line.code_id else ""


def line_owner(line):
    """Whose oil a line moves: the customer of a third-party line, the mill (None) for the others. WH-P:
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
        # wave H (WH-E): the packaged oil emptied back to bulk loads the tank with its category at the end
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


def order_key(line):
    seq = line.registration_seq
    return (line.operation_date, 0 if seq is not None else 1, seq or 0, line.id or 0)


def base_stock(tank_ids, policy) -> dict:
    """``{(tank_id, owner_id): kg}`` of the base of the register (module doc)."""
    ids = sorted({tank_id for tank_id in tank_ids if tank_id is not None})
    if not ids:
        return {}
    from ..stock import SIGNED_KG, start_of  # services.stock imports the hooks, which import this package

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


def candidate_rows(tank_ids, *, statuses, include_ids=(), exclude_keys=(), until=None):
    """The rows of the tanks ``tank_ids`` (as ``tank`` or ``tank_to``) in ``statuses`` or among
    ``include_ids``, without the source keys ``exclude_keys``, up to the date ``until``."""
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
        queryset = queryset.filter(operation_date__lte=until)
    return list(queryset)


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

    def apply(self, line):
        for tank_id, owner_id, category, kg in effects(line):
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


def derived_category(tank_id, owner_id, *, on, exclude_key, policy) -> str:
    """The category of the stock of (tank, owner) in the register on the day ``on``, before the
    line of ``exclude_key``: the one with the most kg among every live line (drafts included, so a
    T6 drafted after its T0B takes the T0B's), "" when the register has none (the base only)."""
    from . import OPEN_STATUSES, SENT_STATUSES

    rows = candidate_rows([tank_id], statuses=OPEN_STATUSES + SENT_STATUSES, exclude_keys=[exclude_key], until=on)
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
