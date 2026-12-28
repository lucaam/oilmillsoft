"""The vegetation water of the mill: its containers, the production of the millings, the exits and
the age of what is stored (WG-S, wave G; docs/specs/parere-ondata-g.md §2.3, §2.5-§2.6; L. 574/1996
art. 6). Volumes in m³ with 3 decimals, HALF_UP.

**Containers** (``create_container``, ``update_container``): code, name, volume, the comune
(ISTAT), the details of the storage notice to the mayor; one ``is_default`` at most (choosing
another one moves it), deactivated, never deleted.

**Production of a milling** (``on_milling_completed``, from services.pomace in the queue's
transaction): into the default container, estimated ``olives_kg / 1000 × ratio`` (the line's
``vegetation_water_m3_per_t``, else ``pomace.ESTIMATES`` by extraction system; S-07: three phases,
1.000 m³/t, 2 000 kg → 2.000 m³). Without a ratio or a default container nothing is recorded (the
warnings ``water_estimate_missing``, ``water_container_missing``). The measure prevails: a
``production`` recorded by hand with ``measured`` for the milling reverses its estimate.
``on_milling_reopened``: the rows of the milling are deleted (as services.pomace does), unless the
water is already gone from the container (then they stay, logged).

**Movements** (``record_movement``): a measured ``production`` of a milling, a ``waste_exit``
(EER, FIR number and the FIR in the protected archive: 400 ``fir_required``; the counterparty, the
carrier and the transport document), a ``loss`` and an ``opening_balance`` with a reason;
``transfer`` between two containers; the ``spreading`` movements are services.spreading's. The
physical stock of a container never goes below zero, at the moment of a movement nor at any later
one (``check_timeline``, under the container's row lock: 409 ``stock_negative`` with the moment
``at``; a backdated exit cannot take water that arrived after it, nor a reversal or a reopened
milling take away water already used later; the backend review, #5); above its volume a warning
(``container_over_volume``), and a container without the storage notice to the mayor that
receives water warns ``storage_notice_missing`` (art. 6: the storage is notified beforehand; the
domain review, S-6). A measured production of a milling is dated, by default, the completion of
the milling (its estimate's moment). ``reverse_movement`` (policy ``stock_adjustment_roles``, the
view's): once, never a reversal, never the estimate of a milling (reopen it) nor a spreading (void
the event); a transfer is reversed whole.

**Age** (``ages``): FIFO over every container in time order (``order_key``: within a moment the
water that arrives first, then what leaves, the arrival of a transfer after its departure; a
transfer carries the dates of the water it moves; a movement and its reversal are left out): the
oldest water still in a container and its age in days. ``av_storage_warning_days`` (25) warns
(``av_storage_warning``), beyond the storage limit (the rule set's ``storage_max_days``, never
above ``AV_STORAGE_MAX_DAYS``, 30) the reconciliation item ``AV_STORAGE_OVER_30_DAYS`` opens
(services.spreading.detect_items; S-11). Nothing is blocked: the time passes anyway.

Lock order: the containers by id, then the reconciliation items, the SIAN lines (none: the water
has no SIAN line). Audits ``vegetation_water.*`` with ids, m³ and codes only (never the
counterparty or the carrier); ``pomace.updated`` to the staff after the commit.
"""

import logging
import re
from collections import defaultdict, deque
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Case, DecimalField, F, Sum, Value, When
from django.db.models.functions import Coalesce
from django.utils import timezone

from ..models import (
    AdminPolicy,
    Campaign,
    MillingBatch,
    ProcessingLine,
    ProtectedFile,
    VegetationWaterContainer,
    VegetationWaterMovement,
)
from . import thresholds
from .audit import record as audit
from .common import as_id, local_day, user_or_none
from .pomace import (
    ESTIMATES,
    PomaceError,
    clean_reason,
    m3,
    m3_text,
    parse_day,
    parse_decimal,
    parse_moment,
    publish,
    store_file,
    text_field,
    waste_form,
)

logger = logging.getLogger(__name__)

VWM = VegetationWaterMovement
ZERO = Decimal("0.000")
M3_MAX = Decimal("9999999.999")  # VegetationWaterMovement.m3 (10, 3)
DEFAULT_STORAGE_MAX_DAYS = 30
COMUNE_PATTERN = re.compile(r"^\d{6}$")
CODE_MAX = 16
NAME_MAX = 80
MANUAL_KINDS = (VWM.KIND_PRODUCTION, VWM.KIND_WASTE_EXIT, VWM.KIND_LOSS, VWM.KIND_OPENING_BALANCE)
IN_KINDS = (VWM.KIND_PRODUCTION, VWM.KIND_TRANSFER_IN, VWM.KIND_OPENING_BALANCE)
REASON_KINDS = (VWM.KIND_LOSS, VWM.KIND_OPENING_BALANCE)
SIGNED_M3 = Case(When(direction=VWM.DIRECTION_OUT, then=-F("m3")), default=F("m3"),
                 output_field=DecimalField(max_digits=14, decimal_places=3))


def parse_m3(value, field="m3", **options):
    return parse_decimal(value, field, places=3, maximum=M3_MAX, **options)


# --- stock and locks ----------------------------------------------------------------------------


def stock(container_id, *, until=None) -> Decimal:
    queryset = VWM.objects.filter(container_id=container_id)
    if until is not None:
        queryset = queryset.filter(occurred_at__lte=until)
    total = queryset.order_by().aggregate(total=Coalesce(Sum(SIGNED_M3), Value(ZERO)))["total"]
    return m3(total or ZERO)


def stocks() -> dict:
    rows = VWM.objects.order_by().values("container_id").annotate(total=Sum(SIGNED_M3))
    return {row["container_id"]: m3(row["total"] or ZERO) for row in rows}


def lock_containers(ids) -> dict:
    """The containers ``ids`` locked by increasing id: ``{id: container}``."""
    ids = sorted({pk for pk in ids if pk is not None})
    return {row.id: row for row in VegetationWaterContainer.objects.select_for_update().filter(pk__in=ids).order_by("id")}


def _locked(container_id, field="container_id"):
    pk = as_id(container_id)
    container = lock_containers([pk]).get(pk) if pk else None
    if container is None:
        raise PomaceError(400, "invalid_container", "Contenitore non trovato.", field=field)
    return container


def order_key(kind, direction, occurred_at, movement_id):
    """The order of the movements in time, shared by ``ages`` and ``check_timeline``: by moment;
    within a moment the water that arrives first, then what leaves, the arrival of a transfer last
    (after its own departure, whose dates it carries)."""
    rank = 2 if kind == VWM.KIND_TRANSFER_IN else (0 if direction == VWM.DIRECTION_IN else 1)
    return (occurred_at, rank, movement_id)


def live_rows(container_id=None) -> list:
    """The movements that count in time (of ``container_id``, else all): never a reversal nor a
    movement reversed. ``(id, container_id, kind, direction, m3, occurred_at, pair_id)``."""
    queryset = VWM.objects.all() if container_id is None else VWM.objects.filter(container_id=container_id)
    rows = list(queryset.order_by().values_list("id", "container_id", "kind", "direction", "m3", "occurred_at", "pair_id",
                                                "reverses_id"))
    reversed_ids = {row[7] for row in rows if row[7] is not None}
    return [row[:7] for row in rows if row[2] != VWM.KIND_REVERSAL and row[0] not in reversed_ids]


NEW_ID = 2 ** 62  # the movements about to be recorded come after every recorded one of their moment


def check_timeline(container, *, add=(), without=()):
    """409 ``stock_negative`` when the water of ``container`` would go below zero at the first
    changed moment or at any later one: ``add`` the movements about to be recorded ``(kind,
    direction, m3, occurred_at)``, ``without`` the ids of the movements about to be reversed or
    deleted. Over the live movements (``live_rows``) in time order (``order_key``), as ``ages``
    reads them: what it allows, the FIFO always finds. The error names the moment of the lowest
    stock (``at``, ``day``), the water the change takes away (``required_m3``: the outs added and
    the ins removed, less the ins added), what it could take (``available_m3``) and the
    ``shortfall_m3``. The caller holds the container's lock."""
    without = set(without)
    rows, changed, required = [], [], ZERO
    for pk, _container, kind, direction, amount, occurred_at, _pair in live_rows(container.pk):
        key = order_key(kind, direction, occurred_at, pk)
        if pk in without:
            changed.append(key)
            required += amount if direction == VWM.DIRECTION_IN else ZERO
            continue
        rows.append((key, amount * direction))
    for index, (kind, direction, amount, occurred_at) in enumerate(add):
        key = order_key(kind, direction, occurred_at, NEW_ID + index)
        changed.append(key)
        required -= amount * direction
        rows.append((key, amount * direction))
    if not changed:
        return
    first = min(changed)
    running, lowest = ZERO, None
    for key, signed in sorted(rows):
        running += signed
        if key >= first and running < 0 and (lowest is None or running < lowest[1]):
            lowest = (key, running)
    if lowest is None:
        return
    required = m3(max(required, ZERO))
    shortfall = m3(-lowest[1])
    available = m3(max(required - shortfall, ZERO))
    moment = timezone.localtime(lowest[0][0])
    raise PomaceError(409, "stock_negative",
                      f"Il contenitore {container.code} resterebbe senz'acqua il {moment:%d/%m/%Y %H:%M}: mancano "
                      f"{m3_text(shortfall)} m³.",
                      container_id=container.pk, available_m3=m3_text(available), required_m3=m3_text(required),
                      shortfall_m3=m3_text(shortfall), at=moment.isoformat(), day=moment.date().isoformat())


def check_stock(container, amount, *, at=None, kind=VWM.KIND_LOSS):
    """409 ``stock_negative`` unless ``container`` has ``amount`` m³ at the moment ``at`` (default
    now) and keeps it at every later moment (``check_timeline``)."""
    check_timeline(container, add=[(kind, VWM.DIRECTION_OUT, amount, at or timezone.now())])


def volume_warning(container):
    current = stock(container.pk)
    if current > container.volume_m3:
        return [{"code": "container_over_volume", "severity": "warning", "container_id": container.pk,
                 "stock_m3": m3_text(current), "volume_m3": m3_text(container.volume_m3)}]
    return []


def storage_notice_warning(container):
    """``storage_notice_missing``: a container receives water without the storage notified to the
    mayor (L. 574/1996 art. 6, "previa comunicazione al sindaco"; the domain review, S-6)."""
    if (container.storage_notice_ref or "").strip():
        return []
    return [{"code": "storage_notice_missing", "severity": "warning", "container_id": container.pk}]


def inflow_warnings(container):
    return volume_warning(container) + storage_notice_warning(container)


def _audit(movement, **extra):
    return {
        "movement_id": movement.id, "container_id": movement.container_id, "kind": movement.kind,
        "direction": movement.direction, "m3": m3_text(movement.m3), "measured": movement.measured,
        "occurred_at": timezone.localtime(movement.occurred_at).isoformat(), "milling_batch_id": movement.milling_batch_id,
        "ticket_id": movement.ticket_id, "counterparty_id": movement.counterparty_id, "eer_code": movement.eer_code or None,
        "has_fir": bool(movement.fir_file_id), "pair_id": movement.pair_id, "reverses_id": movement.reverses_id, **extra,
    }


def _refresh(container_ids, *, actor):
    """The reconciliation item of the age of the containers (services.reconciliation)."""
    from . import reconciliation

    for container_id in sorted(set(container_ids)):
        reconciliation.refresh(container=VegetationWaterContainer(pk=container_id), actor=actor)


# --- the milling --------------------------------------------------------------------------------


def ratio_for(line):
    """m³ of water per tonne of olives of ``line``: its own, else the estimate of its system."""
    if line is None:
        return None
    if line.vegetation_water_m3_per_t is not None:
        return Decimal(line.vegetation_water_m3_per_t)
    estimate = ESTIMATES.get(line.extraction_system)
    return estimate[0] if estimate else None


def estimate_m3(olives_kg, ratio):
    if ratio is None or olives_kg is None:
        return None
    return m3(Decimal(olives_kg) / Decimal(1000) * Decimal(ratio))


def default_container():
    return VegetationWaterContainer.objects.filter(is_default=True, is_active=True).first()


def _live_productions(batch_id):
    return VWM.objects.filter(milling_batch_id=batch_id, kind=VWM.KIND_PRODUCTION, reversed_by__isnull=True)


def on_milling_completed(batch, *, ticket, actor) -> list:
    """The estimated water of a completed milling (module doc): the warnings."""
    if _live_productions(batch.pk).exists():
        return []
    ratio = ratio_for(ProcessingLine.for_batch(batch))
    if ratio is None:
        return [{"code": "water_estimate_missing", "severity": "warning", "milling_batch_id": batch.pk}]
    amount = estimate_m3(ticket.olives_kg, ratio)
    if amount is None or amount <= 0:
        return []
    container = default_container()
    if container is None:
        return [{"code": "water_container_missing", "severity": "warning", "milling_batch_id": batch.pk}]
    container = lock_containers([container.pk])[container.pk]
    moment = batch.completed_at or timezone.now()
    movement = VWM.objects.create(
        container=container, kind=VWM.KIND_PRODUCTION, direction=VWM.DIRECTION_IN, m3=amount, measured=False,
        occurred_at=moment, campaign=Campaign.for_date(local_day(moment)), milling_batch=batch, ticket=ticket,
        reason="Stima della molitura", created_by=user_or_none(actor),
    )
    audit("vegetation_water.movement_recorded", _audit(movement, ratio=str(ratio)), actor=actor, target=movement)
    publish(actor, container_id=container.pk, movement_id=movement.pk)
    return inflow_warnings(container)


def on_milling_reopened(batch, *, actor):
    rows = list(VWM.objects.filter(milling_batch_id=batch.pk, kind=VWM.KIND_PRODUCTION).order_by("id"))
    if not rows:
        return None
    lock_containers({row.container_id for row in rows})
    reversals = list(VWM.objects.filter(reverses_id__in=[row.id for row in rows]).order_by("id"))
    by_container = defaultdict(list)
    for row in rows + reversals:
        by_container[row.container_id].append(row)
    withdrawn = []
    containers = {row.pk: row for row in VegetationWaterContainer.objects.filter(pk__in=list(by_container))}
    for container_id, group in sorted(by_container.items()):
        try:
            check_timeline(containers[container_id], without={row.id for row in group})
        except PomaceError:
            # the water is gone already (spread, sent away, then or later): the rows stay, the office decides
            logger.warning("Vegetation water of the reopened milling %s kept in container %s", batch.pk, container_id)
            continue
        for row in sorted(group, key=lambda item: item.kind != VWM.KIND_REVERSAL, reverse=False):
            row.delete()
        withdrawn.extend(row.id for row in group)
    if withdrawn:
        audit("vegetation_water.production_withdrawn", {"milling_batch_id": batch.pk, "ticket_id": batch.ticket_id,
                                                         "movement_ids": sorted(withdrawn)}, actor=actor)
        publish(actor, ticket_id=batch.ticket_id)
    return None


# --- containers ---------------------------------------------------------------------------------


def _container_values(data, current=None):
    values = {}
    if current is None or "code" in data:
        code = text_field(data, "code", CODE_MAX, required=True, code="invalid_code")
        values["code"] = code
    if current is None or "name" in data:
        values["name"] = text_field(data, "name", NAME_MAX, required=True, code="invalid_name")
    if current is None or "volume_m3" in data:
        values["volume_m3"] = parse_m3(data.get("volume_m3"), "volume_m3")
    if "comune_code" in data:
        comune = text_field(data, "comune_code", 6)
        if comune and not COMUNE_PATTERN.match(comune):
            raise PomaceError(400, "invalid_comune_code", "Codice ISTAT del comune: 6 cifre.", field="comune_code")
        values["comune_code"] = comune
    for field, maximum in (("location", 200), ("storage_notice_ref", 60), ("notes", 1000)):
        if field in data:
            values[field] = text_field(data, field, maximum)
    if "storage_notice_date" in data:
        values["storage_notice_date"] = (parse_day(data.get("storage_notice_date"), "storage_notice_date")
                                         if data.get("storage_notice_date") not in (None, "") else None)
    for field in ("is_default", "is_active"):
        if field in data:
            if not isinstance(data[field], bool):
                raise PomaceError(400, "invalid_value", f"{field}: true o false.", field=field)
            values[field] = data[field]
    return values


def _snapshot(container):
    return {"code": container.code, "name": container.name, "volume_m3": m3_text(container.volume_m3),
            "comune_code": container.comune_code, "is_default": container.is_default, "is_active": container.is_active,
            "storage_notice_date": container.storage_notice_date.isoformat() if container.storage_notice_date else None,
            "has_storage_notice": bool(container.storage_notice_ref)}


def _clear_default(except_id):
    for other in VegetationWaterContainer.objects.select_for_update().filter(is_default=True).exclude(pk=except_id).order_by("id"):
        other.is_default = False
        other.save(update_fields=["is_default"])


def create_container(data, *, actor):
    data = data if isinstance(data, dict) else {}
    values = _container_values(data)
    if values.get("is_default") and values.get("is_active") is False:
        raise PomaceError(400, "invalid_value", "Un contenitore non attivo non è quello predefinito.", field="is_default")
    with transaction.atomic():
        if VegetationWaterContainer.objects.filter(code=values["code"]).exists():
            raise PomaceError(400, "duplicate_code", "Codice già usato.", field="code")
        if values.get("is_default"):
            _clear_default(None)
        try:
            with transaction.atomic():
                container = VegetationWaterContainer.objects.create(**values)
        except IntegrityError:
            raise PomaceError(409, "conflict", "Codice o contenitore predefinito già presenti.") from None
        audit("vegetation_water.container_created", {"container_id": container.pk, **_snapshot(container)}, actor=actor,
              target=container)
        publish(actor, container_id=container.pk)
    return container


def update_container(container_id, data, *, actor):
    data = data if isinstance(data, dict) else {}
    with transaction.atomic():
        container = lock_containers([as_id(container_id)]).get(as_id(container_id)) if as_id(container_id) else None
        if container is None:
            raise PomaceError(404, "not_found", "Contenitore non trovato.")
        values = _container_values(data, container)
        if not values:
            raise PomaceError(400, "nothing_to_change", "Nessun campo da modificare.")
        if "code" in values and values["code"] != container.code and VWM.objects.filter(container=container).exists():
            raise PomaceError(409, "container_in_use", "Il codice di un contenitore con movimenti non cambia.",
                              container_id=container.pk)
        if "code" in values and VegetationWaterContainer.objects.filter(code=values["code"]).exclude(pk=container.pk).exists():
            raise PomaceError(400, "duplicate_code", "Codice già usato.", field="code")
        before = _snapshot(container)
        for field, value in values.items():
            setattr(container, field, value)
        if not container.is_active:
            container.is_default = False
        if container.is_default:
            _clear_default(container.pk)
        try:
            with transaction.atomic():
                container.save()
        except IntegrityError:
            raise PomaceError(409, "conflict", "Contenitore predefinito già presente.") from None
        audit("vegetation_water.container_updated", {"container_id": container.pk, "fields": sorted(values)}, actor=actor,
              target=container, before=before, after=_snapshot(container))
        publish(actor, container_id=container.pk)
    return container


# --- movements ----------------------------------------------------------------------------------


def _batch(value):
    pk = as_id(value)
    batch = MillingBatch.objects.select_related("ticket").filter(pk=pk).first() if pk else None
    if batch is None:
        raise PomaceError(400, "invalid_milling", "Molitura non trovata.", field="milling_batch_id")
    if batch.completed_at is None:
        raise PomaceError(409, "milling_not_completed", "La molitura non è completata.", milling_batch_id=batch.pk)
    return batch


def record_movement(data, files=None, *, actor):
    """A movement recorded by hand (module doc): ``{container_id, kind, m3, occurred_at?, ...}``;
    ``(movement, warnings)``."""
    from .pomace import _customer

    data = data if isinstance(data, dict) else {}
    kind = data.get("kind")
    if not isinstance(kind, str) or kind not in MANUAL_KINDS:
        raise PomaceError(400, "invalid_kind", f"Movimenti: {', '.join(MANUAL_KINDS)}.", field="kind")
    amount = parse_m3(data.get("m3"))
    reason = clean_reason(data.get("reason")) if kind in REASON_KINDS else text_field(data, "reason")
    batch = _batch(data.get("milling_batch_id")) if kind == VWM.KIND_PRODUCTION else None
    # the measure of a milling is of the milling: dated its completion unless the request says otherwise
    occurred_at = (batch.completed_at if batch is not None and data.get("occurred_at") in (None, "")
                   else parse_moment(data.get("occurred_at")))
    waste = kind == VWM.KIND_WASTE_EXIT
    eer, fir_number, upload = waste_form(data, files) if waste else ("", "", None)
    counterparty = _customer(data.get("counterparty_id"), "counterparty_id") if waste else None
    carrier = text_field(data, "carrier_text") if waste else ""
    transport = text_field(data, "transport_document", 60) if waste else ""
    direction = VWM.DIRECTION_IN if kind in IN_KINDS else VWM.DIRECTION_OUT
    with transaction.atomic():
        wanted = as_id(data.get("container_id"))
        # the containers by id: this one and those of the estimates the measure replaces
        estimated = set(_live_productions(batch.pk).values_list("container_id", flat=True)) if batch is not None else set()
        locked = lock_containers({wanted} | estimated) if wanted else {}
        container = locked.get(wanted)
        if container is None:
            raise PomaceError(400, "invalid_container", "Contenitore non trovato.", field="container_id")
        if direction == VWM.DIRECTION_IN and not container.is_active:
            raise PomaceError(409, "container_inactive", "Il contenitore non è attivo.", container_id=container.pk)
        replaced = []
        if batch is not None:
            # the measure prevails over the estimate of the milling (§2.3)
            estimates = list(_live_productions(batch.pk).select_for_update(of=("self",)).order_by("id"))
            for container_id in sorted({row.container_id for row in estimates}):
                # never less water than what already left after the milling
                check_timeline(locked.get(container_id) or VegetationWaterContainer.objects.get(pk=container_id),
                               without={row.id for row in estimates if row.container_id == container_id},
                               add=[(kind, direction, amount, occurred_at)] if container_id == container.pk else ())
            for estimate in estimates:
                reversal = _reversal_of(estimate, reason="Sostituita dalla misura", actor=actor)
                replaced.append(reversal.pk)
        if direction == VWM.DIRECTION_OUT:
            check_stock(container, amount, at=occurred_at, kind=kind)
        fir_file = store_file(upload, kind=ProtectedFile.KIND_FIR, actor=actor) if upload is not None else None
        movement = VWM.objects.create(
            container=container, kind=kind, direction=direction, m3=amount, measured=batch is not None,
            occurred_at=occurred_at, campaign=Campaign.for_date(local_day(occurred_at)), milling_batch=batch,
            ticket=batch.ticket if batch is not None else None, counterparty=counterparty, eer_code=eer,
            fir_number=fir_number, fir_file=fir_file, carrier_text=carrier, transport_document=transport, reason=reason,
            created_by=user_or_none(actor),
        )
        audit("vegetation_water.movement_recorded", _audit(movement, replaced_ids=replaced), actor=actor, target=movement)
        warnings = inflow_warnings(container) if direction == VWM.DIRECTION_IN else []
        _refresh([container.pk], actor=actor)
        publish(actor, container_id=container.pk, movement_id=movement.pk)
    return movement, warnings


def transfer(data, *, actor):
    """``{from_container_id, to_container_id, m3, occurred_at?, reason?}``: the out and the in,
    paired; ``(out, into, warnings)``."""
    data = data if isinstance(data, dict) else {}
    source_id, target_id = as_id(data.get("from_container_id")), as_id(data.get("to_container_id"))
    if source_id is None or target_id is None or source_id == target_id:
        raise PomaceError(400, "invalid_container", "Indica due contenitori diversi.", field="to_container_id")
    amount = parse_m3(data.get("m3"))
    occurred_at = parse_moment(data.get("occurred_at"))
    reason = text_field(data, "reason")
    with transaction.atomic():
        locked = lock_containers([source_id, target_id])
        source, target = locked.get(source_id), locked.get(target_id)
        if source is None or target is None:
            raise PomaceError(400, "invalid_container", "Contenitore non trovato.", field="to_container_id")
        if not target.is_active:
            raise PomaceError(409, "container_inactive", "Il contenitore di destinazione non è attivo.", container_id=target.pk)
        check_stock(source, amount, at=occurred_at, kind=VWM.KIND_TRANSFER_OUT)
        campaign = Campaign.for_date(local_day(occurred_at))
        out = VWM.objects.create(container=source, kind=VWM.KIND_TRANSFER_OUT, direction=VWM.DIRECTION_OUT, m3=amount,
                                 occurred_at=occurred_at, campaign=campaign, reason=reason, created_by=user_or_none(actor))
        into = VWM.objects.create(container=target, kind=VWM.KIND_TRANSFER_IN, direction=VWM.DIRECTION_IN, m3=amount,
                                  occurred_at=occurred_at, campaign=campaign, pair=out, reason=reason, created_by=user_or_none(actor))
        out.pair = into
        out.save(update_fields=["pair"])
        audit("vegetation_water.movement_recorded", _audit(out), actor=actor, target=out)
        audit("vegetation_water.movement_recorded", _audit(into), actor=actor, target=into)
        warnings = inflow_warnings(target)
        _refresh([source.pk, target.pk], actor=actor)
        publish(actor, container_ids=[source.pk, target.pk], movement_ids=[out.pk, into.pk])
    return out, into, warnings


def _reversal_of(movement, *, reason, actor):
    return VWM.objects.create(
        container_id=movement.container_id, kind=VWM.KIND_REVERSAL, direction=-movement.direction, m3=movement.m3,
        occurred_at=timezone.now(), campaign=Campaign.for_date(timezone.localdate()), milling_batch_id=movement.milling_batch_id,
        ticket_id=movement.ticket_id, reverses=movement, reason=reason[:200], created_by=user_or_none(actor),
    )


def reverse_movement(movement_id, data, *, actor):
    """Reverse a movement recorded by hand (module doc), with a reason; a transfer whole.
    409 ``not_reversible``, ``use_source_action``, ``already_reversed``, ``stock_negative``."""
    data = data if isinstance(data, dict) else {}
    reason = clean_reason(data.get("reason"))
    with transaction.atomic():
        found = VWM.objects.filter(pk=as_id(movement_id)).first() if as_id(movement_id) else None
        if found is None:
            raise PomaceError(404, "not_found", "Movimento non trovato.")
        pair = VWM.objects.filter(pk=found.pair_id).first() if found.pair_id else None
        lock_containers([found.container_id, pair.container_id if pair else None])
        rows = [VWM.objects.select_for_update().get(pk=found.pk)] + ([VWM.objects.select_for_update().get(pk=pair.pk)] if pair else [])
        movement = rows[0]
        if movement.kind == VWM.KIND_REVERSAL:
            raise PomaceError(409, "not_reversible", "Uno storno non si storna.", movement_id=movement.pk)
        if movement.kind == VWM.KIND_SPREADING:
            raise PomaceError(409, "use_source_action", "Lo spandimento si annulla dal registro degli spandimenti.",
                              movement_id=movement.pk, action="void_spreading_event")
        if movement.kind == VWM.KIND_PRODUCTION and not movement.measured:
            raise PomaceError(409, "use_source_action", "La stima della molitura si toglie riaprendo la molitura.",
                              movement_id=movement.pk, action="reopen_milling")
        if any(VWM.objects.filter(reverses_id=row.pk).exists() for row in rows):
            raise PomaceError(409, "already_reversed", "Il movimento è già stato stornato.", movement_id=movement.pk)
        for container_id in sorted({row.container_id for row in rows if row.direction == VWM.DIRECTION_IN}):
            # the reversal takes the water away from its moment on: it must never have been used
            # later (the out of a transfer gives its water back first)
            container = VegetationWaterContainer.objects.get(pk=container_id)
            check_timeline(container, without={row.pk for row in rows if row.container_id == container_id})
        reversals = []
        try:
            with transaction.atomic():
                for row in rows:
                    reversals.append(_reversal_of(row, reason=reason, actor=actor))
        except IntegrityError:
            raise PomaceError(409, "already_reversed", "Il movimento è già stato stornato.", movement_id=movement.pk) from None
        for reversal in reversals:
            audit("vegetation_water.movement_reversed", _audit(reversal, reason=reason), actor=actor, target=reversal)
        containers = sorted({row.container_id for row in rows})
        _refresh(containers, actor=actor)
        publish(actor, container_ids=containers, movement_ids=[reversal.pk for reversal in reversals])
    return reversals[0]


# --- age ----------------------------------------------------------------------------------------


def storage_limits(policy=None, *, on=None) -> tuple:
    """``(warning_days, max_days)``: the policy's warning and the storage limit of the rule set of
    the region (never above the national ``AV_STORAGE_MAX_DAYS``; 30 without either)."""
    from .spreading import rule_set_in_force

    policy = policy or AdminPolicy.get_current()
    day = on or timezone.localdate()
    try:
        national = int(thresholds.value(thresholds.AV_STORAGE_MAX_DAYS, on=day))
    except thresholds.ThresholdMissing:
        national = DEFAULT_STORAGE_MAX_DAYS
    rule_set = rule_set_in_force(policy.spreading_region, on=day)
    limit = min(national, rule_set.storage_max_days) if rule_set is not None else national
    return int(policy.av_storage_warning_days), limit


def ages(*, today=None) -> dict:
    """``{container_id: {"stock_m3", "oldest_on", "age_days"}}`` of every container with water
    (module doc: FIFO, the transfers carry the dates)."""
    today = today or timezone.localdate()
    live = live_rows()
    live.sort(key=lambda row: order_key(row[2], row[3], row[5], row[0]))
    queues = defaultdict(deque)
    moved = {}
    for movement_id, container_id, kind, direction, amount, occurred_at, pair_id in live:
        queue = queues[container_id]
        if direction == VWM.DIRECTION_IN:
            if kind == VWM.KIND_TRANSFER_IN and pair_id in moved:
                for day, part in moved.pop(pair_id):
                    queue.append([day, part])
            else:
                queue.append([local_day(occurred_at), Decimal(amount)])
            continue
        need = Decimal(amount)
        taken = []
        while need > 0 and queue:
            head = queue[0]
            part = min(need, head[1])
            taken.append((head[0], part))
            head[1] -= part
            need -= part
            if head[1] <= 0:
                queue.popleft()
        if kind == VWM.KIND_TRANSFER_OUT:
            moved[movement_id] = taken
    result = {}
    for container_id, queue in queues.items():
        total = sum((part for _day, part in queue), ZERO)
        if total <= 0:
            continue
        oldest = min(day for day, _part in queue)
        result[container_id] = {"stock_m3": m3_text(total), "oldest_on": oldest.isoformat(), "age_days": (today - oldest).days}
    return result


def age_state(age, policy=None, *, limits=None) -> str:
    """``ok``, ``warning`` (from the policy's days) or ``over`` (beyond the storage limit)."""
    warning_days, max_days = limits or storage_limits(policy)
    if age is None:
        return "ok"
    if age > max_days:
        return "over"
    return "warning" if age >= warning_days else "ok"
