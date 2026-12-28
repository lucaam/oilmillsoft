"""The cooperative (wave H, WH-C; docs/specs/parere-ondata-h.md §2): the members' book, the shares, the
commitments per campaign, the members' deliveries (contribution or service) and the mutual prevalence.
The settlement plans, the advances and balances, the payments and the ristorni are in
services.cooperative_settlement.

Every write needs ``cooperative_mode=on`` (409 ``cooperative_mode_off``); the reads answer whatever the
mode.

**Members' book** (``Member``, ADMINS: ``cooperative.members``): the admission of a customer (409
``member_exists``; ``number`` is allocated, ``numbering.allocate("member")``, or given from the paper
book: 409 ``member_number_taken`` for a number used once, never reused), with the application, the
board's resolution and their files (``member_document`` in the protected archive); the exit
(``withdrawn``, ``excluded``, ``deceased``, with the date, the cause and the resolution: 409
``member_not_active``, ``member_has_later_contributions``). ``Customer.is_member`` follows: true at the
admission, false at the exit (only this service writes it).

**Shares** (``MemberShareMovement``, immutable, voided with a reason): ``subscription`` (the shares ×
``share_nominal_value`` when the statute sets it: 400 ``share_amount_mismatch``), ``payment`` (within
what is subscribed and unpaid: 409 ``share_payment_exceeds_subscribed``), ``refund`` (within the paid
capital: 409 ``share_refund_exceeds_paid``), ``revaluation`` (art. 264 TU imposte sui redditi); the
``ristorno_capital`` only from a ristorno's approval. A subscribed capital outside the statute's
``share_value_min``/``share_value_max`` asks a confirmation (``share_value_out_of_statute``: no legal
value seeded, art. 2525 c.c. not read).

**Commitments** (``MemberCommitment``, one per member and campaign: 409 ``commitment_exists``): the
hectares, the kg expected, the obligation and the delivery mode of the campaign; ``commitment_shortfall``
when the contributions fall short of the kg expected (``final`` once the campaign ended).

**Deliveries** (§2.2 point 1): a member's weighing is a ``contribution`` (the olives become the
cooperative's: account ``own``, an ``OliveIntake`` of kind ``contribution``, its A1 with the member's
CUAA and later the B3 of WH-P) or a ``service`` (conto terzi at the member's price, as today). The
office chooses before the validation (``set_weighing_delivery``: 409 ``not_a_member``,
``member_not_active`` on the delivery day, ``weighing_validated``, ``weighing_in_partita``); without a
choice the validation applies the member's default of the campaign (``MemberCommitment.delivery_mode``,
else the policy ``member_delivery_default``: ``contribution``), only for an active member whose weighing
is in no partita. ``record_contribution`` makes a validated own weighing a contribution (or turns its
open purchase into one).

**Prevalence** (§2.2 point 7, domain review M-4): per financial year (``social_year_start_month``), the kg
and the value contributed by the members over the products acquired and produced (the own harvest in the
kg), the services exchange and, with both, their weighted mean; below ``prevalence_warning_ratio`` the
info ``prevalence_below_threshold``, for the goods only when the kg and the value are below it (art. 2513
c.c. not read: informative only).

The fix round also adds: the delivery a member's weighing will get, read only before its validation
(``delivery_preview``), ``investor_contribution`` for a socio sovventore who contributes, and the
proposal of the member's ``withholding_eligible`` (``withholding_proposal``, confirmed by the user).

Lock order (docs/specs/amministrazione-sian-pacchetti.md §1.4): the weighing when the path holds one,
the customer FOR NO KEY UPDATE (``credits.lock_customer``), the member, its rows. The audit
``cooperative.*`` names ids, the member's number, kg and amounts, never a name, a tax code or the
notes; the event ``cooperative.updated`` carries ids only, after the commit.
"""

import logging
import re
from datetime import date, timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Case, DecimalField, F, Max, Q, Sum, Value, When
from django.utils import timezone

from ..models import (
    AdminPolicy,
    AppConfiguration,
    Campaign,
    Customer,
    Member,
    MemberCommitment,
    MemberShareMovement,
    OilPurchase,
    OliveIntake,
    QueueTicket,
    SettlementLine,
    SettlementPlan,
    Weighing,
)
from . import credits, numbering, staff_alerts
from .audit import record as audit
from .common import local_day, quantize, text, user_or_none
from .purchases import (
    GRAM,
    MAX_AMOUNT,
    MAX_KG,
    ZERO,
    PurchaseError,
    acknowledged,
    kg_text,
    parse_choice,
    parse_day,
    parse_decimal,
    parse_id,
    parse_text,
    reason_text,
)

logger = logging.getLogger(__name__)

EVENT = "cooperative.updated"
MEMBER_KEY = "member"
CONTRIBUTION = Weighing.MEMBER_DELIVERY_CONTRIBUTION
SERVICE = Weighing.MEMBER_DELIVERY_SERVICE
DOCUMENT_SLOTS = ("application", "admission", "exit")
SHARE_VALUE_OUT_OF_STATUTE = "share_value_out_of_statute"
MAX_SHARES = 1_000_000
QUALIFIED_CAPITAL_SHARE = Decimal("0.25")

M = Member
S = MemberShareMovement


class CooperativeError(PurchaseError):
    """A refused operation of the cooperative (``PurchaseError``'s contract: ``{detail, code, ...}``)."""

    default_detail = "Operazione della cooperativa non consentita."


# --- shared -------------------------------------------------------------------------------------------


def policy():
    return AdminPolicy.get_current()


def is_on(current=None) -> bool:
    return (current or policy()).cooperative_mode == AdminPolicy.ON


def require_mode(current=None):
    """409 ``cooperative_mode_off`` while the cooperative functions are off (the default)."""
    current = current or policy()
    if not is_on(current):
        raise CooperativeError(409, "cooperative_mode_off",
                               "Le funzioni della cooperativa sono spente (Regole amministrative, Cooperativa).")
    return current


def publish(actor=None, **ids):
    staff_alerts.publish(EVENT, actor=actor, **ids)


def campaign_of(value, field="campaign_id"):
    """The campaign of ``value`` (an id), the current one when not given: 400 ``invalid_campaign``."""
    campaign_id = parse_id(value, field, required=False)
    if campaign_id is None:
        return Campaign.current()
    campaign = Campaign.objects.filter(pk=campaign_id).first()
    if campaign is None:
        raise CooperativeError(400, "invalid_campaign", "Campagna non trovata.", field=field)
    return campaign


def social_year(day, current=None):
    """``(start, end)`` of the cooperative's financial year (esercizio sociale) holding ``day``: from the 1st
    of ``social_year_start_month`` (July by default, as the campaign) for twelve months."""
    month = (current or policy()).social_year_start_month or 7
    year = day.year if day.month >= month else day.year - 1
    start = date(year, month, 1)
    following = date(year + 1, month, 1)
    return start, following - timedelta(days=1)


def parse_count(value, field, *, required=False, maximum=MAX_SHARES):
    if value in (None, ""):
        if required:
            raise CooperativeError(400, "invalid_value", f"Valore mancante ({field}).", field=field)
        return None
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value.strip())
    if not isinstance(value, int) or isinstance(value, bool) or value < 1 or value > maximum:
        raise CooperativeError(400, "invalid_value", f"Un numero intero positivo ({field}).", field=field)
    return value


def parse_amount(value, field="amount", *, required=True):
    return parse_decimal(value, field, places=2, minimum=ZERO, maximum=MAX_AMOUNT, required=required,
                         exclusive_minimum=True)


def member_snapshot(member) -> dict:
    """What the audit and the events say of a member: ids, the number, the category and the status."""
    return {"member_id": member.id, "member_number": member.number, "customer_id": member.customer_id,
            "category": member.category, "status": member.status,
            "admission_date": member.admission_date.isoformat(),
            "exit_date": member.exit_date.isoformat() if member.exit_date else None,
            "withholding_eligible": member.withholding_eligible}


def _locked_member(member_id):
    """A member locked after its customer (§1.4: the customer FOR NO KEY UPDATE, then the member)."""
    customer_id = Member.objects.filter(pk=member_id).values_list("customer_id", flat=True).first()
    if customer_id is None:
        raise CooperativeError(404, "not_found", "Socio non trovato.")
    customer = credits.lock_customer(customer_id)
    member = Member.objects.select_for_update(of=("self",)).get(pk=member_id)
    member.customer = customer
    return member


def member_of(customer_id):
    if customer_id is None:
        return None
    return Member.objects.filter(customer_id=customer_id).first()


def _not_future(day, field):
    if day is not None and day > timezone.localdate():
        raise CooperativeError(400, "invalid_date", f"La data non può essere futura ({field}).", field=field)
    return day


def _confirm(data, warnings, *, field="reason"):
    """The warnings of ``warnings`` that ask a confirmation, acknowledged in ``data`` (``acknowledge``
    with their codes and a ``reason``): ``(acknowledged codes, reason)``; 409 ``confirmation_required
    {warnings}`` for those not acknowledged."""
    pending = [warning for warning in warnings if warning.get("confirm")]
    if not pending:
        return [], ""
    codes = acknowledged(data)
    missing = [warning for warning in pending if warning["code"] not in codes]
    if missing:
        raise CooperativeError(409, "confirmation_required", "Conferma gli avvisi con un motivo.", warnings=missing)
    return sorted({warning["code"] for warning in pending}), reason_text(data.get(field))


# --- members' book ---------------------------------------------------------------------------------------


def admit_member(data, *, actor):
    """The admission of a customer in the members' book: ``(member, warnings)``."""
    data = data if isinstance(data, dict) else {}
    require_mode()
    customer_id = parse_id(data.get("customer_id"), "customer_id")
    category = parse_choice(data.get("category"), "category", Member.CATEGORY_CHOICES, default=Member.CATEGORY_COOPERATOR)
    admission_date = parse_day(data.get("admission_date"), "admission_date", default=timezone.localdate())
    application_date = parse_day(data.get("application_date"), "application_date", required=False)
    if application_date is not None and application_date > admission_date:
        raise CooperativeError(400, "invalid_date", "La domanda precede l'ammissione.", field="application_date")
    resolution = parse_text(data.get("admission_resolution"), "admission_resolution", max_length=120, required=True)
    resolution_date = parse_day(data.get("admission_resolution_date"), "admission_resolution_date", required=False)
    if resolution_date is not None and resolution_date > admission_date:
        raise CooperativeError(400, "invalid_date", "La delibera precede l'ammissione.", field="admission_resolution_date")
    number = parse_id(data.get("number"), "number", required=False)
    notes = parse_text(data.get("notes"), "notes")
    with transaction.atomic():
        customer = credits.lock_customer(customer_id)
        if customer is None:
            raise CooperativeError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
        existing = Member.objects.filter(customer=customer).first()
        if existing is not None:
            raise CooperativeError(409, "member_exists", "Il cliente è già nel libro soci.", member_id=existing.id,
                                   member_number=existing.number, member_status=existing.status)
        if number is not None:
            if Member.objects.filter(number=number).exists():
                raise CooperativeError(409, "member_number_taken", "Numero di socio già usato: non si riusa mai.", number=number)
        else:
            floor = Member.objects.aggregate(top=Max("number"))["top"] or 0
            number = numbering.allocate(MEMBER_KEY, floor=floor)
        try:
            with transaction.atomic():
                member = Member.objects.create(
                    customer=customer, number=number, category=category, application_date=application_date,
                    admission_date=admission_date, admission_resolution=resolution,
                    admission_resolution_date=resolution_date, notes=notes, created_by=user_or_none(actor),
                )
        except IntegrityError:
            raise CooperativeError(409, "member_number_taken", "Numero di socio già usato: non si riusa mai.",
                                   number=number) from None
        if not customer.is_member:
            customer.is_member = True
            customer.save(update_fields=["is_member"])
        audit("cooperative.member_admitted", member_snapshot(member), actor=actor, target=member,
              after=member_snapshot(member))
        publish(actor, member_id=member.id)
    return member, []


MEMBER_EDITABLE = ("category", "application_date", "admission_resolution", "admission_resolution_date", "notes",
                   "exit_cause", "exit_resolution", "exit_resolution_date", "withholding_eligible")
NATURAL_PERSON_CODE = re.compile(r"^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-EHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$")


def subscribed_capital() -> Decimal:
    """The capital subscribed by every member, as ``share_totals`` counts it."""
    signed = Case(When(kind=S.KIND_REFUND, then=-F("amount")), When(kind=S.KIND_PAYMENT, then=Value(ZERO)),
                  default=F("amount"), output_field=DecimalField(max_digits=14, decimal_places=2))
    total = MemberShareMovement.objects.filter(voided_at__isnull=True).aggregate(total=Sum(signed))["total"]
    return quantize(total or ZERO)


def withholding_proposal(member, *, capital=None) -> dict:
    """What the data say of the member's ``withholding_eligible`` (domain review A-3; the user confirms it):
    ``{proposed, reason}``. A natural person (a personal tax code of 16 characters) who is not an
    entrepreneur of art. 65 c. 1 TUIR (an ordinary or flat-rate VAT regime) nor holds a qualified
    participation is proposed; an agricultural producer with agrarian income seems included (to be verified
    with the commercialista); a company never; an unknown regime proposes nothing. ``capital``: the
    ``subscribed_capital`` already read."""
    customer = member.customer
    code = (customer.tax_code or "").strip().upper()
    if code and not NATURAL_PERSON_CODE.match(code):
        return {"proposed": False, "reason": "not_a_natural_person"}
    regime = customer.vat_regime
    if regime in (Customer.VAT_REGIME_ORDINARY, Customer.VAT_REGIME_FLAT_RATE):
        return {"proposed": False, "reason": "entrepreneur_art_65"}
    capital = subscribed_capital() if capital is None else capital
    # art. 67 c. 1 lett. c TUIR: more than 25 % of the capital (the votes are one per member, art. 2538 c.c.);
    # the threshold for a cooperative is to be verified with the commercialista
    if capital > 0 and share_totals(member.share_movements.all())["subscribed"] > capital * QUALIFIED_CAPITAL_SHARE:
        return {"proposed": False, "reason": "qualified_participation"}
    if regime == Customer.VAT_REGIME_PRIVATE:
        return {"proposed": True, "reason": "natural_person"}
    if regime in (Customer.VAT_REGIME_AGRI_EXEMPT, Customer.VAT_REGIME_AGRI_SPECIAL):
        return {"proposed": True, "reason": "agrarian_income_to_verify"}
    return {"proposed": None, "reason": "vat_regime_unknown"}


def contribution_warnings(member) -> list:
    """The warnings of a member's contribution: ``investor_contribution`` for a socio sovventore (domain review
    B-6, L. 59/1992 not read: it is not blocked)."""
    if member is not None and member.category == Member.CATEGORY_INVESTOR:
        return [{"code": "investor_contribution", "severity": "warning", "member_number": member.number}]
    return []


def update_member(member_id, data, *, actor):
    """``PATCH``: the fields of the book that are not the status (the exit has its own action)."""
    data = data if isinstance(data, dict) else {}
    unknown = sorted(set(data) - set(MEMBER_EDITABLE))
    if not data or unknown:
        raise CooperativeError(400, "invalid_value", "Campi modificabili: " + ", ".join(MEMBER_EDITABLE) + ".", fields=unknown)
    require_mode()
    with transaction.atomic():
        member = _locked_member(member_id)
        before = member_snapshot(member)
        if "category" in data:
            member.category = parse_choice(data.get("category"), "category", Member.CATEGORY_CHOICES)
        if "application_date" in data:
            value = parse_day(data.get("application_date"), "application_date", required=False)
            if value is not None and value > member.admission_date:
                raise CooperativeError(400, "invalid_date", "La domanda precede l'ammissione.", field="application_date")
            member.application_date = value
        if "admission_resolution" in data:
            member.admission_resolution = parse_text(data.get("admission_resolution"), "admission_resolution",
                                                     max_length=120, required=True)
        if "admission_resolution_date" in data:
            member.admission_resolution_date = parse_day(data.get("admission_resolution_date"), "admission_resolution_date",
                                                         required=False)
        if "notes" in data:
            member.notes = parse_text(data.get("notes"), "notes")
        if "withholding_eligible" in data:
            value = data.get("withholding_eligible")
            if value is not None and not isinstance(value, bool):
                raise CooperativeError(400, "invalid_value", "withholding_eligible: vero, falso o null.",
                                       field="withholding_eligible")
            member.withholding_eligible = value
        exit_fields = {"exit_cause", "exit_resolution", "exit_resolution_date"} & set(data)
        if exit_fields and member.status == Member.STATUS_ACTIVE:
            raise CooperativeError(409, "member_not_exited", "Il socio è attivo: l'uscita si registra con la sua azione.")
        if "exit_cause" in data:
            member.exit_cause = parse_text(data.get("exit_cause"), "exit_cause", max_length=200, required=True)
        if "exit_resolution" in data:
            member.exit_resolution = parse_text(data.get("exit_resolution"), "exit_resolution", max_length=120)
        if "exit_resolution_date" in data:
            member.exit_resolution_date = _not_future(
                parse_day(data.get("exit_resolution_date"), "exit_resolution_date", required=False), "exit_resolution_date")
        member.save()
        audit("cooperative.member_updated", {"member_id": member.id, "member_number": member.number, "fields": sorted(data)},
              actor=actor, target=member, before=before, after=member_snapshot(member))
        publish(actor, member_id=member.id)
    return member


def exit_member(member_id, data, *, actor):
    """The exit of a member (withdrawal, exclusion, death) with its date, cause and resolution (not
    required for a death); its contributions after the date refuse it (409
    ``member_has_later_contributions``). ``Customer.is_member`` turns false."""
    data = data if isinstance(data, dict) else {}
    status = parse_choice(data.get("status"), "status", list(Member.EXIT_STATUSES))
    exit_date = parse_day(data.get("exit_date"), "exit_date", default=timezone.localdate())
    cause = parse_text(data.get("exit_cause"), "exit_cause", max_length=200, required=True)
    resolution = parse_text(data.get("exit_resolution"), "exit_resolution", max_length=120,
                            required=status != Member.STATUS_DECEASED)
    resolution_date = _not_future(parse_day(data.get("exit_resolution_date"), "exit_resolution_date", required=False),
                                  "exit_resolution_date")
    require_mode()
    with transaction.atomic():
        member = _locked_member(member_id)
        if member.status != Member.STATUS_ACTIVE:
            raise CooperativeError(409, "member_not_active", "Il socio è già uscito.", member_id=member.id,
                                   member_number=member.number, member_status=member.status)
        if exit_date < member.admission_date:
            raise CooperativeError(400, "invalid_date", "L'uscita segue l'ammissione.", field="exit_date")
        later = (OliveIntake.objects.filter(supplier_id=member.customer_id, kind=OliveIntake.KIND_CONTRIBUTION,
                                            voided_at__isnull=True)
                 .filter(received_at__gte=day_start(exit_date)).order_by("received_at").values_list("id", flat=True).first())
        if later is not None:
            raise CooperativeError(409, "member_has_later_contributions",
                                   "Il socio ha conferimenti dopo la data di uscita: stornali o scegli un'altra data.",
                                   intake_id=later, member_number=member.number)
        before = member_snapshot(member)
        member.status, member.exit_date, member.exit_cause = status, exit_date, cause
        member.exit_resolution, member.exit_resolution_date = resolution, resolution_date
        member.save()
        customer = member.customer
        if customer.is_member:
            customer.is_member = False
            customer.save(update_fields=["is_member"])
        audit("cooperative.member_exited", member_snapshot(member), actor=actor, target=member, before=before,
              after=member_snapshot(member))
        publish(actor, member_id=member.id)
    return member


def day_start(day):
    from datetime import datetime, time

    return timezone.make_aware(datetime.combine(day, time.min))


def attach_member_document(member_id, slot, upload, *, actor):
    """A file of the book (``application``, ``admission``, ``exit``) in the protected archive (kind
    ``member_document``): it replaces the previous one of the slot."""
    from . import archive

    if slot not in DOCUMENT_SLOTS:
        raise CooperativeError(400, "invalid_value", "Documento: application, admission o exit.", field="slot",
                               allowed=list(DOCUMENT_SLOTS))
    if upload is None:
        raise CooperativeError(400, "file_required", "Allega il file.", field="file")
    require_mode()
    with transaction.atomic():
        member = _locked_member(member_id)
        if slot == "exit" and member.status == Member.STATUS_ACTIVE:
            raise CooperativeError(409, "member_not_exited", "Il socio è attivo: nessun documento di uscita.")
        try:
            stored = archive.store(upload, kind="member_document", filename=getattr(upload, "name", ""), actor=actor)
        except archive.ArchiveError as exc:
            raise CooperativeError(exc.status, exc.code, str(exc), **exc.extra) from None
        setattr(member, f"{slot}_file", stored)
        member.save(update_fields=[f"{slot}_file", "updated_at"])
        audit("cooperative.member_document_attached", {"member_id": member.id, "member_number": member.number, "slot": slot,
                                                       "file_id": stored.id}, actor=actor, target=member)
        publish(actor, member_id=member.id)
    return member


def member_document(member, slot):
    if slot not in DOCUMENT_SLOTS:
        return None
    return getattr(member, f"{slot}_file", None)


# --- shares ------------------------------------------------------------------------------------------------


def share_totals(movements) -> dict:
    """``{shares, subscribed, paid, outstanding}`` of a member's live movements (Decimal)."""
    shares, subscribed, paid = 0, ZERO, ZERO
    for row in movements:
        if row.voided_at is not None:
            continue
        amount = Decimal(row.amount)
        if row.kind == S.KIND_SUBSCRIPTION:
            subscribed += amount
            shares += row.shares or 0
        elif row.kind == S.KIND_PAYMENT:
            paid += amount
        elif row.kind in (S.KIND_RISTORNO_CAPITAL, S.KIND_REVALUATION):
            subscribed += amount
            paid += amount
        elif row.kind == S.KIND_REFUND:
            subscribed -= amount
            paid -= amount
            shares -= row.shares or 0
    return {"shares": max(shares, 0), "subscribed": quantize(subscribed), "paid": quantize(paid),
            "outstanding": quantize(subscribed - paid)}


def totals_text(totals) -> dict:
    return {"shares": totals["shares"], "subscribed": text(totals["subscribed"]), "paid": text(totals["paid"]),
            "outstanding": text(totals["outstanding"])}


def statute_warnings(subscribed, current) -> list:
    """``share_value_out_of_statute`` (a confirmation) for a subscribed capital outside the statute's
    values; nothing while the statute's values are not set."""
    low, high = current.share_value_min, current.share_value_max
    if (low is not None and subscribed < low) or (high is not None and subscribed > high):
        return [{"code": SHARE_VALUE_OUT_OF_STATUTE, "severity": "warning", "confirm": True, "subscribed": text(subscribed),
                 "share_value_min": text(low), "share_value_max": text(high)}]
    return []


SHARE_KINDS = (S.KIND_SUBSCRIPTION, S.KIND_PAYMENT, S.KIND_REFUND, S.KIND_REVALUATION)


def _movement_snapshot(movement, totals) -> dict:
    return {"movement_id": movement.id, "member_id": movement.member_id, "kind": movement.kind,
            "occurred_on": movement.occurred_on.isoformat(), "shares": movement.shares, "amount": text(movement.amount),
            "voided": movement.voided_at is not None, "totals": totals_text(totals)}


def record_share_movement(member_id, data, *, actor):
    """A movement of the member's shares (module doc): ``(movement, warnings)``."""
    data = data if isinstance(data, dict) else {}
    kind = data.get("kind")
    if kind == S.KIND_RISTORNO_CAPITAL:
        raise CooperativeError(400, "invalid_value", "Il ristorno a capitale nasce dall'approvazione del ristorno.",
                               field="kind")
    kind = parse_choice(kind, "kind", list(SHARE_KINDS))
    occurred_on = parse_day(data.get("occurred_on"), "occurred_on", default=timezone.localdate())
    shares = parse_count(data.get("shares"), "shares")
    amount = parse_amount(data.get("amount"), required=False)
    reference = parse_text(data.get("reference"), "reference", max_length=64)
    notes = parse_text(data.get("notes"), "notes")
    current = require_mode()
    with transaction.atomic():
        member = _locked_member(member_id)
        if occurred_on < member.admission_date:
            raise CooperativeError(400, "invalid_date", "Il movimento segue l'ammissione del socio.", field="occurred_on")
        if kind != S.KIND_REFUND and not member.active_on(occurred_on):
            raise CooperativeError(409, "member_not_active", "Il socio non è attivo a questa data.", member_id=member.id,
                                   member_number=member.number, member_status=member.status)
        movements = list(member.share_movements.select_for_update(of=("self",)).order_by("id"))
        totals = share_totals(movements)
        nominal = current.share_nominal_value
        if kind == S.KIND_SUBSCRIPTION:
            if shares is None and amount is None:
                raise CooperativeError(400, "invalid_value", "Indica le quote sottoscritte o l'importo.", field="shares")
            if nominal is not None:
                if shares is None:
                    count = amount / nominal
                    if count != count.to_integral_value():
                        raise CooperativeError(400, "share_amount_mismatch",
                                               f"L'importo è un multiplo del valore nominale ({text(nominal)} €).",
                                               field="amount", share_nominal_value=text(nominal))
                    shares = int(count)
                expected = quantize(nominal * shares)
                if amount is not None and amount != expected:
                    raise CooperativeError(400, "share_amount_mismatch", "L'importo è quote × valore nominale.", field="amount",
                                           expected=text(expected), share_nominal_value=text(nominal))
                amount = expected
            elif amount is None:
                raise CooperativeError(400, "invalid_value", "Senza valore nominale nello statuto indica l'importo.",
                                       field="amount")
        elif amount is None:
            raise CooperativeError(400, "invalid_value", "Indica l'importo.", field="amount")
        if kind == S.KIND_PAYMENT and amount > totals["outstanding"]:
            raise CooperativeError(409, "share_payment_exceeds_subscribed", "Il versamento supera le quote sottoscritte e "
                                   "non versate.", outstanding=text(totals["outstanding"]), amount=text(amount))
        if kind == S.KIND_REFUND:
            if amount > totals["paid"]:
                raise CooperativeError(409, "share_refund_exceeds_paid", "Il rimborso supera il capitale versato.",
                                       paid=text(totals["paid"]), amount=text(amount))
            if shares is not None and shares > totals["shares"]:
                raise CooperativeError(409, "share_refund_exceeds_paid", "Il rimborso supera le quote del socio.",
                                       shares=totals["shares"])
        sign = Decimal(-1) if kind == S.KIND_REFUND else Decimal(1)
        subscribed_after = totals["subscribed"] + (ZERO if kind == S.KIND_PAYMENT else sign * amount)
        warnings = statute_warnings(subscribed_after, current) if (
            member.status == Member.STATUS_ACTIVE and kind != S.KIND_PAYMENT) else []
        codes, reason = _confirm(data, warnings)
        movement = MemberShareMovement.objects.create(
            member=member, kind=kind, occurred_on=occurred_on, shares=shares, amount=amount, reference=reference,
            notes=notes, warnings=warnings, acknowledged=codes, confirmation_reason=reason, created_by=user_or_none(actor),
        )
        totals = share_totals([*movements, movement])
        audit("cooperative.share_movement_recorded", {**_movement_snapshot(movement, totals), "member_number": member.number,
                                                      "warnings": [warning["code"] for warning in warnings]},
              actor=actor, target=movement)
        publish(actor, member_id=member.id, share_movement_id=movement.id)
    return movement, warnings


def void_share_movement(movement_id, data, *, actor):
    """Void a movement with a reason: never a ristorno's (its ristorno is approved), never a
    subscription the payments would then exceed."""
    data = data if isinstance(data, dict) else {}
    reason = reason_text(data.get("reason"), minimum=3)
    require_mode()
    with transaction.atomic():
        member_id = MemberShareMovement.objects.filter(pk=movement_id).values_list("member_id", flat=True).first()
        if member_id is None:
            raise CooperativeError(404, "not_found", "Movimento non trovato.")
        member = _locked_member(member_id)
        movements = list(member.share_movements.select_for_update(of=("self",)).order_by("id"))
        movement = next(row for row in movements if row.id == movement_id)
        if movement.voided_at is not None:
            raise CooperativeError(409, "movement_voided", "Il movimento è già stornato.", movement_id=movement.id)
        if movement.kind == S.KIND_RISTORNO_CAPITAL:
            raise CooperativeError(409, "share_movement_from_ristorno", "Il movimento nasce da un ristorno approvato.",
                                   movement_id=movement.id)
        before = _movement_snapshot(movement, share_totals(movements))
        movement.voided_at, movement.voided_by, movement.void_reason = timezone.now(), user_or_none(actor), reason
        totals = share_totals(movements)
        if totals["paid"] > totals["subscribed"] or totals["paid"] < 0 or totals["shares"] < 0:
            raise CooperativeError(409, "share_payment_exceeds_subscribed", "Senza questo movimento i versamenti "
                                   "supererebbero le quote sottoscritte.", movement_id=movement.id)
        movement.save(update_fields=["voided_at", "voided_by", "void_reason"])
        audit("cooperative.share_movement_voided", {**_movement_snapshot(movement, totals), "member_number": member.number,
                                                    "reason": reason}, actor=actor, target=movement, before=before)
        publish(actor, member_id=member.id, share_movement_id=movement.id)
    return movement


# --- commitments --------------------------------------------------------------------------------------------


def _commitment_fields(data, commitment, *, creating):
    if creating or "hectares" in data:
        commitment.hectares = parse_decimal(data.get("hectares"), "hectares", places=2, minimum=ZERO,
                                            maximum=Decimal("999999.99"), required=False, exclusive_minimum=True)
    if creating or "expected_kg" in data:
        commitment.expected_kg = parse_decimal(data.get("expected_kg"), "expected_kg", places=3, minimum=ZERO, maximum=MAX_KG,
                                               required=False, exclusive_minimum=True)
    if creating or "obligation" in data:
        commitment.obligation = parse_choice(data.get("obligation"), "obligation", MemberCommitment.OBLIGATION_CHOICES,
                                             default=MemberCommitment.OBLIGATION_ALL)
    if creating or "delivery_mode" in data:
        value = data.get("delivery_mode") or ""
        commitment.delivery_mode = "" if value == "" else parse_choice(value, "delivery_mode", [CONTRIBUTION, SERVICE])
    if creating or "notes" in data:
        commitment.notes = parse_text(data.get("notes"), "notes")


def commitment_snapshot(commitment) -> dict:
    return {"commitment_id": commitment.id, "member_id": commitment.member_id, "campaign_id": commitment.campaign_id,
            "hectares": text(commitment.hectares), "expected_kg": kg_text(commitment.expected_kg),
            "obligation": commitment.obligation, "delivery_mode": commitment.delivery_mode or None}


def save_commitment(data, *, actor, commitment_id=None):
    """A member's commitment of a campaign (create, or ``PATCH`` its fields)."""
    data = data if isinstance(data, dict) else {}
    require_mode()
    with transaction.atomic():
        if commitment_id is None:
            member_id = parse_id(data.get("member_id"), "member_id")
            campaign = campaign_of(data.get("campaign_id"))
            if not Member.objects.filter(pk=member_id).exists():
                raise CooperativeError(400, "invalid_member", "Socio non trovato.", field="member_id")
            member = _locked_member(member_id)
            existing = MemberCommitment.objects.filter(member=member, campaign=campaign).first()
            if existing is not None:
                raise CooperativeError(409, "commitment_exists", "Il socio ha già un impegno per la campagna.",
                                       commitment_id=existing.id)
            commitment = MemberCommitment(member=member, campaign=campaign, created_by=user_or_none(actor))
            _commitment_fields(data, commitment, creating=True)
            before = None
        else:
            unknown = sorted(set(data) - {"hectares", "expected_kg", "obligation", "delivery_mode", "notes"})
            if not data or unknown:
                raise CooperativeError(400, "invalid_value", "Campi modificabili: hectares, expected_kg, obligation, "
                                       "delivery_mode, notes.", fields=unknown)
            member_id = MemberCommitment.objects.filter(pk=commitment_id).values_list("member_id", flat=True).first()
            if member_id is None:
                raise CooperativeError(404, "not_found", "Impegno non trovato.")
            member = _locked_member(member_id)
            commitment = MemberCommitment.objects.select_for_update(of=("self",)).get(pk=commitment_id)
            before = commitment_snapshot(commitment)
            _commitment_fields(data, commitment, creating=False)
        try:
            with transaction.atomic():
                commitment.save()
        except IntegrityError:
            raise CooperativeError(409, "commitment_exists", "Il socio ha già un impegno per la campagna.") from None
        audit("cooperative.commitment_saved", {**commitment_snapshot(commitment), "member_number": member.number,
                                               "created": before is None},
              actor=actor, target=commitment, before=before, after=commitment_snapshot(commitment))
        publish(actor, member_id=member.id, commitment_id=commitment.id)
    return commitment


def contributed(member_ids=None, *, campaign):
    """``{customer id: kg}`` of the live contributions of a campaign."""
    rows = OliveIntake.objects.filter(kind=OliveIntake.KIND_CONTRIBUTION, voided_at__isnull=True, campaign=campaign)
    if member_ids is not None:
        rows = rows.filter(supplier__member__in=member_ids)
    return {row["supplier_id"]: row["kg"] for row in rows.values("supplier_id").annotate(kg=Sum("kg"))}


def commitment_status(commitment, delivered, *, today=None) -> dict:
    """The kg delivered against the kg expected: ``{delivered_kg, shortfall_kg, warnings}``."""
    today = today or timezone.localdate()
    delivered = Decimal(delivered or 0).quantize(GRAM)
    warnings, shortfall = [], None
    if commitment.expected_kg:
        shortfall = max(Decimal(commitment.expected_kg) - delivered, ZERO)
        if shortfall > 0:
            warnings.append({"code": "commitment_shortfall", "severity": "warning", "expected_kg": kg_text(commitment.expected_kg),
                             "delivered_kg": kg_text(delivered), "shortfall_kg": kg_text(shortfall),
                             "final": today > commitment.campaign.end_date})
    return {"delivered_kg": kg_text(delivered), "shortfall_kg": kg_text(shortfall), "warnings": warnings}


# --- deliveries and contributions ------------------------------------------------------------------------


def delivery_default(member, campaign, current) -> str:
    """The member's way of delivering in ``campaign``: its commitment's, else the policy's."""
    mode = (MemberCommitment.objects.filter(member=member, campaign=campaign).values_list("delivery_mode", flat=True).first()
            or "")
    return mode or current.member_delivery_default


def _active_member(customer_id, day):
    """The member of ``customer_id`` active on ``day``: 409 ``not_a_member``, ``member_not_active``."""
    member = member_of(customer_id)
    if member is None:
        raise CooperativeError(409, "not_a_member", "Il fornitore non è socio: il conferimento si registra come acquisto.",
                               customer_id=customer_id)
    if not member.active_on(day):
        raise CooperativeError(409, "member_not_active", "Il socio non è attivo alla data della consegna.",
                               member_id=member.id, member_number=member.number, member_status=member.status,
                               exit_date=member.exit_date.isoformat() if member.exit_date else None, day=day.isoformat())
    return member


def check_contributor(supplier, day):
    """services.purchases.record_intake for a ``contribution`` (the supplier locked): the mode on, the
    supplier an active member on the delivery day."""
    require_mode()
    if supplier is None:
        raise CooperativeError(409, "not_a_member", "Un conferimento ha il socio che conferisce.")
    return _active_member(supplier.id, day)


def set_weighing_delivery(weighing_id, data, *, actor):
    """``POST /cooperative/weighings/{id}/delivery/`` ``{mode}``: before the validation, a member's
    delivery becomes a contribution (account ``own``) or a service (``third_party``)."""
    data = data if isinstance(data, dict) else {}
    mode = parse_choice(data.get("mode"), "mode", [CONTRIBUTION, SERVICE])
    require_mode()
    with transaction.atomic():
        weighing = Weighing.objects.select_for_update(of=("self",)).filter(pk=weighing_id).first()
        if weighing is None:
            raise CooperativeError(404, "not_found", "Pesata non trovata.")
        if weighing.is_validated:
            raise CooperativeError(409, "weighing_validated", "La pesata è già validata: il conferimento si sceglie prima.",
                                   weighing_id=weighing.id)
        if weighing.queue_ticket_id is not None:
            raise CooperativeError(409, "weighing_in_partita", "La pesata è in una partita: toglila dalla coda prima.",
                                   weighing_id=weighing.id, queue_ticket_id=weighing.queue_ticket_id)
        if weighing.customer_id is None:
            raise CooperativeError(409, "not_a_member", "La pesata non ha un cliente socio.", weighing_id=weighing.id)
        credits.lock_customer(weighing.customer_id)
        day = local_day(weighing.occurred_at)
        if mode == CONTRIBUTION:
            member = _active_member(weighing.customer_id, day)
        else:
            member = member_of(weighing.customer_id)
            if member is None:
                raise CooperativeError(409, "not_a_member", "Il cliente non è socio.", customer_id=weighing.customer_id)
        before = {"account": weighing.account, "member_delivery": weighing.member_delivery}
        weighing.member_delivery = mode
        weighing.account = Weighing.ACCOUNT_OWN if mode == CONTRIBUTION else Weighing.ACCOUNT_THIRD_PARTY
        weighing.save(update_fields=["member_delivery", "account"])
        audit("cooperative.weighing_delivery_set", {"weighing_id": weighing.id, "member_id": member.id,
                                                    "member_number": member.number, "mode": mode},
              actor=actor, target=weighing, before=before,
              after={"account": weighing.account, "member_delivery": weighing.member_delivery})
        publish(actor, weighing_id=weighing.id, member_id=member.id)
    return weighing


def on_account_set(weighing, *, actor):
    """services.purchases.set_weighing_account, the weighing locked: a member's weighing set to third party is
    the member's choice of the service; set back to own, its default decides again."""
    member = member_of(weighing.customer_id)
    if member is None:
        return
    if weighing.account == Weighing.ACCOUNT_THIRD_PARTY:
        mode = SERVICE
    elif weighing.member_delivery == SERVICE:
        mode = ""
    else:
        return
    if weighing.member_delivery == mode:
        return
    before = {"member_delivery": weighing.member_delivery}
    weighing.member_delivery = mode
    weighing.save(update_fields=["member_delivery"])
    audit("cooperative.weighing_delivery_set", {"weighing_id": weighing.id, "member_id": member.id,
                                                "member_number": member.number, "mode": mode or None, "source": "account"},
          actor=actor, target=weighing, before=before, after={"member_delivery": mode})


def on_weighing_validating(weighing, *, actor):
    """services.weighings.validate, the weighing locked and not yet validated: a contribution chosen is
    checked (409 ``cooperative_mode_off``, ``not_a_member``, ``member_not_active``); without a choice an
    active member's delivery, in no partita, follows its default of the campaign (it may become
    ``own``). Nothing while the cooperative is off and nothing was chosen."""
    current = policy()
    explicit = weighing.member_delivery
    if not is_on(current):
        if explicit == CONTRIBUTION:
            require_mode(current)
        return None
    if weighing.customer_id is None or explicit == SERVICE:
        return None
    day = local_day(weighing.occurred_at)
    if explicit == CONTRIBUTION:
        return _active_member(weighing.customer_id, day)
    member = member_of(weighing.customer_id)
    if member is None or not member.active_on(day) or weighing.queue_ticket_id is not None:
        return None
    if weighing.account == Weighing.ACCOUNT_OWN:
        return member
    if delivery_default(member, Campaign.for_date(day), current) != CONTRIBUTION:
        return None
    weighing.account = Weighing.ACCOUNT_OWN
    weighing.save(update_fields=["account"])
    audit("cooperative.delivery_defaulted", {"weighing_id": weighing.id, "member_id": member.id,
                                             "member_number": member.number, "mode": CONTRIBUTION},
          actor=actor, target=weighing)
    return member


def intake_kind(weighing):
    """The kind of the intake of a validated own weighing: ``contribution`` for an active member's
    contribution (chosen, or by its default), else None (WH-P's purchase or own harvest)."""
    current = policy()
    if not is_on(current) or weighing.customer_id is None:
        return None
    if weighing.member_delivery == CONTRIBUTION:
        return OliveIntake.KIND_CONTRIBUTION
    if weighing.member_delivery == SERVICE:
        return None
    day = local_day(weighing.occurred_at)
    member = member_of(weighing.customer_id)
    if member is None or not member.active_on(day):
        return None
    if delivery_default(member, Campaign.for_date(day), current) == CONTRIBUTION:
        return OliveIntake.KIND_CONTRIBUTION
    return None


def delivery_preview(weighing) -> dict | None:
    """What the validation will make of a member's weighing (the domain review's condition on the API-only
    choice: the office sees it, read only, before validating; the default changes the SIAN code):
    ``{mode, source, member_number, sian}`` with ``mode`` ``contribution`` (A1), ``service`` (T0A/T0B) or
    ``purchase`` (an own weighing of a member whose default is the service: WH-P's A1 of a purchase) and
    ``source`` ``chosen`` (``set_weighing_delivery``), ``commitment`` or ``policy``; None for a weighing that
    is not a member's, while the cooperative is off, or once validated (what it became is on the weighing)."""
    current = policy()
    if not is_on(current) or weighing.customer_id is None or weighing.is_validated:
        return None
    member = member_of(weighing.customer_id)
    if member is None:
        return None
    day = local_day(weighing.occurred_at)
    base = {"member_number": member.number, "member_active": member.active_on(day)}
    explicit = weighing.member_delivery
    if explicit:
        mode, source = explicit, "chosen"
    elif not member.active_on(day) or weighing.queue_ticket_id is not None:
        mode, source = (SERVICE if weighing.account == Weighing.ACCOUNT_THIRD_PARTY else "purchase"), "policy"
    else:
        committed = (MemberCommitment.objects.filter(member=member, campaign=Campaign.for_date(day))
                     .values_list("delivery_mode", flat=True).first() or "")
        default = committed or current.member_delivery_default
        source = "commitment" if committed else "policy"
        if default == CONTRIBUTION:
            mode = CONTRIBUTION
        else:
            mode = SERVICE if weighing.account == Weighing.ACCOUNT_THIRD_PARTY else "purchase"
    sian = {CONTRIBUTION: "A1", SERVICE: "T0A/T0B", "purchase": "A1"}[mode]
    return {**base, "mode": mode, "source": source, "sian": sian}


def record_contribution(data, *, actor):
    """``POST /cooperative/contributions/`` ``{weighing_id}``: a validated own weighing of an active
    member becomes a contribution: its intake recorded, or its open purchase turned into one (409
    ``intake_not_convertible`` once priced, paid, invoiced or documented)."""
    from . import purchases

    data = data if isinstance(data, dict) else {}
    weighing_id = parse_id(data.get("weighing_id"), "weighing_id")
    require_mode()
    with transaction.atomic():
        weighing = Weighing.objects.select_for_update(of=("self",)).filter(pk=weighing_id).first()
        if weighing is None:
            raise CooperativeError(404, "not_found", "Pesata non trovata.")
        if weighing.account != Weighing.ACCOUNT_OWN:
            raise CooperativeError(409, "weighing_not_own", "La pesata è conto terzi: un servizio, non un conferimento.",
                                   weighing_id=weighing.id)
        if not weighing.is_validated:
            raise CooperativeError(409, "weighing_not_validated", "La pesata non è validata.", weighing_id=weighing.id)
        if weighing.customer_id is None:
            raise CooperativeError(409, "not_a_member", "Olive proprie: nessun socio conferisce.", weighing_id=weighing.id)
        supplier = credits.lock_customer(weighing.customer_id)
        member = _active_member(supplier.id, local_day(weighing.occurred_at))
        intake = OliveIntake.objects.select_for_update(of=("self",)).filter(weighing=weighing, voided_at__isnull=True).first()
        if weighing.member_delivery != CONTRIBUTION:
            weighing.member_delivery = CONTRIBUTION
            weighing.save(update_fields=["member_delivery"])
        if intake is None:
            intake = purchases.record_intake(weighing.id, actor=actor, kind=OliveIntake.KIND_CONTRIBUTION)
            converted = False
        elif intake.kind == OliveIntake.KIND_CONTRIBUTION:
            return intake
        else:
            _check_convertible(intake)
            day = local_day(intake.received_at)
            before = purchases.intake_snapshot(intake)
            warnings = purchases.fascicolo_warnings(OliveIntake.KIND_CONTRIBUTION, supplier, day) + \
                purchases.trader_warnings(weighing, supplier) + contribution_warnings(member)
            codes = {warning["code"] for warning in warnings}
            intake.kind, intake.contract, intake.warnings = OliveIntake.KIND_CONTRIBUTION, None, warnings
            intake.acknowledged = [code for code in (intake.acknowledged or []) if code in codes]
            intake.save(update_fields=["kind", "contract", "warnings", "acknowledged"])
            audit("purchase.intake_updated", {"intake_id": intake.id, "fields": ["kind"], "warnings": sorted(codes)},
                  actor=actor, target=intake, before=before, after=purchases.intake_snapshot(intake))
            converted = True
        audit("cooperative.contribution_recorded", {"intake_id": intake.id, "weighing_id": weighing.id, "member_id": member.id,
                                                    "member_number": member.number, "kg": kg_text(intake.kg),
                                                    "converted": converted}, actor=actor, target=intake)
        publish(actor, intake_id=intake.id, member_id=member.id)
    return intake


def _check_convertible(intake):
    from .purchases import live_allocations, live_self_invoice_lines

    if intake.kind != OliveIntake.KIND_PURCHASE:
        raise CooperativeError(409, "intake_not_convertible", "Olive proprie: nessun socio conferisce.", intake_id=intake.id)
    busy = (intake.price_status != OliveIntake.PRICE_OPEN or live_allocations(intake) > 0
            or live_self_invoice_lines(olive_intake=intake).exists()
            or intake.document_links.filter(document__voided_at__isnull=True).exists())
    if busy:
        raise CooperativeError(409, "intake_not_convertible", "L'acquisto è già valorizzato, pagato o fatturato: stornalo "
                               "e registra il conferimento.", intake_id=intake.id, price_status=intake.price_status)


def contributions(*, campaign, member_id=None):
    queryset = (OliveIntake.objects.filter(kind=OliveIntake.KIND_CONTRIBUTION, campaign=campaign)
                .select_related("weighing__receipt", "supplier__member", "campaign"))
    if member_id is not None:
        queryset = queryset.filter(supplier__member__id=member_id)
    return queryset.order_by("-received_at", "-id")


# --- prevalence --------------------------------------------------------------------------------------------


def _ratio(part, total):
    if total is None or total <= 0 or part is None:
        return None
    return (Decimal(part) / Decimal(total)).quantize(Decimal("0.0001"))


def _percent(ratio):
    return None if ratio is None else str((ratio * 100).quantize(Decimal("0.1")))


def _services_exchange(start, end, member_customers):
    """``(members, total)``: the taxable of the services (the conto terzi partite, their charges closed) of
    the financial year, the members' and everybody's."""
    from . import pricing

    vat, catalog, config = pricing.VatContext(eager=True), pricing.PriceCatalog(), AppConfiguration.get_current()
    tickets = (QueueTicket.objects.filter(account=QueueTicket.ACCOUNT_THIRD_PARTY, charges_closed_at__isnull=False,
                                          created_at__gte=day_start(start), created_at__lt=day_start(end + timedelta(days=1)))
               .select_related("campaign", "customer").prefetch_related("weighings", "charges__item"))
    members, total = ZERO, ZERO
    for ticket in tickets:
        amount = pricing.taxable_total(ticket, vat=vat, catalog=catalog, config=config)
        if not amount:
            continue
        total += amount
        if ticket.customer_id in member_customers:
            members += amount
    return quantize(members), quantize(total)


def prevalence(campaign=None, *, year=None, current=None) -> dict:
    """The mutual prevalence of a financial year (§2.2 point 7, domain review M-4; arts. 2512-2513 c.c. not
    read: information only): the year (``social_year_start_month``) that holds ``campaign``'s start, or
    starts in ``year``.

    - **Goods**: the kg contributed by the members over the olives acquired and produced (contributions,
      purchases and the own harvest), and their value (the approved plans' lines of the contributions of
      the year) over the value acquired (the purchases of olives and bulk oil; the own harvest has none);
    - **services**: the taxable of the members' conto terzi partite over all of them;
    - with both exchanges, their **weighted mean** on the values: (members' value + members' services) /
      (value acquired + services).

    ``prevalence_below_threshold`` under ``prevalence_warning_ratio``: on the weighted mean when there is one,
    else on the goods only when the kg **and** the value are below it (the value missing, the kg alone),
    else on the services."""
    current = current or policy()
    if year is not None:
        start, end = social_year(date(int(year), current.social_year_start_month or 7, 1), current)
    else:
        campaign = campaign or Campaign.current()
        start, end = social_year(campaign.start_date, current)
    after = day_start(end + timedelta(days=1))
    intakes = OliveIntake.objects.filter(voided_at__isnull=True, received_at__gte=day_start(start), received_at__lt=after)

    def kg_of(kind):
        return intakes.filter(kind=kind).aggregate(kg=Sum("kg"))["kg"] or ZERO

    members_kg, purchases_kg, own_kg = (kg_of(OliveIntake.KIND_CONTRIBUTION), kg_of(OliveIntake.KIND_PURCHASE),
                                        kg_of(OliveIntake.KIND_OWN_HARVEST))
    members_value = quantize(SettlementLine.objects.filter(
        plan__status=SettlementPlan.STATUS_APPROVED, intake__in=intakes.filter(kind=OliveIntake.KIND_CONTRIBUTION))
        .aggregate(total=Sum("value"))["total"] or ZERO)
    purchases_value = quantize((intakes.filter(kind=OliveIntake.KIND_PURCHASE, amount__isnull=False)
                             .aggregate(total=Sum("amount"))["total"] or ZERO)
                            + (OilPurchase.objects.filter(voided_at__isnull=True, amount__isnull=False,
                                                          purchased_at__gte=day_start(start), purchased_at__lt=after)
                               .aggregate(total=Sum("amount"))["total"] or ZERO))
    member_customers = set(Member.objects.values_list("customer_id", flat=True))
    services_members, services_total = _services_exchange(start, end, member_customers)
    kg_ratio = _ratio(members_kg, members_kg + purchases_kg + own_kg)
    value_ratio = _ratio(members_value, members_value + purchases_value) if members_value > 0 else None
    services_ratio = _ratio(services_members, services_total)
    goods_total = members_value + purchases_value
    weighted = (_ratio(members_value + services_members, goods_total + services_total)
                if goods_total > 0 and services_total > 0 else None)
    threshold = Decimal(current.prevalence_warning_ratio)
    warnings = []

    def below(basis, ratio, **extra):
        warnings.append({"code": "prevalence_below_threshold", "severity": "info", "basis": basis,
                         "ratio_percent": _percent(ratio), "threshold_percent": _percent(threshold), **extra})

    if weighted is not None:
        if weighted < threshold:
            below("weighted", weighted)
    elif kg_ratio is not None or value_ratio is not None:
        kg_below = kg_ratio is None or kg_ratio < threshold
        value_below = value_ratio is None or value_ratio < threshold
        if kg_below and value_below:
            below("goods", min(ratio for ratio in (kg_ratio, value_ratio) if ratio is not None),
                  kg_ratio_percent=_percent(kg_ratio), value_ratio_percent=_percent(value_ratio))
    elif services_ratio is not None and services_ratio < threshold:
        below("services", services_ratio)
    label = campaign.label if campaign is not None else None
    return {
        "campaign_id": campaign.id if campaign is not None else None, "campaign": label,
        "period_start": start.isoformat(), "period_end": end.isoformat(),
        "members_kg": kg_text(members_kg), "purchases_kg": kg_text(purchases_kg), "own_kg": kg_text(own_kg),
        "kg_ratio_percent": _percent(kg_ratio),
        "members_value": text(members_value), "purchases_value": text(purchases_value),
        "value_ratio_percent": _percent(value_ratio),
        "services_members": text(services_members), "services_total": text(services_total),
        "services_ratio_percent": _percent(services_ratio), "weighted_ratio_percent": _percent(weighted),
        "threshold_percent": _percent(threshold), "warnings": warnings,
    }


def members_queryset():
    return Member.objects.select_related("customer").prefetch_related("share_movements")


def search_members(queryset, term):
    term = (term or "").strip()
    if not term:
        return queryset
    query = Q(customer__full_name__icontains=term) | Q(customer__customer_number__iexact=term)
    if term.isdigit():
        query |= Q(number=int(term))
    return queryset.filter(query)


def customer_label(customer: Customer) -> dict:
    """The member's customer as the ADMINS' pages show it (never in the audit nor in events)."""
    return {"id": customer.id, "customer_number": customer.customer_number, "full_name": customer.full_name,
            "vat_regime": customer.vat_regime, "country_code": customer.country_code}
