"""The certification of the mill's DOP/IGP oil (domain fix of wave H, A-2; guida v6 §8.11.5 p. 70,
§11.2 pp. 104-108).

The milling gives DOP/IGP oil "atto a divenire" (origin "13"); when the control body certifies it,
the C9 "Certificazione olio DOP/IGP" changes its origin to "12" (DOP/IGP) with the certificate's
reference as its document. Only certified oil is packaged and sold to the consumer as DOP/IGP (p.
107), so the label's DOP/IGP statement (services.labels.dop_certified) rests on this fact.

A ``DopCertification`` certifies the mill's oil in one tank from ``certified_at`` until the tank's
next load: oil loaded later (even "atto a divenire" of the same denomination) makes the tank "atto a
divenire" again (p. 107: the oil a mix gives takes only the origin "13").

- ``record(data, actor)`` (STAFF): ``{tank_id, kg, certificate_number, certificate_date,
  certifying_body, certified_at?}``. ``certified_at`` not in the future (default now) and not before
  the certificate's date nor ``sian_registry_start_date``; the mill's oil in the tank then is of one
  DOP/IGP provenance (409 ``certification_not_dop``, ``tank_mixed_origin``) and has at least ``kg``
  (409 ``certification_exceeds_stock``). Its SIAN line is ``dop_cert:<id>`` (C9, origin "12").
- ``void(pk, reason, actor)`` (ADMINS): never edited nor deleted; 409 ``certification_in_use`` when a
  lot was bottled as certified from it, ``already_voided``.
- ``certification_at(tank_id, moment, ...)``: the live certification of the tank's oil at ``moment``
  (after its last load); ``run_certification(run)``: the one a lot was bottled under.

Under the tank's lock (§1.4: the tank, then the SIAN rows); audit ``sian.certification_recorded`` /
``sian.certification_voided`` with ids, kg, codes and the certificate's number and date (no personal
data: the certifying body is a company and stays out of the audit); ``sian.updated`` after the commit.
"""

from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from ...models import BottlingRun, DopCertification, SianOperation, TankMovement
from ..audit import record as audit
from . import SianError, clean_reason, quantize, register, sources, text

TM = TankMovement
NUMBER_MAX, BODY_MAX = 40, 120
RELATED = ("tank", "created_by", "voided_by")


def _user(actor):
    return actor if getattr(actor, "pk", None) else None


def _text(data, field, limit):
    value = data.get(field)
    value = value.strip() if isinstance(value, str) else ""
    if not value or len(value) > limit or "\x00" in value:
        raise SianError(400, "invalid_value", f"{field}: obbligatorio, al massimo {limit} caratteri.", field=field)
    return value


def _kg(value):
    try:
        amount = Decimal(str(value).strip().replace(",", ".")) if value not in (None, "") and not isinstance(value, (bool, float)) else None
    except InvalidOperation:
        amount = None
    if amount is None or not amount.is_finite() or amount <= 0 or -amount.as_tuple().exponent > 2 or amount >= Decimal("1e8"):
        raise SianError(400, "invalid_quantity", "kg: maggiori di zero, al massimo 2 decimali.", field="kg")
    return quantize(amount)


def _moment(value):
    now = timezone.now()
    if value in (None, ""):
        return now
    try:
        if isinstance(value, datetime):
            moment = value
        else:
            raw = str(value).strip()
            moment = datetime.combine(date.fromisoformat(raw), datetime.min.time()) if len(raw) == 10 else datetime.fromisoformat(raw)
    except ValueError:
        raise SianError(400, "invalid_date", "certified_at: AAAA-MM-GG o AAAA-MM-GGTHH:MM.", field="certified_at") from None
    moment = moment if timezone.is_aware(moment) else timezone.make_aware(moment)
    if moment > now + timedelta(minutes=1):
        raise SianError(400, "invalid_date", "La certificazione non può essere futura.", field="certified_at")
    return moment


def last_load(tank_id, moment):
    """The latest live load of the tank (any owner) at or before ``moment``: ``(moved_at, id)``, or None."""
    from ..stock import LOAD_KINDS

    row = (TM.objects.filter(storage_tank_id=tank_id, direction=TM.DIRECTION_IN, kind__in=LOAD_KINDS, reversed_by__isnull=True,
                             moved_at__lte=moment)
           .order_by("-moved_at", "-id").values_list("moved_at", "id").first())
    return row


def certification_at(tank_id, moment, *, certification=None, name=None):
    """The live ``DopCertification`` of ``tank_id`` in force at ``moment``: the latest one not after it
    and after the tank's last load before it (``certification`` and ``name``: of that provenance only),
    else None."""
    if tank_id is None or moment is None:
        return None
    items = DopCertification.objects.filter(tank_id=tank_id, voided_at__isnull=True, certified_at__lte=moment)
    if certification:
        items = items.filter(certification=(certification or "").strip().lower())
    if name is not None:
        items = items.filter(certification_name=(name or "").strip())
    item = items.order_by("-certified_at", "-id").first()
    if item is None:
        return None
    load = last_load(tank_id, moment)
    if load is not None and load[0] > item.certified_at:
        return None  # oil loaded after the certification: "atto a divenire" again (guida v6 p. 107)
    return item


def run_certification(run):
    """The certification a lot of DOP/IGP oil was bottled under (its tank's at the bottling, of the lot's
    provenance), else None (A-2: the C9 after the tank's last load and before the bottling)."""
    if run is None or not run.certification:
        return None
    moment = run.tank_movement.moved_at if run.tank_movement_id else run.performed_at
    return certification_at(run.tank_id, moment, certification=run.certification, name=run.certification_name)


def audit_data(item) -> dict:
    return {
        "certification_id": item.id, "tank_id": item.tank_id, "kg": text(item.kg), "certification": item.certification,
        "certified_on": timezone.localtime(item.certified_at).date().isoformat(),
        "certificate_number": item.certificate_number, "certificate_date": item.certificate_date.isoformat(),
        "voided": item.voided_at is not None,
    }


def _sync(item, *, actor, reason):
    return register.sync_keys([sources.dop_cert_key(item.id)], actor=actor, reason=reason)


def record(data, *, actor):
    """A certification of the mill's DOP/IGP oil in a tank (module doc)."""
    from ..stock import available_since, lock_tanks
    from .review import parse_day

    data = data if isinstance(data, dict) else {}
    tank_id = data.get("tank_id")
    if isinstance(tank_id, bool) or not isinstance(tank_id, int) or tank_id <= 0:
        raise SianError(400, "invalid_value", "tank_id: un id.", field="tank_id")
    kg = _kg(data.get("kg"))
    number = _text(data, "certificate_number", NUMBER_MAX)
    body = _text(data, "certifying_body", BODY_MAX)
    certificate_date = parse_day(data.get("certificate_date"), "certificate_date", required=True)
    moment = _moment(data.get("certified_at"))
    day = timezone.localtime(moment).date()
    if certificate_date > day:
        raise SianError(400, "invalid_date", "La certificazione si registra dal giorno del certificato.", field="certified_at",
                        certificate_date=certificate_date.isoformat())
    policy = register.policy_now()
    if policy.sian_registry_start_date is not None and day < policy.sian_registry_start_date:
        raise SianError(400, "before_registry_start", "La data è prima dell'inizio del registro SIAN.", field="certified_at",
                        registry_start=policy.sian_registry_start_date.isoformat())
    with transaction.atomic():
        tank = lock_tanks(tank_id).get(tank_id)  # 9. the tank, before the SIAN rows (14)
        if tank is None:
            raise SianError(404, "not_found", "Botte non trovata.", field="tank_id")
        groups = sources.groups_until(tank.id, Q(moved_at__lte=moment), owner_id=None)
        if len(groups) > 1:
            raise SianError(409, "tank_mixed_origin", "L'olio del frantoio nella botte è di provenienze diverse: non si certifica.",
                            tank_id=tank.id)
        group = next(iter(groups), None)
        if group is None or not group[1]:
            raise SianError(409, "certification_not_dop", "La botte non contiene olio DOP/IGP del frantoio (atto a divenire).",
                            tank_id=tank.id)
        stock_kg = quantize(available_since(tank, None, moment))
        if kg > stock_kg:
            raise SianError(409, "certification_exceeds_stock",
                            f"Nella botte {tank.code} ci sono {text(max(stock_kg, Decimal('0')))} kg di olio del frantoio.",
                            tank_id=tank.id, available_kg=text(max(stock_kg, Decimal("0"))))
        item = DopCertification.objects.create(
            tank=tank, certified_at=moment, kg=kg, certification=group[1], certification_name=(group[2] or "")[:120],
            certificate_number=number, certificate_date=certificate_date, certifying_body=body, created_by=_user(actor),
        )
        audit("sian.certification_recorded", audit_data(item), actor=actor, target=item, after=audit_data(item))
        _sync(item, actor=actor, reason=f"Certificazione DOP/IGP n. {item.id}")
    return item


def void(pk, *, reason, actor):
    """The certification voided (ADMINS): 409 ``already_voided``, ``certification_in_use``."""
    reason = clean_reason(reason)
    with transaction.atomic():
        tank_id = DopCertification.objects.filter(pk=pk).values_list("tank_id", flat=True).first()
        if tank_id is None:
            raise SianError(404, "not_found", "Certificazione non trovata.")
        from ..stock import lock_tanks

        lock_tanks(tank_id)
        item = DopCertification.objects.select_for_update(of=("self",)).get(pk=pk)
        if item.voided_at is not None:
            raise SianError(409, "already_voided", "La certificazione è già annullata.", certification_id=item.id)
        runs = (BottlingRun.objects.filter(tank_id=item.tank_id, reversed_at__isnull=True, performed_at__gte=item.certified_at,
                                           certification=item.certification).select_related("tank_movement"))
        used = [run.id for run in runs if (found := run_certification(run)) is not None and found.id == item.id]
        if used:
            raise SianError(409, "certification_in_use", "Un lotto è stato confezionato come certificato: storna prima il lotto.",
                            certification_id=item.id, run_ids=used[:20])
        before = audit_data(item)
        item.voided_at, item.voided_by, item.void_reason = timezone.now(), _user(actor), reason
        item.save(update_fields=["voided_at", "voided_by", "void_reason"])
        audit("sian.certification_voided", {**audit_data(item), "reason": reason}, actor=actor, target=item, before=before,
              after=audit_data(item))
        _sync(item, actor=actor, reason=f"Certificazione annullata: {reason}"[:300])
    return item


def queryset(params):
    """The certifications filtered by ``tank_id`` and ``active`` (true|false)."""
    items = DopCertification.objects.select_related(*RELATED).order_by("-certified_at", "-id")
    value = (params.get("tank_id") or "").strip()
    if value:
        if not value.isdigit():
            raise SianError(400, "invalid_filters", "tank_id: un id.", field="tank_id")
        items = items.filter(tank_id=int(value))
    active = (params.get("active") or "").strip()
    if active:
        if active not in ("true", "false"):
            raise SianError(400, "invalid_filters", "active: true o false.", field="active")
        items = items.filter(voided_at__isnull=active == "true")
    return items


def _iso(moment):
    return timezone.localtime(moment).isoformat() if moment else None


def body(item, *, lines=None) -> dict:
    """The certification as the API gives it (STAFF): no personal data (the mill's own oil)."""
    key = sources.dop_cert_key(item.id)
    if lines is None:
        lines = list(SianOperation.objects.filter(source_key=key).select_related("code").order_by("revision"))
    head = lines[-1] if lines else None
    now = timezone.now()
    current = certification_at(item.tank_id, now)
    return {
        "id": item.id,
        "tank": {"id": item.tank.id, "code": item.tank.code, "name": item.tank.name, "sian_code": item.tank.sian_code},
        "certified_at": _iso(item.certified_at),
        "kg": text(item.kg),
        "certification": item.certification,
        "certification_name": item.certification_name,
        "certificate_number": item.certificate_number,
        "certificate_date": item.certificate_date.isoformat(),
        "certifying_body": item.certifying_body,
        # in force now: the tank's oil is still the oil certified (no load after it)
        "in_force": item.voided_at is None and current is not None and current.id == item.id,
        "voided": item.voided_at is not None,
        "voided_at": _iso(item.voided_at),
        "voided_by": item.voided_by.get_username() if item.voided_by_id else None,
        "void_reason": item.void_reason,
        "created_by": item.created_by.get_username() if item.created_by_id else None,
        "created_at": _iso(item.created_at),
        "source_key": key,
        "operation": {"id": head.id, "code": head.code.code if head.code_id else None, "status": head.status,
                      "revision": head.revision, "action": head.action} if head is not None else None,
    }


def bodies(items) -> list:
    items = list(items)
    keys = {sources.dop_cert_key(item.id): item.id for item in items}
    by_item = {}
    for line in SianOperation.objects.filter(source_key__in=list(keys)).select_related("code").order_by("revision", "id"):
        by_item.setdefault(keys[line.source_key], []).append(line)
    return [body(item, lines=by_item.get(item.id, [])) for item in items]
