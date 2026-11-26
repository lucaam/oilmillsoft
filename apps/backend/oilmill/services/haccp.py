"""Light HACCP: the registers of the self-control, their entries, the non-conformities with their
corrective actions and the compliance documents with their expiries (WG-H, wave G;
docs/specs/parere-ondata-g.md §4).

Registers (``HaccpRegisterType``, the ten of §4.2 seeded by migration 0095, ``verified=False``): an
obligation or a good practice, active or not, with the frequency after which an active register
without activity warns (``register_stale``; null: never). ``REGISTERS`` says how each one is kept:
- by **entries** (``drinking_water``, ``pest_control``, ``recall_simulation``, ``cleaning``,
  ``temperature``, ``calibration`` and any register without a spec): the instant (never in the
  future: 400 ``future_date``), the area or equipment, a tank, the values of the register's
  ``fields`` (400 ``invalid_values`` with ``errors`` per field), the outcome (required where the
  opinion lists an "esito": 400 ``outcome_required``), the operator, the notes, an attachment in the
  protected archive, the non-conformity it belongs to (an open one, or a new one with
  ``open_non_conformity``). An outcome KO without a non-conformity is a warning (``ko_without_nc``)
  with a proposal for a pre-filled one (H-01). The storage room (``temperature``) has the mill's
  own thresholds (AdminPolicy ``haccp_storage_min_celsius``/``max``, no legal value): without an
  outcome given it is computed from them, outside them with an outcome other than KO it warns
  (``temperature_out_of_range``). The recall simulation names a lot: the server adds the delivery
  notes and the number of recipients found from the DDT (forward traceability). Entries are never
  edited: voided with a reason (``void_entry``);
- by **documents** (``self_control_plan``, ``training``, ``moca_suppliers``; also the water
  analyses, the pest control contract and the calibration certificates next to their entries):
  ``ComplianceDocument`` with its validity. 400 ``register_uses_documents`` for an entry;
- the ``non_conformity`` register is the non-conformities themselves (400
  ``register_uses_non_conformities`` for an entry).
An entry on an inactive register: 409 ``register_inactive``. Activating or deactivating a register
and its frequency are the ADMINS' (``update_register``); switching an obligation off asks a
confirmation (409 ``confirmation_required`` with ``obligation_deactivated``).

Non-conformities (``NonConformity``): numbered per year of the opening
(``numbering.allocate("nonconformity:<year>")`` under the counter's lock, never reused), linked to
tanks, lots (bottling runs) and partite (queue tickets of the opening's campaign, by number), and to
the entries that showed them (an entry belongs to one non-conformity: 409 ``entry_already_linked``).
Edited while open; closed only with a corrective action (400 ``corrective_action_required``, H-02;
also a database constraint); verified once closed. Every change of its texts (description,
immediate action, cause, corrective action) at the opening, while open or at the closing is a new
``NonConformityVersion`` (fix round of wave G, H-2: the texts only, never a person's name; a
non-conformity opened before the history gets a ``baseline`` first). The forward traceability of
its lots is the DDT that gave them back (``forward_traceability``, H-04).

Compliance documents: the kind, the title, issuer, number, version, validity, the file in the
protected archive; a newer document may supersede an older one of the same kind, which becomes
``superseded`` (``superseded_at``, ``superseded_by``; H-1: never voided, it was valid) in the same
transaction (409 ``already_superseded``, ``already_voided``); voiding the newer one (a mistake) puts
the older one back in force. The documents in force (``in_force``) are neither voided nor
superseded: only they count and expire. A training certificate names a person: personal data, the ADMINS only
(``personal=True``, the views of ``haccp.training``); the other STAFF see their counts only.
``document_alerts(day)``: the documents expired (``document_expired``) or expiring within
``haccp_expiry_warning_days`` (``document_expiring``), ids and dates only: the morning digest and the
summary of services.staff_alerts.

Retention (``haccp_retention_years``, 5, to be verified with the HACCP consultant or the ASL): Reg. CE
852/2004 art. 5 par. 4 asks to keep the records "per un periodo adeguato", a minimum: nothing is
ever deleted automatically. ``retention_report`` counts what is past the period and not held by an
open non-conformity, for the owner to decide with the consultant.

The temperatures of the paste are the millings' ``MillingTemperatureReading`` (WG-Q's), read here
only (``temperature_readings``). Every write records its audit with the actor (ids, codes, dates,
outcomes: never the operator, a person's name, a title, a note or a file name) and publishes
``haccp.updated`` with ids only to the ``staff`` group after the commit.

Lock order: the register row, then the counter of the year, then the non-conformity, then its
entries by id; a document, then the one it supersedes.
"""

import json
from datetime import datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Count, Max, Q
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from ..models import (
    AdminPolicy,
    BottlingRun,
    Campaign,
    ComplianceDocument,
    DeliveryNote,
    DeliveryNoteLine,
    HaccpEntry,
    HaccpRegisterType,
    MillingTemperatureReading,
    NonConformity,
    NonConformityVersion,
    ProtectedFile,
    QueueTicket,
    StorageTank,
    User,
)
from . import archive, numbering, staff_alerts
from .audit import record as audit

EVENT = "haccp.updated"
EXPIRED = "document_expired"
EXPIRING = "document_expiring"
KO_WITHOUT_NC = "ko_without_nc"
REGISTER_STALE = "register_stale"
TEMPERATURE_OUT_OF_RANGE = "temperature_out_of_range"
OBLIGATION_DEACTIVATED = "obligation_deactivated"

MODE_ENTRIES = "entries"
MODE_DOCUMENTS = "documents"
MODE_NON_CONFORMITIES = "non_conformities"

VOID_REASON_MIN = 3
REASON_MAX = 300
TEXT_MAX = 4000
NOTES_MAX = 2000
SHORT_MAX = 120
MAX_LINKS = 50
MAX_FREQUENCY_DAYS = 3650
# a client clock a little ahead is not a future entry
FUTURE_TOLERANCE = timedelta(minutes=5)
TENTH = Decimal("0.1")
K = ComplianceDocument
OUTCOMES = {value for value, _label in HaccpEntry.OUTCOME_CHOICES}


class HaccpError(Exception):
    """A refused HACCP operation: HTTP ``status``, a stable ``code`` and ``extra`` data (ids, codes,
    the errors per field). The views answer ``{"detail", "code", **extra}``."""

    def __init__(self, status, code, detail=None, **extra):
        super().__init__(detail or "Operazione HACCP non consentita.")
        self.status = status
        self.code = code
        self.extra = extra

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


class _Invalid(ValueError):
    pass


# --- the registers' specs ------------------------------------------------------------------------


def _field(name, kind, *, required=False, choices=None, max_length=SHORT_MAX, minimum=None, maximum=None, places=None):
    field = {"name": name, "type": kind, "required": required}
    if choices is not None:
        field["choices"] = list(choices)
    if kind == "text":
        field["max_length"] = max_length
    if minimum is not None:
        field["min"] = minimum
    if maximum is not None:
        field["max"] = maximum
    if places is not None:
        field["places"] = places
    return field


def _spec(mode, *, document_kinds=(), fields=(), outcome_required=False, area_required=False):
    return {"mode": mode, "document_kinds": tuple(document_kinds), "fields": tuple(fields),
            "outcome_required": outcome_required, "area_required": area_required}


# How each seeded register is kept (§4.2 "Dati minimi"); a register without a spec takes entries
# with the common fields only.
REGISTERS = {
    "self_control_plan": _spec(MODE_DOCUMENTS, document_kinds=(K.KIND_SELF_CONTROL_PLAN,)),
    "training": _spec(MODE_DOCUMENTS, document_kinds=(K.KIND_TRAINING_CERTIFICATE,)),
    # "Data del prelievo, laboratorio, esito, file": the area is the sampling point
    "drinking_water": _spec(MODE_ENTRIES, document_kinds=(K.KIND_WATER_ANALYSIS,), outcome_required=True, fields=(
        _field("laboratory", "text", required=True),
        _field("report_number", "text", max_length=60),
        _field("source", "choice", choices=("well", "mains")),
    )),
    # "Contratto, mappa delle postazioni, controlli, interventi": the contract is a document
    "pest_control": _spec(MODE_ENTRIES, document_kinds=(K.KIND_PEST_CONTROL_CONTRACT,), outcome_required=True, fields=(
        _field("activity", "choice", required=True, choices=("check", "intervention")),
        _field("provider", "text"),
        _field("stations_checked", "integer", minimum=0, maximum=9999),
        _field("stations_with_activity", "integer", minimum=0, maximum=9999),
        _field("product", "text"),
    )),
    "non_conformity": _spec(MODE_NON_CONFORMITIES),
    # "Lotto, quantità, destinatari (dai DDT), esito": the recipients come from the DDT
    "recall_simulation": _spec(MODE_ENTRIES, outcome_required=True, fields=(
        _field("lot_code", "lot", required=True),
        _field("quantity_traced_liters", "decimal", minimum="0.00", maximum="999999.99", places=2),
        _field("duration_minutes", "integer", minimum=1, maximum=10000),
    )),
    # "Data, area o attrezzatura, prodotto, operatore, esito"
    "cleaning": _spec(MODE_ENTRIES, outcome_required=True, area_required=True, fields=(
        _field("product", "text"),
    )),
    # the storage room (the paste is the millings' readings); the area is the room
    "temperature": _spec(MODE_ENTRIES, area_required=True, fields=(
        _field("celsius", "decimal", required=True, minimum="-30.0", maximum="60.0", places=1),
    )),
    "moca_suppliers": _spec(MODE_DOCUMENTS, document_kinds=(K.KIND_MOCA_DECLARATION,)),
    # "Strumento, data, certificato, scadenza": the interventions (calibration, verification,
    # maintenance) as entries, the certificates as documents
    "calibration": _spec(MODE_ENTRIES, document_kinds=(K.KIND_CALIBRATION_CERTIFICATE,), outcome_required=True, fields=(
        _field("instrument", "text", required=True),
        _field("activity", "choice", required=True, choices=("calibration", "verification", "maintenance")),
        _field("certificate_number", "text", max_length=60),
        _field("next_due", "date"),
    )),
}
DEFAULT_SPEC = _spec(MODE_ENTRIES)
# the register of a document kind (ComplianceDocument.register_type when the body names none)
KIND_REGISTERS = {
    K.KIND_SELF_CONTROL_PLAN: "self_control_plan",
    K.KIND_TRAINING_CERTIFICATE: "training",
    K.KIND_WATER_ANALYSIS: "drinking_water",
    K.KIND_PEST_CONTROL_CONTRACT: "pest_control",
    K.KIND_MOCA_DECLARATION: "moca_suppliers",
    K.KIND_CALIBRATION_CERTIFICATE: "calibration",
}


def spec_for(code) -> dict:
    return REGISTERS.get(code, DEFAULT_SPEC)


def fields_payload(spec) -> list:
    return [dict(field) for field in spec["fields"]]


# --- values --------------------------------------------------------------------------------------


def _decimal(value, places, *, minimum=None, maximum=None, message="Serve un numero."):
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        raise _Invalid(message)
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        raise _Invalid(message) from None
    if not number.is_finite():
        raise _Invalid(message)
    step = Decimal(1).scaleb(-places)
    rounded = number.quantize(step, rounding=ROUND_HALF_UP)
    if rounded != number:
        raise _Invalid(f"Al massimo {places} decimali.")
    if minimum is not None and rounded < Decimal(minimum):
        raise _Invalid(f"Almeno {minimum}.")
    if maximum is not None and rounded > Decimal(maximum):
        raise _Invalid(f"Al massimo {maximum}.")
    return rounded


def _integer(value, *, minimum=None, maximum=None):
    if isinstance(value, bool):
        raise _Invalid("Serve un numero intero.")
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value.strip())
    if not isinstance(value, int):
        raise _Invalid("Serve un numero intero.")
    if minimum is not None and value < minimum:
        raise _Invalid(f"Almeno {minimum}.")
    if maximum is not None and value > maximum:
        raise _Invalid(f"Al massimo {maximum}.")
    return value


def _plain_text(value, max_length):
    if not isinstance(value, (str, int)) or isinstance(value, bool):
        raise _Invalid("Serve un testo.")
    value = " ".join(str(value).split())
    if len(value) > max_length:
        raise _Invalid(f"Al massimo {max_length} caratteri.")
    return value


def _parse_value(field, value):
    kind = field["type"]
    if kind == "text":
        return _plain_text(value, field["max_length"])
    if kind == "choice":
        if value not in field["choices"]:
            raise _Invalid(f"Valori ammessi: {', '.join(field['choices'])}.")
        return value
    if kind == "integer":
        return _integer(value, minimum=field.get("min"), maximum=field.get("max"))
    if kind == "decimal":
        return str(_decimal(value, field["places"], minimum=field.get("min"), maximum=field.get("max")))
    if kind == "date":
        parsed = None
        if isinstance(value, str):
            try:
                parsed = parse_date(value.strip())
            except ValueError:
                parsed = None
        if parsed is None:
            raise _Invalid("Serve una data (AAAA-MM-GG).")
        return parsed.isoformat()
    if kind == "lot":
        code = _plain_text(value, 24).upper()
        if not code:
            raise _Invalid("Obbligatorio.")
        return code
    raise _Invalid("Campo non previsto.")


def clean_values(spec, raw) -> dict:
    """The values of an entry from its register's ``fields``: unknown keys, missing required ones and
    bad values are errors per field (400 ``invalid_values``)."""
    if raw in (None, ""):
        raw = {}
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            raw = None
    if not isinstance(raw, dict):
        raise HaccpError(400, "invalid_values", "Valori non validi per questo registro.", field="values")
    names = {field["name"] for field in spec["fields"]}
    errors = {key: "Campo non previsto per questo registro." for key in raw if key not in names}
    values = {}
    for field in spec["fields"]:
        value = raw.get(field["name"])
        if value is None or (isinstance(value, str) and not value.strip()):
            if field["required"]:
                errors[field["name"]] = "Obbligatorio."
            continue
        try:
            values[field["name"]] = _parse_value(field, value)
        except _Invalid as exc:
            errors[field["name"]] = str(exc)
    if "stations_checked" in values and "stations_with_activity" in values and "stations_with_activity" not in errors:
        if values["stations_with_activity"] > values["stations_checked"]:
            errors["stations_with_activity"] = "Non più delle postazioni controllate."
    if errors:
        raise HaccpError(400, "invalid_values", "Valori non validi per questo registro.", errors=errors)
    return values


# --- common parsing ------------------------------------------------------------------------------


def _text(body, name, max_length, *, required=False, code=None):
    value = body.get(name)
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise HaccpError(400, "invalid_text", f"Testo non valido: {name}.", field=name)
    value = value.strip()
    if len(value) > max_length:
        raise HaccpError(400, "text_too_long", f"Al massimo {max_length} caratteri: {name}.", field=name, max_length=max_length)
    if required and not value:
        raise HaccpError(400, code or f"{name}_required", f"Obbligatorio: {name}.", field=name)
    return value


def _flag(value) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in {"1", "true", "yes", "on"}
    return False


def _id(value, name):
    if value in (None, ""):
        return None
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise HaccpError(400, "invalid_parameter", f"Identificativo non valido: {name}.", field=name) from None
    if number <= 0 or isinstance(value, bool):
        raise HaccpError(400, "invalid_parameter", f"Identificativo non valido: {name}.", field=name)
    return number


def _ids(value, name):
    if value in (None, ""):
        return None
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            value = [part for part in value.split(",") if part.strip()]
    if not isinstance(value, (list, tuple)) or len(value) > MAX_LINKS:
        raise HaccpError(400, "invalid_parameter", f"Elenco non valido: {name}.", field=name)
    return sorted({_id(item, name) for item in value})


def _instant(value, name):
    """An ISO datetime (naive: Europe/Rome) or date (noon of that day), or None."""
    if value in (None, ""):
        return None
    if not isinstance(value, str):
        raise HaccpError(400, "invalid_date", f"Data non valida: {name}.", field=name)
    text = value.strip()
    try:
        parsed = parse_datetime(text)
        if parsed is None:
            day = parse_date(text)
            parsed = datetime.combine(day, time(12, 0)) if day is not None else None
    except ValueError:
        parsed = None
    if parsed is None:
        raise HaccpError(400, "invalid_date", f"Data non valida: {name}.", field=name)
    if timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed)
    return parsed


def _day(value, name):
    if value in (None, ""):
        return None
    parsed = None
    if isinstance(value, str):
        try:
            parsed = parse_date(value.strip())
        except ValueError:
            parsed = None
    if parsed is None:
        raise HaccpError(400, "invalid_date", f"Data non valida (AAAA-MM-GG): {name}.", field=name)
    return parsed


def _not_future(instant, name):
    if instant > timezone.now() + FUTURE_TOLERANCE:
        raise HaccpError(400, "future_date", "La data non può essere futura.", field=name)


def _reason(body):
    reason = body.get("reason")
    reason = reason.strip() if isinstance(reason, str) else ""
    if len(reason) < VOID_REASON_MIN:
        raise HaccpError(400, "reason_required", f"Serve un motivo (almeno {VOID_REASON_MIN} caratteri).", field="reason",
                         min_length=VOID_REASON_MIN)
    if len(reason) > REASON_MAX:
        raise HaccpError(400, "text_too_long", f"Al massimo {REASON_MAX} caratteri: reason.", field="reason",
                         max_length=REASON_MAX)
    return reason


def _publish(actor, **ids):
    staff_alerts.publish(EVENT, actor=actor, **ids)


def _iso_day(instant):
    return timezone.localtime(instant).date().isoformat() if instant else None


# --- registers -----------------------------------------------------------------------------------


def registers_overview(*, now=None):
    """Every register with its activity: ``{register_id: {"entries_count", "last_entry_at",
    "ko_without_nc", "documents_count", "last_document_at", "non_conformities_open",
    "last_activity_at", "stale"}}``."""
    now = now or timezone.now()
    today = timezone.localdate(now)
    entries = {
        row["register_type_id"]: row
        for row in HaccpEntry.objects.filter(voided_at__isnull=True).values("register_type_id").annotate(
            count=Count("id"), last=Max("occurred_at"),
            ko=Count("id", filter=Q(outcome=HaccpEntry.OUTCOME_KO, non_conformity__isnull=True)),
        )
    }
    documents = {
        row["register_type_id"]: row
        for row in in_force(ComplianceDocument.objects.filter(register_type__isnull=False))
        .values("register_type_id").annotate(count=Count("id"), last=Max("created_at"))
    }
    non_conformities = NonConformity.objects.aggregate(open=Count("id", filter=Q(status=NonConformity.STATUS_OPEN)),
                                                       last=Max("opened_at"))
    overview = {}
    for register in HaccpRegisterType.objects.all():
        mode = spec_for(register.code)["mode"]
        entry_row = entries.get(register.id, {})
        document_row = documents.get(register.id, {})
        if mode == MODE_NON_CONFORMITIES:
            last = non_conformities["last"]
        else:
            candidates = [value for value in (entry_row.get("last"), document_row.get("last")) if value is not None]
            last = max(candidates) if candidates else None
        stale = bool(
            register.is_active and register.expected_frequency_days
            and (last is None or timezone.localdate(last) < today - timedelta(days=register.expected_frequency_days))
        )
        overview[register.id] = {
            "entries_count": entry_row.get("count", 0),
            "last_entry_at": entry_row.get("last"),
            "ko_without_nc": entry_row.get("ko", 0),
            "documents_count": document_row.get("count", 0),
            "last_document_at": document_row.get("last"),
            "non_conformities_open": non_conformities["open"] if mode == MODE_NON_CONFORMITIES else 0,
            "last_activity_at": last,
            "stale": stale,
        }
    return overview


def _register_snapshot(register):
    return {"is_active": register.is_active, "expected_frequency_days": register.expected_frequency_days}


def update_register(pk, body, *, actor):
    """``{is_active?, expected_frequency_days?, acknowledge?}`` (ADMINS): the register."""
    body = body if isinstance(body, dict) else {}
    allowed = {"is_active", "expected_frequency_days", "acknowledge"}
    errors = {key: "Campo non modificabile." for key in body if key not in allowed}
    values = {}
    if "is_active" in body:
        if isinstance(body["is_active"], bool):
            values["is_active"] = body["is_active"]
        else:
            errors["is_active"] = "Vero o falso."
    if "expected_frequency_days" in body:
        value = body["expected_frequency_days"]
        if value in (None, ""):
            values["expected_frequency_days"] = None
        else:
            try:
                values["expected_frequency_days"] = _integer(value, minimum=1, maximum=MAX_FREQUENCY_DAYS)
            except _Invalid as exc:
                errors["expected_frequency_days"] = str(exc)
    if errors or not values:
        raise HaccpError(400, "invalid_register", "Modifica del registro non valida.", errors=errors)
    with transaction.atomic():
        register = HaccpRegisterType.objects.select_for_update().filter(pk=pk).first()
        if register is None:
            raise HaccpError(404, "not_found", "Registro non trovato.")
        before = _register_snapshot(register)
        switching_off = register.is_active and values.get("is_active") is False
        if switching_off and register.obligation == HaccpRegisterType.OBLIGATION and not _flag(body.get("acknowledge")):
            raise HaccpError(409, "confirmation_required", "È un registro obbligatorio: confermi di disattivarlo?",
                             warnings=[OBLIGATION_DEACTIVATED])
        for field, value in values.items():
            setattr(register, field, value)
        register.save(update_fields=list(values))
        after = _register_snapshot(register)
        if before != after:
            audit("haccp.register_changed",
                  {"register_id": register.id, "code": register.code,
                   "fields": sorted(key for key in after if after[key] != before[key])},
                  actor=actor, target=register, before=before, after=after)
            _publish(actor, register_id=register.id)
    return register


def _register_from(body):
    code = body.get("register")
    register_id = body.get("register_id")
    register = None
    if isinstance(code, str) and code.strip():
        register = HaccpRegisterType.objects.filter(code=code.strip()).first()
    elif register_id not in (None, ""):
        register = HaccpRegisterType.objects.filter(pk=_id(register_id, "register_id")).first()
    if register is None:
        raise HaccpError(400, "invalid_register", "Registro non trovato.", field="register")
    return register


# --- entries -------------------------------------------------------------------------------------


def _tank(value):
    tank_id = _id(value, "tank_id")
    if tank_id is None:
        return None
    tank = StorageTank.objects.filter(pk=tank_id).first()
    if tank is None:
        raise HaccpError(400, "invalid_tank", "Botte non trovata.", field="tank_id")
    return tank


def _lot(code):
    return BottlingRun.objects.filter(lot_code__iexact=code).first()


def lot_recipients(run) -> dict:
    """The delivery notes still issued that gave ``run`` back and their recipients (ids only)."""
    lines = DeliveryNoteLine.objects.filter(run=run, note__status=DeliveryNote.STATUS_ISSUED)
    notes = sorted(set(lines.values_list("note_id", flat=True)))
    customers = set(lines.values_list("note__customer_id", flat=True))
    return {"delivery_note_ids": notes, "recipients_count": len(customers)}


def _storage_outcome(values, outcome, warnings):
    policy = AdminPolicy.get_current()
    low, high = policy.haccp_storage_min_celsius, policy.haccp_storage_max_celsius
    if low is None and high is None:
        return outcome
    celsius = Decimal(values["celsius"])
    if low is not None:
        values["min_celsius"] = str(low)
    if high is not None:
        values["max_celsius"] = str(high)
    outside = (low is not None and celsius < low) or (high is not None and celsius > high)
    if not outcome:
        return HaccpEntry.OUTCOME_KO if outside else HaccpEntry.OUTCOME_OK
    if outside and outcome != HaccpEntry.OUTCOME_KO:
        warnings.append(TEMPERATURE_OUT_OF_RANGE)
    return outcome


def nc_proposal(entry) -> dict:
    """A non-conformity pre-filled from a KO entry (H-01): what, where and when, the tank and the
    lot; never the operator nor the notes."""
    register = entry.register_type
    where = f" ({entry.area})" if entry.area else ""
    day = timezone.localtime(entry.occurred_at).strftime("%d/%m/%Y")
    proposal = {
        "description": f"{register.name}: esito non conforme{where} del {day}.",
        "opened_at": timezone.localtime(entry.occurred_at).isoformat(),
        "tank_ids": [entry.tank_id] if entry.tank_id else [],
        "lot_ids": [],
        "entry_ids": [entry.id],
    }
    run_id = (entry.values or {}).get("run_id")
    if isinstance(run_id, int):
        proposal["lot_ids"] = [run_id]
    return proposal


def record_entry(body, *, actor, attachment=None):
    """A new entry (see the module): ``(entry, warnings, proposal or None)``."""
    body = body if isinstance(body, dict) else {}
    register = _register_from(body)
    spec = spec_for(register.code)
    if spec["mode"] == MODE_DOCUMENTS:
        raise HaccpError(400, "register_uses_documents", "Questo registro si tiene con i documenti.", field="register")
    if spec["mode"] == MODE_NON_CONFORMITIES:
        raise HaccpError(400, "register_uses_non_conformities", "Questo registro sono le non conformità.", field="register")
    occurred_at = _instant(body.get("occurred_at"), "occurred_at") or timezone.now()
    _not_future(occurred_at, "occurred_at")
    area = _text(body, "area", SHORT_MAX, required=spec["area_required"], code="area_required")
    tank = _tank(body.get("tank_id"))
    values = clean_values(spec, body.get("values"))
    outcome = body.get("outcome") or ""
    if outcome not in OUTCOMES:
        raise HaccpError(400, "invalid_outcome", "Esito non valido.", field="outcome")
    operator_text = _text(body, "operator_text", SHORT_MAX)
    notes = _text(body, "notes", NOTES_MAX)
    nc_id = _id(body.get("non_conformity_id"), "non_conformity_id")
    open_nc = _flag(body.get("open_non_conformity"))
    if nc_id and open_nc:
        raise HaccpError(400, "invalid_non_conformity", "Una non conformità esistente o una nuova, non entrambe.",
                         field="non_conformity_id")
    warnings = []
    if register.code == "recall_simulation":
        run = _lot(values["lot_code"])
        if run is None:
            raise HaccpError(400, "invalid_values", "Valori non validi per questo registro.",
                             errors={"lot_code": "Lotto non trovato."})
        values.update({"lot_code": run.lot_code, "run_id": run.id, "lot_liters": str(run.liters_obtained),
                       **lot_recipients(run)})
    if register.code == "temperature":
        outcome = _storage_outcome(values, outcome, warnings)
    if spec["outcome_required"] and not outcome:
        raise HaccpError(400, "outcome_required", "Serve l'esito.", field="outcome")

    with transaction.atomic():
        register = HaccpRegisterType.objects.select_for_update().get(pk=register.pk)
        if not register.is_active:
            raise HaccpError(409, "register_inactive", "Il registro non è attivo.", register_id=register.id)
        nc = None
        if nc_id:
            nc = NonConformity.objects.select_for_update().filter(pk=nc_id).first()
            if nc is None:
                raise HaccpError(400, "invalid_non_conformity", "Non conformità non trovata.", field="non_conformity_id")
            if nc.status != NonConformity.STATUS_OPEN:
                raise HaccpError(409, "non_conformity_closed", "La non conformità è chiusa.", non_conformity_id=nc.id)
        stored = None
        if attachment is not None:
            try:
                stored = archive.store(attachment, kind=ProtectedFile.KIND_HACCP_ATTACHMENT,
                                       filename=getattr(attachment, "name", ""), actor=actor)
            except archive.ArchiveError as exc:
                raise HaccpError(exc.status, exc.code, str(exc), field="attachment", **exc.extra) from None
        entry = HaccpEntry.objects.create(
            register_type=register, occurred_at=occurred_at, area=area, tank=tank, values=values, outcome=outcome,
            operator=actor if getattr(actor, "pk", None) and not operator_text else None, operator_text=operator_text,
            notes=notes, attachment=stored, non_conformity=nc,
            created_by=actor if getattr(actor, "pk", None) else None,
        )
        audit("haccp.entry_recorded",
              {"entry_id": entry.id, "register_id": register.id, "code": register.code, "occurred_on": _iso_day(occurred_at),
               "outcome": outcome, "tank_id": entry.tank_id, "file_id": entry.attachment_id,
               "non_conformity_id": entry.non_conformity_id, "fields": sorted(values)},
              actor=actor, target=entry)
        if open_nc:
            proposal = nc_proposal(entry)
            nc = _create_non_conformity(
                {"description": _text(body, "non_conformity_description", TEXT_MAX) or proposal["description"],
                 "tank_ids": proposal["tank_ids"], "lot_ids": proposal["lot_ids"]},
                opened_at=occurred_at, actor=actor, entry_ids=[entry.id],
            )
            entry.refresh_from_db()
        _publish(actor, entry_id=entry.id, register_id=register.id, non_conformity_id=entry.non_conformity_id)
    proposal = None
    if entry.outcome == HaccpEntry.OUTCOME_KO and entry.non_conformity_id is None:
        warnings.insert(0, KO_WITHOUT_NC)
        proposal = nc_proposal(entry)
    return entry, warnings, proposal


def void_entry(pk, body, *, actor):
    """``{reason}``: the entry voided (never deleted nor edited)."""
    reason = _reason(body if isinstance(body, dict) else {})
    with transaction.atomic():
        entry = HaccpEntry.objects.select_for_update().filter(pk=pk).first()
        if entry is None:
            raise HaccpError(404, "not_found", "Registrazione non trovata.")
        if entry.voided_at is not None:
            raise HaccpError(409, "already_voided", "Registrazione già annullata.")
        entry.voided_at = timezone.now()
        entry.voided_by = actor if getattr(actor, "pk", None) else None
        entry.void_reason = reason
        entry.save(update_fields=["voided_at", "voided_by", "void_reason"])
        audit("haccp.entry_voided", {"entry_id": entry.id, "register_id": entry.register_type_id,
                                     "non_conformity_id": entry.non_conformity_id},
              actor=actor, target=entry)
        _publish(actor, entry_id=entry.id, register_id=entry.register_type_id)
    return entry


# --- non-conformities ----------------------------------------------------------------------------


def _resolve_links(body, *, opened_at):
    """``{tanks, runs, tickets}`` named by the body (ids; lots also by code, partite also by number in
    the campaign of the opening), or None for the keys it does not name."""
    links = {}
    tank_ids = _ids(body.get("tank_ids"), "tank_ids")
    if tank_ids is not None:
        tanks = list(StorageTank.objects.filter(pk__in=tank_ids).order_by("id"))
        missing = sorted(set(tank_ids) - {tank.id for tank in tanks})
        if missing:
            raise HaccpError(400, "invalid_tank", "Botte non trovata.", field="tank_ids", ids=missing)
        links["tanks"] = tanks
    lot_ids = _ids(body.get("lot_ids"), "lot_ids")
    lot_codes = body.get("lot_codes")
    if lot_ids is not None or lot_codes not in (None, ""):
        runs = list(BottlingRun.objects.filter(pk__in=lot_ids or []))
        missing = sorted(set(lot_ids or []) - {run.id for run in runs})
        if missing:
            raise HaccpError(400, "invalid_lot", "Lotto non trovato.", field="lot_ids", ids=missing)
        if lot_codes not in (None, ""):
            if isinstance(lot_codes, str):
                lot_codes = [part for part in lot_codes.replace(";", ",").split(",")]
            if not isinstance(lot_codes, (list, tuple)) or len(lot_codes) > MAX_LINKS:
                raise HaccpError(400, "invalid_parameter", "Elenco non valido: lot_codes.", field="lot_codes")
            codes = sorted({str(code).strip().upper() for code in lot_codes if str(code).strip()})
            found = {run.lot_code.upper(): run for run in BottlingRun.objects.filter(lot_code__in=codes)}
            unknown = [code for code in codes if code not in found]
            if unknown:
                raise HaccpError(400, "invalid_lot", "Lotto non trovato.", field="lot_codes", codes=unknown)
            runs.extend(found.values())
        links["runs"] = sorted({run.id: run for run in runs}.values(), key=lambda run: run.id)
    ticket_ids = _ids(body.get("ticket_ids"), "ticket_ids")
    numbers = _ids(body.get("ticket_numbers"), "ticket_numbers")
    if ticket_ids is not None or numbers is not None:
        tickets = list(QueueTicket.objects.filter(pk__in=ticket_ids or []))
        missing = sorted(set(ticket_ids or []) - {ticket.id for ticket in tickets})
        if missing:
            raise HaccpError(400, "invalid_ticket", "Partita non trovata.", field="ticket_ids", ids=missing)
        if numbers:
            label = Campaign.bounds_for(timezone.localdate(opened_at))[0]
            found = {ticket.queue_number: ticket
                     for ticket in QueueTicket.objects.filter(campaign__label=label, queue_number__in=numbers)}
            unknown = [number for number in numbers if number not in found]
            if unknown:
                raise HaccpError(400, "invalid_ticket", "Partita non trovata nella campagna.", field="ticket_numbers",
                                 numbers=unknown, campaign=label)
            tickets.extend(found.values())
        links["tickets"] = sorted({ticket.id: ticket for ticket in tickets}.values(), key=lambda ticket: ticket.id)
    return links


def _apply_links(nc, links):
    if "tanks" in links:
        nc.tanks.set(links["tanks"])
    if "runs" in links:
        nc.bottling_runs.set(links["runs"])
    if "tickets" in links:
        nc.tickets.set(links["tickets"])


def _link_ids(nc):
    return {
        "tank_ids": sorted(nc.tanks.values_list("id", flat=True)),
        "lot_ids": sorted(nc.bottling_runs.values_list("id", flat=True)),
        "ticket_ids": sorted(nc.tickets.values_list("id", flat=True)),
    }


def _link_entries(nc, entry_ids):
    """The entries ``entry_ids`` joined to ``nc``, under their locks (ids ascending)."""
    if not entry_ids:
        return []
    entries = list(HaccpEntry.objects.select_for_update().filter(pk__in=entry_ids).order_by("id"))
    missing = sorted(set(entry_ids) - {entry.id for entry in entries})
    if missing:
        raise HaccpError(400, "invalid_entry", "Registrazione non trovata.", field="entry_ids", ids=missing)
    for entry in entries:
        if entry.voided_at is not None:
            raise HaccpError(409, "entry_voided", "La registrazione è annullata.", entry_id=entry.id)
        if entry.non_conformity_id not in (None, nc.id):
            raise HaccpError(409, "entry_already_linked", "La registrazione è già di un'altra non conformità.",
                             entry_id=entry.id, non_conformity_id=entry.non_conformity_id)
    linked = [entry.id for entry in entries if entry.non_conformity_id is None]
    HaccpEntry.objects.filter(pk__in=linked).update(non_conformity=nc)
    return linked


NC_TEXTS = ("immediate_action", "cause", "corrective_action")
NC_VERSION_TEXTS = ("description", *NC_TEXTS)


def _version_texts(nc) -> dict:
    return {name: getattr(nc, name) for name in NC_VERSION_TEXTS}


def _ensure_baseline(nc):
    """Before the texts of ``nc`` change: version 1 ``baseline`` with the texts in force, when its
    history is empty (a non-conformity opened before the history, H-2)."""
    if not nc.versions.exists():
        NonConformityVersion.objects.create(non_conformity=nc, version=1, event=NonConformityVersion.EVENT_BASELINE,
                                            recorded_at=nc.opened_at, changed_fields=[], **_version_texts(nc))


def _record_version(nc, event, changed) -> int:
    """The texts of ``nc`` as saved now, the next version (H-2): in the caller's transaction, under
    the non-conformity's lock (the versions are numbered without gaps). Returns its number."""
    last = nc.versions.aggregate(top=Max("version"))["top"] or 0
    NonConformityVersion.objects.create(non_conformity=nc, version=last + 1, event=event, recorded_at=timezone.now(),
                                        changed_fields=sorted(changed), **_version_texts(nc))
    return last + 1


def _create_non_conformity(body, *, opened_at, actor, entry_ids=()):
    """In the caller's transaction: the next number of the year, the links, the entries, version 1
    of its texts."""
    description = _text(body, "description", TEXT_MAX, required=True, code="description_required")
    texts = {name: _text(body, name, TEXT_MAX) for name in NC_TEXTS}
    links = _resolve_links(body, opened_at=opened_at)
    year = timezone.localtime(opened_at).year
    floor = NonConformity.objects.filter(year=year).aggregate(top=Max("number"))["top"] or 0
    number = numbering.allocate(f"nonconformity:{year}", floor=floor)
    nc = NonConformity.objects.create(
        year=year, number=number, opened_at=opened_at, description=description,
        opened_by=actor if getattr(actor, "pk", None) else None, **texts,
    )
    _record_version(nc, NonConformityVersion.EVENT_OPENED, [name for name in NC_VERSION_TEXTS if getattr(nc, name)])
    _apply_links(nc, links)
    linked = _link_entries(nc, entry_ids)
    audit("haccp.nc_opened", {"non_conformity_id": nc.id, "year": nc.year, "number": nc.number,
                              "opened_on": _iso_day(opened_at), **_link_ids(nc), "entry_ids": linked},
          actor=actor, target=nc)
    _publish(actor, non_conformity_id=nc.id, entry_ids=linked)
    return nc


def open_non_conformity(body, *, actor):
    """A new non-conformity: ``{description, opened_at?, immediate_action?, cause?,
    corrective_action?, tank_ids?, lot_ids?, lot_codes?, ticket_ids?, ticket_numbers?, entry_ids?}``."""
    body = body if isinstance(body, dict) else {}
    opened_at = _instant(body.get("opened_at"), "opened_at") or timezone.now()
    _not_future(opened_at, "opened_at")
    entry_ids = _ids(body.get("entry_ids"), "entry_ids") or []
    with transaction.atomic():
        return _create_non_conformity(body, opened_at=opened_at, actor=actor, entry_ids=entry_ids)


def _locked_nc(pk):
    nc = NonConformity.objects.select_for_update().filter(pk=pk).first()
    if nc is None:
        raise HaccpError(404, "not_found", "Non conformità non trovata.")
    return nc


def update_non_conformity(pk, body, *, actor):
    """While open: the texts, the links (replaced) and more entries (added)."""
    body = body if isinstance(body, dict) else {}
    editable = {"description", *NC_TEXTS, "tank_ids", "lot_ids", "lot_codes", "ticket_ids", "ticket_numbers", "entry_ids"}
    unknown = sorted(key for key in body if key not in editable)
    if unknown or not body:
        raise HaccpError(400, "invalid_non_conformity", "Modifica non valida.",
                         errors={key: "Campo non modificabile." for key in unknown})
    with transaction.atomic():
        nc = _locked_nc(pk)
        if nc.status != NonConformity.STATUS_OPEN:
            raise HaccpError(409, "non_conformity_closed", "La non conformità è chiusa.", non_conformity_id=nc.id)
        texts = {}
        if "description" in body:
            texts["description"] = _text(body, "description", TEXT_MAX, required=True, code="description_required")
        for name in NC_TEXTS:
            if name in body:
                texts[name] = _text(body, name, TEXT_MAX)
        changed = [name for name in NC_VERSION_TEXTS if name in texts and texts[name] != getattr(nc, name)]
        version = None
        if changed:
            _ensure_baseline(nc)
            for name in changed:
                setattr(nc, name, texts[name])
            nc.save(update_fields=changed)
            version = _record_version(nc, NonConformityVersion.EVENT_UPDATED, changed)
        before = _link_ids(nc)
        _apply_links(nc, _resolve_links(body, opened_at=nc.opened_at))
        after = _link_ids(nc)
        changed.extend(key for key in after if after[key] != before[key])
        linked = _link_entries(nc, _ids(body.get("entry_ids"), "entry_ids") or [])
        if linked:
            changed.append("entry_ids")
        if changed:
            audit("haccp.nc_updated", {"non_conformity_id": nc.id, "fields": sorted(changed), **after, "entry_ids": linked,
                                       "version": version},
                  actor=actor, target=nc)
            _publish(actor, non_conformity_id=nc.id, entry_ids=linked)
    return nc


def close_non_conformity(pk, body, *, actor):
    """``{corrective_action?}``: closed with its corrective action (400
    ``corrective_action_required`` without one, H-02)."""
    body = body if isinstance(body, dict) else {}
    with transaction.atomic():
        nc = _locked_nc(pk)
        if nc.status != NonConformity.STATUS_OPEN:
            raise HaccpError(409, "already_closed", "La non conformità è già chiusa.")
        fields = ["status", "closed_at", "closed_by"]
        action = _text(body, "corrective_action", TEXT_MAX) if "corrective_action" in body else ""
        if not (action or nc.corrective_action).strip():
            raise HaccpError(400, "corrective_action_required", "Per chiudere serve l'azione correttiva.",
                             field="corrective_action")
        if action and action != nc.corrective_action:
            _ensure_baseline(nc)
            nc.corrective_action = action
            fields.append("corrective_action")
        nc.status = NonConformity.STATUS_CLOSED
        nc.closed_at = timezone.now()
        nc.closed_by = actor if getattr(actor, "pk", None) else None
        nc.save(update_fields=fields)
        version = None
        if "corrective_action" in fields:
            version = _record_version(nc, NonConformityVersion.EVENT_CLOSED, ["corrective_action"])
        audit("haccp.nc_closed", {"non_conformity_id": nc.id, "year": nc.year, "number": nc.number, "version": version},
              actor=actor, target=nc)
        _publish(actor, non_conformity_id=nc.id, status=nc.status)
    return nc


def verify_non_conformity(pk, body, *, actor):
    """``{verification}``: the verification of the effectiveness, once closed."""
    body = body if isinstance(body, dict) else {}
    verification = _text(body, "verification", TEXT_MAX, required=True, code="verification_required")
    with transaction.atomic():
        nc = _locked_nc(pk)
        if nc.status != NonConformity.STATUS_CLOSED:
            raise HaccpError(409, "not_closed", "Si verifica una non conformità chiusa.")
        if nc.verified_at is not None:
            raise HaccpError(409, "already_verified", "Non conformità già verificata.")
        nc.verification = verification
        nc.verified_at = timezone.now()
        nc.verified_by = actor if getattr(actor, "pk", None) else None
        nc.save(update_fields=["verification", "verified_at", "verified_by"])
        audit("haccp.nc_verified", {"non_conformity_id": nc.id, "year": nc.year, "number": nc.number},
              actor=actor, target=nc)
        _publish(actor, non_conformity_id=nc.id, status=nc.status)
    return nc


def forward_traceability(nc) -> list:
    """H-04: for each lot of ``nc``, the delivery notes that gave it back and their recipients
    (``[{"run": BottlingRun, "notes": [{"note": DeliveryNote, "units", "liters"}]}]``)."""
    runs = list(nc.bottling_runs.order_by("lot_code"))
    lines = (DeliveryNoteLine.objects.filter(run__in=runs, kind=DeliveryNoteLine.KIND_PACKAGED)
             .select_related("note__customer").order_by("note__issued_on", "note_id", "id"))
    grouped = {run.id: {} for run in runs}
    for line in lines:
        notes = grouped[line.run_id]
        item = notes.setdefault(line.note_id, {"note": line.note, "units": 0, "liters": Decimal("0.00")})
        item["units"] += line.units or 0
        item["liters"] += line.liters or Decimal("0.00")
    return [{"run": run, "notes": list(grouped[run.id].values())} for run in runs]


# --- compliance documents ------------------------------------------------------------------------


def warning_days(policy=None) -> int:
    return (policy or AdminPolicy.get_current()).haccp_expiry_warning_days


def in_force(queryset):
    """The documents of ``queryset`` neither voided nor superseded."""
    return queryset.filter(voided_at__isnull=True, superseded_at__isnull=True)


def document_status(document, day, days) -> str:
    """``voided``, ``superseded`` (replaced by a newer document, H-1), ``no_expiry``, ``expired``
    (``valid_to`` before ``day``), ``expiring`` (within ``days``) or ``valid``."""
    if document.voided_at is not None:
        return "voided"
    if document.superseded_at is not None:
        return "superseded"
    if document.valid_to is None:
        return "no_expiry"
    if document.valid_to < day:
        return "expired"
    if document.valid_to <= day + timedelta(days=days):
        return "expiring"
    return "valid"


def documents_counts(queryset, day, days) -> dict:
    """``{count, expired, expiring}`` of the documents still in force among ``queryset``."""
    live = in_force(queryset)
    return {
        "count": live.count(),
        "expired": live.filter(valid_to__lt=day).count(),
        "expiring": live.filter(valid_to__gte=day, valid_to__lte=day + timedelta(days=days)).count(),
    }


DOCUMENT_TEXTS = (("issuer", 200), ("document_number", 60), ("version", 20), ("responsible", SHORT_MAX),
                  ("supplier", 200), ("material", 200), ("notes", NOTES_MAX))
# what each kind cannot do without (§4.2 "Dati minimi")
KIND_REQUIRED = {
    K.KIND_SELF_CONTROL_PLAN: ("version", "valid_from"),
    K.KIND_MOCA_DECLARATION: ("supplier", "material"),
    K.KIND_TRAINING_CERTIFICATE: ("person_name", "course", "valid_from"),
}


def record_document(body, *, actor, file=None, personal=False):
    """A new compliance document; ``personal`` (the ADMINS' views): a training certificate."""
    body = body if isinstance(body, dict) else {}
    kinds = dict(ComplianceDocument.KIND_CHOICES)
    if personal:
        kind = ComplianceDocument.KIND_TRAINING_CERTIFICATE
    else:
        kind = body.get("kind")
        if kind not in kinds:
            raise HaccpError(400, "invalid_kind", "Tipo di documento non valido.", field="kind")
        if kind in ComplianceDocument.PERSONAL_KINDS:
            raise HaccpError(400, "personal_document", "Gli attestati di formazione si registrano a parte "
                             "(solo amministratori).", field="kind")
    fields = {name: _text(body, name, limit) for name, limit in DOCUMENT_TEXTS}
    fields["valid_from"] = _day(body.get("valid_from"), "valid_from")
    fields["valid_to"] = _day(body.get("valid_to"), "valid_to")
    if fields["valid_from"] and fields["valid_to"] and fields["valid_to"] < fields["valid_from"]:
        raise HaccpError(400, "invalid_validity", "La scadenza non precede l'inizio della validità.", field="valid_to")
    if personal:
        fields["person_name"] = _text(body, "person_name", SHORT_MAX)
        fields["course"] = _text(body, "course", 200)
        hours = body.get("hours")
        try:
            fields["hours"] = None if hours in (None, "") else _decimal(hours, 1, minimum="0.1", maximum="999.9")
        except _Invalid as exc:
            raise HaccpError(400, "invalid_hours", str(exc), field="hours") from None
        person_id = _id(body.get("person_id"), "person_id")
        fields["person"] = User.objects.filter(pk=person_id).first() if person_id else None
        if person_id and fields["person"] is None:
            raise HaccpError(400, "invalid_person", "Utente non trovato.", field="person_id")
        if fields["valid_from"] and fields["valid_from"] > timezone.localdate():
            raise HaccpError(400, "future_date", "La data del corso non può essere futura.", field="valid_from")
        title = _text(body, "title", 200) or fields["course"]
    else:
        title = _text(body, "title", 200, required=True, code="title_required")
    for name in KIND_REQUIRED.get(kind, ()):
        if not fields.get(name):
            raise HaccpError(400, f"{name}_required", f"Obbligatorio per questo documento: {name}.", field=name)
    register = HaccpRegisterType.objects.filter(code=KIND_REGISTERS.get(kind, "")).first()
    supersedes_id = _id(body.get("supersedes_id"), "supersedes_id")
    with transaction.atomic():
        stored = None
        if file is not None:
            try:
                stored = archive.store(file, kind=ProtectedFile.KIND_COMPLIANCE_DOCUMENT,
                                       filename=getattr(file, "name", ""), actor=actor)
            except archive.ArchiveError as exc:
                raise HaccpError(exc.status, exc.code, str(exc), field="file", **exc.extra) from None
        document = ComplianceDocument.objects.create(
            kind=kind, register_type=register, title=title, file=stored,
            created_by=actor if getattr(actor, "pk", None) else None, **fields,
        )
        superseded = None
        if supersedes_id:
            superseded = ComplianceDocument.objects.select_for_update().filter(pk=supersedes_id).first()
            if superseded is None or superseded.kind != kind:
                raise HaccpError(400, "invalid_supersedes", "Documento da sostituire non trovato.", field="supersedes_id")
            if superseded.voided_at is not None:
                raise HaccpError(409, "already_voided", "Il documento da sostituire è già annullato.",
                                 document_id=superseded.id)
            if superseded.superseded_at is not None:
                raise HaccpError(409, "already_superseded", "Il documento da sostituire è già stato sostituito.",
                                 document_id=superseded.id, superseded_by_id=superseded.superseded_by_id)
            # H-1: replaced, not voided (it was valid until now)
            superseded.superseded_at = timezone.now()
            superseded.superseded_by = document
            superseded.save(update_fields=["superseded_at", "superseded_by"])
        audit("haccp.document_recorded",
              {"document_id": document.id, "kind": kind, "valid_from": fields["valid_from"] and fields["valid_from"].isoformat(),
               "valid_to": fields["valid_to"] and fields["valid_to"].isoformat(), "file_id": document.file_id,
               "supersedes_id": superseded.id if superseded else None},
              actor=actor, target=document)
        _publish(actor, document_id=document.id, superseded_id=superseded.id if superseded else None)
    return document


def documents_queryset(*, personal):
    queryset = ComplianceDocument.objects.select_related("register_type", "file", "created_by", "voided_by", "person")
    if personal:
        return queryset.filter(kind__in=ComplianceDocument.PERSONAL_KINDS)
    return queryset.exclude(kind__in=ComplianceDocument.PERSONAL_KINDS)


def void_document(pk, body, *, actor, personal=False):
    """``{reason}``: the document voided (a training certificate only through ``personal``)."""
    reason = _reason(body if isinstance(body, dict) else {})
    with transaction.atomic():
        document = documents_queryset(personal=personal).select_for_update(of=("self",)).filter(pk=pk).first()
        if document is None:
            raise HaccpError(404, "not_found", "Documento non trovato.")
        if document.voided_at is not None:
            raise HaccpError(409, "already_voided", "Documento già annullato.")
        document.voided_at = timezone.now()
        document.voided_by = actor if getattr(actor, "pk", None) else None
        document.void_reason = reason
        document.save(update_fields=["voided_at", "voided_by", "void_reason"])
        # a document recorded by mistake: the one it superseded is in force again (H-1)
        reinstated = list(ComplianceDocument.objects.select_for_update().filter(superseded_by=document).order_by("id"))
        for older in reinstated:
            older.superseded_at = None
            older.superseded_by = None
            older.save(update_fields=["superseded_at", "superseded_by"])
        reinstated_ids = [older.id for older in reinstated]
        audit("haccp.document_voided", {"document_id": document.id, "kind": document.kind, "reinstated_ids": reinstated_ids},
              actor=actor, target=document)
        _publish(actor, document_id=document.id, **({"reinstated_ids": reinstated_ids} if reinstated_ids else {}))
    return document


def document_alerts(day=None) -> list:
    """The documents in force expired (``document_expired``, ``valid_to`` before ``day``) or expiring
    within ``haccp_expiry_warning_days`` (``document_expiring``) on ``day`` (default today, Europe/Rome):
    ``[{"code", "document_id", "kind", "valid_to"}]``, ids and dates only, oldest first."""
    day = day or timezone.localdate()
    limit = day + timedelta(days=warning_days())
    documents = (in_force(ComplianceDocument.objects.filter(valid_to__isnull=False, valid_to__lte=limit))
                 .order_by("valid_to", "id").values_list("id", "kind", "valid_to"))
    return [{"code": EXPIRED if valid_to < day else EXPIRING, "document_id": document_id, "kind": kind,
             "valid_to": valid_to.isoformat()} for document_id, kind, valid_to in documents]


def alert_ids(day=None) -> dict:
    """``{"document_expired": [ids], "document_expiring": [ids]}`` of ``document_alerts``."""
    ids = {EXPIRED: [], EXPIRING: []}
    for alert in document_alerts(day):
        ids[alert["code"]].append(alert["document_id"])
    return ids


# --- retention -----------------------------------------------------------------------------------


def _years_before(day, years):
    try:
        return day.replace(year=day.year - years)
    except ValueError:  # 29 February
        return day.replace(year=day.year - years, day=28)


def retention_report(day=None) -> dict:
    """What is older than ``haccp_retention_years`` on ``day``: entries not held by an open
    non-conformity, non-conformities closed, documents no longer in force. Counts only: the period
    is a minimum (Reg. CE 852/2004 art. 5 par. 4) and nothing is deleted automatically."""
    day = day or timezone.localdate()
    years = AdminPolicy.get_current().haccp_retention_years
    cutoff = _years_before(day, years)
    start = timezone.make_aware(datetime.combine(cutoff, time.min))
    held = Q(non_conformity__status=NonConformity.STATUS_OPEN)
    old_entries = HaccpEntry.objects.filter(occurred_at__lt=start)
    return {
        "retention_years": years,
        "cutoff": cutoff.isoformat(),
        "entries": old_entries.exclude(held).count(),
        "held_by_open_non_conformities": old_entries.filter(held).count(),
        "non_conformities": NonConformity.objects.filter(status=NonConformity.STATUS_CLOSED, closed_at__lt=start).count(),
        "documents": ComplianceDocument.objects.filter(
            Q(voided_at__lt=start) | Q(superseded_at__lt=start)
            | Q(voided_at__isnull=True, superseded_at__isnull=True, valid_to__lt=cutoff)).count(),
        "automatic_purge": False,
    }


# --- the millings' temperatures (read only: WG-Q's) ----------------------------------------------


def temperature_readings(*, date_from=None, date_to=None, line_id=None, point=None, include_voided=False):
    """The readings of the millings (``MillingTemperatureReading``), newest first."""
    queryset = MillingTemperatureReading.objects.select_related("line", "milling_batch__ticket__campaign")
    if date_from:
        queryset = queryset.filter(measured_at__gte=timezone.make_aware(datetime.combine(date_from, time.min)))
    if date_to:
        queryset = queryset.filter(measured_at__lt=timezone.make_aware(datetime.combine(date_to + timedelta(days=1), time.min)))
    if line_id:
        queryset = queryset.filter(line_id=line_id)
    if point:
        queryset = queryset.filter(point=point)
    if not include_voided:
        queryset = queryset.filter(voided_at__isnull=True)
    return queryset.order_by("-measured_at", "-id")


def cold_limit(on=None):
    """The "a freddo" limit in force (°C), or None without a row (the view shows no threshold)."""
    from . import thresholds

    try:
        return thresholds.value(thresholds.COLD_EXTRACTION_MAX_C, on=on).quantize(TENTH)
    except thresholds.ThresholdMissing:
        return None
