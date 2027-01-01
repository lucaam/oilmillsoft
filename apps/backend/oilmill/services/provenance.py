"""Provenance of a delivery: cultivar, harvest date and method, organic farming, DOP/IGP and the parcels.

The forklift edits it until the validation, the office until the milling, then the administrators (403
``validated_weighing_staff_only``, 409 ``partita_milling``, before the If-Match). A delivery in a partita keeps the group of
the others (409 ``partita_mixed``, under the ticket lock). Parcels are traceability data: never on a public
endpoint, the portal or a socket."""

from datetime import date

from django.db import IntegrityError, transaction
from django.db.models import BooleanField, Exists, ExpressionWrapper, Max, OuterRef, ProtectedError, Q

from ..istat_data import ISTAT_COMMUNES
from ..models import Cultivar, PurchaseContract, PurchaseContractPrice, QueueTicket, Weighing, WeighingParcel
from ..permissions import ADMINS, STAFF, user_role
from ..preconditions import check_version
from .audit import record as audit
from .partita import group_identity
from .weighings import LifecycleError, check_own_intake, lock_own_intake, own_intake_edited, provenance_snapshot

MAX_PARCELS = 20
CUSTOMER_PARCELS_LIMIT = 50
HARVEST_METHODS = {choice for choice, _label in Weighing.HARVEST_METHOD_CHOICES}
CERTIFICATIONS = {choice for choice, _label in Weighing.CERTIFICATION_CHOICES}
# the statuses after which a partita is milled (or being milled): only administrators edit
MILLED_STATUSES = frozenset({QueueTicket.STATUS_MILLING, QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED})
FIELDS = ("cultivar", "harvest_date", "harvest_method", "is_organic", "certification", "certification_name")
PARCEL_FIELDS = ("comune_code", "sezione", "foglio", "particella")
PARCEL_LIMITS = {"comune_code": 6, "sezione": 4, "foglio": 8, "particella": 12}


class ProvenanceError(LifecycleError):
    """A refused provenance write: ``status``, stable ``code``, ``errors`` per field (400)."""


def _text(value, field, limit, errors, key=None):
    if value is None:
        return ""
    if not isinstance(value, str | int):
        errors[key or field] = "Valore non valido."
        return ""
    text = str(value).strip()
    if len(text) > limit:
        errors[key or field] = f"Al massimo {limit} caratteri."
    return text


def _parcels(raw, errors):
    if raw is None:
        return []
    if not isinstance(raw, list):
        errors["parcels"] = "Serve un elenco di particelle."
        return []
    if len(raw) > MAX_PARCELS:
        errors["parcels"] = f"Al massimo {MAX_PARCELS} particelle per pesata."
        return []
    parcels, seen = [], set()
    for index, item in enumerate(raw):
        if not isinstance(item, dict):
            errors[f"parcels[{index}]"] = "Particella non valida."
            continue
        parcel = {field: _text(item.get(field), field, PARCEL_LIMITS[field], errors, f"parcels[{index}].{field}") for field in PARCEL_FIELDS}
        parcel["sezione"] = parcel["sezione"].upper()
        if parcel["comune_code"] not in ISTAT_COMMUNES:
            errors[f"parcels[{index}].comune_code"] = "Comune non presente nell'elenco ISTAT."
        for field in ("foglio", "particella"):
            if not parcel[field]:
                errors[f"parcels[{index}].{field}"] = "Obbligatorio."
        key = tuple(parcel[field] for field in PARCEL_FIELDS)
        if key in seen:
            errors[f"parcels[{index}]"] = "Particella ripetuta."
        seen.add(key)
        parcels.append(parcel)
    return parcels


def clean(data) -> dict:
    """The provenance of a PUT body, normalized: 400 ``invalid_provenance`` with ``errors``."""
    if not isinstance(data, dict):
        raise ProvenanceError("Dati di provenienza non validi.", code="invalid_provenance", errors={})
    errors = {}
    cultivar = None
    cultivar_id = data.get("cultivar_id")
    if cultivar_id not in (None, ""):
        try:
            cultivar = Cultivar.objects.filter(pk=int(cultivar_id)).first()
        except (TypeError, ValueError):
            cultivar = None
        if cultivar is None:
            errors["cultivar_id"] = "Cultivar non trovata."
    harvest_date = None
    raw_date = data.get("harvest_date")
    if raw_date not in (None, ""):
        try:
            harvest_date = date.fromisoformat(str(raw_date))
        except ValueError:
            errors["harvest_date"] = "Data non valida (AAAA-MM-GG)."
    method = data.get("harvest_method") or ""
    if method not in HARVEST_METHODS and method != "":
        errors["harvest_method"] = "Metodo di raccolta non valido."
    is_organic = data.get("is_organic", False)
    if not isinstance(is_organic, bool):
        errors["is_organic"] = "Serve vero o falso."
    certification = (data.get("certification") or "")
    certification = certification.strip().lower() if isinstance(certification, str) else certification
    if certification not in CERTIFICATIONS and certification != "":
        errors["certification"] = "Certificazione non valida (dop, igp o vuota)."
    name = _text(data.get("certification_name"), "certification_name", 120, errors)
    if not certification:
        name = ""  # a name without a certification means nothing (services.partita)
    parcels = _parcels(data.get("parcels"), errors)
    if errors:
        raise ProvenanceError("Dati di provenienza non validi.", code="invalid_provenance", errors=errors)
    return {
        "cultivar": cultivar, "harvest_date": harvest_date, "harvest_method": method, "is_organic": is_organic,
        "certification": certification, "certification_name": name, "parcels": parcels,
    }


def _locked(pk):
    # of=self: customer is a nullable join (Postgres refuses FOR UPDATE on it)
    return Weighing.objects.select_for_update(of=("self",)).select_related("cultivar").get(pk=pk)


def _check_role(weighing, ticket, role):
    if weighing.is_validated and role not in STAFF:
        raise ProvenanceError("Pesata validata: la provenienza la corregge l'ufficio.", 403, code="validated_weighing_staff_only")
    if ticket is not None and ticket.status in MILLED_STATUSES and role not in ADMINS:
        raise ProvenanceError("La partita è già in molitura: la provenienza la corregge un amministratore.", 409,
                              code="partita_milling", queue_ticket_id=ticket.id, current_status=ticket.status)


def can_edit(weighing, user) -> bool:
    """Whether ``user`` may edit the provenance of ``weighing`` now (the GET tells the UI)."""
    ticket = weighing.queue_ticket if weighing.queue_ticket_id else None
    try:
        _check_role(weighing, ticket, user_role(user))
    except ProvenanceError:
        return False
    return True


def _parcel_key(parcel):
    return tuple(parcel[field] for field in PARCEL_FIELDS)


def _own(call, *args, **kwargs):
    """A hook of the own account's intake (services.weighings), its refusals as ProvenanceError."""
    try:
        return call(*args, **kwargs)
    except ProvenanceError:
        raise
    except LifecycleError as exc:
        raise ProvenanceError(str(exc), exc.status, code=exc.code, **exc.extra) from None


def update(pk, data, *, actor, expected_version=None):
    """Replace the provenance of weighing ``pk`` with ``data`` (a PUT body). Returns
    ``(weighing, changed)``."""
    values = clean(data)
    with transaction.atomic():
        weighing = _locked(pk)
        # the intake of a validated own weighing, after the weighing and before the partita
        intake = lock_own_intake(weighing)
        ticket = QueueTicket.objects.select_for_update().get(pk=weighing.queue_ticket_id) if weighing.queue_ticket_id else None
        _check_role(weighing, ticket, user_role(actor))
        check_version(weighing, expected_version)
        if values["cultivar"] is not None:
            # locked: a cultivar deleted meanwhile is a 400, never a broken foreign key
            values["cultivar"] = Cultivar.objects.select_for_update().filter(pk=values["cultivar"].pk).first()
            if values["cultivar"] is None:
                raise ProvenanceError("Dati di provenienza non validi.", code="invalid_provenance",
                                      errors={"cultivar_id": "Cultivar non trovata."})
        before = provenance_snapshot(weighing)
        current_parcels = [_parcel_key(p) for p in before["parcels"]]
        new_parcels = [_parcel_key(p) for p in values["parcels"]]
        fields = [field for field in FIELDS if getattr(weighing, field) != values[field]]
        if not fields and current_parcels == new_parcels:
            return weighing, False
        changed = [*fields, *(["parcels"] if current_parcels != new_parcels else [])]
        _own(check_own_intake, intake, changed)  # 409 weighing_has_intake: approved, paid or invoiced
        old_key = group_identity(weighing)
        for field in fields:
            setattr(weighing, field, values[field])
        # a queued partita never mixes groups; a milled one (administrators only) was milled as
        # it was: its deliveries are corrected one by one, they can no longer leave it
        if ticket is not None and ticket.status not in MILLED_STATUSES and group_identity(weighing) != old_key:
            others = Weighing.objects.filter(queue_ticket=ticket).exclude(pk=weighing.pk)
            if any(group_identity(other) != group_identity(weighing) for other in others):
                raise ProvenanceError(
                    "La pesata è in una partita con olive di provenienza diversa (BIO o DOP/IGP): "
                    "toglila dalla partita prima di cambiarla.", 409, code="partita_mixed", queue_ticket_id=ticket.id,
                )
        # saved even when only the parcels change: the version tells the clients
        weighing.save(update_fields=fields)
        if current_parcels != new_parcels:
            weighing.parcels.all().delete()
            WeighingParcel.objects.bulk_create([WeighingParcel(weighing=weighing, **parcel) for parcel in values["parcels"]])
        after = provenance_snapshot(weighing)
        audit(
            "weighing.provenance_changed",
            {"weighing_id": weighing.id, "validated": weighing.is_validated, "queue_ticket_id": weighing.queue_ticket_id,
             "fields": changed},
            actor=actor,
            target=weighing,
            before=before,
            after=after,
        )
        _own(own_intake_edited, intake, weighing, changed, actor=actor)
        return weighing, True


def customer_parcels(customer_id, limit=CUSTOMER_PARCELS_LIMIT):
    """The latest ``limit`` distinct parcels of the customer's deliveries, newest first."""
    rows = (
        WeighingParcel.objects.filter(weighing__customer_id=customer_id)
        .values(*PARCEL_FIELDS)
        .annotate(last_used=Max("weighing__occurred_at"))
        .order_by("-last_used", *PARCEL_FIELDS)[:limit]
    )
    return [
        {**{field: row[field] for field in PARCEL_FIELDS},
         "comune_name": (ISTAT_COMMUNES.get(row["comune_code"]) or {}).get("name", ""),
         "last_used": row["last_used"].isoformat() if row["last_used"] else None}
        for row in rows
    ]


# --- cultivars ----------------------------------------------------------------------------------


def _cultivar_snapshot(cultivar):
    return {"name": cultivar.name, "is_active": cultivar.is_active}


def usage():
    """Whether the cultivar of the row is in a delivery or a purchase contract (its price included), for ``annotate``."""
    used = (Q(Exists(Weighing.objects.filter(cultivar_id=OuterRef("pk"))))
            | Q(Exists(PurchaseContract.objects.filter(cultivar_id=OuterRef("pk"))))
            | Q(Exists(PurchaseContractPrice.objects.filter(cultivar_id=OuterRef("pk")))))
    return ExpressionWrapper(used, output_field=BooleanField())


def in_use(cultivar) -> bool:
    return bool(Cultivar.objects.filter(pk=cultivar.pk).annotate(used=usage()).values_list("used", flat=True).first())


def save_cultivar(cultivar, *, name=None, is_active=None, actor):
    """Create (``cultivar`` None) or change a cultivar; 409 ``duplicate_name`` on a taken name
    (case-insensitive), ``cultivar_in_use`` on a new name of a cultivar in use."""
    with transaction.atomic():
        creating = cultivar is None
        if not creating:
            cultivar = Cultivar.objects.select_for_update().get(pk=cultivar.pk)
            # the deliveries, the reprints, the portal and the statistics read the name: it never changes under them
            if name is not None and name != cultivar.name and in_use(cultivar):
                raise ProvenanceError("La cultivar è già usata da pesate o contratti registrati: creane una nuova e disattiva questa.",
                                      409, code="cultivar_in_use")
        before = None if creating else _cultivar_snapshot(cultivar)
        if name is not None:
            taken = Cultivar.objects.filter(name__iexact=name)
            if not creating:
                taken = taken.exclude(pk=cultivar.pk)
            if taken.exists():
                raise ProvenanceError("Esiste già una cultivar con questo nome.", 409, code="duplicate_name")
        try:
            with transaction.atomic():  # the unique name, if another administrator got there first
                if creating:
                    cultivar = Cultivar.objects.create(name=name, is_active=True if is_active is None else is_active)
                else:
                    if name is not None:
                        cultivar.name = name
                    if is_active is not None:
                        cultivar.is_active = is_active
                    cultivar.save()
        except IntegrityError:
            raise ProvenanceError("Esiste già una cultivar con questo nome.", 409, code="duplicate_name") from None
        audit("cultivar.created" if creating else "cultivar.updated", {"cultivar_id": cultivar.id}, actor=actor, target=cultivar,
              before=before, after=_cultivar_snapshot(cultivar))
        return cultivar


def delete_cultivar(cultivar, *, actor):
    """409 ``cultivar_in_use`` when a delivery uses it: deactivate it instead."""
    with transaction.atomic():
        cultivar = Cultivar.objects.select_for_update().get(pk=cultivar.pk)
        if in_use(cultivar):
            raise ProvenanceError("Cultivar già usata: disattivala invece di eliminarla.", 409,
                                  code="cultivar_in_use")
        snapshot, cultivar_id = _cultivar_snapshot(cultivar), cultivar.id
        try:
            with transaction.atomic():
                cultivar.delete()
        except (ProtectedError, IntegrityError):  # given to a delivery meanwhile
            raise ProvenanceError("Cultivar già usata: disattivala invece di eliminarla.", 409,
                                  code="cultivar_in_use") from None
        audit("cultivar.deleted", {"cultivar_id": cultivar_id}, actor=actor, before=snapshot)
