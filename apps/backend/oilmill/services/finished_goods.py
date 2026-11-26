"""The stock of the mill's finished product: the packages of its own lots, per lot and format, in
units (wave H, H0-11; docs/specs/parere-ondata-h.md §4.2 point 8). **Owner: WH-E**; WH-R sells from it.

Written by H0 with the final signatures: the **read helpers** and the **lock** are complete (they read
``FinishedGoodsMovement``, empty until WH-E writes it), the writers are placeholders.

- ``lock_runs(*run_ids) -> dict``: the lots (``BottlingRun``) locked by increasing id: the lock under
  which every movement of a lot is written and its stock checked (``lot_stock_negative``). In the
  order of §1.4 a sale locks its customer first (FOR NO KEY UPDATE), then the lots, then the tank
  of an emptying;
- ``units_in_stock(run_id, format_id=None, *, include_quarantine=False) -> int``: the units of a lot
  (of one format, or all), Σ units × direction; the returns in quarantine are not available stock
  unless ``include_quarantine``;
- ``stock_by_format(run_id, *, include_quarantine=False) -> {format_id: units}``;
- ``available(run_id, format_id) -> int``: what a sale may take (the stock not in quarantine,
  never below zero);
- ``liters_of(units, capacity_liters) -> Decimal``: units × capacity at the cent (HALF_UP), as the
  bottling run's lines;
- writers (placeholders, None): ``record_production(run, *, actor)`` (the units of a lot of the
  mill, L or L1), ``record_movement(run, format, *, kind, units, occurred_at, actor, delivery_note=None,
  quarantine=False, reason="")`` (wholesale, gift, shop transfer, retail sale, return, emptying,
  breakage; its SIAN line ``fg_movement:<id>`` or ``ddt:<id>:run:<id>``), ``reverse_movement(movement_id,
  data, *, actor)``.

Never a customer's name in the audit or the events: ids, lots, formats, units and litres.
"""

from decimal import ROUND_HALF_UP, Decimal

from django.db.models import F, IntegerField, Sum

from ..models import BottlingRun, FinishedGoodsMovement

CENT = Decimal("0.01")
FGM = FinishedGoodsMovement


def lock_runs(*run_ids) -> dict:
    """``{id: BottlingRun}`` of the lots ``run_ids`` locked by increasing id."""
    ids = sorted({run_id for run_id in run_ids if run_id is not None})
    if not ids:
        return {}
    return {run.id: run for run in BottlingRun.objects.select_for_update(of=("self",)).filter(pk__in=ids).order_by("id")}


def _movements(run_id, *, include_quarantine):
    queryset = FGM.objects.filter(run_id=run_id)
    if not include_quarantine:
        queryset = queryset.filter(quarantine=False)
    return queryset


def stock_by_format(run_id, *, include_quarantine=False) -> dict:
    """``{format_id: units}`` of the lot (formats with movements only)."""
    rows = (_movements(run_id, include_quarantine=include_quarantine).order_by().values("format_id")
            .annotate(units=Sum(F("units") * F("direction"), output_field=IntegerField())))
    return {row["format_id"]: int(row["units"] or 0) for row in rows}


def units_in_stock(run_id, format_id=None, *, include_quarantine=False) -> int:
    """The units of the lot, of ``format_id`` or of every format."""
    stock = stock_by_format(run_id, include_quarantine=include_quarantine)
    if format_id is not None:
        return stock.get(format_id, 0)
    return sum(stock.values())


def available(run_id, format_id) -> int:
    """The units of a lot and format a sale may take: its stock out of quarantine, never below zero."""
    return max(units_in_stock(run_id, format_id), 0)


def liters_of(units, capacity_liters) -> Decimal:
    """``units`` × ``capacity_liters`` at the cent (the litres of a movement)."""
    return (Decimal(units) * Decimal(capacity_liters)).quantize(CENT, rounding=ROUND_HALF_UP)


def record_production(run, *, actor):
    """Placeholder (owner: WH-E): no movement."""
    return None


def record_movement(run, format, *, kind, units, occurred_at, actor, delivery_note=None, quarantine=False, reason=""):
    """Placeholder (owner: WH-E; WH-R the counter sales and returns): no movement."""
    return None


def reverse_movement(movement_id, data, *, actor):
    """Placeholder (owner: WH-E): nothing reversed."""
    return None
