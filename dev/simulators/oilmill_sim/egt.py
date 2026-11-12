"""EGT weight indicator frames (RALL, 83 characters), as a platform scale streams them to the
socket reader (apps/backend/oilmill/socket_reader_service.py, profile "RALL")::

    ST,1,     412.5kg,         0.0kg,1,  298.0kg,  298.0kg,000,000,000,007,000000004711

    stability (ST stable, US moving), scale number, gross + unit, tare + unit, platform,
    last totalised net and gross + unit, state, key counter, last key, total counter, alibi

The alibi is the id of the last record of the indicator's alibi memory: it changes only on a
print, so consecutive loads share it (the reader references weighings by capture time).

A load is streamed like a real indicator does: rising and unstable while the pallet is put
down, a few seconds stable, unstable again while it is taken away, then stable at zero. The
reader captures the first stable frame above its zero band and re-arms only after a stable
frame below it, so every load gives exactly one weighing.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from random import Random

RALL_LENGTH = 83
DIVISION = Decimal("0.5")  # kg: display step of a 1500 kg platform

# What is put on the platform: crates, sacks and bins of olives.
LOAD_MIN_KG, LOAD_MODE_KG, LOAD_MAX_KG = 30.0, 260.0, 950.0
PRESET_TARE_SHARE = 0.2  # loads weighed with a tare set on the indicator (a pallet)
PRESET_TARES_KG = (12.0, 18.0, 25.0)


@dataclass(frozen=True)
class Load:
    gross_kg: Decimal
    tare_kg: Decimal = Decimal("0.0")


@dataclass
class IndicatorState:
    """Counters the indicator carries in every frame (updated after each load)."""

    scale_number: int = 1
    last_net_kg: Decimal = Decimal("0.0")
    last_gross_kg: Decimal = Decimal("0.0")
    total_counter: int = 0
    alibi: int = 4711


def on_division(value: float | Decimal) -> Decimal:
    steps = (Decimal(str(value)) / DIVISION).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    return (steps * DIVISION).quantize(Decimal("0.1"))


def random_load(rng: Random) -> Load:
    gross = on_division(rng.triangular(LOAD_MIN_KG, LOAD_MAX_KG, LOAD_MODE_KG))
    if rng.random() < PRESET_TARE_SHARE:
        return Load(gross, on_division(rng.choice(PRESET_TARES_KG)))
    return Load(gross)


def rall_frame(state: IndicatorState, *, stable: bool, gross_kg: Decimal, tare_kg: Decimal = Decimal("0.0")) -> str:
    frame = (
        f"{'ST' if stable else 'US'},{state.scale_number:1d},"
        f"{Decimal(gross_kg):10.1f}kg,{Decimal(tare_kg):12.1f}kg,1,"
        f"{state.last_net_kg:7.1f}kg,{state.last_gross_kg:7.1f}kg,"
        f"000,000,000,{state.total_counter % 1000:03d},{state.alibi:012d}"
    )
    if len(frame) != RALL_LENGTH:
        raise ValueError(f"RALL frame of {len(frame)} characters: {frame!r}")
    return frame


def zero_frames(state: IndicatorState, count: int) -> Iterator[str]:
    for _ in range(count):
        yield rall_frame(state, stable=True, gross_kg=Decimal("0.0"))


PHASE_RISING, PHASE_STABLE, PHASE_UNLOADING, PHASE_EMPTY = "rising", "stable", "unloading", "empty"


def load_frames(rng: Random, state: IndicatorState, load: Load, *, hz: float) -> Iterator[tuple[str, str]]:
    """(phase, frame) of one load at ``hz`` frames per second, from the empty platform back to
    the empty platform. ``state`` is updated (totals, counter) once the load is stable."""
    def frames(seconds: float) -> int:
        return max(1, round(seconds * hz))

    target = Decimal(load.gross_kg)
    tare = Decimal(load.tare_kg)
    rising = frames(rng.uniform(1.5, 3.0))
    for index in range(1, rising + 1):  # put down: climbs past the weight and swings around it
        progress = index / rising
        swing = 1 + (0.06 * (1 - progress) * (1 if index % 2 else -1))
        yield PHASE_RISING, rall_frame(state, stable=False, gross_kg=on_division(float(target) * progress * swing), tare_kg=tare)
    yield PHASE_RISING, rall_frame(state, stable=False, gross_kg=target + DIVISION, tare_kg=tare)

    for _ in range(frames(rng.uniform(3.0, 6.0))):  # the operator reads the display
        yield PHASE_STABLE, rall_frame(state, stable=True, gross_kg=target, tare_kg=tare)
    state.last_gross_kg, state.last_net_kg = target, target - tare
    state.total_counter += 1

    unloading = frames(rng.uniform(1.0, 2.0))
    for index in range(1, unloading + 1):  # taken away
        yield PHASE_UNLOADING, rall_frame(state, stable=False, gross_kg=on_division(float(target) * (1 - index / unloading)))
    for frame in zero_frames(state, frames(1.0)):
        yield PHASE_EMPTY, frame
