"""The virgin olive pomace: the theoretical production of the millings, the exits with their SIAN
drafts, the pomace the customer keeps, the inventories and the DDT of the "cessione sansa" (WG-S,
wave G; docs/specs/parere-ondata-g.md §2.2, §2.4-§2.6). The vegetation water is in
services.vegetation_water, the spreading in services.spreading; the milling hooks of both are here.

**Production** (``on_milling_completed``, from services.milling_hooks in the queue's transaction):
the movement ``theoretical_production`` of ``olives_kg × sian_pomace_percent / 100`` at 0.01 kg,
HALF_UP, dated the completion, with **no** SIAN line (G1 and G2 are not for the production, guida
v6 p. 74: the SIAN computes the pomace itself from the percentage of the establishment). Without the
percentage nothing is recorded (``pomace_percent_missing`` is shown by the summary). The owner:
the customer when the partita says the customer keeps it (``QueueTicket.customer_keeps_pomace``),
else the policy ``pomace_ownership_default`` (``mill`` by default), None = the mill. The vegetation
water of the milling goes with it (services.vegetation_water.on_milling_completed).
``on_milling_reopened``: a milling reopened is not a fact any more; its production rows (and their
reversals) are deleted, as services.sian deletes the drafts never sent, so that the partita
(``ticket`` PROTECT) may go back to the queue and be removed; audited ``pomace.production_withdrawn``.
``set_ownership``: who keeps the pomace of a partita; after the completion its production is
reversed and recorded again with the new owner (never edited), the reversal dated as the original
(its moment and campaign: a correction, so the stock of the past days never counts twice; the
backend review, #6).

**Book stock** (``book_stock``): Σ kg × direction of the movements of an owner (None the mill),
the theoretical SIAN stock. The physical stock is known only at an inventory.

**Exits** (``record_exit``) by destination, the codes of the mill's pomace (§2.2, every code
``verified=False``): ``pomace_plant`` G3, ``foreign_company`` G4, ``own_establishment`` G5,
``biogas_third_party`` G3 (never G9: p. 74), ``own_reuse`` G9, ``spreading_third_party`` G3
(Q-ICQRF-7), ``waste`` without a code (``needs_code``, G9 suggested: Q-ICQRF-8). The customer's
pomace (``owner_id``) has no code either: ``needs_code`` with the TG* suggested (Q-ICQRF-6). The
draft is ``pomace:<id>`` (services.sian.sources), reviewed and confirmed by an administrator, never
sent automatically. Refusals: 400 ``counterparty_required`` (G3/G4 destinations without a
counterparty), ``fir_required`` (a waste without EER, FIR number or the FIR file, kept in the
protected archive), 409 ``pomace_percent_missing``; the warning ``pomace_theoretical_negative`` (an
exit beyond the book stock: the register's check ``stock_non_negative`` blocks its G3 until a G7 is
confirmed). ``record_customer_return``: the pomace a customer takes away (``customer_return``,
``needs_code`` TG3 suggested). ``record_opening_balance``: the stock at the start (the base).
``reverse_movement``: an exit, a return or an opening balance (policy ``stock_adjustment_roles``,
the view's), once; the production is undone by reopening the milling, an inventory difference by
voiding the inventory, an exit with an issued DDT after voiding it, a wet pomace exit spread on a
plot after voiding its spreading event (409 ``movement_in_event``; the backend review, #12).

**Inventory** (``record_inventory``): the count of the mill's pomace on a day against the book stock
at that moment (``theoretical_kg``): the difference is a ``loss`` (G6) or a ``surplus`` (G7) whose
draft is ``pomace_inventory:<id>`` (S-05); the report in the protected archive. ``void_inventory``
reverses its difference.

**DDT** (``issue_ddt``): services.delivery_notes.issue_pomace, the same numbering per year as the
oil's (to be verified with the commercialista).

Lock order: the pomace ledger first (a ``Counter`` row, ``LEDGER_KEY``: exits, returns, inventories,
reversals, opening balances and the changes of the owner serialise on it), then the partita
(``set_ownership``; no other path of the ledger locks one), the movement, the DDT counter, the SIAN
lines last. The foreign keys are deferred: a return or a reversal that writes a movement citing
the partita takes the partita's row FOR KEY SHARE at its commit, while it holds the ledger; so
``set_ownership``, which holds the partita FOR UPDATE, takes the ledger before it (before the fix it
took the partita first and the two deadlocked). The production of a completed milling
(``on_milling_completed``, under the queue's lock of the partita) never takes the ledger.

Every write audits ``pomace.*`` with the actor, ids, kg, destinations and codes only (never the
counterparty's or the carrier's name) and publishes ``pomace.updated`` with ids to the staff after
the commit.
"""

import logging
import re
from datetime import datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import Case, DecimalField, Exists, F, OuterRef, Sum, Value, When
from django.db.models.functions import Coalesce
from django.utils import timezone

from ..errors import DomainError
from ..models import (
    AdminPolicy,
    Campaign,
    Counter,
    Customer,
    DeliveryNote,
    MillingBatch,
    PomaceInventory,
    PomaceMovement,
    ProcessingLine,
    ProtectedFile,
    QueueTicket,
    Weighing,
)
from . import archive, staff_alerts
from .audit import record as audit
from .common import MILLI, as_id, local_day, quantize, text, user_or_none
from .partita import is_third_party, require_third_party

logger = logging.getLogger(__name__)

PM = PomaceMovement
ZERO = Decimal("0.00")
KG_MAX = Decimal("99999999.99")  # PomaceMovement.kg (10, 2)
TEXT_MAX = 200
NOTES_MAX = 1000
REASON_MIN = 10
REASON_MAX = 200
LEDGER_KEY = "pomace:ledger"
EVENT = "pomace.updated"
MILL = "mill"
EER_PATTERN = re.compile(r"^\d{6}\*?$")

# §2.3: the estimates by extraction system of the Regione Campania guide (2006), for Italy an
# estimate only: m³ of vegetation water per tonne of olives, kg of wet pomace per kg of olives.
# The percolation has no figure in the guide: no estimate.
ESTIMATES = {
    ProcessingLine.SYSTEM_PRESS: (Decimal("0.650"), Decimal("0.350")),
    ProcessingLine.SYSTEM_CENTRIFUGE_2PH: (Decimal("0.150"), Decimal("0.850")),
    ProcessingLine.SYSTEM_CENTRIFUGE_3PH: (Decimal("1.000"), Decimal("0.550")),
    ProcessingLine.SYSTEM_CENTRIFUGE_2_5PH: (Decimal("0.650"), Decimal("0.550")),
}

# the destinations of an exit: the suffix of the code (G<n> for the mill's pomace, TG<n> suggested
# for the customer's), None when the code is a question (the waste, Q-ICQRF-8)
DESTINATION_SUFFIX = {
    PM.DESTINATION_POMACE_PLANT: "3",
    PM.DESTINATION_FOREIGN_COMPANY: "4",
    PM.DESTINATION_OWN_ESTABLISHMENT: "5",
    PM.DESTINATION_BIOGAS_THIRD_PARTY: "3",
    PM.DESTINATION_OWN_REUSE: "9",
    PM.DESTINATION_SPREADING_THIRD_PARTY: "3",
    PM.DESTINATION_WASTE: None,
}
DESTINATIONS = tuple(DESTINATION_SUFFIX)
# the exits to another company (G3/G4): the counterparty with its VAT number, CUAA and SIAN subject code
COUNTERPARTY_DESTINATIONS = frozenset({
    PM.DESTINATION_POMACE_PLANT, PM.DESTINATION_FOREIGN_COMPANY, PM.DESTINATION_BIOGAS_THIRD_PARTY,
    PM.DESTINATION_SPREADING_THIRD_PARTY,
})
# the movements an office may reverse; the others have their own action
REVERSIBLE_KINDS = (PM.KIND_EXIT, PM.KIND_CUSTOMER_RETURN, PM.KIND_OPENING_BALANCE)
SOURCE_ACTIONS = {
    PM.KIND_THEORETICAL_PRODUCTION: "reopen_milling",
    PM.KIND_LOSS: "void_inventory",
    PM.KIND_SURPLUS: "void_inventory",
}
# the kinds that make the base of the SIAN register (no line of their own)
BASE_KINDS = (PM.KIND_THEORETICAL_PRODUCTION, PM.KIND_OPENING_BALANCE)

SIGNED_KG = Case(When(direction=PM.DIRECTION_OUT, then=-F("kg")), default=F("kg"),
                 output_field=DecimalField(max_digits=14, decimal_places=2))


class PomaceError(DomainError):
    """A refused operation on the pomace, the vegetation water or the spreading: HTTP ``status``,
    a stable ``code`` and ``extra`` data (ids, kg, m³, codes and states only). The views answer
    ``{"detail", "code", **extra}``."""

    default_detail = "Operazione sui sottoprodotti non consentita."


# --- values -------------------------------------------------------------------------------------


def m3(value) -> Decimal:
    return Decimal(value).quantize(MILLI, rounding=ROUND_HALF_UP)


def m3_text(value):
    return None if value is None else str(m3(value))


def parse_decimal(value, field, *, places, maximum, allow_zero=False, required=True):
    """A non-negative number with at most ``places`` decimals (string or number, never a float's
    noise), up to ``maximum``: 400 ``invalid_decimal`` (not a number, too many decimals) or
    ``invalid_quantity`` (zero when not allowed, negative, too big). None when absent and optional."""
    if value is None or value == "":
        if not required:
            return None
        raise PomaceError(400, "invalid_quantity", f"Indica la quantità ({field}).", field=field)
    if isinstance(value, bool):
        raise PomaceError(400, "invalid_decimal", f"Numero non valido ({field}).", field=field)
    try:
        number = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        raise PomaceError(400, "invalid_decimal", f"Numero non valido ({field}).", field=field) from None
    if not number.is_finite():
        raise PomaceError(400, "invalid_decimal", f"Numero non valido ({field}).", field=field)
    step = Decimal(1).scaleb(-places)
    try:
        rounded = number.quantize(step, rounding=ROUND_HALF_UP)
    except InvalidOperation:
        raise PomaceError(400, "invalid_quantity", f"Quantità troppo grande ({field}).", field=field) from None
    if rounded != number:
        raise PomaceError(400, "invalid_decimal", f"Al massimo {places} decimali ({field}).", field=field, places=places)
    if rounded < 0 or (rounded == 0 and not allow_zero) or rounded > maximum:
        raise PomaceError(400, "invalid_quantity", f"Quantità fuori dai limiti ({field}).", field=field)
    return rounded


def parse_kg(value, field="kg", **options):
    return parse_decimal(value, field, places=2, maximum=KG_MAX, **options)


def parse_moment(value, field="occurred_at"):
    """Absent → now; a day (now if today, else noon of that day, Europe/Rome) or a local moment;
    never in the future (400 ``invalid_date``)."""
    from . import byproducts

    try:
        return byproducts.parse_moment(value, field)
    except byproducts.ByProductError as exc:
        raise PomaceError(exc.status, exc.code, str(exc), **exc.extra) from None


def parse_day(value, field, *, default=None, allow_future=False):
    from . import credits

    try:
        return credits.parse_day(value, field, default=default, allow_future=allow_future)
    except credits.CreditError as exc:
        raise PomaceError(exc.status, exc.code, str(exc), **exc.extra) from None


def text_field(data, field, maximum=TEXT_MAX, *, required=False, code=None):
    """A free text of ``data`` stripped, at most ``maximum`` characters (400 ``invalid_text``, or
    ``code`` when required and empty)."""
    value = data.get(field)
    value = value.strip() if isinstance(value, str) else ("" if value in (None, "") else None)
    if value is None or len(value) > maximum:
        raise PomaceError(400, "invalid_text", f"{field}: al massimo {maximum} caratteri.", field=field, max_length=maximum)
    if required and not value:
        raise PomaceError(400, code or "invalid_text", f"Indica {field}.", field=field)
    return value


def clean_reason(value, *, field="reason", code="reason_required"):
    reason = value.strip() if isinstance(value, str) else ""
    if len(reason) < REASON_MIN or len(reason) > REASON_MAX:
        raise PomaceError(400, code, f"Indica un motivo da {REASON_MIN} a {REASON_MAX} caratteri.", field=field,
                          min_length=REASON_MIN, max_length=REASON_MAX)
    return reason


def is_choice(value, choices) -> bool:
    return isinstance(value, str) and value in choices


def end_of(day):
    """The last instant of the local day ``day`` (Europe/Rome)."""
    return timezone.make_aware(datetime.combine(day, time.max))


def store_file(upload, *, kind, actor):
    """``upload`` kept in the protected archive (ArchiveError → PomaceError 400)."""
    try:
        return archive.store(upload, kind=kind, filename=getattr(upload, "name", "") or "file", actor=actor)
    except archive.ArchiveError as exc:
        raise PomaceError(exc.status, exc.code, str(exc), **exc.extra) from None


def waste_form(data, files, *, field_prefix=""):
    """``(eer_code, fir_number, upload)`` of a waste exit: all three, else 400 ``fir_required``
    with ``missing`` (D.Lgs. 152/2006, to be verified; the FIR in the protected archive); 400
    ``invalid_eer_code`` for a code that is not 6 digits (with ``*`` when hazardous)."""
    eer = data.get("eer_code")
    eer = eer.strip() if isinstance(eer, str) else ""
    number = data.get("fir_number")
    number = number.strip() if isinstance(number, str) else ""
    upload = (files or {}).get("fir_file") if files else None
    missing = [name for name, value in (("eer_code", eer), ("fir_number", number), ("fir_file", upload)) if not value]
    if missing:
        raise PomaceError(400, "fir_required", "Un'uscita come rifiuto richiede il codice EER, il numero del FIR e il FIR.",
                          missing=missing)
    if not EER_PATTERN.match(eer):
        raise PomaceError(400, "invalid_eer_code", "Codice EER: 6 cifre, con l'asterisco se pericoloso.", field="eer_code")
    if len(number) > 40:
        raise PomaceError(400, "invalid_text", "Numero del FIR: al massimo 40 caratteri.", field="fir_number", max_length=40)
    return eer, number, upload


def publish(actor, **ids):
    staff_alerts.publish(EVENT, actor=actor, **ids)


def sync_sian(keys, *, actor, reason):
    """The drafts of ``keys`` in line with their facts (services.sian.register; never sent)."""
    from .sian import register

    keys = [key for key in keys if key]
    if keys:
        register.sync_keys(keys, actor=actor, reason=reason[:300])


def movement_key(movement_id) -> str:
    from .sian import sources

    return sources.pomace_key(movement_id)


def inventory_key(inventory_id) -> str:
    from .sian import sources

    return sources.pomace_inventory_key(inventory_id)


# --- the ledger ---------------------------------------------------------------------------------


def lock_ledger():
    """The lock of the pomace ledger: a ``Counter`` row taken FOR UPDATE (created once)."""
    try:
        with transaction.atomic():
            Counter.objects.select_for_update().get_or_create(key=LEDGER_KEY)
    except IntegrityError:  # created concurrently: lock the existing row
        Counter.objects.select_for_update().get(key=LEDGER_KEY)


def _owner_filter(queryset, owner_id):
    return queryset.filter(owner__isnull=True) if owner_id is None else queryset.filter(owner_id=owner_id)


def book_stock(owner_id=None, *, until=None) -> Decimal:
    """The theoretical SIAN stock of ``owner_id`` (None the mill) up to the moment ``until``."""
    queryset = _owner_filter(PM.objects.all(), owner_id)
    if until is not None:
        queryset = queryset.filter(occurred_at__lte=until)
    total = queryset.order_by().aggregate(total=Coalesce(Sum(SIGNED_KG), Value(ZERO)))["total"]
    return quantize(total or ZERO)


def stocks_by_owner() -> dict:
    """``{owner_id: kg}`` of every owner with movements (None the mill)."""
    rows = PM.objects.order_by().values("owner_id").annotate(total=Sum(SIGNED_KG))
    return {row["owner_id"]: quantize(row["total"] or ZERO) for row in rows}


def register_base(owner_ids, start) -> dict:
    """``{owner_id: {day: kg}}`` of the base of the SIAN register of the pomace: before
    ``start`` (``sian_registry_start_date``) every movement on the day before it; from it on, the
    production and the opening balances (and their reversals), which have no line of their own."""
    owner_ids = set(owner_ids)
    base = {owner: {} for owner in owner_ids}
    rows = PM.objects.select_related("reverses").order_by("occurred_at", "id")
    for row in rows:
        if row.owner_id not in owner_ids:
            continue
        day = local_day(row.occurred_at)
        if start is not None and day < start:
            day = start - timedelta(days=1)
        else:
            kind = row.reverses.kind if row.kind == PM.KIND_REVERSAL and row.reverses_id else row.kind
            if kind not in BASE_KINDS:
                continue
        days = base[row.owner_id]
        days[day] = days.get(day, ZERO) + row.kg * row.direction
    return base


def _is_reversed(movement) -> bool:
    return PM.objects.filter(reverses_id=movement.pk).exists()


def live_event_id(movement_id):
    """The id of the spreading event not voided that spread the wet pomace of ``movement_id``, or None."""
    from ..models import SpreadingEvent

    return (SpreadingEvent.objects.filter(pomace_movement_id=movement_id, voided_at__isnull=True)
            .values_list("id", flat=True).first())


def _movement_audit(movement, **extra):
    return {
        "movement_id": movement.id, "kind": movement.kind, "direction": movement.direction, "kg": text(movement.kg),
        "occurred_at": timezone.localtime(movement.occurred_at).isoformat(), "owner": MILL if movement.owner_id is None else "customer",
        "owner_id": movement.owner_id, "destination": movement.destination or None, "counterparty_id": movement.counterparty_id,
        "ticket_id": movement.ticket_id, "milling_batch_id": movement.milling_batch_id, "weighing_id": movement.weighing_id,
        "delivery_note_id": movement.delivery_note_id, "inventory_id": movement.inventory_id,
        "reverses_id": movement.reverses_id, "eer_code": movement.eer_code or None, "has_fir": bool(movement.fir_file_id),
        **extra,
    }


def _percent(policy=None):
    policy = policy or AdminPolicy.get_current()
    return policy.sian_pomace_percent


def _require_percent(policy):
    if policy.sian_pomace_percent is None:
        raise PomaceError(409, "pomace_percent_missing",
                          "Manca la percentuale di sansa dichiarata al SIAN nelle regole dei sottoprodotti.")


# --- ownership ----------------------------------------------------------------------------------


def customer_keeps(ticket, policy=None) -> bool:
    """Whether the customer keeps the pomace of ``ticket``: its own choice, else the policy. Never
    for an own partita (wave H, §1.2 point 5: the pomace of the mill's own milling is the mill's)."""
    if not is_third_party(ticket):
        return False
    if ticket.customer_keeps_pomace is not None:
        return bool(ticket.customer_keeps_pomace)
    policy = policy or AdminPolicy.get_current()
    return policy.pomace_ownership_default == AdminPolicy.POMACE_OWNER_CUSTOMER


def owner_of(ticket, policy=None):
    """The owner of the pomace of ``ticket``: its customer, or None (the mill)."""
    return ticket.customer if customer_keeps(ticket, policy) else None


def theoretical_kg(olives_kg, percent):
    """§2.2: olives × percentage / 100 at the cent, HALF_UP (S-01: 1 000.00 kg at 40 % → 400.00)."""
    if percent is None or olives_kg is None:
        return None
    return quantize(Decimal(olives_kg) * Decimal(percent) / Decimal(100))


def _live_production(batch_id):
    return (
        PM.objects.filter(milling_batch_id=batch_id, kind=PM.KIND_THEORETICAL_PRODUCTION)
        .exclude(reversed_by__isnull=False).order_by("id")
    )


def _record_production(batch, ticket, *, owner, actor, percent, reason=""):
    olives = Decimal(ticket.olives_kg or 0)
    amount = theoretical_kg(olives, percent)
    if amount is None or amount <= 0:
        return None
    moment = batch.completed_at or timezone.now()
    movement = PM.objects.create(
        kind=PM.KIND_THEORETICAL_PRODUCTION, direction=PM.DIRECTION_IN, kg=amount, occurred_at=moment,
        campaign=Campaign.for_date(local_day(moment)), milling_batch=batch, ticket=ticket, owner=owner,
        reason=reason, created_by=user_or_none(actor),
    )
    audit("pomace.production_recorded", _movement_audit(movement, olives_kg=text(olives), percent=str(percent)),
          actor=actor, target=movement)
    return movement


def on_milling_completed(batch, *, actor):
    """The theoretical pomace and the vegetation water of a completed milling (module doc). The
    contract of services.milling_hooks: never raises for incomplete data and returns nothing; what
    is missing (``completion_warnings``) is logged and shown by the tabs (the summary's
    ``percent_configured``, the containers)."""
    for warning in completion_warnings(batch, actor=actor):
        logger.info("Milling %s: %s", batch.pk, warning["code"])
    return None


def completion_warnings(batch, *, actor) -> list:
    """``on_milling_completed`` with its warnings (codes and ids)."""
    from . import vegetation_water

    policy = AdminPolicy.get_current()
    ticket = QueueTicket.objects.select_related("customer").get(pk=batch.ticket_id)
    warnings = []
    if _live_production(batch.pk).exists():
        pass  # already recorded (a completion seen twice)
    elif policy.sian_pomace_percent is None:
        warnings.append({"code": "pomace_percent_missing", "severity": "warning", "milling_batch_id": batch.pk})
    else:
        movement = _record_production(batch, ticket, owner=owner_of(ticket, policy), actor=actor,
                                      percent=policy.sian_pomace_percent)
        if movement is not None:
            publish(actor, movement_id=movement.id, ticket_id=ticket.id)
    warnings.extend(vegetation_water.on_milling_completed(batch, ticket=ticket, actor=actor))
    return warnings


def on_milling_reopened(batch, *, actor):
    """Withdraw the production of a reopened milling (module doc): its rows and their reversals
    are deleted, audited ``pomace.production_withdrawn``; the vegetation water's too."""
    from . import vegetation_water

    rows = list(PM.objects.select_for_update().filter(milling_batch_id=batch.pk, kind=PM.KIND_THEORETICAL_PRODUCTION)
                .order_by("id"))
    if rows:
        reversals = list(PM.objects.select_for_update().filter(reverses_id__in=[row.id for row in rows]).order_by("id"))
        payload = {"milling_batch_id": batch.pk, "ticket_id": batch.ticket_id,
                   "movement_ids": [row.id for row in rows + reversals],
                   "kg": text(sum((row.kg * row.direction for row in rows + reversals), ZERO))}
        for row in reversals + rows:
            row.delete()
        audit("pomace.production_withdrawn", payload, actor=actor)
        publish(actor, ticket_id=batch.ticket_id)
    vegetation_water.on_milling_reopened(batch, actor=actor)
    return None


def missing_productions(campaign=None):
    """The completed millings of ``campaign`` (default the current one) without a live production:
    completed while the percentage was missing."""
    campaign = campaign or Campaign.current()
    live = PM.objects.filter(milling_batch_id=OuterRef("pk"), kind=PM.KIND_THEORETICAL_PRODUCTION, reversed_by__isnull=True)
    return (MillingBatch.objects.filter(completed_at__isnull=False, ticket__campaign=campaign, ticket__olives_kg__gt=0)
            .exclude(Exists(live)).select_related("ticket").order_by("completed_at", "id"))


def record_missing_production(data, *, actor):
    """The production of a milling completed without it, dated at its completion with today's percentage
    (409 ``production_exists``, ``pomace_percent_missing``)."""
    data = data if isinstance(data, dict) else {}
    reason = clean_reason(data.get("reason"))
    policy = AdminPolicy.get_current()
    _require_percent(policy)
    pk = as_id(data.get("milling_batch_id"))
    with transaction.atomic():
        lock_ledger()
        batch = MillingBatch.objects.filter(pk=pk, completed_at__isnull=False).first() if pk else None
        if batch is None:
            raise PomaceError(400, "invalid_milling", "Molitura completata non trovata.", field="milling_batch_id")
        ticket = _lock_partita(batch.ticket_id)
        if _live_production(batch.pk).exists():
            raise PomaceError(409, "production_exists", "La molitura ha già la sua sansa.", milling_batch_id=batch.pk)
        movement = _record_production(batch, ticket, owner=owner_of(ticket, policy), actor=actor,
                                      percent=policy.sian_pomace_percent, reason=reason)
        if movement is None:
            raise PomaceError(409, "production_empty", "La partita non ha olive da cui calcolare la sansa.",
                              milling_batch_id=batch.pk)
        publish(actor, movement_id=movement.id, ticket_id=ticket.id)
    return movement


def _lock_partita(ticket_id):
    """The partita of ``ticket_id`` with its customer, locked FOR UPDATE (after the ledger), or None."""
    return QueueTicket.objects.select_for_update(of=("self",)).select_related("customer").filter(pk=ticket_id).first()


def set_ownership(ticket_id, value, *, actor):
    """Who keeps the pomace of a partita (``True`` the customer, ``False`` the mill, ``None`` the
    policy). After the completion its production follows: reversed and recorded again with the new
    owner, unless the customer already took or sent some of it (409 ``pomace_already_moved``).
    Returns the ticket."""
    if value is not None and not isinstance(value, bool):
        raise PomaceError(400, "invalid_value", "customer_keeps_pomace: true, false o null.", field="customer_keeps_pomace")
    policy = AdminPolicy.get_current()
    with transaction.atomic():
        # the ledger, then the partita (module doc): a return or a reversal holding the ledger takes
        # the partita FOR KEY SHARE at its commit (the movement's deferred foreign key)
        lock_ledger()
        ticket = _lock_partita(ticket_id)
        if ticket is None:
            raise PomaceError(404, "not_found", "Partita non trovata.")
        require_third_party(ticket)  # H0-1: the pomace of an own partita is the mill's, no choice
        before = {"customer_keeps_pomace": ticket.customer_keeps_pomace, "customer_keeps": customer_keeps(ticket, policy)}
        ticket.customer_keeps_pomace = value
        ticket.save(update_fields=["customer_keeps_pomace", "updated_at"])
        owner = owner_of(ticket, policy)
        moved = []
        live = list(PM.objects.filter(ticket_id=ticket.pk, kind=PM.KIND_THEORETICAL_PRODUCTION, reversed_by__isnull=True))
        for movement in live:
            if movement.owner_id == (owner.pk if owner else None):
                continue
            if PM.objects.filter(ticket_id=ticket.pk, kind=PM.KIND_CUSTOMER_RETURN, reversed_by__isnull=True).exists():
                raise PomaceError(409, "pomace_already_moved", "Il cliente ha già ritirato la sansa di questa partita.",
                                  ticket_id=ticket.pk)
            # a correction of the owner, not a fact of today: the reversal is dated as the original
            # (its moment and campaign), so the stock of every past day moves from one owner to the
            # other and never counts twice (book_stock(until), the inventories, the register's check)
            reversal = _reversal_of(movement, reason="Proprietà della sansa cambiata", actor=actor,
                                    occurred_at=movement.occurred_at, campaign_id=movement.campaign_id)
            audit("pomace.movement_reversed", _movement_audit(reversal), actor=actor, target=reversal)
            # the same kg, dated as the original: only the owner changes
            created = PM.objects.create(
                kind=PM.KIND_THEORETICAL_PRODUCTION, direction=PM.DIRECTION_IN, kg=movement.kg,
                occurred_at=movement.occurred_at, campaign_id=movement.campaign_id, milling_batch_id=movement.milling_batch_id,
                ticket=ticket, owner=owner, reason="Proprietà della sansa cambiata", created_by=user_or_none(actor),
            )
            audit("pomace.production_recorded", _movement_audit(created), actor=actor, target=created)
            moved.extend([reversal.id, created.id])
        audit("pomace.ownership_changed", {"ticket_id": ticket.pk, "before": before,
                                            "after": {"customer_keeps_pomace": value, "customer_keeps": owner is not None},
                                            "movement_ids": moved}, actor=actor, target=ticket)
        publish(actor, ticket_id=ticket.pk, movement_ids=moved)
    return ticket


# --- exits --------------------------------------------------------------------------------------


def _customer(value, field):
    pk = as_id(value)
    if value in (None, ""):
        return None
    customer = Customer.objects.filter(pk=pk).first() if pk else None
    if customer is None:
        raise PomaceError(400, "invalid_customer", "Cliente non trovato.", field=field)
    return customer


def _weighing(value):
    """The exit weighing, locked: never one of a partita (olives), never in another live exit."""
    if value in (None, ""):
        return None
    pk = as_id(value)
    weighing = Weighing.objects.select_for_update(of=("self",)).filter(pk=pk).first() if pk else None
    if weighing is None:
        raise PomaceError(400, "invalid_weighing", "Pesata non trovata.", field="weighing_id")
    if weighing.queue_ticket_id is not None:
        raise PomaceError(400, "weighing_in_partita", "La pesata è di una partita di olive, non un'uscita di sansa.",
                          field="weighing_id", weighing_id=weighing.pk)
    used = PM.objects.filter(weighing_id=weighing.pk, reversed_by__isnull=True).exclude(kind=PM.KIND_REVERSAL).first()
    if used is not None:
        raise PomaceError(409, "weighing_in_use", "La pesata è già in un'altra uscita di sansa.", weighing_id=weighing.pk,
                          movement_id=used.pk)
    return weighing


def _stock_warning(owner_id, amount, moment):
    available = book_stock(owner_id, until=moment)
    if amount > available:
        return [{"code": "pomace_theoretical_negative", "severity": "warning", "available_kg": text(available),
                 "required_kg": text(amount), "owner_id": owner_id}]
    return []


def record_exit(data, files=None, *, actor):
    """An exit of pomace (module doc): ``{destination, kg | weighing_id, counterparty_id?,
    owner_id?, occurred_at?, delay_reason?, carrier_text?, reason?, eer_code?, fir_number?}`` and
    the ``fir_file`` of a waste. Returns ``(movement, warnings)``."""
    data = data if isinstance(data, dict) else {}
    destination = data.get("destination")
    if not is_choice(destination, DESTINATIONS):
        raise PomaceError(400, "invalid_destination", f"Destinazioni: {', '.join(DESTINATIONS)}.", field="destination")
    policy = AdminPolicy.get_current()
    _require_percent(policy)
    owner = _customer(data.get("owner_id"), "owner_id")
    counterparty = _customer(data.get("counterparty_id"), "counterparty_id")
    if destination in COUNTERPARTY_DESTINATIONS and counterparty is None:
        raise PomaceError(400, "counterparty_required", "Questa uscita (G3/G4) richiede la controparte.", field="counterparty_id")
    waste = destination == PM.DESTINATION_WASTE
    eer, fir_number, upload = waste_form(data, files) if waste else ("", "", None)
    occurred_at = parse_moment(data.get("occurred_at"))
    carrier = text_field(data, "carrier_text")
    delay_reason = text_field(data, "delay_reason")
    reason = text_field(data, "reason")
    amount = parse_kg(data.get("kg"), required=data.get("weighing_id") in (None, ""))
    with transaction.atomic():
        lock_ledger()
        weighing = _weighing(data.get("weighing_id"))
        if weighing is not None:
            net = quantize(weighing.net_kg)
            if amount is not None and amount != net:
                raise PomaceError(400, "kg_weighing_mismatch", "I kg non sono il netto della pesata.", field="kg",
                                  weighing_kg=text(net))
            amount = net
            if amount <= 0:
                raise PomaceError(400, "invalid_quantity", "La pesata non ha un netto positivo.", field="weighing_id")
        warnings = _stock_warning(owner.pk if owner else None, amount, occurred_at)
        fir_file = store_file(upload, kind=ProtectedFile.KIND_FIR, actor=actor) if upload is not None else None
        movement = PM.objects.create(
            kind=PM.KIND_EXIT, direction=PM.DIRECTION_OUT, kg=amount, occurred_at=occurred_at,
            campaign=Campaign.for_date(local_day(occurred_at)), owner=owner, destination=destination,
            counterparty=counterparty, weighing=weighing, eer_code=eer, fir_number=fir_number, fir_file=fir_file,
            carrier_text=carrier, delay_reason=delay_reason, reason=reason, created_by=user_or_none(actor),
        )
        audit("pomace.exit_recorded", _movement_audit(movement, warnings=[warning["code"] for warning in warnings]),
              actor=actor, target=movement)
        sync_sian([movement_key(movement.id)], actor=actor, reason="Uscita di sansa registrata")
        publish(actor, movement_id=movement.id)
    return movement, warnings


def record_customer_return(data, *, actor):
    """The pomace a customer takes away from its partita: ``{ticket_id, kg, occurred_at?, reason?}``;
    409 ``pomace_not_customer`` when the pomace of the partita is the mill's. Returns
    ``(movement, warnings)``."""
    data = data if isinstance(data, dict) else {}
    ticket_id = as_id(data.get("ticket_id"))
    if ticket_id is None:
        raise PomaceError(400, "invalid_ticket", "Indica la partita.", field="ticket_id")
    amount = parse_kg(data.get("kg"))
    occurred_at = parse_moment(data.get("occurred_at"))
    reason = text_field(data, "reason")
    delay_reason = text_field(data, "delay_reason")
    policy = AdminPolicy.get_current()
    _require_percent(policy)
    ticket = QueueTicket.objects.select_related("customer").filter(pk=ticket_id).first()
    if ticket is None:
        raise PomaceError(400, "invalid_ticket", "Partita non trovata.", field="ticket_id")
    if not customer_keeps(ticket, policy):
        raise PomaceError(409, "pomace_not_customer", "La sansa di questa partita resta al frantoio.", ticket_id=ticket.pk)
    if not PM.objects.filter(ticket_id=ticket.pk, kind=PM.KIND_THEORETICAL_PRODUCTION).exists():
        raise PomaceError(409, "partita_not_milled", "La partita non ha ancora una sansa prodotta.", ticket_id=ticket.pk)
    with transaction.atomic():
        lock_ledger()
        # the owner read again under the ledger: a set_ownership(False) that committed while this
        # waited moved the production to the mill (set_ownership holds the ledger too)
        ticket = QueueTicket.objects.select_related("customer").filter(pk=ticket.pk).first()
        if ticket is None:
            raise PomaceError(400, "invalid_ticket", "Partita non trovata.", field="ticket_id")
        if not customer_keeps(ticket, policy):
            raise PomaceError(409, "pomace_not_customer", "La sansa di questa partita resta al frantoio.", ticket_id=ticket.pk)
        warnings = _stock_warning(ticket.customer_id, amount, occurred_at)
        movement = PM.objects.create(
            kind=PM.KIND_CUSTOMER_RETURN, direction=PM.DIRECTION_OUT, kg=amount, occurred_at=occurred_at,
            campaign=Campaign.for_date(local_day(occurred_at)), ticket=ticket, owner=ticket.customer,
            counterparty=ticket.customer, reason=reason, delay_reason=delay_reason, created_by=user_or_none(actor),
        )
        audit("pomace.exit_recorded", _movement_audit(movement, warnings=[warning["code"] for warning in warnings]),
              actor=actor, target=movement)
        sync_sian([movement_key(movement.id)], actor=actor, reason="Sansa ritirata dal cliente")
        publish(actor, movement_id=movement.id, ticket_id=ticket.pk)
    return movement, warnings


def record_opening_balance(data, *, actor):
    """The stock of the mill's pomace at the start (the base of the register, no line):
    ``{kg, occurred_at?, reason}`` (a reason of 10 to 200 characters)."""
    data = data if isinstance(data, dict) else {}
    amount = parse_kg(data.get("kg"))
    occurred_at = parse_moment(data.get("occurred_at"))
    reason = clean_reason(data.get("reason"))
    with transaction.atomic():
        lock_ledger()
        movement = PM.objects.create(
            kind=PM.KIND_OPENING_BALANCE, direction=PM.DIRECTION_IN, kg=amount, occurred_at=occurred_at,
            campaign=Campaign.for_date(local_day(occurred_at)), reason=reason, created_by=user_or_none(actor),
        )
        audit("pomace.opening_balance_recorded", _movement_audit(movement, reason=reason), actor=actor, target=movement)
        publish(actor, movement_id=movement.id)
    return movement


def _reversal_of(movement, *, reason, actor, occurred_at=None, campaign_id=None):
    """The reversal of ``movement``: now and in today's campaign, unless a correction dates it
    (``occurred_at`` and ``campaign_id``, as set_ownership does)."""
    return PM.objects.create(
        kind=PM.KIND_REVERSAL, direction=-movement.direction, kg=movement.kg, occurred_at=occurred_at or timezone.now(),
        campaign_id=campaign_id or Campaign.for_date(timezone.localdate()).pk, milling_batch_id=movement.milling_batch_id,
        ticket_id=movement.ticket_id, owner_id=movement.owner_id, reverses=movement, reason=reason[:200],
        created_by=user_or_none(actor),
    )


def reverse_movement(movement_id, data, *, actor):
    """Reverse an exit, a return or an opening balance (module doc), with a reason: 409
    ``not_reversible`` (a reversal), ``use_source_action`` (the production, an inventory's
    difference), ``already_reversed``, ``delivery_note_issued`` (void its DDT first),
    ``movement_in_event`` (void its spreading event first)."""
    data = data if isinstance(data, dict) else {}
    reason = clean_reason(data.get("reason"))
    with transaction.atomic():
        lock_ledger()
        movement = PM.objects.select_for_update().filter(pk=movement_id).first()
        if movement is None:
            raise PomaceError(404, "not_found", "Movimento non trovato.")
        if movement.kind == PM.KIND_REVERSAL:
            raise PomaceError(409, "not_reversible", "Uno storno non si storna.", movement_id=movement.pk)
        if movement.kind in SOURCE_ACTIONS:
            raise PomaceError(409, "use_source_action", "Questo movimento si annulla dalla sua origine.", movement_id=movement.pk,
                              action=SOURCE_ACTIONS[movement.kind])
        if _is_reversed(movement):
            raise PomaceError(409, "already_reversed", "Il movimento è già stato stornato.", movement_id=movement.pk)
        note = DeliveryNote.objects.filter(pk=movement.delivery_note_id).first() if movement.delivery_note_id else None
        if note is not None and note.status == DeliveryNote.STATUS_ISSUED:
            raise PomaceError(409, "delivery_note_issued", "Annulla prima il DDT dell'uscita.", movement_id=movement.pk,
                              note_id=note.pk)
        # the wet pomace of a spreading still in the register (the movement's lock serialises with
        # services.spreading.record_event, which takes it too)
        event_id = live_event_id(movement.pk)
        if event_id is not None:
            raise PomaceError(409, "movement_in_event", "L'uscita di sansa è in uno spandimento registrato: annullalo prima.",
                              movement_id=movement.pk, event_id=event_id)
        try:
            with transaction.atomic():
                reversal = _reversal_of(movement, reason=reason, actor=actor)
        except IntegrityError:
            raise PomaceError(409, "already_reversed", "Il movimento è già stato stornato.", movement_id=movement.pk) from None
        audit("pomace.movement_reversed", _movement_audit(reversal, reason=reason), actor=actor, target=reversal)
        if movement.kind in (PM.KIND_EXIT, PM.KIND_CUSTOMER_RETURN):
            sync_sian([movement_key(movement.pk)], actor=actor, reason=f"Uscita di sansa stornata: {reason}")
        publish(actor, movement_id=reversal.pk, reverses_id=movement.pk)
    return reversal


# --- inventory ----------------------------------------------------------------------------------


def count_moment(day):
    """The moment of a count on ``day``: now when it is today, else the end of that day."""
    return timezone.now() if day == timezone.localdate() else end_of(day)


def record_inventory(data, files=None, *, actor):
    """The count of the mill's pomace (module doc): ``{counted_on?, physical_kg, notes?}`` and the
    ``report_file``. Returns ``(inventory, movement or None)``."""
    data = data if isinstance(data, dict) else {}
    counted_on = parse_day(data.get("counted_on"), "counted_on", default=timezone.localdate())
    physical = parse_kg(data.get("physical_kg"), "physical_kg", allow_zero=True)
    notes = text_field(data, "notes", NOTES_MAX)
    upload = (files or {}).get("report_file") if files else None
    policy = AdminPolicy.get_current()
    _require_percent(policy)
    with transaction.atomic():
        lock_ledger()
        moment = count_moment(counted_on)
        theoretical = book_stock(None, until=moment)
        report = store_file(upload, kind=ProtectedFile.KIND_INVENTORY_REPORT, actor=actor) if upload is not None else None
        inventory = PomaceInventory.objects.create(
            campaign=Campaign.for_date(counted_on), counted_on=counted_on, theoretical_kg=theoretical, physical_kg=physical,
            report_file=report, notes=notes, created_by=user_or_none(actor),
        )
        difference = physical - theoretical
        movement = None
        if difference != 0:
            loss = difference < 0
            movement = PM.objects.create(
                kind=PM.KIND_LOSS if loss else PM.KIND_SURPLUS, direction=PM.DIRECTION_OUT if loss else PM.DIRECTION_IN,
                kg=abs(difference), occurred_at=moment, campaign=inventory.campaign, inventory=inventory,
                reason=f"Inventario n. {inventory.pk}", created_by=user_or_none(actor),
            )
        audit("pomace.inventory_recorded", {
            "inventory_id": inventory.pk, "counted_on": counted_on.isoformat(), "theoretical_kg": text(theoretical),
            "physical_kg": text(physical), "difference_kg": text(difference), "movement_id": movement.pk if movement else None,
            "code": None if movement is None else ("G6" if movement.kind == PM.KIND_LOSS else "G7"),
            "has_report": report is not None,
        }, actor=actor, target=inventory)
        if movement is not None:
            sync_sian([inventory_key(inventory.pk)], actor=actor, reason="Inventario della sansa")
        publish(actor, inventory_id=inventory.pk, movement_id=movement.pk if movement else None)
    return inventory, movement


def void_inventory(inventory_id, data, *, actor):
    """Void an inventory with a reason: its difference is reversed and its draft follows (a line
    never sent is cancelled, one sent gets a cancellation). 409 ``already_voided``."""
    data = data if isinstance(data, dict) else {}
    reason = clean_reason(data.get("reason"))
    with transaction.atomic():
        lock_ledger()
        inventory = PomaceInventory.objects.select_for_update().filter(pk=inventory_id).first()
        if inventory is None:
            raise PomaceError(404, "not_found", "Inventario non trovato.")
        if inventory.voided_at is not None:
            raise PomaceError(409, "already_voided", "L'inventario è già annullato.", inventory_id=inventory.pk)
        inventory.voided_at = timezone.now()
        inventory.voided_by = user_or_none(actor)
        inventory.void_reason = reason
        inventory.save(update_fields=["voided_at", "voided_by", "void_reason"])
        reversed_ids = []
        for movement in PM.objects.select_for_update().filter(inventory=inventory).exclude(kind=PM.KIND_REVERSAL).order_by("id"):
            if not _is_reversed(movement):
                reversal = _reversal_of(movement, reason=f"Inventario annullato: {reason}", actor=actor)
                reversed_ids.append(reversal.pk)
        audit("pomace.inventory_voided", {"inventory_id": inventory.pk, "reason": reason, "reversal_ids": reversed_ids},
              actor=actor, target=inventory)
        sync_sian([inventory_key(inventory.pk)], actor=actor, reason=f"Inventario annullato: {reason}")
        publish(actor, inventory_id=inventory.pk, movement_ids=reversed_ids)
    return inventory


# --- DDT ----------------------------------------------------------------------------------------


def issue_ddt(movement_id, data, *, actor):
    """The DDT of a pomace exit (services.delivery_notes.issue_pomace): ``(note, warnings)``."""
    from . import delivery_notes
    from .bottling import BottlingError

    data = data if isinstance(data, dict) else {}
    try:
        return delivery_notes.issue_pomace(
            movement_id, issued_on=data.get("issued_on"), backdate_reason=data.get("backdate_reason"),
            reason=data.get("reason"), transport_by=data.get("transport_by"), carrier_name=data.get("carrier_name"),
            packages_count=data.get("packages_count"), notes=data.get("notes"), actor=actor,
        )
    except BottlingError as exc:
        raise PomaceError(exc.status, exc.code, str(exc), **exc.extra) from None


# --- the summary --------------------------------------------------------------------------------


def summary(policy=None) -> dict:
    """The tab's head: the percentage, the owner by default, the book stock of the mill and of each
    customer with a stock, the last inventory (ids and kg; the customers by id and number)."""
    policy = policy or AdminPolicy.get_current()
    stocks = stocks_by_owner()
    customer_ids = [owner for owner, amount in stocks.items() if owner is not None and amount != 0]
    numbers = dict(Customer.objects.filter(pk__in=customer_ids).values_list("id", "customer_number"))
    last = PomaceInventory.objects.filter(voided_at__isnull=True).order_by("-counted_on", "-id").first()
    produced = (
        PM.objects.filter(kind=PM.KIND_THEORETICAL_PRODUCTION, campaign=Campaign.current()).order_by()
        .aggregate(total=Coalesce(Sum("kg"), Value(ZERO)))["total"]
    )
    return {
        "sian_pomace_percent": None if policy.sian_pomace_percent is None else str(policy.sian_pomace_percent),
        "percent_configured": policy.sian_pomace_percent is not None,
        "pomace_ownership_default": policy.pomace_ownership_default,
        "pomace_value_per_tonne": None if policy.pomace_value_per_tonne is None else str(policy.pomace_value_per_tonne),
        "mill_book_kg": text(stocks.get(None, ZERO)),
        "campaign_production_kg": text(produced or ZERO),
        "customers": [{"customer_id": pk, "customer_number": numbers.get(pk), "book_kg": text(stocks[pk])}
                      for pk in sorted(customer_ids)],
        "last_inventory": None if last is None else {
            "id": last.pk, "counted_on": last.counted_on.isoformat(), "theoretical_kg": text(last.theoretical_kg),
            "physical_kg": text(last.physical_kg),
        },
        "destinations": [{"destination": destination, "code": f"G{suffix}" if suffix else None,
                          "counterparty_required": destination in COUNTERPARTY_DESTINATIONS}
                         for destination, suffix in DESTINATION_SUFFIX.items()],
    }


def value_warning(ticket, *, cash_amount=None, policy=None):
    """``pomace_value_over_5pct`` (DPR 633/72 art. 11, from 2027 TU IVA art. 30): the value of the
    pomace left to the mill (``pomace_value_per_tonne`` × its kg) above 5 % of the cash price of
    the milling. Informative, never a block (the commercialista decides); None without the value,
    the cash amount, the production or when the customer keeps the pomace."""
    policy = policy or AdminPolicy.get_current()
    if policy.pomace_value_per_tonne is None or cash_amount in (None, "") or customer_keeps(ticket, policy):
        return None
    produced = (PM.objects.filter(ticket_id=ticket.pk, kind=PM.KIND_THEORETICAL_PRODUCTION, owner__isnull=True)
                .order_by().aggregate(total=Sum("kg"))["total"])
    if not produced:
        return None
    value = quantize(Decimal(produced) / Decimal(1000) * policy.pomace_value_per_tonne)
    cash = quantize(Decimal(cash_amount))
    if cash <= 0 or value * 100 <= cash * 5:
        return None
    return {"code": "pomace_value_over_5pct", "severity": "info", "ticket_id": ticket.pk, "pomace_value": text(value),
            "cash_amount": text(cash)}
