"""The classification of an owner's oil in a tank: T10/O0 when the oil was "in attesa", T11/O1 a
change of category (guida SIAN v6 §8.11.4 pp. 69-70, §8.13.8 pp. 79-80), at its moment of the day
(DM 23/12/2013 art. 5 c. 4). It rests on an analysis (services.quality.classification_check) and is
reversed, never edited. Locks: the tank, then the lots, then the SIAN rows by increasing id (§1.4)."""

from datetime import timedelta

from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone

from ... import oil_categories
from ...models import BottlingRun, Customer, OilClassification, SianOperation, TankMovement
from .. import quality
from ..audit import record as audit
from ..common import iso, local_day, start_of, text, user_or_none
from . import (
    CANCELLED,
    OPEN_STATUSES,
    ZERO,
    SianError,
    clean_reason,
    ledger,
    normalize_category,
    quantize,
    register,
    sources,
)

RELATED = ("tank", "owner", "created_by", "reversed_by", "analysis")
TARGETS = tuple(code for code in oil_categories.CODES if code != oil_categories.PENDING)
ANALYSIS_MAX = 60
# where a classification of a past day stands among the exits of that day: a second before the first, or at its end
BEFORE_EXITS, AFTER_EXITS = "before_exits", "after_exits"
ORDERS_IN_DAY = (BEFORE_EXITS, AFTER_EXITS)


def _id(value, field, *, required):
    if value in (None, ""):
        if required:
            raise SianError(400, "invalid_value", "Indica un id valido.", field=field)
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise SianError(400, "invalid_value", "Indica un id valido.", field=field)
    return value


def _category(value, field, *, allowed):
    category = normalize_category(value if isinstance(value, str) else "")
    if category not in allowed:
        raise SianError(400, "invalid_category", f"Categorie ammesse: {', '.join(allowed)}.", field=field, allowed=list(allowed))
    return category


def audit_data(item) -> dict:
    return {
        "classification_id": item.id,
        "tank_id": item.tank_id,
        "customer_number": item.owner.customer_number if item.owner_id else None,
        "owner": "customer" if item.owner_id else "mill",
        "classified_on": item.classified_on.isoformat(),
        "classified_at": iso(item.classified_at),
        "category_from": item.category_from,
        "category_to": item.category_to,
        "kg": text(item.kg),
        "has_analysis_ref": bool(item.analysis_ref),
        "analysis_id": item.analysis_id,
    }


def _sync(item, *, actor, reason):
    """The lines of the fact (its own, the O0/T10 of its lots) and the open lines of the same (tank, owner) after its
    moment, which re-derive their category from the register's stock: every row of every key locked by increasing id first."""
    keys = sources.classification_keys(item.id)
    day, moment = item.classified_on, sources.classification_moment(item)
    after = Q(operation_date__gt=day) | (Q(operation_date=day) & (Q(fact_at__isnull=True) | Q(fact_at__gte=moment)))
    dependents = sorted(set(
        SianOperation.objects.filter(tank_id=item.tank_id, customer_id=item.owner_id, status__in=OPEN_STATUSES).filter(after)
        .exclude(source_key__in=keys).values_list("source_key", flat=True)
    ))
    return register.sync_keys([*keys, *dependents], actor=actor, reason=reason)


def _owned(queryset, owner):
    return queryset.filter(owner__isnull=True) if owner is None else queryset.filter(owner_id=owner.id)


def _exits(tank, owner, day) -> list:
    """``[(movement id, moved_at, kg)]`` of the live exits of the owner's oil from the tank on ``day``, by moment."""
    TM = TankMovement
    return list(_owned(TM.objects.filter(storage_tank_id=tank.id, direction=TM.DIRECTION_OUT, reversed_by__isnull=True,
                                         moved_at__gte=start_of(day), moved_at__lt=start_of(day + timedelta(days=1))), owner)
                .exclude(kind=TM.KIND_REVERSAL).order_by("moved_at", "id").values_list("id", "moved_at", "kg"))


def _exits_body(exits) -> list:
    """``[{movement_id, code, moment, kg}]``: ``code`` the one of the register line of the exit, None without one."""
    codes = {}
    # the line of the exit itself (T6, TL, T12, S1...), not a declassification or a mix of the same movement
    for movement_id, code in (SianOperation.objects.filter(tank_movement_id__in=[row[0] for row in exits])
                              .exclude(status=CANCELLED).exclude(source_key__startswith="declass:")
                              .exclude(source_key__startswith="mix:").order_by("revision", "id")
                              .values_list("tank_movement_id", "code__code")):
        codes[movement_id] = code
    return [{"movement_id": movement_id, "code": codes.get(movement_id), "moment": iso(moved_at), "kg": text(kg)}
            for movement_id, moved_at, kg in exits]


def moment_in_day(day, order, *, tank, owner):
    """The moment of a classification of ``day`` without a time (recorded here or by hand): now today; on a past day its
    end, unless the owner's oil left the tank that day and ``order`` does not say where it stands among those exits (409)."""
    now = timezone.now()
    if day == timezone.localdate() and order != BEFORE_EXITS:
        return now
    exits = _exits(tank, owner, day)
    if exits and order == BEFORE_EXITS:
        before = exits[0][1] - timedelta(seconds=1)
        if before < start_of(day):  # no second of the day before the first exit
            raise SianError(400, "invalid_value", "La prima uscita è all'inizio del giorno: indica l'ora della classificazione.",
                            field="order_in_day")
        return before
    if day == timezone.localdate():
        return now
    if exits and order != AFTER_EXITS:
        # DM 23/12/2013 art. 5 c. 4: the register follows the order of the facts, which only the office knows here
        raise SianError(409, "classification_time_required", "Quel giorno l'olio è uscito dalla botte: indica l'ora della "
                        "classificazione, o se è avvenuta prima o dopo le uscite.", tank_id=tank.id,
                        customer_id=owner.id if owner is not None else None, exits=_exits_body(exits))
    return ledger.end_of_day(day)


def _kg_at(tank, owner, moment):
    """The owner's kg in the tank at ``moment`` (its movements up to it)."""
    from ..stock import SIGNED_KG

    queryset = _owned(TankMovement.objects.filter(storage_tank_id=tank.id, moved_at__lte=moment), owner)
    return quantize(queryset.order_by().aggregate(total=Sum(SIGNED_KG))["total"] or ZERO)


def parse_when(data, field, *, day=None, future_detail):
    """``(moment or None, order)`` of a request: the moment ``field`` (with its time, on ``day`` when given), or
    ``order_in_day``."""
    from .review import parse_moment

    moment = parse_moment(data.get(field), field, future_detail=future_detail, time_required=True)
    order = data.get("order_in_day") or ""
    if order not in ("", *ORDERS_IN_DAY):
        raise SianError(400, "invalid_value", f"Valori ammessi: {', '.join(ORDERS_IN_DAY)}.", field="order_in_day",
                        allowed=list(ORDERS_IN_DAY))
    if moment is not None and order:
        raise SianError(400, "invalid_value", "Indica l'ora oppure l'ordine rispetto alle uscite.", field="order_in_day")
    if moment is not None:
        moment = min(moment, timezone.now())
        if day is not None and day != local_day(moment):
            raise SianError(400, "invalid_date", "L'ora non è del giorno della classificazione.", field=field)
    return moment, order


def _when(data):
    """``(day or None, moment or None, order)`` of the request: ``classified_at``, or ``classified_on`` with ``order_in_day``."""
    from .review import parse_day

    day = parse_day(data.get("classified_on"), "classified_on", required=False)
    moment, order = parse_when(data, "classified_at", day=day, future_detail="La classificazione non può essere futura.")
    return (local_day(moment) if moment is not None else day), moment, order


def record(data, *, actor):
    """A classification (module doc). Returns the ``OilClassification``."""
    from .. import bottling
    from ..stock import lock_tanks  # services.stock imports the hooks, which import this package

    data = data if isinstance(data, dict) else {}
    tank_id = _id(data.get("tank_id"), "tank_id", required=True)
    customer_id = _id(data.get("customer_id"), "customer_id", required=False)
    day, at, order = _when(data)
    day = day or timezone.localdate()
    if day < timezone.localdate() - timedelta(days=366):
        raise SianError(400, "invalid_date", "La classificazione risale al massimo a un anno fa.", field="classified_on")
    policy = register.policy_now()
    if policy.sian_registry_start_date is not None and day < policy.sian_registry_start_date:
        raise SianError(400, "before_registry_start", "La data è prima dell'inizio del registro SIAN.", field="classified_on",
                        registry_start=policy.sian_registry_start_date.isoformat())
    category_to = _category(data.get("category_to"), "category_to", allowed=TARGETS)
    analysis = data.get("analysis_ref") or ""
    if not isinstance(analysis, str) or len(analysis.strip()) > ANALYSIS_MAX or "\x00" in analysis:
        raise SianError(400, "invalid_value", f"Al massimo {ANALYSIS_MAX} caratteri.", field="analysis_ref")
    reason = clean_reason(data.get("reason"))
    with transaction.atomic():
        tanks = lock_tanks(tank_id)
        tank = tanks.get(tank_id)
        if tank is None:
            raise SianError(404, "not_found", "Botte non trovata.", field="tank_id")
        owner = None
        if customer_id is not None:
            owner = Customer.objects.filter(pk=customer_id).first()
            if owner is None:
                raise SianError(404, "not_found", "Cliente non trovato.", field="customer_id")
        # under the tank's lock: no exit of it is written meanwhile
        moment = at or moment_in_day(day, order, tank=tank, owner=owner)
        if data.get("category_from") in (None, ""):
            known = ledger.derived_category(tank.id, customer_id, on=day, at=moment, exclude_key="classification:new", policy=policy)
            category_from = known or oil_categories.PENDING
        else:
            category_from = _category(data.get("category_from"), "category_from", allowed=oil_categories.CODES)
        if category_from == category_to:
            raise SianError(400, "category_unchanged", "La categoria è già quella indicata.", field="category_to",
                            category=category_to)
        kg = _kg_at(tank, owner, moment)
        if kg <= 0:
            # a lot that took all the owner's oil stays "in attesa": the office is told which
            left = (bottling.lots_left_pending(tank, classified_at=day, owner=owner, oil_left=False)
                    if category_from == oil_categories.PENDING else [])
            raise SianError(409, "no_stock", "Il proprietario non ha olio in questa botte in quella data.", tank_id=tank.id,
                            customer_id=customer_id, **({"pending_lots_not_reclassified": left} if left else {}))
        check = quality.classification_check(data, tank=tank, owner=owner, day=day, category_to=category_to,
                                             policy=policy, moment=moment)
        item = OilClassification.objects.create(
            tank=tank, owner=owner, classified_on=day, classified_at=moment, category_from=category_from, category_to=category_to, kg=kg,
            analysis_ref=check.analysis_ref or analysis.strip(), analysis=check.analysis, reason=reason, created_by=user_or_none(actor),
        )
        audit("sian.classification_recorded", {**audit_data(item), "reason": reason}, actor=actor, target=item,
              after=audit_data(item))
        left = []
        if category_from == oil_categories.PENDING:
            # the lots before the SIAN rows (§1.4): their TL lines follow the lot's category
            bottling.reclassify_pending_lots(tank, category_to, actor=actor, classified_at=item.classified_on,
                                             owner=item.owner, classification=item)
            left = bottling.lots_left_pending(tank, classified_at=item.classified_on, owner=item.owner)
        _sync(item, actor=actor, reason=f"Classificazione n. {item.id}: {reason}"[:300])
        quality.on_classified(item, check, actor=actor)
        # a lot bottled before the moment keeps its TL "in attesa" and gets its own T10/O0 in litres, a draft to review
        # (docs/specs/confezionato-lampante-e-attesa.md §3.1: to be verified with the ICQRF)
        drafted = list(SianOperation.objects.filter(source_key__startswith=f"{sources.classification_key(item.id)}:run:")
                       .exclude(status=CANCELLED).order_by("bottling_run_id", "id").values_list("bottling_run_id", "id"))
        item.quality_warnings = check.warnings + (
            [{"code": "pending_lots_not_reclassified", "severity": "warning", "run_ids": left}] if left else []) + (
            [{"code": "lot_classification_drafted", "severity": "info", "run_ids": [run_id for run_id, _pk in drafted],
              "operation_ids": [pk for _run_id, pk in drafted]}] if drafted else [])
    return item


def reverse(pk, *, reason, actor):
    """The classification reversed (ADMINS): 409 ``already_reversed``."""
    reason = clean_reason(reason)
    with transaction.atomic():
        current = OilClassification.objects.filter(pk=pk).values_list("tank_id", flat=True).first()
        if current is None:
            raise SianError(404, "not_found", "Classificazione non trovata.")
        from ..stock import lock_tanks

        lock_tanks(current)
        item = OilClassification.objects.select_for_update(of=("self",)).select_related("owner").get(pk=pk)
        if item.reversed_at is not None:
            raise SianError(409, "already_reversed", "La classificazione è già stornata.", classification_id=item.id)
        from .. import bottling

        # the lots it reclassified with no link to it stay as they are: the administrator reviews them, from the
        # warning and from the reversal's event (the lots it is linked to are not among them)
        left = list(BottlingRun.objects.filter(pk__in=bottling.lots_not_restored(item)).order_by("id").values("id", "lot_code"))
        before = audit_data(item)
        item.reversed_at = timezone.now()
        item.reversed_by = user_or_none(actor)
        item.reverse_reason = reason
        item.save(update_fields=["reversed_at", "reversed_by", "reverse_reason"])
        audit("sian.classification_reversed", {**audit_data(item), "reason": reason, "lots_not_restored": left}, actor=actor,
              target=item, before=before, after={**audit_data(item), "reversed": True})
        # the lots it reclassified back "in attesa", before the SIAN rows: their open TL lines follow them
        bottling.restore_pending_lots(item, actor=actor)
        item.quality_warnings = ([{"code": "lots_not_restored", "severity": "warning", "run_ids": [lot["id"] for lot in left],
                                   "lots": left}] if left else [])
        _sync(item, actor=actor, reason=f"Classificazione stornata: {reason}"[:300])
    return item


def queryset(params):
    """The classifications filtered by ``tank_id``, ``customer_id``, ``owner=mill``, ``active``."""
    items = OilClassification.objects.select_related(*RELATED).order_by("-classified_on", "-id")
    for name in ("tank_id", "customer_id"):
        value = (params.get(name) or "").strip()
        if value:
            if not value.isdigit():
                raise SianError(400, "invalid_filters", "Indica un id valido.", field=name)
            items = items.filter(**{"tank_id" if name == "tank_id" else "owner_id": int(value)})
    owner = (params.get("owner") or "").strip()
    if owner:
        if owner != "mill":
            raise SianError(400, "invalid_filters", "Valore ammesso: mill.", field="owner")
        items = items.filter(owner__isnull=True)
    active = (params.get("active") or "").strip()
    if active:
        if active not in ("true", "false"):
            raise SianError(400, "invalid_filters", "Valori ammessi: true, false.", field="active")
        items = items.filter(reversed_at__isnull=active == "true")
    return items


def body(item, *, lines=None) -> dict:
    """The classification as the API gives it (STAFF): ids, codes, dates, kg; the owner by number
    and name for the office, never a tax code."""
    key = sources.classification_key(item.id)
    if lines is None:
        lines = list(SianOperation.objects.filter(source_key=key).select_related("code").order_by("revision"))
    head = lines[-1] if lines else None
    owner = item.owner if item.owner_id else None
    return {
        "id": item.id,
        "tank": {"id": item.tank.id, "code": item.tank.code, "name": item.tank.name, "sian_code": item.tank.sian_code},
        "owner": {"id": owner.id, "customer_number": owner.customer_number, "name": owner.full_name} if owner else None,
        "is_mill": owner is None,
        "classified_on": item.classified_on.isoformat(),
        # the moment in the register (``classification_moment``: recorded before the field, its recording within its day)
        "classified_at": iso(sources.classification_moment(item)),
        "category_from": item.category_from,
        "category_to": item.category_to,
        "kind": "classification" if item.category_from == oil_categories.PENDING else "declassification",
        "kg": text(item.kg),
        "analysis_ref": item.analysis_ref,
        "analysis": quality.classification_analysis(item),
        "warnings": list(getattr(item, "quality_warnings", [])),
        "reason": item.reason,
        "created_by": item.created_by.get_username() if item.created_by_id else None,
        "created_at": iso(item.created_at),
        "reversed": item.reversed_at is not None,
        "reversed_at": iso(item.reversed_at),
        "reversed_by": item.reversed_by.get_username() if item.reversed_by_id else None,
        "reverse_reason": item.reverse_reason,
        "source_key": key,
        "operation": {"id": head.id, "code": head.code.code if head.code_id else None, "status": head.status,
                      "revision": head.revision, "action": head.action} if head is not None else None,
    }


def bodies(items) -> list:
    """``body`` of many classifications with their lines in one query."""
    items = list(items)
    keys = {sources.classification_key(item.id): item.id for item in items}
    by_item = {}
    for line in SianOperation.objects.filter(source_key__in=list(keys)).select_related("code").order_by("revision", "id"):
        by_item.setdefault(keys[line.source_key], []).append(line)
    return [body(item, lines=by_item.get(item.id, [])) for item in items]
