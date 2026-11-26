"""The spreading of the vegetation water and of the wet pomace (WG-S, wave G;
docs/specs/parere-ondata-g.md §2.3, §2.5-§2.6; L. 574/1996).

**Off without a region**: the policy ``spreading_region`` ("" by default) names the region whose
``SpreadingRuleSet`` applies (``national`` and ``campania`` seeded by 0091, ``verified=False``);
without it every write of the register is 409 ``region_not_configured`` and the tab says so.
``rule_set_in_force(region, *, on)``: the set in force on a day.

**Limits** (``limit_for``): per material and plant cycle, in m³/ha/year: the vegetation water from
a traditional plant (the press), a continuous one (the centrifuges) or a mixed one (both lines in
the mill); the wet pomace from a traditional or a continuous plant (a mixed mill takes the lower,
both must be defined). The cycle is the mill's (``plant_cycle``: its active lines with an extraction
system; the percolation has no cycle in the law: undetermined). A region's limit is never looser
than the national one (the ``RegulatoryThreshold`` rows ``SPREADING_AV_*``); a limit not defined is
409 ``limit_missing`` (S-12: the wet pomace under the national rules). The sum of a plot in the
year (``rolling_365``: every window of 365 days that holds the day; ``fixed``: the year from the
set's day and month, S-10) over its utilised area (else its area) never above the limit: 409
``spreading_limit_exceeded`` (S-09); from 90 % of it the warning ``spreading_limit_near``. The
rules by land type, slope or nitrate zone are regional: they belong to the rule set, never here.

**Plots** (``create_parcel``, ``update_parcel``): the cadastre, the areas (ha, 4 decimals), the
holder (a Customer or a text) and the title, the exclusions of art. 5 with the date of the check.
An excluded plot takes nothing (409 ``parcel_excluded``, S-13); a check older than a year warns
(``parcel_check_stale``). The cadastre and the holder are for the STAFF only, never in the audit or
in events (S-16).

**Notices** (``create_notice``, ``update_notice``, ``attach_report``, ``send_notice``,
``withdraw_notice``, ``render_pdf``): to the mayor of the comune of the plots (art. 3), one comune
each, with the planned m³ per plot and material, the form (AV1 the first time with the technical
report, then AVS: the Campania guide), the technical report in the protected archive (its absence
warns ``technical_report_missing``), the period and the spreading year; a draft is edited, a sent
one only withdrawn (with a reason, never with events). The PDF holds the contents of the Campania
guide (parts A, B, C) as a draft to sign: the mill sends it itself.

**Register** (``record_event``, ``void_event``, ``export_csv``): the day, the plot, the notice, the
material, the m³, the container (its ``spreading`` movement, under the container's lock: 409
``stock_negative``) or the wet pomace's exit, the transport document and plate, who did it (a
text: never in the audit). Refused without a sent notice of the plot for that material (409
``notice_missing``) or with one sent fewer than ``notice_lead_days`` days before (409
``notice_too_recent``, S-08); warnings ``event_outside_notice_period``,
``notice_quantity_exceeded``, ``same_parcel_av_and_pomace`` (whether the limits add up is to be
verified). Voided with a reason, its water given back.

``detect_items(container_ids=None)``: the reconciliation provider of ``AV_STORAGE_OVER_30_DAYS``
(services.vegetation_water.ages: the water of a container stored beyond the storage limit; severity
``high``), subject ``("vegetation_water_container", id)``, details with ids, m³ and days only.

Lock order: the plot, the notice, the container, then the reconciliation items. Audits
``spreading.*`` with ids, m³ and codes; ``spreading.updated`` to the staff after the commit.
"""

import csv
import io
from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO

from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone

from ..models import (
    SPREADING_MATERIAL_VEGETATION_WATER,
    SPREADING_MATERIAL_WET_POMACE,
    AdminPolicy,
    AppConfiguration,
    Campaign,
    Customer,
    PomaceMovement,
    ProcessingLine,
    ProtectedFile,
    SpreadingEvent,
    SpreadingNotice,
    SpreadingNoticePlot,
    SpreadingParcel,
    SpreadingRuleSet,
    VegetationWaterContainer,
    VegetationWaterMovement,
)
from . import staff_alerts, thresholds
from .audit import record as audit
from .pomace import (
    PomaceError,
    as_id,
    clean_reason,
    m3,
    m3_text,
    parse_day,
    parse_decimal,
    store_file,
    text_field,
    user_of,
)

SpreadingError = PomaceError
VWM = VegetationWaterMovement
EVENT = "spreading.updated"
MATERIALS = (SPREADING_MATERIAL_VEGETATION_WATER, SPREADING_MATERIAL_WET_POMACE)
TRADITIONAL, CONTINUOUS, MIXED = "traditional", "continuous", "mixed"
CYCLE_OF_SYSTEM = {
    ProcessingLine.SYSTEM_PRESS: TRADITIONAL,
    ProcessingLine.SYSTEM_CENTRIFUGE_2PH: CONTINUOUS,
    ProcessingLine.SYSTEM_CENTRIFUGE_3PH: CONTINUOUS,
    ProcessingLine.SYSTEM_CENTRIFUGE_2_5PH: CONTINUOUS,
}
LIMIT_FIELDS = {
    (SPREADING_MATERIAL_VEGETATION_WATER, TRADITIONAL): ("av_traditional_m3_ha",),
    (SPREADING_MATERIAL_VEGETATION_WATER, CONTINUOUS): ("av_continuous_m3_ha",),
    (SPREADING_MATERIAL_VEGETATION_WATER, MIXED): ("av_mixed_m3_ha",),
    (SPREADING_MATERIAL_WET_POMACE, TRADITIONAL): ("wet_pomace_traditional_m3_ha",),
    (SPREADING_MATERIAL_WET_POMACE, CONTINUOUS): ("wet_pomace_continuous_m3_ha",),
    # a mixed mill: the lower of the two, both defined
    (SPREADING_MATERIAL_WET_POMACE, MIXED): ("wet_pomace_traditional_m3_ha", "wet_pomace_continuous_m3_ha"),
}
NATIONAL_CAP = {
    (SPREADING_MATERIAL_VEGETATION_WATER, TRADITIONAL): thresholds.SPREADING_AV_TRADITIONAL_M3_HA,
    (SPREADING_MATERIAL_VEGETATION_WATER, CONTINUOUS): thresholds.SPREADING_AV_CONTINUOUS_M3_HA,
    (SPREADING_MATERIAL_VEGETATION_WATER, MIXED): thresholds.SPREADING_AV_TRADITIONAL_M3_HA,
}
NEAR_RATIO = Decimal("0.90")
HA_MAX = Decimal("9999.9999")
M3_MAX = Decimal("9999999.999")
HA_STEP = Decimal("0.0001")
STALE_CHECK_DAYS = 365
COMUNE_DIGITS = 6
EXCLUSION_LETTERS = dict(zip(SpreadingParcel.EXCLUSION_FIELDS, "abcde", strict=True))
PROFESSIONALS = tuple(code for code, _label in SpreadingNotice.PROFESSIONAL_CHOICES if code)
TENURES = tuple(code for code, _label in SpreadingParcel.TENURE_CHOICES)
AV_STORAGE_OVER_30_DAYS = "AV_STORAGE_OVER_30_DAYS"
MATERIAL_LABELS = {SPREADING_MATERIAL_VEGETATION_WATER: "Acque di vegetazione", SPREADING_MATERIAL_WET_POMACE: "Sanse umide"}
CYCLE_LABELS = {TRADITIONAL: "ciclo tradizionale", CONTINUOUS: "ciclo continuo", MIXED: "impianto misto"}


def publish(actor, **ids):
    staff_alerts.publish(EVENT, actor=actor, **ids)


# --- rules --------------------------------------------------------------------------------------


def rule_set_in_force(region, *, on=None):
    """The ``SpreadingRuleSet`` of ``region`` in force on ``on`` (a date; default today), or None."""
    if not region:
        return None
    day = on or timezone.localdate()
    return (
        SpreadingRuleSet.objects.filter(region=region, valid_from__lte=day)
        .filter(Q(valid_to__isnull=True) | Q(valid_to__gte=day))
        .order_by("-valid_from")
        .first()
    )


def require_rule_set(policy=None, *, on=None):
    """The rule set of the policy's region on ``on``: 409 ``region_not_configured`` without one."""
    policy = policy or AdminPolicy.get_current()
    rule_set = rule_set_in_force(policy.spreading_region, on=on)
    if rule_set is None:
        raise PomaceError(409, "region_not_configured",
                          "Lo spandimento è disattivato: indica la regione nelle regole dello spandimento.",
                          region=policy.spreading_region or None)
    return rule_set


def plant_cycle():
    """The cycle of the mill's plant from its active lines with an extraction system: ``traditional``,
    ``continuous``, ``mixed`` (both), or None (no system said, or a percolation line)."""
    systems = set(ProcessingLine.objects.filter(is_active=True).exclude(extraction_system="")
                  .values_list("extraction_system", flat=True))
    if not systems:
        return None
    cycles = {CYCLE_OF_SYSTEM.get(system) for system in systems}
    if None in cycles:
        return None
    return MIXED if len(cycles) > 1 else cycles.pop()


def limit_for(rule_set, material, cycle, *, on=None):
    """The limit in m³/ha/year of ``material`` from a plant of ``cycle`` (module doc), or None."""
    if rule_set is None or cycle is None:
        return None
    values = [getattr(rule_set, field) for field in LIMIT_FIELDS[(material, cycle)]]
    if any(value is None for value in values):
        return None
    limit = min(Decimal(value) for value in values)
    cap = NATIONAL_CAP.get((material, cycle))
    if cap is not None:
        try:
            limit = min(limit, thresholds.value(cap, on=on))
        except thresholds.ThresholdMissing:
            pass
    return m3(limit)


def lead_days(rule_set, *, on=None) -> int:
    """The days of notice: the rule set's, never fewer than the national ones (art. 3)."""
    try:
        national = int(thresholds.value(thresholds.SPREADING_NOTICE_LEAD_DAYS, on=on))
    except thresholds.ThresholdMissing:
        national = 0
    return max(int(rule_set.notice_lead_days), national)


def year_start(rule_set, day):
    """The first day of the spreading year of ``day`` (a ``fixed`` year), or ``day`` itself
    (``rolling_365``)."""
    if rule_set.year_mode != SpreadingRuleSet.YEAR_FIXED:
        return day
    start = _fixed_day(day.year, rule_set.year_start_month, rule_set.year_start_day)
    return start if start <= day else _fixed_day(day.year - 1, rule_set.year_start_month, rule_set.year_start_day)


def _fixed_day(year, month, day):
    while True:
        try:
            return date(year, month, day)
        except ValueError:  # 29 February, 31 of a short month
            day -= 1


def windows(rule_set, day, later_days=()):
    """The windows ``(from, to)`` a new spreading on ``day`` must respect: the year that holds it
    (``fixed``), or every 365 days that end on it or on a later spreading of the plot (``rolling``)."""
    if rule_set.year_mode == SpreadingRuleSet.YEAR_FIXED:
        start = year_start(rule_set, day)
        nxt = _fixed_day(start.year + 1, rule_set.year_start_month, rule_set.year_start_day)
        return [(start, nxt - timedelta(days=1))]
    ends = sorted({day, *(other for other in later_days if day < other < day + timedelta(days=365))})
    return [(end - timedelta(days=364), end) for end in ends]


def area_of(parcel) -> Decimal:
    return Decimal(parcel.utilized_area_ha if parcel.utilized_area_ha is not None else parcel.area_ha)


def _events(parcel_id, material):
    return SpreadingEvent.objects.filter(parcel_id=parcel_id, material=material, voided_at__isnull=True)


def used_in(parcel_id, material, start, end, *, exclude_id=None) -> Decimal:
    queryset = _events(parcel_id, material).filter(spread_on__gte=start, spread_on__lte=end)
    if exclude_id is not None:
        queryset = queryset.exclude(pk=exclude_id)
    return m3(queryset.order_by().aggregate(total=Sum("m3"))["total"] or 0)


def check_limit(parcel, material, amount, day, rule_set, limit):
    """Raise 409 ``spreading_limit_exceeded`` when ``amount`` more on ``day`` breaks a window; the
    usage of the tightest window otherwise ``(used_after, allowed, window)``."""
    allowed = m3(limit * area_of(parcel))
    later = list(_events(parcel.pk, material).filter(spread_on__gt=day).values_list("spread_on", flat=True))
    worst = None
    for start, end in windows(rule_set, day, later):
        used = used_in(parcel.pk, material, start, end)
        after = used + amount
        if after > allowed:
            raise PomaceError(409, "spreading_limit_exceeded",
                              f"Oltre il limite di {m3_text(limit)} m³/ha nell'anno: {m3_text(used)} m³ già sparsi su "
                              f"{m3_text(allowed)} ammessi.",
                              parcel_id=parcel.pk, material=material, limit_m3_ha=m3_text(limit),
                              area_ha=str(area_of(parcel).quantize(HA_STEP)), allowed_m3=m3_text(allowed),
                              used_m3=m3_text(used), requested_m3=m3_text(amount), window_from=start.isoformat(),
                              window_to=end.isoformat())
        if worst is None or after > worst[0]:
            worst = (after, allowed, (start, end))
    return worst


# --- status -------------------------------------------------------------------------------------


def rule_set_body(rule_set):
    if rule_set is None:
        return None
    return {
        "id": rule_set.pk, "region": rule_set.region, "name": rule_set.name, "valid_from": rule_set.valid_from.isoformat(),
        "valid_to": rule_set.valid_to.isoformat() if rule_set.valid_to else None,
        **{field: m3_text(getattr(rule_set, field)) for field in SpreadingRuleSet.LIMIT_FIELDS},
        "notice_lead_days": rule_set.notice_lead_days, "storage_max_days": rule_set.storage_max_days,
        "year_mode": rule_set.year_mode, "year_start_month": rule_set.year_start_month,
        "year_start_day": rule_set.year_start_day, "source_title": rule_set.source_title, "source_url": rule_set.source_url,
        "verified": rule_set.verified, "notes": rule_set.notes,
    }


def status(policy=None, *, on=None) -> dict:
    """The head of the tab: whether the spreading is on, the rule set, the cycle and the limits."""
    from . import vegetation_water

    policy = policy or AdminPolicy.get_current()
    day = on or timezone.localdate()
    rule_set = rule_set_in_force(policy.spreading_region, on=day)
    cycle = plant_cycle()
    warning_days, max_days = vegetation_water.storage_limits(policy, on=day)
    return {
        "region": policy.spreading_region or None,
        "enabled": rule_set is not None,
        "rule_set": rule_set_body(rule_set),
        "plant_cycle": cycle,
        "limits": {material: m3_text(limit_for(rule_set, material, cycle, on=day)) for material in MATERIALS},
        "notice_lead_days": lead_days(rule_set, on=day) if rule_set is not None else None,
        "av_storage_warning_days": warning_days,
        "storage_max_days": max_days,
        "year_start": year_start(rule_set, day).isoformat() if rule_set is not None else None,
    }


def rule_sets() -> list:
    return [rule_set_body(row) for row in SpreadingRuleSet.objects.order_by("region", "-valid_from")]


def parcel_usage(parcel, *, on=None, policy=None) -> dict:
    """``{material: {limit_m3_ha, allowed_m3, used_m3, remaining_m3, window_from, window_to}}`` of a
    plot on a day (the window ending on it), None per material without a limit."""
    policy = policy or AdminPolicy.get_current()
    day = on or timezone.localdate()
    rule_set = rule_set_in_force(policy.spreading_region, on=day)
    cycle = plant_cycle()
    usage = {}
    for material in MATERIALS:
        limit = limit_for(rule_set, material, cycle, on=day)
        if limit is None:
            usage[material] = None
            continue
        start, end = windows(rule_set, day)[0]
        used = used_in(parcel.pk, material, start, end)
        allowed = m3(limit * area_of(parcel))
        usage[material] = {"limit_m3_ha": m3_text(limit), "allowed_m3": m3_text(allowed), "used_m3": m3_text(used),
                           "remaining_m3": m3_text(max(allowed - used, Decimal(0))), "window_from": start.isoformat(),
                           "window_to": end.isoformat()}
    return usage


# --- plots --------------------------------------------------------------------------------------


def _ha(value, field, *, required=True):
    return parse_decimal(value, field, places=4, maximum=HA_MAX, required=required)


def _comune(data, field="comune_code", *, required=True):
    value = text_field(data, field, COMUNE_DIGITS, required=required, code="invalid_comune_code")
    if value and not (value.isdigit() and len(value) == COMUNE_DIGITS):
        raise PomaceError(400, "invalid_comune_code", "Codice ISTAT del comune: 6 cifre.", field=field)
    return value


def _bool(data, field):
    value = data.get(field)
    if not isinstance(value, bool):
        raise PomaceError(400, "invalid_value", f"{field}: true o false.", field=field)
    return value


def _parcel_values(data, current=None):
    values = {}
    creating = current is None
    if creating or "comune_code" in data:
        values["comune_code"] = _comune(data)
    if "section" in data:
        values["section"] = text_field(data, "section", 4)
    for field, maximum in (("sheet", 10), ("parcel", 20)):
        if creating or field in data:
            values[field] = text_field(data, field, maximum, required=True, code="invalid_cadastre")
    if creating or "area_ha" in data:
        values["area_ha"] = _ha(data.get("area_ha"), "area_ha")
    if "utilized_area_ha" in data:
        values["utilized_area_ha"] = _ha(data.get("utilized_area_ha"), "utilized_area_ha", required=False)
    if "holder_id" in data:
        pk = as_id(data.get("holder_id"))
        if data.get("holder_id") in (None, ""):
            values["holder"] = None
        else:
            holder = Customer.objects.filter(pk=pk).first() if pk else None
            if holder is None:
                raise PomaceError(400, "invalid_customer", "Cliente non trovato.", field="holder_id")
            values["holder"] = holder
    if "holder_text" in data:
        values["holder_text"] = text_field(data, "holder_text", 200)
    if "tenure" in data:
        tenure = data.get("tenure") or ""
        if tenure not in TENURES:
            raise PomaceError(400, "invalid_tenure", f"Titolo di possesso: {', '.join(item for item in TENURES if item)}.",
                              field="tenure")
        values["tenure"] = tenure
    for field in SpreadingParcel.EXCLUSION_FIELDS + ("is_active",):
        if field in data:
            values[field] = _bool(data, field)
    if "exclusions_checked_on" in data:
        raw = data.get("exclusions_checked_on")
        values["exclusions_checked_on"] = parse_day(raw, "exclusions_checked_on") if raw not in (None, "") else None
    if "notes" in data:
        values["notes"] = text_field(data, "notes", 1000)
    return values


def _parcel_audit(parcel):
    """What the audit keeps of a plot: ids, areas and the exclusions (never its cadastre or holder)."""
    return {"parcel_id": parcel.pk, "area_ha": str(parcel.area_ha), "is_active": parcel.is_active,
            "has_holder": bool(parcel.holder_id or parcel.holder_text),
            "exclusions": [EXCLUSION_LETTERS[field] for field in SpreadingParcel.EXCLUSION_FIELDS if getattr(parcel, field)],
            "exclusions_checked_on": parcel.exclusions_checked_on.isoformat() if parcel.exclusions_checked_on else None}


def _check_parcel(parcel):
    if parcel.utilized_area_ha is not None and parcel.utilized_area_ha > parcel.area_ha:
        raise PomaceError(400, "invalid_area", "La SAU non supera la superficie.", field="utilized_area_ha")
    if parcel.is_active:
        clash = SpreadingParcel.objects.filter(
            comune_code=parcel.comune_code, section=parcel.section, sheet=parcel.sheet, parcel=parcel.parcel, is_active=True,
        ).exclude(pk=parcel.pk)
        if clash.exists():
            raise PomaceError(400, "duplicate_parcel", "Terreno già presente (stesso comune, foglio e particella).",
                              field="parcel")


def create_parcel(data, *, actor):
    data = data if isinstance(data, dict) else {}
    values = _parcel_values(data)
    parcel = SpreadingParcel(created_by=user_of(actor), **values)
    with transaction.atomic():
        _check_parcel(parcel)
        parcel.save()
        audit("spreading.parcel_created", _parcel_audit(parcel), actor=actor, target=parcel)
        publish(actor, parcel_id=parcel.pk)
    return parcel


def update_parcel(parcel_id, data, *, actor):
    data = data if isinstance(data, dict) else {}
    with transaction.atomic():
        parcel = SpreadingParcel.objects.select_for_update().filter(pk=as_id(parcel_id)).first() if as_id(parcel_id) else None
        if parcel is None:
            raise PomaceError(404, "not_found", "Terreno non trovato.")
        values = _parcel_values(data, parcel)
        if not values:
            raise PomaceError(400, "nothing_to_change", "Nessun campo da modificare.")
        cadastre = {"comune_code", "section", "sheet", "parcel"} & set(values)
        if cadastre and any(values[field] != getattr(parcel, field) for field in cadastre) and parcel.spreading_events.exists():
            raise PomaceError(409, "parcel_in_use", "Il catasto di un terreno con spandimenti non cambia: crea un nuovo terreno.",
                              parcel_id=parcel.pk)
        before = _parcel_audit(parcel)
        for field, value in values.items():
            setattr(parcel, field, value)
        _check_parcel(parcel)
        parcel.save()
        audit("spreading.parcel_updated", {**_parcel_audit(parcel), "fields": sorted(values)}, actor=actor, target=parcel,
              before=before, after=_parcel_audit(parcel))
        publish(actor, parcel_id=parcel.pk)
    return parcel


def exclusions_of(parcel) -> list:
    return [EXCLUSION_LETTERS[field] for field in SpreadingParcel.EXCLUSION_FIELDS if getattr(parcel, field)]


def check_stale(parcel, today=None) -> bool:
    today = today or timezone.localdate()
    return parcel.exclusions_checked_on is None or (today - parcel.exclusions_checked_on).days > STALE_CHECK_DAYS


# --- notices ------------------------------------------------------------------------------------


def _plots(raw, comune_code):
    """``[(parcel, material, planned_m3)]`` of a body: 400 ``plots_required``, ``invalid_plot``,
    ``duplicate_plot``, ``parcel_other_comune``; 409 ``parcel_excluded``."""
    if not isinstance(raw, list) or not raw:
        raise PomaceError(400, "plots_required", "Indica almeno un terreno con i m³ previsti.", field="plots")
    rows, seen = [], set()
    for index, item in enumerate(raw):
        if not isinstance(item, dict):
            raise PomaceError(400, "invalid_plot", "Terreno non valido.", index=index)
        pk = as_id(item.get("parcel_id"))
        parcel = SpreadingParcel.objects.filter(pk=pk, is_active=True).first() if pk else None
        if parcel is None:
            raise PomaceError(400, "invalid_plot", "Terreno non trovato o non attivo.", index=index)
        material = item.get("material")
        if not isinstance(material, str) or material not in MATERIALS:
            raise PomaceError(400, "invalid_material", f"Materiali: {', '.join(MATERIALS)}.", index=index)
        planned = parse_decimal(item.get("planned_m3"), "planned_m3", places=3, maximum=M3_MAX)
        if parcel.comune_code != comune_code:
            raise PomaceError(400, "parcel_other_comune", "Una comunicazione per comune: il terreno è di un altro comune.",
                              index=index, parcel_id=parcel.pk)
        if parcel.is_excluded:
            raise PomaceError(409, "parcel_excluded", "Il terreno ha un'esclusione dell'art. 5 della L. 574/1996.",
                              parcel_id=parcel.pk, exclusions=exclusions_of(parcel))
        if (parcel.pk, material) in seen:
            raise PomaceError(400, "duplicate_plot", "Ogni terreno e materiale una sola volta.", index=index)
        seen.add((parcel.pk, material))
        rows.append((parcel, material, planned))
    return rows


def _notice_values(data, current=None):
    values = {}
    creating = current is None
    if creating or "comune_code" in data:
        values["comune_code"] = _comune(data)
    if creating or "recipient" in data:
        values["recipient"] = text_field(data, "recipient", 200, required=True, code="invalid_recipient")
    for field in ("period_from", "period_to"):
        if creating or field in data:
            values[field] = parse_day(data.get(field), field, allow_future=True)
    if "form" in data or creating:
        form = data.get("form")
        if form not in (None, "") and form not in (SpreadingNotice.FORM_AV1, SpreadingNotice.FORM_AVS):
            raise PomaceError(400, "invalid_form", "Modello: AV1 o AVS.", field="form")
        values["form"] = form or None
    if "professional_kind" in data:
        kind = data.get("professional_kind") or ""
        if kind and kind not in PROFESSIONALS:
            raise PomaceError(400, "invalid_professional", f"Professionisti: {', '.join(PROFESSIONALS)}.", field="professional_kind")
        values["professional_kind"] = kind
    if "professional_registration" in data:
        values["professional_registration"] = text_field(data, "professional_registration", 80)
    if "report_date" in data:
        raw = data.get("report_date")
        values["report_date"] = parse_day(raw, "report_date") if raw not in (None, "") else None
    if "notes" in data:
        values["notes"] = text_field(data, "notes", 1000)
    return values


def _default_form(comune_code, exclude_id=None):
    """AV1 the first time for the comune, AVS after a notice sent there (the Campania guide)."""
    sent = SpreadingNotice.objects.filter(comune_code=comune_code, status=SpreadingNotice.STATUS_SENT)
    if exclude_id is not None:
        sent = sent.exclude(pk=exclude_id)
    return SpreadingNotice.FORM_AVS if sent.exists() else SpreadingNotice.FORM_AV1


def _notice_audit(notice):
    return {"notice_id": notice.pk, "status": notice.status, "form": notice.form, "rule_set_id": notice.rule_set_id,
            "year_start": notice.year_start.isoformat(), "period_from": notice.period_from.isoformat(),
            "period_to": notice.period_to.isoformat(), "sent_on": notice.sent_on.isoformat() if notice.sent_on else None,
            "has_protocol": bool(notice.protocol_number), "has_report": bool(notice.report_file_id),
            "plots": [{"parcel_id": plot.parcel_id, "material": plot.material, "planned_m3": m3_text(plot.planned_m3)}
                      for plot in notice.plots.all()]}


def _apply_notice(notice, values, plots, policy):
    for field, value in values.items():
        if field != "form":
            setattr(notice, field, value)
    if notice.period_to < notice.period_from:
        raise PomaceError(400, "invalid_period", "Il periodo finisce dopo l'inizio.", field="period_to")
    notice.rule_set = require_rule_set(policy, on=notice.period_from)
    notice.year_start = year_start(notice.rule_set, notice.period_from)
    if values.get("form"):
        notice.form = values["form"]
    elif not notice.form:
        notice.form = _default_form(notice.comune_code, exclude_id=notice.pk)
    if plots is not None:
        for parcel, _material, _planned in plots:
            if parcel.comune_code != notice.comune_code:
                raise PomaceError(400, "parcel_other_comune", "Una comunicazione per comune.", parcel_id=parcel.pk)


def create_notice(data, *, actor):
    """A draft notice: ``{comune_code, recipient, period_from, period_to, form?, plots: [{parcel_id,
    material, planned_m3}], professional_kind?, professional_registration?, report_date?, notes?}``."""
    data = data if isinstance(data, dict) else {}
    policy = AdminPolicy.get_current()
    values = _notice_values(data)
    plots = _plots(data.get("plots"), values["comune_code"])
    with transaction.atomic():
        notice = SpreadingNotice(created_by=user_of(actor), form="")
        _apply_notice(notice, values, plots, policy)
        notice.save()
        SpreadingNoticePlot.objects.bulk_create([SpreadingNoticePlot(notice=notice, parcel=parcel, material=material,
                                                                     planned_m3=planned) for parcel, material, planned in plots])
        audit("spreading.notice_created", _notice_audit(notice), actor=actor, target=notice)
        publish(actor, notice_id=notice.pk)
    return notice


def _locked_notice(notice_id):
    pk = as_id(notice_id)
    notice = SpreadingNotice.objects.select_for_update().filter(pk=pk).first() if pk else None
    if notice is None:
        raise PomaceError(404, "not_found", "Comunicazione non trovata.")
    return notice


def update_notice(notice_id, data, *, actor):
    """Edit a draft (409 ``notice_not_draft``); ``plots`` replaces them all."""
    data = data if isinstance(data, dict) else {}
    policy = AdminPolicy.get_current()
    with transaction.atomic():
        notice = _locked_notice(notice_id)
        if notice.status != SpreadingNotice.STATUS_DRAFT:
            raise PomaceError(409, "notice_not_draft", "Si modifica solo una bozza.", notice_id=notice.pk, current_status=notice.status)
        values = _notice_values(data, notice)
        plots = _plots(data.get("plots"), values.get("comune_code", notice.comune_code)) if "plots" in data else None
        if not values and plots is None:
            raise PomaceError(400, "nothing_to_change", "Nessun campo da modificare.")
        before = _notice_audit(notice)
        _apply_notice(notice, values, plots, policy)
        if plots is None and "comune_code" in values and notice.plots.exclude(parcel__comune_code=notice.comune_code).exists():
            raise PomaceError(400, "parcel_other_comune", "I terreni sono di un altro comune.", field="comune_code")
        notice.save()
        if plots is not None:
            notice.plots.all().delete()
            SpreadingNoticePlot.objects.bulk_create([SpreadingNoticePlot(notice=notice, parcel=parcel, material=material,
                                                                         planned_m3=planned) for parcel, material, planned in plots])
        audit("spreading.notice_updated", {**_notice_audit(notice), "fields": sorted(values) + (["plots"] if plots else [])},
              actor=actor, target=notice, before=before)
        publish(actor, notice_id=notice.pk)
    return notice


def attach_report(notice_id, data, files, *, actor):
    """The technical report of a notice not withdrawn (art. 3): ``report_file`` and the
    professional's fields."""
    data = data if isinstance(data, dict) else {}
    upload = (files or {}).get("report_file") if files else None
    if upload is None:
        raise PomaceError(400, "file_required", "Allega la relazione tecnica.", field="report_file")
    values = {key: value for key, value in _notice_values(data, current=True).items()
              if key in ("professional_kind", "professional_registration", "report_date")}
    with transaction.atomic():
        notice = _locked_notice(notice_id)
        if notice.status == SpreadingNotice.STATUS_WITHDRAWN:
            raise PomaceError(409, "notice_withdrawn", "La comunicazione è ritirata.", notice_id=notice.pk)
        notice.report_file = store_file(upload, kind=ProtectedFile.KIND_TECHNICAL_REPORT, actor=actor)
        for field, value in values.items():
            setattr(notice, field, value)
        notice.save()
        audit("spreading.notice_updated", {**_notice_audit(notice), "fields": ["report_file", *sorted(values)]}, actor=actor,
              target=notice)
        publish(actor, notice_id=notice.pk)
    return notice


def send_notice(notice_id, data, *, actor):
    """A draft sent: ``{sent_on?, protocol_number?, protocol_date?}`` (``sent_on`` today by default,
    never in the future). Returns ``(notice, warnings)``: ``technical_report_missing`` for an AV1
    without the report."""
    data = data if isinstance(data, dict) else {}
    today = timezone.localdate()
    sent_on = parse_day(data.get("sent_on"), "sent_on", default=today)
    protocol = text_field(data, "protocol_number", 40)
    raw = data.get("protocol_date")
    protocol_date = parse_day(raw, "protocol_date") if raw not in (None, "") else None
    with transaction.atomic():
        notice = _locked_notice(notice_id)
        if notice.status != SpreadingNotice.STATUS_DRAFT:
            raise PomaceError(409, "notice_not_draft", "Si invia solo una bozza.", notice_id=notice.pk, current_status=notice.status)
        if not notice.plots.exists():
            raise PomaceError(400, "plots_required", "La comunicazione non ha terreni.", notice_id=notice.pk)
        notice.status = SpreadingNotice.STATUS_SENT
        notice.sent_on = sent_on
        notice.protocol_number = protocol
        notice.protocol_date = protocol_date
        notice.save(update_fields=["status", "sent_on", "protocol_number", "protocol_date"])
        warnings = notice_warnings(notice)
        audit("spreading.notice_sent", {**_notice_audit(notice), "warnings": [item["code"] for item in warnings]}, actor=actor,
              target=notice)
        publish(actor, notice_id=notice.pk, status=notice.status)
    return notice, warnings


def notice_warnings(notice) -> list:
    warnings = []
    if notice.form == SpreadingNotice.FORM_AV1 and not notice.report_file_id:
        warnings.append({"code": "technical_report_missing", "severity": "warning", "notice_id": notice.pk})
    return warnings


def withdraw_notice(notice_id, data, *, actor):
    """Withdraw a notice with a reason (409 ``notice_has_events`` while it has events, ``already_withdrawn``)."""
    data = data if isinstance(data, dict) else {}
    reason = clean_reason(data.get("reason"))
    with transaction.atomic():
        notice = _locked_notice(notice_id)
        if notice.status == SpreadingNotice.STATUS_WITHDRAWN:
            raise PomaceError(409, "already_withdrawn", "La comunicazione è già ritirata.", notice_id=notice.pk)
        if notice.events.filter(voided_at__isnull=True).exists():
            raise PomaceError(409, "notice_has_events", "La comunicazione ha spandimenti registrati: annullali prima.",
                              notice_id=notice.pk)
        notice.status = SpreadingNotice.STATUS_WITHDRAWN
        notice.withdrawn_at = timezone.now()
        notice.withdrawn_by = user_of(actor)
        notice.withdraw_reason = reason
        notice.save(update_fields=["status", "withdrawn_at", "withdrawn_by", "withdraw_reason"])
        audit("spreading.notice_withdrawn", {"notice_id": notice.pk, "reason": reason}, actor=actor, target=notice)
        publish(actor, notice_id=notice.pk, status=notice.status)
    return notice


# --- the register -------------------------------------------------------------------------------


def _find_notice(notice_id, parcel, material, day):
    """The sent notice of the plot for the material: the one named, else the one whose period holds
    the day, else the latest sent; 409 ``notice_missing``."""
    covering = SpreadingNotice.objects.filter(status=SpreadingNotice.STATUS_SENT, plots__parcel=parcel,
                                              plots__material=material).distinct()
    if notice_id not in (None, ""):
        pk = as_id(notice_id)
        notice = SpreadingNotice.objects.select_for_update().filter(pk=pk).first() if pk else None
        if notice is None:
            raise PomaceError(400, "invalid_notice", "Comunicazione non trovata.", field="notice_id")
        if notice.status != SpreadingNotice.STATUS_SENT or not covering.filter(pk=notice.pk).exists():
            raise PomaceError(409, "notice_missing", "La comunicazione indicata non è inviata o non comprende il terreno e il "
                              "materiale.", notice_id=notice.pk, parcel_id=parcel.pk, material=material)
        return notice
    candidate = (covering.filter(period_from__lte=day, period_to__gte=day).order_by("-sent_on", "-id").first()
                 or covering.order_by("-sent_on", "-id").first())
    if candidate is None:
        raise PomaceError(409, "notice_missing", "Manca una comunicazione inviata al sindaco per questo terreno e materiale.",
                          parcel_id=parcel.pk, material=material)
    return SpreadingNotice.objects.select_for_update().get(pk=candidate.pk)


def _wet_pomace_exit(value):
    if value in (None, ""):
        return None
    pk = as_id(value)
    movement = PomaceMovement.objects.select_for_update().filter(pk=pk).first() if pk else None
    if movement is None or movement.kind != PomaceMovement.KIND_EXIT or movement.destination not in (
            PomaceMovement.DESTINATION_OWN_REUSE, PomaceMovement.DESTINATION_SPREADING_THIRD_PARTY):
        raise PomaceError(400, "invalid_pomace_movement", "L'uscita di sansa non è uno spandimento.", field="pomace_movement_id")
    if PomaceMovement.objects.filter(reverses_id=movement.pk).exists():
        raise PomaceError(409, "movement_reversed", "L'uscita di sansa è stata stornata.", movement_id=movement.pk)
    if SpreadingEvent.objects.filter(pomace_movement_id=movement.pk).exists():
        raise PomaceError(409, "movement_in_event", "L'uscita di sansa è già in uno spandimento.", movement_id=movement.pk)
    return movement


def record_event(data, *, actor):
    """A spreading done (module doc): ``{spread_on?, parcel_id, material, m3, notice_id?,
    container_id?, pomace_movement_id?, transport_document?, vehicle_plate?, performed_by_text?,
    notes?}``. Returns ``(event, warnings)``."""
    from . import vegetation_water

    data = data if isinstance(data, dict) else {}
    policy = AdminPolicy.get_current()
    today = timezone.localdate()
    day = parse_day(data.get("spread_on"), "spread_on", default=today)
    material = data.get("material")
    if not isinstance(material, str) or material not in MATERIALS:
        raise PomaceError(400, "invalid_material", f"Materiali: {', '.join(MATERIALS)}.", field="material")
    amount = parse_decimal(data.get("m3"), "m3", places=3, maximum=M3_MAX)
    rule_set = require_rule_set(policy, on=day)
    transport = text_field(data, "transport_document", 60)
    plate = text_field(data, "vehicle_plate", 16)
    performer = text_field(data, "performed_by_text", 120)
    notes = text_field(data, "notes", 1000)
    if material == SPREADING_MATERIAL_WET_POMACE and data.get("container_id") not in (None, ""):
        raise PomaceError(400, "container_not_for_pomace", "Le sanse umide non vengono da un contenitore delle acque.",
                          field="container_id")
    cycle = plant_cycle()
    limit = limit_for(rule_set, material, cycle, on=day)
    with transaction.atomic():
        pk = as_id(data.get("parcel_id"))
        parcel = SpreadingParcel.objects.select_for_update().filter(pk=pk, is_active=True).first() if pk else None
        if parcel is None:
            raise PomaceError(400, "invalid_parcel", "Terreno non trovato o non attivo.", field="parcel_id")
        if parcel.is_excluded:
            raise PomaceError(409, "parcel_excluded", "Il terreno ha un'esclusione dell'art. 5 della L. 574/1996.",
                              parcel_id=parcel.pk, exclusions=exclusions_of(parcel))
        if limit is None:
            raise PomaceError(409, "limit_missing", "Le regole della regione non definiscono un limite per questo materiale e "
                              "questo impianto.", material=material, plant_cycle=cycle, rule_set_id=rule_set.pk)
        notice = _find_notice(data.get("notice_id"), parcel, material, day)
        lead = lead_days(rule_set, on=day)
        if (day - notice.sent_on).days < lead:
            raise PomaceError(409, "notice_too_recent", f"La comunicazione va inviata almeno {lead} giorni prima.",
                              notice_id=notice.pk, sent_on=notice.sent_on.isoformat(), lead_days=lead,
                              earliest_on=(notice.sent_on + timedelta(days=lead)).isoformat())
        used_after, allowed, window = check_limit(parcel, material, amount, day, rule_set, limit)
        container = None
        water = None
        if material == SPREADING_MATERIAL_VEGETATION_WATER and data.get("container_id") not in (None, ""):
            container = vegetation_water._locked(data.get("container_id"))
            vegetation_water.check_stock(container, amount)
        pomace_exit = _wet_pomace_exit(data.get("pomace_movement_id")) if material == SPREADING_MATERIAL_WET_POMACE else None
        warnings = _event_warnings(parcel, notice, material, amount, day, used_after, allowed, window, rule_set)
        if container is not None:
            moment = timezone.now() if day == today else timezone.make_aware(datetime.combine(day, time(12, 0)))
            water = VWM.objects.create(
                container=container, kind=VWM.KIND_SPREADING, direction=VWM.DIRECTION_OUT, m3=amount, occurred_at=moment,
                campaign=Campaign.for_date(day), transport_document=transport, reason="Spandimento",
                created_by=user_of(actor),
            )
        event = SpreadingEvent.objects.create(
            spread_on=day, parcel=parcel, notice=notice, material=material, m3=amount, container=container,
            water_movement=water, pomace_movement=pomace_exit, transport_document=transport, vehicle_plate=plate,
            performed_by=user_of(actor), performed_by_text=performer, notes=notes, created_by=user_of(actor),
        )
        audit("spreading.event_recorded", {
            "event_id": event.pk, "spread_on": day.isoformat(), "parcel_id": parcel.pk, "notice_id": notice.pk,
            "material": material, "m3": m3_text(amount), "container_id": event.container_id,
            "water_movement_id": event.water_movement_id, "pomace_movement_id": event.pomace_movement_id,
            "used_m3": m3_text(used_after), "allowed_m3": m3_text(allowed), "warnings": [item["code"] for item in warnings],
        }, actor=actor, target=event)
        if container is not None:
            vegetation_water._refresh([container.pk], actor=actor)
        publish(actor, event_id=event.pk, parcel_id=parcel.pk, notice_id=notice.pk, container_id=event.container_id)
    return event, warnings


def _event_warnings(parcel, notice, material, amount, day, used_after, allowed, window, rule_set):
    warnings = []
    if allowed > 0 and used_after >= (allowed * NEAR_RATIO).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP):
        warnings.append({"code": "spreading_limit_near", "severity": "warning", "used_m3": m3_text(used_after),
                         "allowed_m3": m3_text(allowed)})
    if not notice.period_from <= day <= notice.period_to:
        warnings.append({"code": "event_outside_notice_period", "severity": "warning", "notice_id": notice.pk,
                         "period_from": notice.period_from.isoformat(), "period_to": notice.period_to.isoformat()})
    plot = notice.plots.filter(parcel=parcel, material=material).first()
    if plot is not None:
        spread = notice.events.filter(parcel=parcel, material=material, voided_at__isnull=True).aggregate(total=Sum("m3"))["total"]
        total = m3((spread or 0) + amount)
        if total > plot.planned_m3:
            warnings.append({"code": "notice_quantity_exceeded", "severity": "warning", "notice_id": notice.pk,
                             "planned_m3": m3_text(plot.planned_m3), "spread_m3": m3_text(total)})
    if check_stale(parcel, day):
        warnings.append({"code": "parcel_check_stale", "severity": "warning", "parcel_id": parcel.pk,
                         "checked_on": parcel.exclusions_checked_on.isoformat() if parcel.exclusions_checked_on else None})
    other = SPREADING_MATERIAL_WET_POMACE if material == SPREADING_MATERIAL_VEGETATION_WATER else SPREADING_MATERIAL_VEGETATION_WATER
    start, end = window
    if _events(parcel.pk, other).filter(spread_on__gte=start, spread_on__lte=end).exists():
        warnings.append({"code": "same_parcel_av_and_pomace", "severity": "warning", "parcel_id": parcel.pk})
    if notice.form == SpreadingNotice.FORM_AV1 and not notice.report_file_id:
        warnings.append({"code": "technical_report_missing", "severity": "warning", "notice_id": notice.pk})
    return warnings


def void_event(event_id, data, *, actor):
    """Void an event with a reason: its water goes back to the container (a reversal)."""
    from . import vegetation_water

    data = data if isinstance(data, dict) else {}
    reason = clean_reason(data.get("reason"))
    with transaction.atomic():
        found = SpreadingEvent.objects.filter(pk=as_id(event_id)).first() if as_id(event_id) else None
        if found is None:
            raise PomaceError(404, "not_found", "Spandimento non trovato.")
        SpreadingParcel.objects.select_for_update().filter(pk=found.parcel_id).first()
        if found.container_id:
            vegetation_water.lock_containers([found.container_id])
        event = SpreadingEvent.objects.select_for_update().get(pk=found.pk)
        if event.voided_at is not None:
            raise PomaceError(409, "already_voided", "Lo spandimento è già annullato.", event_id=event.pk)
        event.voided_at = timezone.now()
        event.voided_by = user_of(actor)
        event.void_reason = reason
        event.save(update_fields=["voided_at", "voided_by", "void_reason"])
        reversal = None
        if event.water_movement_id and not VWM.objects.filter(reverses_id=event.water_movement_id).exists():
            reversal = vegetation_water._reversal_of(event.water_movement, reason=f"Spandimento annullato: {reason}", actor=actor)
        audit("spreading.event_voided", {"event_id": event.pk, "reason": reason, "reversal_id": reversal.pk if reversal else None},
              actor=actor, target=event)
        if event.container_id:
            vegetation_water._refresh([event.container_id], actor=actor)
        publish(actor, event_id=event.pk, parcel_id=event.parcel_id, container_id=event.container_id)
    return event


EXPORT_COLUMNS = (
    "data", "comune_istat", "sezione", "foglio", "particella", "superficie_ha", "materiale", "m3", "comunicazione",
    "protocollo", "contenitore", "documento_trasporto", "targa", "eseguito_da", "annullato",
)


def _cell(value):
    from ..spreadsheet import text_cell

    return text_cell(" ".join(str(value or "").split()))


def export_csv(queryset, *, actor) -> str:
    """The register as CSV (UTF-8 with BOM, ``;``), for the comune or the notice of the filter;
    audited ``spreading.exported`` with the count only."""
    rows = list(queryset.select_related("parcel", "notice", "container").order_by("spread_on", "id"))
    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=";", lineterminator="\r\n")
    writer.writerow(EXPORT_COLUMNS)
    for event in rows:
        parcel, notice = event.parcel, event.notice
        writer.writerow([
            event.spread_on.isoformat(), parcel.comune_code, _cell(parcel.section), _cell(parcel.sheet), _cell(parcel.parcel),
            str(parcel.area_ha), event.material, m3_text(event.m3), notice.pk, _cell(notice.protocol_number),
            _cell(event.container.code if event.container_id else ""), _cell(event.transport_document),
            _cell(event.vehicle_plate), _cell(event.performed_by_text), "S" if event.voided_at else "N",
        ])
    audit("spreading.exported", {"rows": len(rows)}, actor=actor)
    return "\ufeff" + buffer.getvalue()


# --- the reconciliation -------------------------------------------------------------------------


def detect_items(container_ids=None) -> list:
    """``AV_STORAGE_OVER_30_DAYS`` for every container whose oldest water is older than the storage
    limit (module doc); ``container_ids``: only those."""
    from . import vegetation_water

    today = timezone.localdate()
    _warning, max_days = vegetation_water.storage_limits(on=today)
    wanted = None if container_ids is None else set(container_ids)
    campaign_id = Campaign.for_date(today).pk
    findings = []
    for container_id, age in sorted(vegetation_water.ages(today=today).items()):
        if wanted is not None and container_id not in wanted:
            continue
        if age["age_days"] <= max_days:
            continue
        findings.append({"code": AV_STORAGE_OVER_30_DAYS, "subject": ("vegetation_water_container", container_id),
                         "customer_id": None, "campaign_id": campaign_id,
                         "details": {"container_id": container_id, "age_days": age["age_days"], "max_days": max_days,
                                     "stock_m3": age["stock_m3"], "oldest_on": age["oldest_on"]}})
    return findings


def container_ids_with_water() -> list:
    from . import vegetation_water

    return sorted(set(vegetation_water.stocks()) | set(VegetationWaterContainer.objects.values_list("id", flat=True)))


# --- the PDF of a notice ------------------------------------------------------------------------


def _ddmmyyyy(day):
    return day.strftime("%d/%m/%Y") if day else "-"


def _number(value, places=3):
    if value is None:
        return "-"
    text = f"{Decimal(value):,.{places}f}"
    return text.replace(",", "X").replace(".", ",").replace("X", ".")


def render_pdf(notice) -> bytes:
    """The notice to the mayor (A4) with the contents of the Campania guide: part A (the mill: plant,
    potential, estimates), part B (the plots: cadastre, areas, holder, title, planned m³), part C
    (the containers), the technical report, the period. A draft to sign and send: never stored."""
    from reportlab.lib.units import mm

    from . import pdf

    config = AppConfiguration.get_current()
    buffer = BytesIO()
    title = "Comunicazione preventiva di spandimento (L. 574/1996, art. 3)"
    canvas = pdf.new_canvas(buffer, title=title, author=config.legal_name or config.mill_name)
    width, _height = pdf.page_size("a4")
    margin = pdf.HEADER_MARGIN_MM * mm
    usable = width - 2 * margin
    y = pdf.mill_header(canvas, config, title=title)
    head = [
        ("Destinatario", notice.recipient),
        ("Comune dei terreni (ISTAT)", notice.comune_code),
        ("Modello", notice.get_form_display()),
        ("Anno di spandimento dal", _ddmmyyyy(notice.year_start)),
        ("Periodo di spandimento", f"dal {_ddmmyyyy(notice.period_from)} al {_ddmmyyyy(notice.period_to)}"),
        ("Regole applicate", f"{notice.rule_set.name} (da verificare con il consulente ambientale)"
         if not notice.rule_set.verified else notice.rule_set.name),
    ]
    if notice.sent_on:
        head.append(("Inviata il", _ddmmyyyy(notice.sent_on)))
    if notice.protocol_number:
        head.append(("Protocollo", f"{notice.protocol_number} del {_ddmmyyyy(notice.protocol_date)}"))
    y = pdf.draw_table(canvas, head, x=margin, y=y, widths=[55 * mm, usable - 55 * mm]) - 4 * mm
    lines = list(ProcessingLine.objects.filter(is_active=True).order_by("code"))
    capacity = sum((line.capacity_t_per_8h or 0 for line in lines), Decimal(0))
    cycle = plant_cycle()
    plots = list(notice.plots.select_related("parcel__holder").order_by("id"))
    totals = {material: sum((plot.planned_m3 for plot in plots if plot.material == material), Decimal(0)) for material in MATERIALS}
    part_a = [
        ("A. Frantoio", ""),
        ("Ragione sociale", config.legal_name or config.mill_name),
        ("Sede legale", config.registered_office or "-"),
        ("Stabilimento", config.plant_address or config.registered_office or "-"),
        ("Partita IVA", config.vat_number or "-"),
        ("Tipo di impianto", (", ".join(f"{line.code} {line.get_extraction_system_display()}" for line in lines) or "-")
         + (f" ({CYCLE_LABELS[cycle]})" if cycle else "")),
        ("Potenzialità (t/8 h)", _number(capacity, 2) if capacity else "-"),
        ("Acque di vegetazione previste", f"{_number(totals[SPREADING_MATERIAL_VEGETATION_WATER])} m³"),
        ("Sanse umide previste", f"{_number(totals[SPREADING_MATERIAL_WET_POMACE])} m³"),
    ]
    y = pdf.draw_table(canvas, part_a, x=margin, y=y, widths=[55 * mm, usable - 55 * mm], header=True) - 4 * mm
    plot_rows = [("B. Terreno (sez./foglio/particella)", "Sup. ha", "SAU ha", "Titolare", "Titolo", "Materiale", "m³ previsti")]
    for plot in plots:
        parcel = plot.parcel
        holder = parcel.holder.full_name if parcel.holder_id else parcel.holder_text
        cadastre = "/".join(part for part in (parcel.section, parcel.sheet, parcel.parcel) if part)
        plot_rows.append((cadastre, _number(parcel.area_ha, 4), _number(parcel.utilized_area_ha, 4), holder or "-",
                          parcel.get_tenure_display() if parcel.tenure else "-", MATERIAL_LABELS[plot.material],
                          _number(plot.planned_m3)))
    widths = [34 * mm, 16 * mm, 16 * mm, usable - 34 * mm - 16 * mm * 2 - 20 * mm - 26 * mm - 20 * mm, 20 * mm, 26 * mm, 20 * mm]
    y = pdf.draw_table(canvas, plot_rows, x=margin, y=y, widths=widths, header=True, font_size=8) - 4 * mm
    containers = list(VegetationWaterContainer.objects.filter(is_active=True).order_by("code"))
    part_c = [("C. Contenitore di stoccaggio", "Ubicazione", "Volume m³", "Comunicazione di stoccaggio")]
    for container in containers:
        part_c.append((f"{container.code} - {container.name}", container.location or "-", _number(container.volume_m3),
                       f"{container.storage_notice_ref} del {_ddmmyyyy(container.storage_notice_date)}"
                       if container.storage_notice_ref else "-"))
    if len(part_c) == 1:
        part_c.append(("-", "-", "-", "-"))
    y = pdf.draw_table(canvas, part_c, x=margin, y=y, widths=[50 * mm, usable - 50 * mm - 25 * mm - 50 * mm, 25 * mm, 50 * mm],
                       header=True, font_size=8) - 4 * mm
    professional = dict(SpreadingNotice.PROFESSIONAL_CHOICES).get(notice.professional_kind, "")
    report = [
        ("Relazione tecnica", "allegata" if notice.report_file_id else "da allegare"),
        ("Professionista", professional or "-"),
        ("Iscrizione all'albo", notice.professional_registration or "-"),
        ("Data della relazione", _ddmmyyyy(notice.report_date)),
    ]
    y = pdf.draw_table(canvas, report, x=margin, y=y, widths=[55 * mm, usable - 55 * mm]) - 10 * mm
    pdf.draw_table(canvas, [("Luogo e data", "Firma del legale rappresentante")], x=margin, y=y, widths=[usable / 2, usable / 2])
    canvas.showPage()
    canvas.save()
    return buffer.getvalue()


def print_notice(notice_id, *, actor):
    """``(notice, pdf bytes)``, audited ``spreading.notice_printed`` (ids only)."""
    pk = as_id(notice_id)
    notice = SpreadingNotice.objects.select_related("rule_set").filter(pk=pk).first() if pk else None
    if notice is None:
        raise PomaceError(404, "not_found", "Comunicazione non trovata.")
    document = render_pdf(notice)
    audit("spreading.notice_printed", {"notice_id": notice.pk, "status": notice.status}, actor=actor, target=notice)
    return notice, document
