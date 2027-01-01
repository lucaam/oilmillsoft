"""The classification of an owner's oil in a tank: T10/O0 when the oil was "in attesa", T11/O1 a
change of category (guida SIAN v6 §8.11.4 pp. 69-70, §8.13.8 pp. 79-80). It rests on an analysis
(services.quality.classification_check) and is reversed, never edited. Locks: the tank, then the
lots, then the SIAN rows by increasing id (§1.4)."""

from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from ... import oil_categories
from ...models import BottlingRun, Customer, OilClassification, SianOperation
from .. import quality
from ..audit import record as audit
from ..common import iso, text, user_or_none
from . import SianError, clean_reason, ledger, normalize_category, quantize, register, sources

RELATED = ("tank", "owner", "created_by", "reversed_by", "analysis")
TARGETS = tuple(code for code in oil_categories.CODES if code != oil_categories.PENDING)
ANALYSIS_MAX = 60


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
        "category_from": item.category_from,
        "category_to": item.category_to,
        "kg": text(item.kg),
        "has_analysis_ref": bool(item.analysis_ref),
        "analysis_id": item.analysis_id,
    }


def _sync(item, *, actor, reason):
    """The lines of the fact (its own, the O0/T10 of its lots) and the open lines of the same (tank, owner), which
    re-derive their category from the register's stock: every row of every key locked by increasing id first."""
    keys = sources.classification_keys(item.id)
    dependents = sorted(set(
        SianOperation.objects.filter(tank_id=item.tank_id, customer_id=item.owner_id, status__in=("draft", "awaiting_second",
                                                                                                    "confirmed"))
        .exclude(source_key__in=keys).values_list("source_key", flat=True)
    ))
    return register.sync_keys([*keys, *dependents], actor=actor, reason=reason)


def record(data, *, actor):
    """A classification (module doc). Returns the ``OilClassification``."""
    from .. import bottling
    from ..stock import balance, lock_tanks  # services.stock imports the hooks, which import this package

    data = data if isinstance(data, dict) else {}
    tank_id = _id(data.get("tank_id"), "tank_id", required=True)
    customer_id = _id(data.get("customer_id"), "customer_id", required=False)
    from .review import parse_day

    day = parse_day(data.get("classified_on"), "classified_on", required=False) or timezone.localdate()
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
        if data.get("category_from") in (None, ""):
            known = ledger.derived_category(tank.id, customer_id, on=day, exclude_key="classification:new", policy=policy)
            category_from = known or oil_categories.PENDING
        else:
            category_from = _category(data.get("category_from"), "category_from", allowed=oil_categories.CODES)
        if category_from == category_to:
            raise SianError(400, "category_unchanged", "La categoria è già quella indicata.", field="category_to",
                            category=category_to)
        kg = quantize(balance(tank, owner=owner, on=day))
        if kg <= 0:
            # a lot that took all the owner's oil stays "in attesa": the office is told which
            left = (bottling.lots_left_pending(tank, classified_at=day, owner=owner, oil_left=False)
                    if category_from == oil_categories.PENDING else [])
            raise SianError(409, "no_stock", "Il proprietario non ha olio in questa botte in quella data.", tank_id=tank.id,
                            customer_id=customer_id, **({"pending_lots_not_reclassified": left} if left else {}))
        check = quality.classification_check(data, tank=tank, owner=owner, day=day, category_to=category_to,
                                             policy=policy)
        item = OilClassification.objects.create(
            tank=tank, owner=owner, classified_on=day, category_from=category_from, category_to=category_to, kg=kg,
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
        item.quality_warnings = check.warnings + (
            [{"code": "pending_lots_not_reclassified", "severity": "warning", "run_ids": left}] if left else [])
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
