"""GET and PATCH of an AdminPolicy section from the model's own field definitions (wave G, G0-3;
docs/specs/parere-ondata-g.md §0): the sections ``quality``, ``spreading``, ``einvoicing``,
``haccp`` and ``byproducts`` (extended with the pomace) are served by
oilmill/views/policy_sections.py with this service, as the earlier sections are by their packages.
Wave H (H0-7, docs/specs/parere-ondata-h.md §1-§6): ``own_account``, ``cooperative``, ``booking``,
``labels``, ``retail`` and ``plant`` too, with the checks of the cooperative (the share values in
order) and of the labels (the TMC warning not before the proposed one).

- ``snapshot(section, policy)``: the values as JSON (decimals as text, dates ISO), the audit's
  before and after;
- ``payload(section, policy=None)``: the snapshot with ``updated_at`` and ``updated_by_username``;
- ``validate(section, body, policy) -> (values, errors)``: every field its own message; a field of
  another section or an unknown one is an error. Booleans are booleans; integers and decimals
  (string or number, never more decimals than the column) within the field's validators; dates
  ISO; texts stripped, within ``max_length`` and the choices; the JSON fields of ``LIST_FIELDS`` a
  list of their codes (``cold_temperature_points``); ``null`` only where the column takes it. Then
  the section's own rules (``SECTION_CHECKS``): the cold declaration's dates, a region
  that has a SpreadingRuleSet, the storage room's minimum below its maximum (haccp);
- ``update(section, body, *, actor)``: under the policy row's lock; 400 ``invalid_policy``
  (``PolicyError``, with ``errors``) or the new row; audit ``policy.changed`` (section, fields,
  before, after) when something changed.

A package that needs more (e.g. WG-F checking that the adapter exists) adds its check to
``SECTION_CHECKS`` or serves its section itself.
"""

from datetime import date
from decimal import Decimal, InvalidOperation

from django.core.exceptions import ValidationError
from django.db import models, transaction
from django.utils import timezone
from django.utils.dateparse import parse_date

from ..models import AdminPolicy, MillingTemperatureReading, SpreadingRuleSet
from .audit import record as audit

# the JSON fields edited as a list of codes, with their choices (fix round of wave G, Q-7)
LIST_FIELDS = {"cold_temperature_points": MillingTemperatureReading.POINT_CHOICES}

TITLES = {
    "byproducts": "Regole dei sottoprodotti non valide.",
    "spreading": "Regole dello spandimento non valide.",
    "quality": "Regole della qualità non valide.",
    "einvoicing": "Regole della fatturazione elettronica non valide.",
    "haccp": "Regole HACCP non valide.",
    # wave H (H0-7)
    "own_account": "Regole del conto proprio non valide.",
    "cooperative": "Regole della cooperativa non valide.",
    "booking": "Regole della prenotazione non valide.",
    "labels": "Regole delle etichette non valide.",
    "retail": "Regole della vendita al banco non valide.",
    "plant": "Regole dell'integrazione impianti non valide.",
}


class PolicyError(Exception):
    """A refused PATCH of a section: HTTP ``status``, ``code`` and the ``errors`` per field."""

    def __init__(self, status, code, detail, errors=None):
        super().__init__(detail)
        self.status = status
        self.code = code
        self.errors = errors or {}

    def as_dict(self):
        return {"detail": str(self), "code": self.code, "errors": self.errors}


class _Invalid(ValueError):
    pass


def _json(value):
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, date):
        return value.isoformat()
    return value


def snapshot(section, policy) -> dict:
    return {field: _json(getattr(policy, field)) for field in AdminPolicy.SECTIONS[section]}


def payload(section, policy=None) -> dict:
    policy = policy or AdminPolicy.get_current()
    data = snapshot(section, policy)
    data["updated_at"] = timezone.localtime(policy.updated_at).isoformat() if policy.updated_at else None
    data["updated_by_username"] = policy.updated_by.get_username() if policy.updated_by_id else None
    return data


def _decimal(field, value):
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        raise _Invalid("Serve un numero.")
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        raise _Invalid("Serve un numero.") from None
    if not number.is_finite():
        raise _Invalid("Serve un numero.")
    places = Decimal(1).scaleb(-field.decimal_places)
    try:
        rounded = number.quantize(places)
    except InvalidOperation:
        raise _Invalid("Valore troppo grande.") from None
    if rounded != number:
        raise _Invalid(f"Al massimo {field.decimal_places} decimali.")
    if len(rounded.as_tuple().digits) > field.max_digits:
        raise _Invalid("Valore troppo grande.")
    return rounded


def _integer(value):
    if isinstance(value, bool):
        raise _Invalid("Serve un numero intero.")
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.strip().lstrip("-").isdigit():
        return int(value.strip())
    raise _Invalid("Serve un numero intero.")


def _text(field, value):
    if not isinstance(value, str):
        raise _Invalid("Serve un testo.")
    value = value.strip()
    if field.choices:
        allowed = [choice for choice, _label in field.choices]
        if value not in allowed:
            raise _Invalid(f"Valori ammessi: {', '.join(choice or '«»' for choice in allowed)}.")
    if field.max_length and len(value) > field.max_length:
        raise _Invalid(f"Al massimo {field.max_length} caratteri.")
    if not value and not field.blank:
        raise _Invalid("Obbligatorio.")
    return value


def _codes(value, choices):
    """A list of codes among ``choices`` (no repetition), in the order of the choices."""
    allowed = [code for code, _label in choices]
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise _Invalid("Serve un elenco di codici.")
    unknown = sorted({item for item in value if item not in allowed})
    if unknown:
        raise _Invalid(f"Valori ammessi: {', '.join(allowed)}.")
    return [code for code in allowed if code in value]


def parse_field(field, value):
    """The value of ``field`` from a JSON body, or ``_Invalid`` with the message."""
    if value is None:
        if field.null:
            return None
        raise _Invalid("Obbligatorio.")
    if isinstance(field, models.BooleanField):
        if not isinstance(value, bool):
            raise _Invalid("Vero o falso.")
        parsed = value
    elif isinstance(field, models.DecimalField):
        parsed = _decimal(field, value)
    elif isinstance(field, models.IntegerField):
        parsed = _integer(value)
    elif isinstance(field, models.DateField):
        try:
            parsed = parse_date(value) if isinstance(value, str) else None
        except ValueError:
            parsed = None
        if parsed is None:
            raise _Invalid("Serve una data (AAAA-MM-GG).")
    elif isinstance(field, models.CharField):
        parsed = _text(field, value)
    elif isinstance(field, models.JSONField) and field.name in LIST_FIELDS:
        parsed = _codes(value, LIST_FIELDS[field.name])
    else:
        raise _Invalid("Campo non modificabile da qui.")
    for validator in field.validators:
        try:
            validator(parsed)
        except ValidationError as exc:
            raise _Invalid(" ".join(exc.messages)) from None
    return parsed


def _quality_checks(merged, errors):
    submitted, withdrawn = merged["cold_declaration_submitted_on"], merged["cold_declaration_withdrawn_on"]
    if withdrawn is not None and "cold_declaration_withdrawn_on" not in errors:
        if submitted is None:
            errors["cold_declaration_withdrawn_on"] = "Il ritiro richiede la data della dichiarazione."
        elif withdrawn < submitted:
            errors["cold_declaration_withdrawn_on"] = "Il ritiro non precede la dichiarazione."
    if merged["cold_declaration_submitted_on"] is not None and merged["cold_declaration_submitted_on"] > timezone.localdate():
        errors.setdefault("cold_declaration_submitted_on", "La data non può essere futura.")


def _spreading_checks(merged, errors):
    region = merged["spreading_region"]
    if region and "spreading_region" not in errors and not SpreadingRuleSet.objects.filter(region=region).exists():
        errors["spreading_region"] = "Nessun insieme di regole per questa regione."


def _haccp_checks(merged, errors):
    low, high = merged["haccp_storage_min_celsius"], merged["haccp_storage_max_celsius"]
    fields = {"haccp_storage_min_celsius", "haccp_storage_max_celsius"}
    if low is not None and high is not None and low >= high and not fields & set(errors):
        errors["haccp_storage_min_celsius"] = "La minima deve essere sotto la massima."


def _einvoicing_checks(merged, errors):
    """WG-F: the adapters exist (services.einvoicing.ADAPTERS, services.einvoicing.rt.RT_ADAPTERS)."""
    from . import einvoicing
    from .einvoicing import rt

    if "einvoice_adapter" not in errors and merged["einvoice_adapter"] not in einvoicing.ADAPTERS:
        errors["einvoice_adapter"] = "Adattatore non disponibile: " + ", ".join(sorted(einvoicing.ADAPTERS)) + "."
    if "rt_adapter" not in errors and merged["rt_adapter"] not in rt.RT_ADAPTERS:
        errors["rt_adapter"] = "Adattatore non disponibile: " + ", ".join(sorted(rt.RT_ADAPTERS)) + "."


def _cooperative_checks(merged, errors):
    """Wave H (WH-C): the statute's share values in order: the least a member holds not above the
    most, the nominal value within the most."""
    low, high, nominal = merged["share_value_min"], merged["share_value_max"], merged["share_nominal_value"]
    fields = {"share_value_min", "share_value_max", "share_nominal_value"}
    if fields & set(errors):
        return
    if low is not None and high is not None and low > high:
        errors["share_value_min"] = "Il minimo non supera il massimo."
    if nominal is not None and high is not None and nominal > high:
        errors["share_nominal_value"] = "Il valore nominale non supera il massimo."


def _labels_checks(merged, errors):
    """Wave H (WH-E): the TMC that warns comes at or after the one proposed."""
    fields = {"tmc_default_months", "tmc_warning_months"}
    if not fields & set(errors) and merged["tmc_warning_months"] < merged["tmc_default_months"]:
        errors["tmc_warning_months"] = "L'avviso non precede la TMC proposta."


def _booking_checks(merged, errors):
    """Wave H (WH-B, §3.2 point 2): the online booking opens only once its privacy information is
    published (a request names the version its contact read)."""
    from .booking import current_notice

    if merged["booking_enabled"] and "booking_enabled" not in errors and current_notice() is None:
        errors["booking_enabled"] = "Pubblica prima l'informativa sulla privacy della prenotazione."


SECTION_CHECKS = {"quality": _quality_checks, "spreading": _spreading_checks, "haccp": _haccp_checks,
                  "einvoicing": _einvoicing_checks, "cooperative": _cooperative_checks, "labels": _labels_checks,
                  "booking": _booking_checks}


def validate(section, body, policy):
    fields = AdminPolicy.SECTIONS[section]
    sections = {name: owner for owner, names in AdminPolicy.SECTIONS.items() for name in names}
    values, errors = {}, {}
    for key, value in body.items():
        if key not in fields:
            errors[key] = (f"Campo della sezione «{sections[key]}»: si modifica nella sua scheda."
                           if key in sections else "Campo non di questa sezione.")
            continue
        try:
            values[key] = parse_field(AdminPolicy._meta.get_field(key), value)
        except _Invalid as exc:
            errors[key] = str(exc)
    check = SECTION_CHECKS.get(section)
    if check is not None:
        check({field: values.get(field, getattr(policy, field)) for field in fields}, errors)
    return values, errors


def update(section, body, *, actor):
    if section not in AdminPolicy.SECTIONS:
        raise KeyError(section)
    title = TITLES.get(section, "Regole non valide.")
    if not isinstance(body, dict) or not body:
        raise PolicyError(400, "invalid_policy", title)
    with transaction.atomic():
        AdminPolicy.get_current()
        policy = AdminPolicy.objects.select_for_update().get(pk=1)
        values, errors = validate(section, body, policy)
        if errors:
            raise PolicyError(400, "invalid_policy", title, errors=errors)
        before = snapshot(section, policy)
        for field, value in values.items():
            setattr(policy, field, value)
        policy.updated_by = actor if getattr(actor, "pk", None) else None
        policy.save()
        after = snapshot(section, policy)
        if before != after:
            audit("policy.changed", {"section": section, "fields": sorted(key for key in after if after[key] != before[key])},
                  actor=actor, target=policy, before=before, after=after)
    return policy
