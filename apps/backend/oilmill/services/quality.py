"""Quality: analyses and the classification that rests on them (WG-Q, wave G;
docs/specs/parere-ondata-g.md §1). The "a freddo" (processing lines, temperature readings, the
eligibility of a milling and its propagation in the tanks) is services.quality_cold; the quality
view of a tank, the classification deadlines and the tank's sign are services.quality_tanks.

**Limits and the proposed category** (§1.2, Reg. UE 2022/2104 annex I, table A):
- ``limits_on(day)``: the ``OilQualityLimit`` row in force on ``day`` for each (parameter,
  category): the latest ``valid_from`` not after it, still valid that day.
- ``evaluate(values, *, on)`` / ``category_for(analysis, *, on=None)``: ``{"category": "evo" |
  "virgin" | "lampante" | None, "reasons": [...], "out_of_range": [...], "missing": [...],
  "lampante_certain": [...], "limits_on"}``. ``on`` defaults to the day of the sampling (the oil the
  analysis describes is the oil sampled: the versions in force then). Each value is compared
  directly with the limit at the limit's decimals (art. 9 par. 5 of 2022/2105: the rounded values
  of the test report, no tolerance; ``lte`` at most, ``gt`` above, ``eq`` equal). For EVO and then
  virgin a category is *met* when no limit fails and every parameter it limits is given, *failed*
  when one present value is out (note b: one is enough), *unknown* otherwise. EVO when met; else
  virgin when met; else lampante when virgin failed (the fallback of note c, also with acidity
  ≤ 2.0); else None, with ``organoleptic_missing`` (no Md or Mf) and/or ``parameter_missing``. The
  rounding is the one of annex I note a): the value at the limit's decimals, half up (ΔK 0.014 is
  0.01, 0.015 is 0.02). A limit of the purity (the waxes: C42+C44+C46 for extra vergine and
  vergine, C40+C42+C44+C46 for lampante) or one not ``verified`` never decides: out of range it is
  the warning ``purity_out_of_range`` (only for the category proposed, or for extra vergine and
  vergine when none is) / ``unverified_limit_out_of_range``, the decision stays human; ``purity``
  lists them per category. The lampante's own limits only explain a certain lampante
  (``lampante_certain``; the Md also by note 3, Md ≤ 3.5 with Mf = 0.0). The polyphenols have no
  rule. Without any limit in force for a category (a table not seeded) nothing is proved:
  ``limits_missing``, never an extra vergine by default. ``evaluate_stricter(values, days)``: the
  limits of several days, the stricter result (Q-5).

**Laboratories and panels**: ``laboratory_state`` (``accredited``: body and number, not expired;
``expired``; ``not_accredited``) and ``panel_state`` (``recognized``; ``review_overdue``;
``not_recognized``); created and changed (never deleted: ``is_active``) with the audit
``quality.laboratory_*`` / ``quality.panel_*`` (ids and field names, never a name).

**Samples** (§1.2 "Campionamento"): ``create_sample`` gives the code of the campaign of the
sampling day (``numbering.allocate("sample:<label>")``, ``C<yy>-<nnnn>``); the subject is a tank and
its owner (``customer_id`` null: the mill; 409 ``no_stock`` without oil of that owner there at that
moment, ``represented_kg`` by default the stock then), a partita (its milling), or a lot. An
official control records where the operator's aliquot is kept (400 without it). Only the shipping
fields change afterwards (``update_sample``); ``void_sample`` with a reason (409
``sample_has_analyses`` while a live analysis cites it).

**Analyses**: ``create_analysis`` (the parameters at the decimals of their columns, K268 or K270
named, Md and Mf 0-10, the report not before the sampling), its proposal stored
(``proposed_category``, ``proposal_reasons``); ``attach_certificate`` keeps the file in the protected
archive (services.archive, never under MEDIA; once: 409 ``certificate_present``); ``void_analysis``
with a reason (409 ``analysis_in_use`` while a classification not reversed rests on it).

**The classification** (``classification_check``, called by services.sian.classifications.record
under the tank's lock): the analysis read again with the limits in force on the day of the
sampling and on the day of the classification, the stricter of the two (Q-5). With
``analysis_id`` 409 ``analysis_voided``, ``analysis_subject_mismatch`` (another tank or owner),
``analysis_predates_load`` (a sample of the tank and a load into it, of any owner, after the
sampling: policy ``analysis_sample_after_last_load`` block, else a confirmation with a reason),
``analysis_not_representative`` (a sample of a partita while the tank held other oil at its load or
received other loads after it, up to the classification day; Reg. UE 2022/2105 art. 5 par. 2:
policy ``analysis_representativeness``, a confirmation with a reason by default, else block),
``organoleptic_missing`` (EVO or virgin without Md and Mf), ``analysis_does_not_support`` (a value
out of the limits of the category chosen: never overridden), ``parameter_missing`` (a chemical
parameter of that category not given: policy ``analysis_parameters_required``, a confirmation with
a reason by default, else block); the warnings ``classification_below_analysis``,
``analysis_stale`` (older than ``analysis_max_age_days`` from the sampling), ``purity_out_of_range``
(a purity limit of the category chosen);
``lab_not_accredited`` and ``panel_not_recognized`` (the panel only for EVO and virgin) a warning or a
confirmation by the policy. Without an analysis: 409 ``analysis_required`` (policy ``block``) or the
confirmation ``analysis_missing`` with a reason (``confirm``; the lampante's own policy). A
confirmation is ``acknowledge: [codes]`` and, where a warning says ``reason_required``,
``override_reason`` (10-300 characters); otherwise 409 ``confirmation_required {warnings}``. After the
classification: ``quality.override`` in the audit when something was confirmed (ids, codes, the
reason; never a name) and ``quality.updated``.

Every write is in a transaction, with its audit (the actor explicit; ids, codes, kg and values as
text, never a name nor the file's name) and ``quality.updated`` on the staff sockets once committed.
"""

from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .. import oil_categories
from ..models import (
    AdminPolicy,
    BottlingRun,
    Campaign,
    Customer,
    Laboratory,
    OilAnalysis,
    OilClassification,
    OilQualityLimit,
    OilSample,
    ProtectedFile,
    QueueTicket,
    StorageTank,
    TankMovement,
    TastingPanel,
)
from . import numbering
from .audit import record as audit
from .common import day_iso, iso, start_of, user_or_none, years_before
from .quality_common import (
    QualityError,
    audit_owner,
    column_text,
    customer_ref,
    local_day,
    parse_bool,
    parse_choice,
    parse_codes,
    parse_day,
    parse_decimal,
    parse_id,
    parse_moment,
    parse_reason,
    parse_text,
    publish,
    quantize,
    text,
)

TM = TankMovement
EVO, VIRGIN, LAMPANTE = oil_categories.EVO, oil_categories.VIRGIN, oil_categories.LAMPANTE
CATEGORIES = (EVO, VIRGIN, LAMPANTE)
DECIDING = (EVO, VIRGIN)
RANK = {LAMPANTE: 1, VIRGIN: 2, EVO: 3}
ORGANOLEPTIC = ("median_defect", "median_fruity")
# the purity criteria (the waxes: C42+C44+C46 for extra vergine and vergine, C40+C42+C44+C46 for
# lampante, Reg. delegato UE 2026/2358): out of range a warning, never a category
PURITY = frozenset({"waxes", "waxes_c40_c46"})
STATUS_RANK = {"met": 0, "unknown": 1, "failed": 2}
# the parameters of an analysis: (decimals, max digits, minimum, maximum) of their columns
PARAMETERS = {
    "free_acidity": (2, 5, Decimal("0"), Decimal("100")),
    "peroxide_value": (1, 5, Decimal("0"), None),
    "k232": (2, 5, Decimal("0"), None),
    "k_ext": (2, 5, Decimal("0"), None),
    "delta_k": (3, 5, Decimal("-1.000"), Decimal("1.000")),
    "median_defect": (1, 3, Decimal("0"), Decimal("10")),
    "median_fruity": (1, 3, Decimal("0"), Decimal("10")),
    "ethyl_esters": (0, 6, Decimal("0"), None),
    "waxes": (0, 6, Decimal("0"), None),
    "waxes_c40_c46": (0, 6, Decimal("0"), None),
    "polyphenols": (0, 6, Decimal("0"), None),
}
EXTRA_MAX = 30
SAMPLE_COUNTER = "sample:{label}"
ALIQUOTS_MAX = 20
LAB_STATES = ("accredited", "expired", "not_accredited")
PANEL_STATES = ("recognized", "review_overdue", "not_recognized")
ANALYSIS_REF_MAX = 60
OVERRIDE_EVENT = "quality.override"


# --- limits and the proposed category ----------------------------------------------------------


def limits_on(day) -> dict:
    """``{(parameter, category): OilQualityLimit}`` in force on ``day``."""
    rows = (
        OilQualityLimit.objects.filter(valid_from__lte=day).filter(Q(valid_to__isnull=True) | Q(valid_to__gte=day))
        .order_by("parameter", "category", "-valid_from")
    )
    found = {}
    for row in rows:
        found.setdefault((row.parameter, row.category), row)
    return found


def _places(decimals):
    return Decimal(1).scaleb(-decimals)


def meets(value, limit) -> bool:
    """Whether ``value`` meets ``limit``: both at the limit's decimals, compared directly."""
    places = _places(limit.decimals)
    number, bound = quantize(value, places), quantize(limit.value, places)
    comparison = limit.comparison
    if comparison == OilQualityLimit.COMPARE_LTE:
        return number <= bound
    if comparison == OilQualityLimit.COMPARE_LT:
        return number < bound
    if comparison == OilQualityLimit.COMPARE_GT:
        return number > bound
    if comparison == OilQualityLimit.COMPARE_GTE:
        return number >= bound
    return number == bound


def _limit_view(limit, value, *, note=None) -> dict:
    view = {
        "parameter": limit.parameter, "category": limit.category, "comparison": limit.comparison,
        "limit": column_text(limit.value, limit.decimals), "value": None if value is None else column_text(value, limit.decimals),
        "verified": limit.verified,
    }
    if note:
        view["note"] = note
    return view


def lampante_note(values, limit):
    """Why a lampante's limit is met: ``"limit"`` (its own comparison), ``"note_3"`` (annex I note 3:
    the Md may be ≤ 3.5 when the Mf is 0.0), None when it is not."""
    value = values.get(limit.parameter)
    if value is None:
        return None
    if meets(value, limit):
        return "limit"
    if limit.parameter == "median_defect":
        fruity = values.get("median_fruity")
        if fruity is not None and quantize(fruity, _places(1)) == 0:
            return "note_3"
    return None


def _assess(values, limits) -> dict:
    """The comparison of ``values`` with ``limits`` before the category is chosen (module doc): per
    deciding category its status (``met``, ``unknown``, ``failed``), the values out of range, the
    parameters missing, the warnings, the purity limits out of range per category, the lampante's
    limits met."""
    status, out_of_range, missing, warnings, purity = {}, [], [], set(), {}
    for category in DECIDING:
        if not any(limit.verified and parameter not in PURITY for (parameter, limit_category), limit in limits.items()
                   if limit_category == category):
            # no limit in force for the category (a table not seeded): nothing is proved
            status[category] = "unknown"
            warnings.add("limits_missing")
            continue
        failed = unknown = False
        for (parameter, limit_category), limit in sorted(limits.items()):
            if limit_category != category or parameter in PURITY:
                continue
            value = values.get(parameter)
            if value is None:
                if limit.verified:
                    unknown = True
                    missing.append({"parameter": parameter, "category": category})
                continue
            if meets(value, limit):
                continue
            out_of_range.append(_limit_view(limit, value))
            if not limit.verified:
                warnings.add("unverified_limit_out_of_range")
                continue
            failed = True
        status[category] = "failed" if failed else "unknown" if unknown else "met"
    for (parameter, category), limit in sorted(limits.items()):
        value = values.get(parameter)
        if parameter in PURITY and value is not None and not meets(value, limit):
            view = _limit_view(limit, value)
            purity.setdefault(category, []).append(view)
            out_of_range.append(view)
    lampante_certain = []
    for (parameter, category), limit in sorted(limits.items()):
        note = lampante_note(values, limit) if category == LAMPANTE and parameter not in PURITY else None
        if note is not None:
            lampante_certain.append(_limit_view(limit, values.get(parameter), note=None if note == "limit" else note))
    return {"status": status, "out_of_range": out_of_range, "missing": missing, "warnings": warnings, "purity": purity,
            "lampante_certain": lampante_certain}


def _unique(items, key) -> list:
    seen, kept = set(), []
    for item in items:
        mark = key(item)
        if mark not in seen:
            seen.add(mark)
            kept.append(item)
    return kept


def _limit_key(item):
    return item["parameter"], item["category"], item["comparison"], item["limit"]


def _merge(first, second) -> dict:
    """The stricter of two assessments of the same values (Q-5): per category the worse status, the
    union of what is out of range, missing or warned, the lampante's limits met in both."""
    purity = {category: _unique(first["purity"].get(category, []) + second["purity"].get(category, []), _limit_key)
              for category in sorted(set(first["purity"]) | set(second["purity"]))}
    certain = {item["parameter"] for item in second["lampante_certain"]}
    return {
        "status": {category: max(first["status"][category], second["status"][category], key=STATUS_RANK.get)
                   for category in DECIDING},
        "out_of_range": _unique(first["out_of_range"] + second["out_of_range"], _limit_key),
        "missing": _unique(first["missing"] + second["missing"], lambda item: (item["parameter"], item["category"])),
        "warnings": first["warnings"] | second["warnings"],
        "purity": purity,
        "lampante_certain": [item for item in first["lampante_certain"] if item["parameter"] in certain],
    }


def _proposal(assessment) -> dict:
    """The category and the reasons of an assessment (module doc)."""
    status = assessment["status"]
    if status[EVO] == "met":
        category = EVO
    elif status[VIRGIN] == "met":
        category = VIRGIN
    elif status[VIRGIN] == "failed":
        category = LAMPANTE
    else:
        category = None
    reasons = set(assessment["warnings"])
    undecided = [item for item in assessment["missing"]
                 if category is None or (category == VIRGIN and item["category"] == EVO)]
    if any(item["parameter"] in ORGANOLEPTIC for item in undecided):
        reasons.add("organoleptic_missing")
    if any(item["parameter"] not in ORGANOLEPTIC for item in undecided):
        reasons.add("parameter_missing")
    # the purity of the category proposed (none proposed: of the categories still open)
    purity = assessment["purity"]
    if purity.get(category) if category is not None else any(purity.get(name) for name in DECIDING):
        reasons.add("purity_out_of_range")
    return {
        "category": category,
        "reasons": sorted(reasons),
        "status": status,
        "out_of_range": assessment["out_of_range"],
        "missing": assessment["missing"],
        "purity": {name: [item["parameter"] for item in items] for name, items in sorted(purity.items())},
        "lampante_certain": assessment["lampante_certain"],
    }


def evaluate(values, *, on, limits=None) -> dict:
    """The proposal for the parameter ``values`` (``{field: Decimal | None}``) with the limits in
    force on ``on`` (module doc)."""
    limits = limits if limits is not None else limits_on(on)
    return {**_proposal(_assess(values, limits)), "limits_on": on.isoformat()}


def evaluate_stricter(values, days) -> dict:
    """The proposal with the limits in force on each of ``days``, the stricter result (Q-5: the
    classification reads the analysis with the limits of its sampling and of its own day)."""
    days = sorted(set(days))
    assessment = None
    for day in days:
        current = _assess(values, limits_on(day))
        assessment = current if assessment is None else _merge(assessment, current)
    return {**_proposal(assessment), "limits_on": days[0].isoformat(), "limits_days": [day.isoformat() for day in days]}


def analysis_values(analysis) -> dict:
    return {parameter: getattr(analysis, parameter) for parameter in PARAMETERS}


def sampling_day(sample):
    return local_day(sample.sampled_at)


def category_for(analysis, *, on=None, limits=None) -> dict:
    """The proposal of an analysis (module doc), with the limits in force on ``on`` (default the
    day of its sampling)."""
    on = on or sampling_day(analysis.sample)
    return evaluate(analysis_values(analysis), on=on, limits=limits)


def limits_body(day) -> list:
    return [
        {"id": limit.id, "parameter": limit.parameter, "category": limit.category, "comparison": limit.comparison,
         "value": column_text(limit.value, limit.decimals), "decimals": limit.decimals, "valid_from": day_iso(limit.valid_from),
         "valid_to": day_iso(limit.valid_to), "verified": limit.verified, "source": limit.source}
        for (_parameter, _category), limit in sorted(limits_on(day).items())
    ]


# --- laboratories and panels -------------------------------------------------------------------


def laboratory_state(laboratory, on=None) -> str:
    """``accredited`` (body and number, not expired on ``on``), ``expired``, ``not_accredited``;
    ``missing`` without a laboratory."""
    if laboratory is None:
        return "missing"
    if not (laboratory.accreditation_body.strip() and laboratory.accreditation_number.strip()):
        return "not_accredited"
    on = on or timezone.localdate()
    if laboratory.accreditation_expires_on is not None and laboratory.accreditation_expires_on < on:
        return "expired"
    return "accredited"


def panel_state(panel, on=None) -> str:
    """``recognized`` (the recognition given, the yearly review not overdue on ``on``),
    ``review_overdue``, ``not_recognized``; ``missing`` without a panel."""
    if panel is None:
        return "missing"
    if not panel.recognition_ref.strip():
        return "not_recognized"
    on = on or timezone.localdate()
    if panel.review_due_on is not None and panel.review_due_on < on:
        return "review_overdue"
    return "recognized"


LAB_FIELDS = {
    "name": lambda value: parse_text(value, "name", max_length=120, required=True),
    "accreditation_body": lambda value: parse_text(value, "accreditation_body", max_length=60),
    "accreditation_number": lambda value: parse_text(value, "accreditation_number", max_length=40),
    "accredited_tests": lambda value: parse_text(value, "accredited_tests", max_length=2000, multiline=True),
    "accreditation_expires_on": lambda value: parse_day(value, "accreditation_expires_on", required=False, not_future=False),
    "is_active": lambda value: parse_bool(value, "is_active"),
    "notes": lambda value: parse_text(value, "notes", max_length=2000, multiline=True),
}
PANEL_FIELDS = {
    "name": lambda value: parse_text(value, "name", max_length=120, required=True),
    "recognition_ref": lambda value: parse_text(value, "recognition_ref", max_length=120),
    "review_due_on": lambda value: parse_day(value, "review_due_on", required=False, not_future=False),
    "is_active": lambda value: parse_bool(value, "is_active"),
    "notes": lambda value: parse_text(value, "notes", max_length=2000, multiline=True),
}


def _changes(data, parsers, *, creating):
    data = data if isinstance(data, dict) else {}
    unknown = sorted(set(data) - set(parsers))
    if unknown:
        raise QualityError(400, "unknown_field", f"{unknown[0]}: campo sconosciuto.", field=unknown[0])
    if creating and "name" not in data:
        raise QualityError(400, "invalid_value", "name: obbligatorio.", field="name")
    changes = {field: parse(data[field]) for field, parse in parsers.items() if field in data}
    if not creating and not changes:
        raise QualityError(400, "nothing_to_change", "Nessun campo da modificare.")
    return changes


def laboratory_body(laboratory, on=None) -> dict:
    return {
        "id": laboratory.id, "name": laboratory.name, "accreditation_body": laboratory.accreditation_body,
        "accreditation_number": laboratory.accreditation_number, "accredited_tests": laboratory.accredited_tests,
        "accreditation_expires_on": day_iso(laboratory.accreditation_expires_on), "is_active": laboratory.is_active,
        "notes": laboratory.notes, "state": laboratory_state(laboratory, on), "created_at": iso(laboratory.created_at),
    }


def panel_body(panel, on=None) -> dict:
    return {
        "id": panel.id, "name": panel.name, "recognition_ref": panel.recognition_ref, "review_due_on": day_iso(panel.review_due_on),
        "is_active": panel.is_active, "notes": panel.notes, "state": panel_state(panel, on), "created_at": iso(panel.created_at),
    }


def _save_registry(model, pk, data, *, actor, parsers, kind, state_of, events):
    """``events``: the audit types of a creation and of a change."""
    creating = pk is None
    changes = _changes(data, parsers, creating=creating)
    with transaction.atomic():
        if creating:
            item = model.objects.create(**changes)
            fields = sorted(changes)
        else:
            item = model.objects.select_for_update().filter(pk=pk).first()
            if item is None:
                raise QualityError(404, "not_found", "Non trovato.")
            fields = sorted(field for field, value in changes.items() if getattr(item, field) != value)
            if not fields:
                raise QualityError(400, "nothing_to_change", "Nessun campo da modificare.")
            for field in fields:
                setattr(item, field, changes[field])
            item.save(update_fields=fields)
        payload = {f"{kind}_id": item.id, "fields": fields, "is_active": item.is_active, "state": state_of(item)}
        audit(events[0] if creating else events[1], payload, actor=actor, target=item)
        publish(actor=actor, **{f"{kind}_id": item.id})
    return item


def save_laboratory(data, *, actor, pk=None):
    """A laboratory created (``pk`` None) or changed: 400 ``invalid_value``, ``unknown_field``,
    ``nothing_to_change``; 404."""
    return _save_registry(Laboratory, pk, data, actor=actor, parsers=LAB_FIELDS, kind="laboratory", state_of=laboratory_state,
                          events=("quality.laboratory_created", "quality.laboratory_updated"))


def save_panel(data, *, actor, pk=None):
    """A tasting panel created or changed (as ``save_laboratory``)."""
    return _save_registry(TastingPanel, pk, data, actor=actor, parsers=PANEL_FIELDS, kind="panel", state_of=panel_state,
                          events=("quality.panel_created", "quality.panel_updated"))


def _active_filter(queryset, params):
    active = (params.get("active") or "").strip()
    if active:
        if active not in ("true", "false"):
            raise QualityError(400, "invalid_filters", "active: true o false.", field="active")
        queryset = queryset.filter(is_active=active == "true")
    return queryset


def laboratories(params):
    return _active_filter(Laboratory.objects.order_by("name", "id"), params)


def panels(params):
    return _active_filter(TastingPanel.objects.order_by("name", "id"), params)


# --- samples -----------------------------------------------------------------------------------

SAMPLE_RELATED = ("campaign", "tank", "owner", "ticket", "ticket__customer", "milling_batch", "bottling_run", "laboratory",
                  "sampled_by", "created_by", "voided_by")
SAMPLE_UPDATE_FIELDS = ("laboratory_id", "sent_to_lab_on", "seal_numbers", "operator_aliquot_location", "notes", "sampling_point")


def sample_code(campaign, number) -> str:
    """``C26-0001``: the first year of the campaign and the number in it."""
    return f"C{campaign.start_date.year % 100:02d}-{number:04d}"


def _code_floor(campaign) -> int:
    prefix = sample_code(campaign, 0)[:-4]
    numbers = [int(code[len(prefix):]) for code in OilSample.objects.filter(campaign=campaign, code__startswith=prefix)
               .values_list("code", flat=True) if code[len(prefix):].isdigit()]
    return max(numbers, default=0)


def stock_at(tank_id, owner_id, moment) -> Decimal:
    """The kg of ``owner_id`` (None: the mill) in the tank right after ``moment``."""
    from django.db.models import Sum

    from .stock import SIGNED_KG

    queryset = TM.objects.filter(storage_tank_id=tank_id, moved_at__lte=moment)
    queryset = queryset.filter(owner__isnull=True) if owner_id is None else queryset.filter(owner_id=owner_id)
    return quantize(queryset.order_by().aggregate(total=Sum(SIGNED_KG))["total"] or 0)


def _laboratory(value, field="laboratory_id", *, required=False):
    laboratory_id = parse_id(value, field, required=required)
    if laboratory_id is None:
        return None
    laboratory = Laboratory.objects.filter(pk=laboratory_id).first()
    if laboratory is None:
        raise QualityError(400, "invalid_value", f"{field}: laboratorio non trovato.", field=field)
    if not laboratory.is_active:
        raise QualityError(400, "inactive", "Il laboratorio è disattivato.", field=field, laboratory_id=laboratory.id)
    return laboratory


def _panel(value, field="panel_id"):
    panel_id = parse_id(value, field, required=False)
    if panel_id is None:
        return None
    panel = TastingPanel.objects.filter(pk=panel_id).first()
    if panel is None:
        raise QualityError(400, "invalid_value", f"{field}: panel non trovato.", field=field)
    if not panel.is_active:
        raise QualityError(400, "inactive", "Il panel è disattivato.", field=field, panel_id=panel.id)
    return panel


def _subject(data, moment):
    """``(fields, owner, default kg)`` of the sample's subject (module doc)."""
    given = [name for name in ("tank_id", "ticket_id", "bottling_run_id") if data.get(name) not in (None, "")]
    if len(given) != 1:
        raise QualityError(400, "invalid_subject", "Indica il soggetto del campione: una botte (con il proprietario), una partita "
                                                   "oppure un lotto.", field="subject")
    kind = given[0]
    if kind == "tank_id":
        tank_id = parse_id(data.get("tank_id"), "tank_id")
        tank = StorageTank.objects.filter(pk=tank_id).first()
        if tank is None:
            raise QualityError(400, "invalid_value", "tank_id: botte non trovata.", field="tank_id")
        customer_id = parse_id(data.get("customer_id"), "customer_id", required=False)
        owner = None
        if customer_id is not None:
            owner = Customer.objects.filter(pk=customer_id).first()
            if owner is None:
                raise QualityError(400, "invalid_value", "customer_id: cliente non trovato.", field="customer_id")
        kg = stock_at(tank.id, customer_id, moment)
        if kg <= 0:
            raise QualityError(409, "no_stock", "Il proprietario non aveva olio in questa botte in quel momento.", tank_id=tank.id,
                               customer_id=customer_id)
        return {"tank": tank, "owner": owner}, owner, kg
    if data.get("customer_id") not in (None, ""):
        raise QualityError(400, "invalid_subject", "Il proprietario si indica solo per il campione di una botte.", field="customer_id")
    if kind == "ticket_id":
        ticket_id = parse_id(data.get("ticket_id"), "ticket_id")
        ticket = QueueTicket.objects.select_related("customer").filter(pk=ticket_id).first()
        if ticket is None:
            raise QualityError(400, "invalid_value", "ticket_id: partita non trovata.", field="ticket_id")
        batch = getattr(ticket, "batch", None)
        kg = None
        if batch is not None:
            kg = batch.oil_kg if batch.oil_kg and batch.oil_kg > 0 else None
        return {"ticket": ticket, "milling_batch": batch}, ticket.customer, kg
    run_id = parse_id(data.get("bottling_run_id"), "bottling_run_id")
    run = BottlingRun.objects.select_related("owner").filter(pk=run_id).first()
    if run is None:
        raise QualityError(400, "invalid_value", "bottling_run_id: lotto non trovato.", field="bottling_run_id")
    if run.reversed_at is not None:
        raise QualityError(409, "lot_reversed", "Il lotto è stato stornato.", bottling_run_id=run.id)
    return {"bottling_run": run}, run.owner, run.bulk_kg


def _sent_on(value, sampled_day):
    day = parse_day(value, "sent_to_lab_on", required=False)
    if day is not None and day < sampled_day:
        raise QualityError(400, "invalid_date", "L'invio al laboratorio non precede il prelievo.", field="sent_to_lab_on")
    return day


def create_sample(data, *, actor):
    """A sample (module doc). Returns the ``OilSample``."""
    data = data if isinstance(data, dict) else {}
    purpose = parse_choice(data.get("purpose"), "purpose", OilSample.PURPOSE_CHOICES)
    moment = parse_moment(data.get("sampled_at"), "sampled_at")
    day = local_day(moment)
    aliquots = data.get("aliquot_count", 1)
    if isinstance(aliquots, bool) or not isinstance(aliquots, int) or not 1 <= aliquots <= ALIQUOTS_MAX:
        raise QualityError(400, "invalid_value", f"aliquot_count: da 1 a {ALIQUOTS_MAX}.", field="aliquot_count")
    fields = {
        "purpose": purpose,
        "sampled_at": moment,
        "sampling_point": parse_text(data.get("sampling_point"), "sampling_point", max_length=120),
        "method": parse_text(data.get("method"), "method", max_length=60) or OilSample.DEFAULT_METHOD,
        "aliquot_count": aliquots,
        "seal_numbers": parse_text(data.get("seal_numbers"), "seal_numbers", max_length=200),
        "sampled_by_text": parse_text(data.get("sampled_by_text"), "sampled_by_text", max_length=120),
        "laboratory": _laboratory(data.get("laboratory_id")),
        "sent_to_lab_on": _sent_on(data.get("sent_to_lab_on"), day),
        "operator_aliquot_location": parse_text(data.get("operator_aliquot_location"), "operator_aliquot_location",
                                                max_length=200),
        "notes": parse_text(data.get("notes"), "notes", max_length=2000, multiline=True),
    }
    if fields["sent_to_lab_on"] is not None and fields["laboratory"] is None:
        raise QualityError(400, "invalid_value", "laboratory_id: indica il laboratorio a cui è inviato.", field="laboratory_id")
    if purpose == OilSample.PURPOSE_OFFICIAL_CONTROL and not fields["operator_aliquot_location"]:
        raise QualityError(400, "aliquot_location_required", "Controllo ufficiale: indica dove è custodita l'aliquota lasciata "
                                                             "all'operatore.", field="operator_aliquot_location")
    represented = parse_decimal(data.get("represented_kg"), "represented_kg", decimal_places=2, max_digits=10,
                                minimum=Decimal("0.01"))
    with transaction.atomic():
        subject, owner, default_kg = _subject(data, moment)
        campaign = Campaign.for_date(day)
        number = numbering.allocate(SAMPLE_COUNTER.format(label=campaign.label), floor=_code_floor(campaign))
        sample = OilSample.objects.create(
            campaign=campaign, code=sample_code(campaign, number), represented_kg=represented or (quantize(default_kg) if default_kg else None),
            sampled_by=user_or_none(actor), created_by=user_or_none(actor), **subject, **fields,
        )
        audit("quality.sample_recorded", {**_sample_audit(sample, owner)}, actor=actor, target=sample)
        publish(actor=actor, sample_id=sample.id, tank_id=sample.tank_id)
    return sample


def _sample_audit(sample, owner=None) -> dict:
    owner = owner if owner is not None else (sample.owner if sample.owner_id else None)
    return {
        "sample_id": sample.id, "code": sample.code, "campaign_id": sample.campaign_id, "purpose": sample.purpose,
        "tank_id": sample.tank_id, "ticket_id": sample.ticket_id, "bottling_run_id": sample.bottling_run_id,
        **audit_owner(getattr(owner, "id", None), getattr(owner, "customer_number", None)),
        "represented_kg": text(sample.represented_kg), "laboratory_id": sample.laboratory_id,
        "sent_to_lab_on": day_iso(sample.sent_to_lab_on),
    }


def _sample_for_update(pk):
    sample = OilSample.objects.select_for_update(of=("self",)).select_related("owner").filter(pk=pk).first()
    if sample is None:
        raise QualityError(404, "not_found", "Campione non trovato.")
    return sample


def update_sample(pk, data, *, actor):
    """The shipping fields of a sample (``SAMPLE_UPDATE_FIELDS``); 409 ``sample_voided``."""
    data = data if isinstance(data, dict) else {}
    unknown = sorted(set(data) - set(SAMPLE_UPDATE_FIELDS))
    if unknown:
        raise QualityError(400, "field_not_editable", f"{unknown[0]}: non modificabile (storna il campione e registralo di nuovo).",
                           field=unknown[0])
    with transaction.atomic():
        sample = _sample_for_update(pk)
        if sample.voided_at is not None:
            raise QualityError(409, "sample_voided", "Il campione è stornato.", sample_id=sample.id)
        changes = {}
        if "laboratory_id" in data:
            laboratory = _laboratory(data["laboratory_id"])
            changes["laboratory_id"] = laboratory.id if laboratory else None
        if "sent_to_lab_on" in data:
            changes["sent_to_lab_on"] = _sent_on(data["sent_to_lab_on"], sampling_day(sample))
        for field, limit in (("seal_numbers", 200), ("operator_aliquot_location", 200), ("sampling_point", 120)):
            if field in data:
                changes[field] = parse_text(data[field], field, max_length=limit)
        if "notes" in data:
            changes["notes"] = parse_text(data["notes"], "notes", max_length=2000, multiline=True)
        laboratory_id = changes.get("laboratory_id", sample.laboratory_id)
        if changes.get("sent_to_lab_on", sample.sent_to_lab_on) is not None and laboratory_id is None:
            raise QualityError(400, "invalid_value", "laboratory_id: indica il laboratorio a cui è inviato.", field="laboratory_id")
        if sample.purpose == OilSample.PURPOSE_OFFICIAL_CONTROL and not changes.get("operator_aliquot_location",
                                                                                      sample.operator_aliquot_location):
            raise QualityError(400, "aliquot_location_required", "Controllo ufficiale: indica dove è custodita l'aliquota.",
                               field="operator_aliquot_location")
        fields = sorted(field for field, value in changes.items() if getattr(sample, field) != value)
        if not fields:
            raise QualityError(400, "nothing_to_change", "Nessun campo da modificare.")
        for field in fields:
            setattr(sample, field, changes[field])
        sample.save(update_fields=fields)
        audit("quality.sample_updated", {"sample_id": sample.id, "code": sample.code, "fields": fields,
                                         "laboratory_id": sample.laboratory_id, "sent_to_lab_on": day_iso(sample.sent_to_lab_on)},
              actor=actor, target=sample)
        publish(actor=actor, sample_id=sample.id, tank_id=sample.tank_id)
    return sample


def void_sample(pk, *, reason, actor):
    """A sample voided with a reason: 409 ``already_voided``, ``sample_has_analyses``."""
    reason = parse_reason(reason)
    with transaction.atomic():
        sample = _sample_for_update(pk)
        if sample.voided_at is not None:
            raise QualityError(409, "already_voided", "Il campione è già stornato.", sample_id=sample.id)
        live = list(sample.analyses.filter(voided_at__isnull=True).values_list("id", flat=True))
        if live:
            raise QualityError(409, "sample_has_analyses", "Il campione ha analisi valide: stornale prima.", sample_id=sample.id,
                               analysis_ids=live)
        sample.voided_at = timezone.now()
        sample.voided_by = user_or_none(actor)
        sample.void_reason = reason
        sample.save(update_fields=["voided_at", "voided_by", "void_reason"])
        audit("quality.sample_voided", {"sample_id": sample.id, "code": sample.code, "reason": reason}, actor=actor, target=sample)
        publish(actor=actor, sample_id=sample.id, tank_id=sample.tank_id)
    return sample


def samples(params):
    """The samples filtered by ``tank_id``, ``customer_id``, ``owner=mill``, ``ticket_id``,
    ``campaign_id``, ``purpose``, ``code`` (contains), ``voided`` (true/false, default false)."""
    items = OilSample.objects.select_related(*SAMPLE_RELATED).order_by("-sampled_at", "-id")
    for name, lookup in (("tank_id", "tank_id"), ("customer_id", "owner_id"), ("ticket_id", "ticket_id"),
                         ("campaign_id", "campaign_id"), ("bottling_run_id", "bottling_run_id")):
        value = (params.get(name) or "").strip()
        if value:
            if not value.isdigit():
                raise QualityError(400, "invalid_filters", f"{name}: un id.", field=name)
            items = items.filter(**{lookup: int(value)})
    if (params.get("owner") or "").strip() == "mill":
        items = items.filter(owner__isnull=True, tank__isnull=False)
    purpose = (params.get("purpose") or "").strip()
    if purpose:
        items = items.filter(purpose=parse_choice(purpose, "purpose", OilSample.PURPOSE_CHOICES))
    code = (params.get("code") or "").strip()
    if code:
        items = items.filter(code__icontains=code[:24])
    voided = (params.get("voided") or "false").strip()
    if voided not in ("true", "false", "all"):
        raise QualityError(400, "invalid_filters", "voided: true, false o all.", field="voided")
    if voided != "all":
        items = items.filter(voided_at__isnull=voided == "false")
    return items


def _batch_ref(batch):
    return {"id": batch.id, "completed_at": iso(batch.completed_at)} if batch is not None else None


def sample_body(sample, *, analyses=None) -> dict:
    owner = sample.owner if sample.owner_id else (sample.ticket.customer if sample.ticket_id else None)
    if sample.tank_id:
        subject = "tank"
    elif sample.ticket_id:
        subject = "partita"
    else:
        subject = "lot"
    body = {
        "id": sample.id, "code": sample.code, "campaign": {"id": sample.campaign_id, "label": sample.campaign.label},
        "sampled_at": iso(sample.sampled_at), "subject": subject,
        "tank": {"id": sample.tank.id, "code": sample.tank.code, "name": sample.tank.name} if sample.tank_id else None,
        "owner": customer_ref(owner), "is_mill": subject == "tank" and sample.owner_id is None,
        "ticket": {"id": sample.ticket.id, "queue_number": sample.ticket.queue_number} if sample.ticket_id else None,
        "milling_batch": _batch_ref(sample.milling_batch) if sample.milling_batch_id else None,
        "bottling_run": {"id": sample.bottling_run.id, "lot_code": sample.bottling_run.lot_code} if sample.bottling_run_id else None,
        "represented_kg": text(sample.represented_kg), "sampling_point": sample.sampling_point, "method": sample.method,
        "aliquot_count": sample.aliquot_count, "seal_numbers": sample.seal_numbers, "sampled_by_text": sample.sampled_by_text,
        "sampled_by": sample.sampled_by.get_username() if sample.sampled_by_id else None,
        "laboratory": {"id": sample.laboratory.id, "name": sample.laboratory.name} if sample.laboratory_id else None,
        "sent_to_lab_on": day_iso(sample.sent_to_lab_on), "purpose": sample.purpose,
        "operator_aliquot_location": sample.operator_aliquot_location, "notes": sample.notes,
        "created_at": iso(sample.created_at), "voided": sample.voided_at is not None, "voided_at": iso(sample.voided_at),
        "void_reason": sample.void_reason,
    }
    if analyses is not None:
        body["analyses"] = analyses
    else:
        body["analysis_ids"] = [item.id for item in sample.analyses.all()]
    return body


def sample_bodies(items) -> list:
    items = list(items)
    by_sample = {}
    for analysis_id, sample_id, voided_at in OilAnalysis.objects.filter(sample_id__in=[item.id for item in items]).order_by(
            "-report_date", "-id").values_list("id", "sample_id", "voided_at"):
        by_sample.setdefault(sample_id, []).append({"id": analysis_id, "voided": voided_at is not None})
    return [sample_body(item, analyses=by_sample.get(item.id, [])) for item in items]


# --- analyses ----------------------------------------------------------------------------------

ANALYSIS_RELATED = ("sample", "sample__tank", "sample__owner", "sample__ticket", "sample__ticket__customer", "sample__campaign",
                    "laboratory", "panel", "certificate", "created_by", "voided_by")


def analysis_queryset():
    """The analyses with what their body shows, without the certificate's content (a blob: only its
    download reads it)."""
    return OilAnalysis.objects.select_related(*ANALYSIS_RELATED).defer("certificate__content")


def parse_values(data) -> dict:
    """The parameters of a body at the decimals of their columns (module doc)."""
    values = {}
    for parameter, (places, digits, minimum, maximum) in PARAMETERS.items():
        values[parameter] = parse_decimal(data.get(parameter), parameter, decimal_places=places, max_digits=digits,
                                          minimum=minimum, maximum=maximum)
    return values


def _wavelength(data, values):
    wavelength = data.get("k_ext_wavelength") or ""
    if values["k_ext"] is None:
        if wavelength:
            raise QualityError(400, "invalid_value", "k_ext_wavelength: solo con il valore di K268/K270.", field="k_ext_wavelength")
        return ""
    return parse_choice(wavelength, "k_ext_wavelength", [OilAnalysis.K268, OilAnalysis.K270])


def _extra(value):
    if value in (None, ""):
        return {}
    if not isinstance(value, dict) or len(value) > EXTRA_MAX:
        raise QualityError(400, "invalid_value", f"extra_results: al massimo {EXTRA_MAX} parametri.", field="extra_results")
    extra = {}
    for name, result in value.items():
        key = parse_text(name, "extra_results", max_length=60, required=True)
        if not isinstance(result, (str, int)) or isinstance(result, bool):
            raise QualityError(400, "invalid_value", "extra_results: i valori come testo.", field="extra_results")
        extra[key] = parse_text(str(result), "extra_results", max_length=30)
    return extra


def preview(data) -> dict:
    """The proposal of the values of ``data`` with the limits in force on ``on`` (default today):
    the analysis form shows it before saving."""
    data = data if isinstance(data, dict) else {}
    values = parse_values(data)
    on = parse_day(data.get("on"), "on", required=False, default=timezone.localdate(), not_future=False)
    return evaluate(values, on=on)


def create_analysis(data, *, actor):
    """An analysis of a sample (module doc): returns ``(analysis, warnings)``."""
    data = data if isinstance(data, dict) else {}
    sample_id = parse_id(data.get("sample_id"), "sample_id")
    values = parse_values(data)
    wavelength = _wavelength(data, values)
    report_number = parse_text(data.get("report_number"), "report_number", max_length=40, required=True)
    report_date = parse_day(data.get("report_date"), "report_date")
    received_on = parse_day(data.get("received_on"), "received_on", required=False)
    if received_on is not None and received_on < report_date:
        raise QualityError(400, "invalid_date", "Il rapporto non si riceve prima della sua data.", field="received_on")
    lab_category = data.get("lab_category") or ""
    if lab_category:
        lab_category = parse_choice(oil_categories.normalize(lab_category), "lab_category", CATEGORIES)
    extra = _extra(data.get("extra_results"))
    notes = parse_text(data.get("notes"), "notes", max_length=2000, multiline=True)
    panel = _panel(data.get("panel_id"))
    with transaction.atomic():
        sample = OilSample.objects.select_for_update(of=("self",)).select_related("laboratory").filter(pk=sample_id).first()
        if sample is None:
            raise QualityError(400, "invalid_value", "sample_id: campione non trovato.", field="sample_id")
        if sample.voided_at is not None:
            raise QualityError(409, "sample_voided", "Il campione è stornato.", sample_id=sample.id)
        if report_date < sampling_day(sample):
            raise QualityError(400, "invalid_date", "Il rapporto di prova non precede il prelievo.", field="report_date")
        laboratory = _laboratory(data.get("laboratory_id")) if data.get("laboratory_id") not in (None, "") else sample.laboratory
        proposal = evaluate(values, on=sampling_day(sample))
        analysis = OilAnalysis.objects.create(
            sample=sample, laboratory=laboratory, panel=panel, report_number=report_number, report_date=report_date,
            received_on=received_on, k_ext_wavelength=wavelength, extra_results=extra, lab_category=lab_category,
            proposed_category=proposal["category"] or "", proposal_reasons=proposal["reasons"], notes=notes,
            created_by=user_or_none(actor), **values,
        )
        warnings = []
        if lab_category and lab_category != (proposal["category"] or ""):
            warnings.append({"code": "lab_category_differs", "severity": "info", "lab_category": lab_category,
                             "proposed_category": proposal["category"]})
        audit("quality.analysis_recorded", _analysis_audit(analysis), actor=actor, target=analysis)
        publish(actor=actor, analysis_id=analysis.id, sample_id=sample.id, tank_id=sample.tank_id)
    return analysis, warnings


def _analysis_audit(analysis) -> dict:
    return {
        "analysis_id": analysis.id, "sample_id": analysis.sample_id, "report_number": analysis.report_number,
        "report_date": day_iso(analysis.report_date), "laboratory_id": analysis.laboratory_id, "panel_id": analysis.panel_id,
        "proposed_category": analysis.proposed_category, "lab_category": analysis.lab_category,
        "reasons": list(analysis.proposal_reasons or []),
    }


def _analysis_for_update(pk):
    analysis = OilAnalysis.objects.select_for_update(of=("self",)).filter(pk=pk).first()
    if analysis is None:
        raise QualityError(404, "not_found", "Analisi non trovata.")
    return analysis


def attach_certificate(pk, upload, *, actor):
    """The certificate of an analysis in the protected archive (once): 400 ``file_required`` and
    the archive's refusals; 409 ``analysis_voided``, ``certificate_present``."""
    from . import archive

    if upload is None:
        raise QualityError(400, "file_required", "Allega il file del rapporto di prova.", field="file")
    with transaction.atomic():
        analysis = _analysis_for_update(pk)
        if analysis.voided_at is not None:
            raise QualityError(409, "analysis_voided", "L'analisi è stornata.", analysis_id=analysis.id)
        if analysis.certificate_id is not None:
            raise QualityError(409, "certificate_present", "Il rapporto di prova è già allegato.", analysis_id=analysis.id)
        try:
            stored = archive.store(upload, kind=ProtectedFile.KIND_QUALITY_CERTIFICATE, filename=getattr(upload, "name", ""),
                                   actor=actor)
        except archive.ArchiveError as exc:
            raise QualityError(exc.status, exc.code, str(exc), **exc.extra) from None
        analysis.certificate = stored
        analysis.save(update_fields=["certificate"])
        audit("quality.certificate_attached", {"analysis_id": analysis.id, "file_id": stored.id, "size_bytes": stored.size_bytes,
                                               "sha256": stored.sha256}, actor=actor, target=analysis)
        publish(actor=actor, analysis_id=analysis.id, sample_id=analysis.sample_id)
    return analysis


def void_analysis(pk, *, reason, actor):
    """An analysis voided with a reason: 409 ``already_voided``, ``analysis_in_use`` (with the
    ``classification_ids`` that rest on it, to reverse first)."""
    reason = parse_reason(reason)
    with transaction.atomic():
        analysis = _analysis_for_update(pk)
        if analysis.voided_at is not None:
            raise QualityError(409, "already_voided", "L'analisi è già stornata.", analysis_id=analysis.id)
        in_use = list(OilClassification.objects.filter(analysis_id=analysis.id, reversed_at__isnull=True).values_list("id", flat=True))
        if in_use:
            raise QualityError(409, "analysis_in_use", "Una classificazione si basa su questa analisi: storna prima la classificazione.",
                               analysis_id=analysis.id, classification_ids=in_use)
        analysis.voided_at = timezone.now()
        analysis.voided_by = user_or_none(actor)
        analysis.void_reason = reason
        analysis.save(update_fields=["voided_at", "voided_by", "void_reason"])
        audit("quality.analysis_voided", {"analysis_id": analysis.id, "sample_id": analysis.sample_id, "reason": reason},
              actor=actor, target=analysis)
        publish(actor=actor, analysis_id=analysis.id, sample_id=analysis.sample_id)
    return analysis


def analyses(params):
    """The analyses filtered by ``sample_id``, ``tank_id``, ``customer_id``, ``owner=mill``,
    ``proposed_category``, ``usable=true`` (neither the analysis nor its sample voided),
    ``voided`` (true/false/all, default all)."""
    items = analysis_queryset().order_by("-report_date", "-id")
    # a partita's sample has no tank nor owner of its own: its T0B tank and its customer (``_subject_matches``)
    lookups = (("sample_id", ("sample_id",)), ("tank_id", ("sample__tank_id", "sample__ticket__batch__storage_tank_id")),
               ("customer_id", ("sample__owner_id", "sample__ticket__customer_id")))
    for name, fields in lookups:
        value = (params.get(name) or "").strip()
        if value:
            if not value.isdigit():
                raise QualityError(400, "invalid_filters", f"{name}: un id.", field=name)
            match = Q()
            for field in fields:
                match |= Q(**{field: int(value)})
            items = items.filter(match)
    if (params.get("owner") or "").strip() == "mill":
        items = items.filter(sample__owner__isnull=True, sample__tank__isnull=False)
    category = (params.get("proposed_category") or "").strip()
    if category:
        items = items.filter(proposed_category=parse_choice(category, "proposed_category", (*CATEGORIES, "none")).replace("none", ""))
    if (params.get("usable") or "").strip() == "true":
        items = items.filter(voided_at__isnull=True, sample__voided_at__isnull=True)
    voided = (params.get("voided") or "all").strip()
    if voided not in ("true", "false", "all"):
        raise QualityError(400, "invalid_filters", "voided: true, false o all.", field="voided")
    if voided != "all":
        items = items.filter(voided_at__isnull=voided == "false")
    return items


def analysis_ref(analysis) -> str:
    """"RdP n. X del gg/mm/aaaa – Lab": the reference a classification keeps (60 characters)."""
    laboratory = analysis.laboratory.name if analysis.laboratory_id else ""
    ref = f"RdP n. {analysis.report_number} del {analysis.report_date:%d/%m/%Y}"
    if laboratory:
        ref = f"{ref} – {laboratory}"
    return ref[:ANALYSIS_REF_MAX]


def analysis_body(analysis, *, limits_cache=None, in_use=None) -> dict:
    sample = analysis.sample
    on = sampling_day(sample)
    if limits_cache is not None:
        limits = limits_cache.setdefault(on, limits_on(on))
    else:
        limits = None
    proposal = category_for(analysis, on=on, limits=limits)
    owner = sample.owner if sample.owner_id else (sample.ticket.customer if sample.ticket_id else None)
    if in_use is None:
        in_use = list(analysis.classifications.filter(reversed_at__isnull=True).values_list("id", flat=True))
    return {
        "id": analysis.id,
        "sample": {"id": sample.id, "code": sample.code, "sampled_at": iso(sample.sampled_at), "voided": sample.voided_at is not None,
                   "tank": {"id": sample.tank.id, "code": sample.tank.code} if sample.tank_id else None,
                   "owner": customer_ref(owner), "is_mill": bool(sample.tank_id) and sample.owner_id is None,
                   "ticket_id": sample.ticket_id, "bottling_run_id": sample.bottling_run_id, "purpose": sample.purpose},
        "laboratory": {"id": analysis.laboratory.id, "name": analysis.laboratory.name,
                       "state": laboratory_state(analysis.laboratory, on)} if analysis.laboratory_id else None,
        "panel": {"id": analysis.panel.id, "name": analysis.panel.name, "state": panel_state(analysis.panel, on)}
        if analysis.panel_id else None,
        "report_number": analysis.report_number, "report_date": day_iso(analysis.report_date),
        "received_on": day_iso(analysis.received_on),
        **{parameter: column_text(getattr(analysis, parameter), places) for parameter, (places, *_rest) in PARAMETERS.items()},
        "k_ext_wavelength": analysis.k_ext_wavelength, "extra_results": analysis.extra_results or {},
        "lab_category": analysis.lab_category, "proposed_category": analysis.proposed_category or None,
        "proposal_reasons": list(analysis.proposal_reasons or []),
        "proposal": proposal,
        "certificate": {"id": analysis.certificate.id, "size_bytes": analysis.certificate.size_bytes,
                        "content_type": analysis.certificate.content_type} if analysis.certificate_id else None,
        "notes": analysis.notes, "created_by": analysis.created_by.get_username() if analysis.created_by_id else None,
        "created_at": iso(analysis.created_at), "voided": analysis.voided_at is not None, "voided_at": iso(analysis.voided_at),
        "void_reason": analysis.void_reason, "classification_ids": in_use,
    }


def analysis_bodies(items) -> list:
    items = list(items)
    in_use = {}
    for classification_id, analysis_id in OilClassification.objects.filter(
            analysis_id__in=[item.id for item in items], reversed_at__isnull=True).values_list("id", "analysis_id"):
        in_use.setdefault(analysis_id, []).append(classification_id)
    cache = {}
    return [analysis_body(item, limits_cache=cache, in_use=in_use.get(item.id, [])) for item in items]


# --- the classification resting on an analysis --------------------------------------------------


class ClassificationQuality:
    """What ``classification_check`` found: the analysis (or None), the reference to keep, the
    warnings to return (``info``), the confirmations given and their reason."""

    def __init__(self, analysis, ref, warnings, confirmed, override_reason):
        self.analysis = analysis
        self.analysis_ref = ref
        self.warnings = warnings
        self.confirmed = confirmed
        self.override_reason = override_reason


def _subject_matches(sample, tank, owner) -> bool:
    owner_id = getattr(owner, "id", None)
    if sample.tank_id is not None:
        return sample.tank_id == tank.id and sample.owner_id == owner_id
    if sample.ticket_id is not None:
        batch = getattr(sample.ticket, "batch", None)
        return (owner_id is not None and sample.ticket.customer_id == owner_id and batch is not None
                and batch.storage_tank_id == tank.id)
    return False


def loads_after(sample, tank, day):
    """The live loads into ``tank`` after the sampling, up to the end of ``day``, of any owner (the
    oil in a tank is one mass: another owner's load changes it too, Q-3)."""
    from .stock import LOAD_KINDS

    return TM.objects.filter(storage_tank_id=tank.id, kind__in=LOAD_KINDS, reversed_by__isnull=True,
                             moved_at__gt=sample.sampled_at, moved_at__lt=start_of(day + timedelta(days=1)))


def partita_mixing(sample, tank, day) -> dict | None:
    """What makes a sample of a partita not represent the oil in its T0B tank on ``day`` (Q-3, Reg.
    UE 2022/2105 art. 5 par. 2): the oil already in the tank when the partita was loaded
    (``stock_before_kg``, every owner) and the live loads into it after that, of any owner, up to the
    end of ``day`` (``movement_ids``; the partita's own corrections do not count). None when the
    partita's oil is alone in the tank, or its load is not found."""
    from django.db.models import Sum

    from .stock import LOAD_KINDS, SIGNED_KG

    own = (TM.objects.filter(storage_tank_id=tank.id, ticket_id=sample.ticket_id, kind=TM.KIND_MILLING_LOAD,
                             reversed_by__isnull=True).order_by("moved_at", "id").first())
    if own is None:
        return None
    earlier = Q(moved_at__lt=own.moved_at) | Q(moved_at=own.moved_at, id__lt=own.id)
    before = quantize(TM.objects.filter(storage_tank_id=tank.id).filter(earlier).order_by()
                      .aggregate(total=Sum(SIGNED_KG))["total"] or 0)
    later = list(
        TM.objects.filter(storage_tank_id=tank.id, kind__in=LOAD_KINDS, reversed_by__isnull=True,
                          moved_at__lt=start_of(day + timedelta(days=1)))
        .filter(Q(moved_at__gt=own.moved_at) | Q(moved_at=own.moved_at, id__gt=own.id))
        .exclude(ticket_id=sample.ticket_id).order_by("moved_at", "id").values_list("id", flat=True)
    )
    if before <= 0 and not later:
        return None
    return {"stock_before_kg": text(max(before, Decimal("0"))), "movement_ids": later}


def _category_refusal(proposal, category_to, analysis):
    """The refusal of a category the analysis does not prove (module doc), None when it may stand:
    a value out of the limits (``analysis_does_not_support``, never overridden), no panel
    (``organoleptic_missing``), no limit in force; ``"parameter_missing"`` and the parameters when
    only chemical parameters of the category are missing."""
    state = proposal["status"].get(category_to)
    if state in (None, "met"):
        return None
    if state == "failed":
        raise QualityError(409, "analysis_does_not_support", "Un valore dell'analisi è fuori dai limiti della categoria scelta.",
                           analysis_id=analysis.id, proposed_category=proposal["category"],
                           out_of_range=[item["parameter"] for item in proposal["out_of_range"]
                                         if item["category"] == category_to and item["parameter"] not in PURITY])
    gaps = [item["parameter"] for item in proposal["missing"] if item["category"] == category_to]
    if any(parameter in ORGANOLEPTIC for parameter in gaps):
        raise QualityError(409, "organoleptic_missing", "Senza la valutazione del panel (Md e Mf) l'olio non si classifica "
                                                       "extra vergine né vergine.", analysis_id=analysis.id)
    if not gaps:  # no limit in force for the category: nothing is proved
        raise QualityError(409, "analysis_does_not_support", "L'analisi non dimostra la categoria scelta.",
                           analysis_id=analysis.id, proposed_category=proposal["category"])
    return gaps


def _require(policy_value, code, detail, **extra):
    """A check by a ``block``/``confirm`` policy: the refusal, or the warning to confirm with a
    reason."""
    from ..models import AdminPolicy

    if policy_value == AdminPolicy.QUALITY_BLOCK:
        raise QualityError(409, code, detail, **extra)
    return {"code": code, "severity": "warning", "reason_required": True, **extra}


def _check(policy_value, warning):
    """A check by a ``warn``/``confirm`` policy: an information or a warning to confirm."""
    from ..models import AdminPolicy

    return {**warning, "severity": "warning" if policy_value == AdminPolicy.QUALITY_CONFIRM else "info"}


def classification_check(data, *, tank, owner, day, category_to, category_from, policy):
    """The quality checks of a classification (module doc), inside its transaction and under the
    tank's lock. Returns a ``ClassificationQuality``; raises ``QualityError``."""
    from ..models import AdminPolicy

    analysis_id = parse_id(data.get("analysis_id"), "analysis_id", required=False)
    acknowledge = parse_codes(data.get("acknowledge"))
    given_reason = data.get("override_reason")
    owner_id = getattr(owner, "id", None)
    to_confirm, info = [], []
    analysis = None
    if analysis_id is None:
        lampante = category_to == LAMPANTE
        setting = policy.classification_analysis_required_lampante if lampante else policy.classification_analysis_required
        if setting == AdminPolicy.QUALITY_BLOCK:
            raise QualityError(409, "analysis_required", "La classificazione richiede l'analisi (rapporto di prova) dell'olio.",
                               category=category_to)
        to_confirm.append({"code": "analysis_missing", "severity": "warning", "reason_required": True, "category": category_to})
    else:
        analysis = (OilAnalysis.objects.select_for_update(of=("self",)).select_related("sample", "sample__ticket", "laboratory", "panel",
                                                                                         "sample__laboratory")
                    .filter(pk=analysis_id).first())
        if analysis is None:
            raise QualityError(400, "invalid_value", "analysis_id: analisi non trovata.", field="analysis_id")
        sample = analysis.sample
        if analysis.voided_at is not None or sample.voided_at is not None:
            raise QualityError(409, "analysis_voided", "L'analisi (o il suo campione) è stornata.", analysis_id=analysis.id)
        if not _subject_matches(sample, tank, owner):
            raise QualityError(409, "analysis_subject_mismatch", "Il campione è di un'altra botte o di un altro proprietario.",
                               analysis_id=analysis.id, sample_tank_id=sample.tank_id, tank_id=tank.id)
        if sampling_day(sample) > day:
            raise QualityError(409, "analysis_after_classification", "Il campione è successivo alla data della classificazione.",
                               analysis_id=analysis.id)
        # Q-5: the limits of the sampling and of the classification's day, the stricter of the two
        proposal = evaluate_stricter(analysis_values(analysis), [sampling_day(sample), day])
        proposed = proposal["category"]
        gaps = _category_refusal(proposal, category_to, analysis)
        if sample.tank_id is not None:
            later = loads_after(sample, tank, day).order_by("moved_at", "id").values_list("id", flat=True).first()
            if later is not None:
                to_confirm.append(_require(policy.analysis_sample_after_last_load, "analysis_predates_load",
                                           "Il campione è stato prelevato prima di un carico successivo nella botte.",
                                           analysis_id=analysis.id, movement_id=later))
        else:
            mixing = partita_mixing(sample, tank, day)
            if mixing is not None:
                to_confirm.append(_require(policy.analysis_representativeness, "analysis_not_representative",
                                           "Il campione della partita non rappresenta l'olio della botte: contiene anche altri "
                                           "carichi.", analysis_id=analysis.id, **mixing))
        if gaps:
            to_confirm.append(_require(policy.analysis_parameters_required, "parameter_missing",
                                       "L'analisi non riporta tutti i parametri della categoria scelta.", analysis_id=analysis.id,
                                       category=category_to, parameters=gaps))
        if proposed is not None and RANK[category_to] < RANK[proposed]:
            info.append({"code": "classification_below_analysis", "severity": "info", "proposed_category": proposed})
        purity = proposal["purity"].get(category_to)
        if purity:
            info.append({"code": "purity_out_of_range", "severity": "info", "analysis_id": analysis.id, "parameters": purity})
        age = (day - sampling_day(sample)).days
        if policy.analysis_max_age_days is not None and age > policy.analysis_max_age_days:
            info.append({"code": "analysis_stale", "severity": "info", "days": age, "max_days": policy.analysis_max_age_days})
        laboratory = analysis.laboratory or sample.laboratory
        state = laboratory_state(laboratory, day)
        if state != "accredited":
            item = _check(policy.lab_accreditation_check, {"code": "lab_not_accredited", "state": state,
                                                           "laboratory_id": getattr(laboratory, "id", None)})
            (to_confirm if item["severity"] == "warning" else info).append(item)
        if category_to in DECIDING:
            state = panel_state(analysis.panel, day)
            if state != "recognized":
                item = _check(policy.panel_recognition_check, {"code": "panel_not_recognized", "state": state,
                                                               "panel_id": analysis.panel_id})
                (to_confirm if item["severity"] == "warning" else info).append(item)
    needs_reason = any(item.get("reason_required") for item in to_confirm)
    override_reason = ""
    if to_confirm:
        missing = [item for item in to_confirm if item["code"] not in acknowledge]
        if needs_reason and given_reason not in (None, ""):
            override_reason = parse_reason(given_reason, field="override_reason")
        if missing or (needs_reason and not override_reason):
            raise QualityError(409, "confirmation_required", "La classificazione richiede una conferma.", warnings=to_confirm,
                               owner_id=owner_id)
    ref = analysis_ref(analysis) if analysis is not None else None
    return ClassificationQuality(analysis, ref, info, to_confirm, override_reason)


def on_classified(item, check, *, actor):
    """After a classification: ``quality.override`` for what was confirmed, ``quality.updated``."""
    if check.confirmed:
        audit(OVERRIDE_EVENT, {
            "classification_id": item.id, "tank_id": item.tank_id,
            **audit_owner(item.owner_id, item.owner.customer_number if item.owner_id else None),
            "category_to": item.category_to, "analysis_id": item.analysis_id,
            "codes": sorted(warning["code"] for warning in check.confirmed), "reason": check.override_reason,
        }, actor=actor, target=item)
    publish(actor=actor, classification_id=item.id, tank_id=item.tank_id, analysis_id=item.analysis_id)


def classification_analysis(item) -> dict | None:
    """The analysis of a classification as its body shows it (ids, number, date, proposal)."""
    if not item.analysis_id:
        return None
    analysis = item.analysis
    return {"id": analysis.id, "report_number": analysis.report_number, "report_date": day_iso(analysis.report_date),
            "proposed_category": analysis.proposed_category or None, "sample_id": analysis.sample_id,
            "voided": analysis.voided_at is not None}


# --- the hooks of a milling (services.milling_hooks) -------------------------------------------


def on_milling_completed(batch, *, actor):
    """The "a freddo" eligibility of the milling (services.quality_cold.on_milling_completed)."""
    from . import quality_cold

    return quality_cold.on_milling_completed(batch, actor=actor)


def on_milling_reopened(batch, *, actor):
    """The eligibility back to ``unknown`` (services.quality_cold.on_milling_reopened)."""
    from . import quality_cold

    return quality_cold.on_milling_reopened(batch, actor=actor)


def retention_report(day=None) -> dict:
    """The samples, analyses and certificates of the campaigns ended more than
    ``quality_document_retention_years`` ago on ``day``: counts only, the period is a minimum and
    nothing is deleted automatically."""
    day = day or timezone.localdate()
    years = AdminPolicy.get_current().quality_document_retention_years
    cutoff = years_before(day, years)
    samples = OilSample.objects.filter(campaign__end_date__lt=cutoff)
    analyses = OilAnalysis.objects.filter(sample__in=samples)
    return {"retention_years": years, "cutoff": cutoff.isoformat(), "samples": samples.count(),
            "analyses": analyses.count(), "certificates": analyses.filter(certificate__isnull=False).count(),
            "automatic_purge": False}
