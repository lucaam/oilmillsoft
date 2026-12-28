"""Oil of a milling in kilograms and litres (F1, docs/specs/fase-2-funzioni-competitor.md).

Kilograms are the legal unit (SIAN registry). The operator measures one unit; the other comes
from the density configured *at the time of the recording*, which the batch keeps
(``oil_density_kg_per_l``): changing the configuration never recomputes a recorded batch.

- One measured quantity per recording: ``oil_kg`` or ``oil_liters``; both is an error. The
  legacy ``oil_yield_l_per_kg`` alone still gives the litres (yield x olives).
- kg = L x density and L = kg / density, quantized to 0.01 HALF_UP.
- Yield % = oil kg / olives kg x 100 (2 decimals, computed, not stored); ``oil_yield_l_per_kg``
  (litres per kg of olives, 3 decimals) stays updated for older clients.
- 0 means "no oil": litres 0, and kilos, density, unit and yield cleared (the undo of a first
  entry sends the previous 0.00).

Used by the queue service (``record_oil``, ``transition`` to completed, ``advance``): the
views only parse the request with ``parse_inputs``.
"""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from .common import CENT, text

L_PER_KG = Decimal("0.001")
DENSITY_STEP = Decimal("0.0001")
DEFAULT_DENSITY = Decimal("0.9160")  # kg/L at 15-20 °C, guida SIAN v6 §8.17
MIN_DENSITY = Decimal("0.8500")
MAX_DENSITY = Decimal("0.9500")
MAX_QUANTITY = Decimal("99999999.99")  # MillingBatch.oil_kg / oil_liters: Decimal(10, 2)
MAX_YIELD_L_PER_KG = Decimal("999.999")  # MillingBatch.oil_yield_l_per_kg: Decimal(6, 3)

UNIT_KG = "kg"
UNIT_LITERS = "l"

FIELDS = ("oil_kg", "oil_liters", "oil_density_kg_per_l", "oil_measured_unit", "oil_yield_l_per_kg")


class OilError(ValueError):
    """Invalid oil input (a 400 for the API); the message is user-facing."""


@dataclass(frozen=True)
class OilQuantity:
    """One recording in both units. ``unit`` is the unit measured, "" for no oil (then the
    kilos and the density are None and the litres 0)."""

    oil_kg: Decimal | None
    oil_liters: Decimal
    density: Decimal | None
    unit: str

    @property
    def is_empty(self) -> bool:
        return self.unit == ""


NO_OIL = OilQuantity(oil_kg=None, oil_liters=Decimal("0.00"), density=None, unit="")


def _quantize(value: Decimal, quantum: Decimal) -> Decimal:
    return value.quantize(quantum, rounding=ROUND_HALF_UP)


def parse_decimal(value, field_name, quantum=CENT, max_value=MAX_QUANTITY):
    """An optional user number: None when absent, otherwise >= 0, quantized like its column
    and within it (OilError otherwise)."""
    if value in (None, ""):
        return None
    if isinstance(value, bool):
        raise OilError(f"{field_name} deve essere un numero.")
    try:
        number = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        raise OilError(f"{field_name} deve essere un numero.") from None
    if not number.is_finite() or number < 0:
        raise OilError(f"{field_name} deve essere un numero maggiore o uguale a zero.")
    try:
        number = _quantize(number, quantum)
    except InvalidOperation:  # more digits than the decimal context (e.g. 1e30): far too big
        raise OilError(f"{field_name} supera il valore massimo consentito ({max_value}).") from None
    if number > max_value:
        raise OilError(f"{field_name} supera il valore massimo consentito ({max_value}).")
    return number


def parse_inputs(data):
    """The oil of a request body: ``{"oil_kg", "oil_liters", "oil_yield"}`` (None when absent).
    Kilos and litres together are refused: one measured quantity per recording."""
    oil_kg = parse_decimal(data.get("oil_kg"), "oil_kg")
    oil_liters = parse_decimal(data.get("oil_liters"), "oil_liters")
    oil_yield = parse_decimal(data.get("oil_yield_l_per_kg"), "oil_yield_l_per_kg", L_PER_KG, MAX_YIELD_L_PER_KG)
    if oil_kg is not None and oil_liters is not None:
        raise OilError("Indica l'olio in kg oppure in litri, non entrambi.")
    return {"oil_kg": oil_kg, "oil_liters": oil_liters, "oil_yield": oil_yield}


def has_input(inputs) -> bool:
    return any(inputs.get(key) is not None for key in ("oil_kg", "oil_liters", "oil_yield"))


def configured_density(config=None) -> Decimal:
    """The density in force (AppConfiguration), the default when unset or out of range."""
    if config is None:
        from ..models import AppConfiguration

        config = AppConfiguration.get_current()
    density = config.oil_density_kg_per_l
    if density is None or not (MIN_DENSITY <= Decimal(density) <= MAX_DENSITY):
        return DEFAULT_DENSITY
    return Decimal(density)


def normalize(*, oil_kg=None, oil_liters=None, density=None):
    """Both units of one measured quantity (``oil_kg`` or ``oil_liters``) through ``density``
    (default: the configured one). None when neither is given; NO_OIL for 0."""
    if oil_kg is not None and oil_liters is not None:
        raise OilError("Indica l'olio in kg oppure in litri, non entrambi.")
    if oil_kg is None and oil_liters is None:
        return None
    measured = Decimal(oil_kg if oil_kg is not None else oil_liters)
    if not measured.is_finite() or measured < 0:
        raise OilError("La quantità di olio deve essere un numero maggiore o uguale a zero.")
    if measured == 0:
        return NO_OIL
    density = Decimal(density) if density is not None else configured_density()
    if oil_kg is not None:
        kg = _quantize(measured, CENT)
        liters = _quantize(kg / density, CENT)
        unit = UNIT_KG
    else:
        liters = _quantize(measured, CENT)
        kg = _quantize(liters * density, CENT)
        unit = UNIT_LITERS
    if kg > MAX_QUANTITY or liters > MAX_QUANTITY:
        raise OilError(f"La quantità di olio supera il valore massimo consentito ({MAX_QUANTITY}).")
    return OilQuantity(oil_kg=kg, oil_liters=liters, density=_quantize(density, DENSITY_STEP), unit=unit)


def yield_percent(oil_kg, olives_kg):
    """Oil kg per 100 kg of olives (2 decimals, HALF_UP); None without oil or olives."""
    if oil_kg is None or not olives_kg:
        return None
    oil_kg, olives_kg = Decimal(oil_kg), Decimal(olives_kg)
    if oil_kg <= 0 or olives_kg <= 0:
        return None
    return _quantize(oil_kg / olives_kg * 100, CENT)


def yield_warnings(oil_kg, olives_kg, config=None) -> list:
    """``[yield_out_of_range]`` when the yield % is outside the configured bounds, else []."""
    percent = yield_percent(oil_kg, olives_kg)
    if percent is None:
        return []
    if config is None:
        from ..models import AppConfiguration

        config = AppConfiguration.get_current()
    low, high = config.yield_warning_min_percent, config.yield_warning_max_percent
    if (low is None or percent >= low) and (high is None or percent <= high):
        return []
    return [{"code": "yield_out_of_range", "yield_percent": str(percent), "min_percent": text(low), "max_percent": text(high)}]


def liters_per_kg(oil_liters, olives_kg):
    """Litres per kg of olives (3 decimals), the yield older clients show; None without oil."""
    if not oil_liters or not olives_kg or Decimal(olives_kg) <= 0:
        return None
    value = _quantize(Decimal(oil_liters) / Decimal(olives_kg), L_PER_KG)
    if value > MAX_YIELD_L_PER_KG:  # a typo (e.g. litres for grams): never a database error
        raise OilError("L'olio indicato è sproporzionato rispetto ai kg di olive della partita.")
    return value


def apply(batch, quantity, olives_kg):
    """Write ``quantity`` (an OilQuantity) on ``batch``, unsaved; returns the fields to save."""
    batch.oil_kg = quantity.oil_kg
    batch.oil_liters = quantity.oil_liters
    batch.oil_density_kg_per_l = quantity.density
    batch.oil_measured_unit = quantity.unit
    batch.oil_yield_l_per_kg = liters_per_kg(quantity.oil_liters, olives_kg)
    return list(FIELDS)


def record(batch, *, olives_kg, oil_kg=None, oil_liters=None, oil_yield=None, density=None):
    """Apply one recording to ``batch`` (unsaved) and return the fields to save ([] when
    nothing was given). A measured quantity wins over the legacy yield; a yield alone gives
    the litres from the partita's olives, measured as litres."""
    if oil_kg is not None or oil_liters is not None:
        return apply(batch, normalize(oil_kg=oil_kg, oil_liters=oil_liters, density=density), olives_kg)
    if oil_yield is None:
        return []
    if not olives_kg or Decimal(olives_kg) <= 0:
        # no olives to apply the yield to: the yield alone is kept, as before Phase 2
        batch.oil_yield_l_per_kg = oil_yield
        return ["oil_yield_l_per_kg"]
    liters = _quantize(Decimal(oil_yield) * Decimal(olives_kg), CENT)
    fields = apply(batch, normalize(oil_liters=liters, density=density), olives_kg)
    if liters > 0:
        batch.oil_yield_l_per_kg = oil_yield  # as given, not recomputed from the rounded litres
    return fields


def snapshot(batch) -> dict:
    """The oil of a batch as decimal strings (audit before/after, API payloads)."""

    def text(value):
        return None if value is None else str(value)

    return {
        "oil_kg": text(batch.oil_kg),
        "oil_liters": text(batch.oil_liters),
        "oil_density_kg_per_l": text(batch.oil_density_kg_per_l),
        "oil_measured_unit": batch.oil_measured_unit or "",
        "oil_yield_l_per_kg": text(batch.oil_yield_l_per_kg),
    }
