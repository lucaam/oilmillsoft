"""WH-C, the cooperative: the members' book and shares, the commitments, the contributions, the
settlements with their advances, the ristorni, the mutual prevalence (docs/specs/parere-ondata-h.md §2).
The logic is in services.cooperative and services.cooperative_settlement.

Included by config/urls.py under /api/v1/ before the router (FEATURE_URL_MODULES). Permissions are
declarative (oilmill.permissions): ``cooperative.members`` and ``cooperative.settlement`` (ADMINS, also to
read: the members' book and the settlements hold personal and economic data, never in the portal, the
events or the audit); the members' deliveries and contributions ``purchases.write`` (STAFF: they are
WH-P's olive intakes); the overview STAFF. Tablet, forklift, viewer and anonymous users get 403 (401
without a session). Errors ``{detail, code, ...}``: 400 validation, 404, 409 rules and confirmations
(``confirmation_required`` with ``warnings``; ``acknowledge`` with their codes and a ``reason`` confirms).
Decimals are strings (kg 3 decimals, oil 2, prices 4, amounts 2). The writes accept ``Idempotency-Key``.
Every write needs ``cooperative_mode=on`` (409 ``cooperative_mode_off``).

- ``admin-policy/cooperative/`` GET (STAFF), PATCH (ADMINS, ``cooperative.policy``);
- ``cooperative/overview/`` GET (STAFF): the mode and the defaults, the campaigns;
- ``cooperative/members/`` GET (``status``, ``search``), POST (the admission); ``{id}/`` GET, PATCH;
  ``{id}/exit/``, ``{id}/shares/`` POST; ``{id}/documents/{application|admission|exit}/`` GET
  (``no-store``), POST (multipart ``file``); ``cooperative/share-movements/{id}/void/`` POST;
- ``cooperative/commitments/`` GET (``campaign_id``, ``member_id``), POST; ``{id}/`` PATCH;
- ``cooperative/weighings/{id}/delivery/`` POST ``{mode}`` and ``cooperative/contributions/`` GET
  (``campaign_id``, ``member_id``), POST ``{weighing_id}`` (``purchases.write``; ``settled_value`` only for the
  holders of ``cooperative.settlement``, code review M4);
- ``cooperative/prevalence/`` GET (``campaign_id``);
- ``cooperative/plans/`` GET (``campaign_id``), POST; ``{id}/`` GET, PATCH, DELETE; ``{id}/compute/``,
  ``{id}/approve/``, ``{id}/adjustment/`` POST;
- ``cooperative/advances/`` POST; ``cooperative/settlements/`` GET (``campaign_id``, ``member_id``,
  ``kind``, ``include_voided``); ``{id}/`` GET; ``{id}/void/``, ``{id}/pay/``, ``{id}/member-invoice/`` POST;
- ``cooperative/payments/{id}/member-invoice/`` POST ``{member_vat_rate?}``: the invoice on the member's behalf of a
  payment recorded without it (domain review M-2);
- ``cooperative/members/{id}/statement/`` GET (``campaign_id``; ``output=pdf``), ``no-store``;
- ``cooperative/ristorni/`` GET (``campaign_id``), POST; ``{id}/`` GET, DELETE; ``{id}/allocate/``,
  ``{id}/approve/`` POST.

The payments are WH-P's ``supplier-payments/`` too, with ``allocations: [{member_settlement_id, amount}]`` (only for the
holders of ``cooperative.settlement``: the office's payables, payments and automatic allocation leave them out, code
review M2), and ``purchases/weighings/{id}/checks/`` says what the validation makes of a member's weighing.
"""

import json

from django.db.models import Sum
from django.http import HttpResponse
from django.urls import path
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import (
    AdminPolicy,
    Campaign,
    EInvoice,
    EInvoiceLine,
    Member,
    MemberCommitment,
    MemberSettlement,
    Ristorno,
    SettlementLine,
    SettlementPlan,
)
from ..pagination import StandardPagination
from ..permissions import STAFF, capability, has_capability, roles_required
from ..services import cooperative, cooperative_settlement, purchases
from ..services.purchases import PurchaseError, kg_text, price_text, text
from .archive import ProtectedFileView, no_store
from .policy_sections import section_view

MEMBERS = capability("cooperative.members")
SETTLEMENT = capability("cooperative.settlement")
DELIVERIES = capability("purchases.write")
STAFF_READ = roles_required(*STAFF)
JSON_FIELDS = frozenset({"pools", "allocations", "acknowledge"})


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _iso(value):
    return timezone.localtime(value).isoformat() if value else None


def _day(value):
    return value.isoformat() if value else None


def _body(request):
    data = request.data
    if hasattr(data, "getlist"):
        body = {}
        for key in data.keys():
            if key == "file":
                continue
            value = data.get(key)
            if key in JSON_FIELDS and isinstance(value, str):
                try:
                    value = json.loads(value)
                except ValueError:
                    pass
            body[key] = value
        return body
    return data if isinstance(data, dict) else {}


def _int_param(request, name):
    value = request.query_params.get(name)
    if value in (None, ""):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        raise PurchaseError(400, "invalid_parameter", f"Parametro non valido: {name}.", field=name) from None


def _flag(request, name):
    return (request.query_params.get(name) or "").strip().lower() in {"1", "true", "yes", "on"}


def _campaign(request):
    return cooperative.campaign_of(_int_param(request, "campaign_id"))


def _paginate(view, request, queryset, serialize):
    paginator = StandardPagination()
    page = paginator.paginate_queryset(queryset, request, view=view)
    return paginator.get_paginated_response([serialize(row) for row in page])


def _file(protected):
    if protected is None:
        return None
    return {"id": protected.id, "filename": protected.filename, "content_type": protected.content_type,
            "size_bytes": protected.size_bytes}


def _campaign_payload(campaign):
    return {"id": campaign.id, "label": campaign.label, "start_date": _day(campaign.start_date),
            "end_date": _day(campaign.end_date)}


def _member_ref(member):
    """A member as the ADMINS' pages show it next to a row (never in the audit nor in events)."""
    if member is None:
        return None
    return {"id": member.id, "number": member.number, "full_name": member.customer.full_name,
            "customer_id": member.customer_id, "status": member.status}


# --- payloads ----------------------------------------------------------------------------------------------


def movement_payload(movement):
    allocation = getattr(movement, "ristorno_allocation", None)
    return {"id": movement.id, "kind": movement.kind, "occurred_on": _day(movement.occurred_on), "shares": movement.shares,
            "amount": text(movement.amount), "reference": movement.reference, "notes": movement.notes,
            "warnings": movement.warnings, "acknowledged": movement.acknowledged,
            "confirmation_reason": movement.confirmation_reason,
            "ristorno_id": allocation.ristorno_id if allocation is not None else None,
            "voided_at": _iso(movement.voided_at), "void_reason": movement.void_reason, "created_at": _iso(movement.created_at)}


def member_payload(member, *, detail=False, warnings=None):
    movements = list(member.share_movements.all())
    data = {
        "id": member.id, "number": member.number, "category": member.category, "status": member.status,
        "customer": cooperative.customer_label(member.customer), "application_date": _day(member.application_date),
        "admission_date": _day(member.admission_date), "admission_resolution": member.admission_resolution,
        "admission_resolution_date": _day(member.admission_resolution_date), "exit_date": _day(member.exit_date),
        "exit_cause": member.exit_cause, "exit_resolution": member.exit_resolution,
        "exit_resolution_date": _day(member.exit_resolution_date), "notes": member.notes,
        "files": {slot: _file(cooperative.member_document(member, slot)) for slot in cooperative.DOCUMENT_SLOTS},
        "shares": cooperative.totals_text(cooperative.share_totals(movements)),
        "is_active_today": member.active_on(timezone.localdate()), "created_at": _iso(member.created_at),
        # the 12.50 % on the ristorni to capital: confirmed by the user (null until then), the data's proposal
        "withholding_eligible": member.withholding_eligible,
        "withholding_proposal": cooperative.withholding_proposal(member),
    }
    if detail:
        data["share_movements"] = [movement_payload(row) for row in sorted(movements, key=lambda row: (row.occurred_on, row.id))]
        data["commitments"] = [commitment_payload(row) for row in member.commitments.select_related("campaign", "member__customer")
                               .order_by("-campaign__start_date")]
    if warnings is not None:
        data["result_warnings"] = warnings
    return data


def _members():
    return Member.objects.select_related("customer", "application_file", "admission_file", "exit_file").prefetch_related(
        "share_movements__ristorno_allocation")


def commitment_payload(commitment, delivered=None):
    if delivered is None:
        delivered = cooperative.contributed([commitment.member_id], campaign=commitment.campaign).get(commitment.member.customer_id)
    current = AdminPolicy.get_current()
    return {"id": commitment.id, "member": _member_ref(commitment.member), "campaign": _campaign_payload(commitment.campaign),
            "hectares": text(commitment.hectares), "expected_kg": kg_text(commitment.expected_kg),
            "obligation": commitment.obligation, "delivery_mode": commitment.delivery_mode or None,
            "effective_delivery_mode": commitment.delivery_mode or current.member_delivery_default, "notes": commitment.notes,
            **cooperative.commitment_status(commitment, delivered)}


def contribution_payload(intake, *, values=None, show_value=True):
    weighing = intake.weighing
    receipt = getattr(weighing, "receipt", None)
    member = getattr(intake.supplier, "member", None) if intake.supplier_id else None
    return {"id": intake.id, "weighing_id": intake.weighing_id, "member": _member_ref(member),
            "campaign": intake.campaign.label, "kg": kg_text(intake.kg), "received_at": _iso(intake.received_at),
            "receipt_number": receipt.number if receipt else None, "queue_ticket_id": weighing.queue_ticket_id,
            "is_organic": weighing.is_organic, "certification": weighing.certification, "warnings": intake.warnings,
            "acknowledged": intake.acknowledged, "pending_confirmations": purchases.pending_confirmations(intake),
            "sian_key": intake.sian_key, "voided_at": _iso(intake.voided_at), "void_reason": intake.void_reason,
            # code review M4: what a contribution was settled at is the settlement's (the ADMINS')
            **({"settled_value": text((values or {}).get(intake.id))} if show_value else {})}


def pool_payload(pool):
    return {"id": pool.id, "name": pool.name, "category": pool.category or None, "is_organic": pool.is_organic,
            "certification": pool.certification or None, "method": pool.method, "unit_price": price_text(pool.unit_price),
            "quality_grid": pool.quality_grid}


def line_payload(line):
    return {"id": line.id, "pool_id": line.pool_id, "member": _member_ref(line.member), "intake_id": line.intake_id,
            "received_at": _iso(line.intake.received_at), "kg": kg_text(line.kg), "oil_kg": text(line.oil_kg),
            "yield_percent": text(line.yield_percent), "category": line.category or None, "analysis_id": line.analysis_id,
            "coefficient": str(line.coefficient) if line.coefficient is not None else None,
            "unit_price": price_text(line.unit_price), "gross_value": text(line.gross_value),
            "base_value": text(line.base_value), "value": text(line.value), "warnings": line.warnings}


def plan_payload(plan, *, result=None):
    lines = list(SettlementLine.objects.filter(plan=plan).select_related("member__customer", "intake").order_by(
        "member__number", "intake_id"))
    members, objects = {}, {}
    for line in lines:
        entry = members.setdefault(line.member_id, {"member": _member_ref(line.member), "kg": 0, "value": 0})
        objects[line.member_id] = line.member
        entry["kg"] += line.kg
        entry["value"] += line.value
    for member_id, entry in members.items():
        advances = cooperative_settlement.live_advances(objects[member_id], plan.campaign) \
            if plan.kind == SettlementPlan.KIND_REGULAR else 0
        entry["advances"] = text(advances)
        entry["balance"] = text(entry["value"] - advances)
        entry["kg"], entry["value"] = kg_text(entry["kg"]), text(entry["value"])
    data = {
        "id": plan.id, "campaign": _campaign_payload(plan.campaign), "kind": plan.kind, "adjusts_id": plan.adjusts_id,
        "name": plan.name, "status": plan.status, "notes": plan.notes, "computed_at": _iso(plan.computed_at),
        "approved_at": _iso(plan.approved_at), "warnings": plan.warnings, "acknowledged": plan.acknowledged,
        "confirmation_reason": plan.confirmation_reason, "pools": [pool_payload(pool) for pool in plan.pools.order_by("id")],
        "lines": [line_payload(line) for line in lines], "members": [members[key] for key in sorted(
            members, key=lambda key: members[key]["member"]["number"])],
        "total_kg": kg_text(sum((line.kg for line in lines), 0)), "total_value": text(sum((line.value for line in lines), 0)),
        "adjustment_ids": list(plan.adjustments.order_by("id").values_list("id", flat=True)),
        "created_at": _iso(plan.created_at),
    }
    if result is not None:
        data["result"] = result
    return data


def _plans():
    return SettlementPlan.objects.select_related("campaign", "adjusts")


def settlement_payload(settlement, *, warnings=None, today=None):
    allocations = list(settlement.allocations.select_related("payment").order_by("id"))
    invoices = {line.member_allocation_id: line.einvoice for line in EInvoiceLine.objects.filter(
        member_allocation__in=allocations).exclude(einvoice__status=EInvoice.STATUS_DISCARDED).select_related("einvoice__series")}
    data = {
        "id": settlement.id, "kind": settlement.kind, "member": _member_ref(settlement.member),
        "campaign": settlement.campaign.label, "plan_id": settlement.plan_id,
        "ristorno_id": settlement.ristorno_allocation.ristorno_id if settlement.ristorno_allocation_id else None,
        "basis": settlement.basis or None, "rate_per_kg": price_text(settlement.rate_per_kg), "kg": kg_text(settlement.kg),
        "amount": text(settlement.amount), "estimate_value": text(settlement.estimate_value), "due_on": _day(settlement.due_on),
        "warnings": settlement.warnings, "acknowledged": settlement.acknowledged,
        "confirmation_reason": settlement.confirmation_reason, "member_document_id": settlement.member_document_id,
        # the VAT of the price (member_price_vat_mode, to be verified): frozen at the first payment that resolves it
        "vat_mode": settlement.vat_mode, "vat_rate": text(settlement.vat_rate),
        "taxable_amount": text(settlement.taxable_amount), "payable_amount": text(settlement.payable_amount),
        "nature": cooperative_settlement.nature_of(settlement),
        "payable": cooperative_settlement.member_payable(settlement, today=today),
        "payments": [{"supplier_payment_id": row.payment_id, "paid_on": _day(row.payment.paid_on), "amount": text(row.amount),
                      "method": row.payment.method, "voided": row.payment.voided_at is not None,
                      "member_document_id": row.member_document_id,
                      "einvoice_id": invoices[row.id].id if row.id in invoices else None,
                      "einvoice_status": invoices[row.id].status if row.id in invoices else None,
                      "einvoice_number": (f"{invoices[row.id].series.code}/{invoices[row.id].number}"
                                          if row.id in invoices and invoices[row.id].number else None)}
                     for row in allocations],
        "voided_at": _iso(settlement.voided_at), "void_reason": settlement.void_reason, "created_at": _iso(settlement.created_at),
    }
    if warnings is not None:
        data["result_warnings"] = warnings
    return data


def _settlements():
    return MemberSettlement.objects.select_related("member__customer", "campaign", "ristorno_allocation__ristorno")


def ristorno_payload(ristorno, *, warnings=None):
    allocations = list(ristorno.allocations.select_related("member__customer", "settlement").order_by("member__number"))
    return {
        "id": ristorno.id, "campaign": _campaign_payload(ristorno.campaign), "resolution_date": _day(ristorno.resolution_date),
        "resolution_ref": ristorno.resolution_ref, "total_amount": text(ristorno.total_amount), "basis": ristorno.basis,
        "capital_percent": text(ristorno.capital_percent), "status": ristorno.status, "withholding": ristorno.withholding,
        "approved_at": _iso(ristorno.approved_at), "notes": ristorno.notes,
        # domain review B-1: the financial year's, not the resolution's
        "legal_note": cooperative_settlement.ristorno_legal_note(ristorno),
        "allocated": text(sum((row.amount for row in allocations), 0)),
        "allocations": [{"id": row.id, "member": _member_ref(row.member), "basis_amount": kg_text(row.basis_amount),
                         "amount": text(row.amount), "capital_amount": text(row.capital_amount),
                         "cash_amount": text(row.cash_amount), "withholding_amount": text(row.withholding_amount),
                         "share_movement_id": row.share_movement_id,
                         "settlement_id": getattr(getattr(row, "settlement", None), "id", None)} for row in allocations],
        **({"result_warnings": warnings} if warnings is not None else {}),
    }


def _one(queryset, pk, what):
    row = queryset.filter(pk=pk).first()
    if row is None:
        raise PurchaseError(404, "not_found", f"{what} non trovato.")
    return row


# --- overview -----------------------------------------------------------------------------------------------


class OverviewView(APIView):
    """GET (STAFF): the cooperative's mode and defaults, the current campaign and the ones with data."""

    permission_classes = [STAFF_READ]

    def get(self, request):
        current = AdminPolicy.get_current()
        campaign = Campaign.current()
        return Response({
            "cooperative_mode": current.cooperative_mode, "enabled": cooperative.is_on(current),
            "member_delivery_default": current.member_delivery_default, "member_invoice_mode": current.member_invoice_mode,
            "advance_max_ratio": str(current.advance_max_ratio), "ristorno_withholding": current.ristorno_withholding,
            "share_nominal_value": text(current.share_nominal_value), "share_value_min": text(current.share_value_min),
            "share_value_max": text(current.share_value_max), "member_price_vat_mode": current.member_price_vat_mode,
            "cooperative_vat_regime": current.cooperative_vat_regime,
            "social_year_start_month": current.social_year_start_month, "campaign": _campaign_payload(campaign),
            "campaigns": [_campaign_payload(row) for row in Campaign.objects.order_by("-start_date")[:10]],
        })


# --- members, shares, commitments ---------------------------------------------------------------------------


class MembersView(APIView):
    """GET (``cooperative.members``) the book; POST the admission of a customer."""

    permission_classes = [MEMBERS]

    def get(self, request):
        queryset = _members()
        state = request.query_params.get("status")
        if state:
            queryset = queryset.filter(status=state)
        queryset = cooperative.search_members(queryset, request.query_params.get("search"))
        return _paginate(self, request, queryset.order_by("number"), member_payload)

    @idempotent(projection=("id", "number", "status"))
    def post(self, request):
        try:
            member, warnings = cooperative.admit_member(_body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(member_payload(_members().get(pk=member.pk), detail=True, warnings=warnings),
                        status=status.HTTP_201_CREATED)


class MemberDetailView(APIView):
    permission_classes = [MEMBERS]

    def get(self, request, pk):
        try:
            return Response(member_payload(_one(_members(), pk, "Socio"), detail=True))
        except PurchaseError as exc:
            return _error(exc)

    @idempotent(projection=("id", "number", "status"))
    def patch(self, request, pk):
        try:
            cooperative.update_member(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(member_payload(_members().get(pk=pk), detail=True))


class MemberExitView(APIView):
    """POST (``cooperative.members``): ``{status, exit_date, exit_cause, exit_resolution?, exit_resolution_date?}``."""

    permission_classes = [MEMBERS]

    @idempotent(projection=("id", "number", "status"))
    def post(self, request, pk):
        try:
            cooperative.exit_member(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(member_payload(_members().get(pk=pk), detail=True))


class MemberSharesView(APIView):
    """POST (``cooperative.members``): ``{kind, occurred_on?, shares?, amount?, reference?, acknowledge?, reason?}``."""

    permission_classes = [MEMBERS]

    @idempotent(projection=("id", "number", "status"))
    def post(self, request, pk):
        try:
            _movement, warnings = cooperative.record_share_movement(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(member_payload(_members().get(pk=pk), detail=True, warnings=warnings), status=status.HTTP_201_CREATED)


class ShareMovementVoidView(APIView):
    permission_classes = [MEMBERS]

    @idempotent(projection=("id", "number", "status"))
    def post(self, request, pk):
        try:
            movement = cooperative.void_share_movement(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(member_payload(_members().get(pk=movement.member_id), detail=True))


class MemberDocumentView(ProtectedFileView):
    """GET (``cooperative.members``, ``no-store``): a file of the book; POST (multipart ``file``)."""

    permission_classes = [MEMBERS]

    def get_file(self, request, pk=None, slot=None, **kwargs):
        member = Member.objects.select_related("application_file", "admission_file", "exit_file").filter(pk=pk).first()
        return cooperative.member_document(member, slot) if member is not None else None

    def post(self, request, pk, slot):
        files = getattr(request, "FILES", None)
        try:
            cooperative.attach_member_document(pk, slot, files.get("file") if files else None, actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(member_payload(_members().get(pk=pk), detail=True), status=status.HTTP_201_CREATED)


class MemberStatementView(APIView):
    """GET (``cooperative.settlement``, ``no-store``): the member's statement of ``campaign_id`` (JSON, or
    ``output=pdf``: DRF keeps ``format`` for its renderers)."""

    permission_classes = [SETTLEMENT]

    def get(self, request, pk):
        try:
            member = _one(Member.objects.select_related("customer"), pk, "Socio")
            campaign = _campaign(request)
        except PurchaseError as exc:
            return no_store(_error(exc))
        if (request.query_params.get("output") or "").lower() == "pdf":
            response = HttpResponse(cooperative_settlement.statement_pdf(member, campaign), content_type="application/pdf")
            response["Content-Disposition"] = (f'attachment; filename="prospetto-socio-{member.number}-'
                                               f'{campaign.label.replace("/", "-")}.pdf"')
            response["X-Content-Type-Options"] = "nosniff"
            return no_store(response)
        return no_store(Response(cooperative_settlement.statement(member, campaign)))


class CommitmentsView(APIView):
    permission_classes = [MEMBERS]

    def get(self, request):
        try:
            campaign = _campaign(request)
            member_id = _int_param(request, "member_id")
        except PurchaseError as exc:
            return _error(exc)
        queryset = MemberCommitment.objects.filter(campaign=campaign).select_related("member__customer", "campaign")
        if member_id:
            queryset = queryset.filter(member_id=member_id)
        delivered = cooperative.contributed(campaign=campaign)
        return Response({"campaign": _campaign_payload(campaign), "results": [
            commitment_payload(row, delivered.get(row.member.customer_id, 0)) for row in queryset.order_by("member__number")]})

    @idempotent(projection=("id",))
    def post(self, request):
        try:
            commitment = cooperative.save_commitment(_body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        commitment = MemberCommitment.objects.select_related("member__customer", "campaign").get(pk=commitment.pk)
        return Response(commitment_payload(commitment), status=status.HTTP_201_CREATED)


class CommitmentDetailView(APIView):
    permission_classes = [MEMBERS]

    @idempotent(projection=("id",))
    def patch(self, request, pk):
        try:
            cooperative.save_commitment(_body(request), actor=request.user, commitment_id=pk)
        except PurchaseError as exc:
            return _error(exc)
        return Response(commitment_payload(MemberCommitment.objects.select_related("member__customer", "campaign").get(pk=pk)))


# --- deliveries and contributions ---------------------------------------------------------------------------


class WeighingDeliveryView(APIView):
    """POST (``purchases.write``): ``{mode: contribution|service}`` of a member's delivery before its validation."""

    permission_classes = [DELIVERIES]

    @idempotent(projection=("id", "account", "member_delivery", "version"))
    def post(self, request, pk):
        try:
            weighing = cooperative.set_weighing_delivery(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response({"id": weighing.id, "account": weighing.account, "member_delivery": weighing.member_delivery,
                         "version": weighing.version})


class ContributionsView(APIView):
    """GET (``purchases.write``) the contributions of a campaign; POST ``{weighing_id}``."""

    permission_classes = [DELIVERIES]

    def get(self, request):
        try:
            campaign = _campaign(request)
            member_id = _int_param(request, "member_id")
        except PurchaseError as exc:
            return _error(exc)
        queryset = cooperative.contributions(campaign=campaign, member_id=member_id)
        if not _flag(request, "include_voided"):
            queryset = queryset.filter(voided_at__isnull=True)
        show = has_capability(request.user, "cooperative.settlement")
        values = dict(SettlementLine.objects.filter(plan__campaign=campaign, plan__status=SettlementPlan.STATUS_APPROVED)
                      .values("intake_id").annotate(total=Sum("value")).values_list("intake_id", "total")) if show else {}
        return _paginate(self, request, queryset, lambda row: contribution_payload(row, values=values, show_value=show))

    @idempotent(projection=("id", "kind"))
    def post(self, request):
        try:
            intake = cooperative.record_contribution(_body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(contribution_payload(cooperative.contributions(campaign=intake.campaign).get(pk=intake.pk),
                                             show_value=False), status=status.HTTP_201_CREATED)


class PrevalenceView(APIView):
    """GET (``cooperative.settlement``; ``year``: the financial year starting in it, else the one of
    ``campaign_id``, else of the current campaign)."""

    permission_classes = [SETTLEMENT]

    def get(self, request):
        try:
            year = _int_param(request, "year")
            if year is not None and not 2000 <= year <= 2100:
                raise PurchaseError(400, "invalid_parameter", "Anno non valido.", field="year")
            if year is not None:
                return Response(cooperative.prevalence(year=year))
            return Response(cooperative.prevalence(_campaign(request)))
        except PurchaseError as exc:
            return _error(exc)


# --- plans --------------------------------------------------------------------------------------------------


class PlansView(APIView):
    permission_classes = [SETTLEMENT]

    def get(self, request):
        try:
            campaign = _campaign(request)
        except PurchaseError as exc:
            return _error(exc)
        rows = _plans().filter(campaign=campaign).order_by("id")
        return Response({"campaign": _campaign_payload(campaign), "results": [plan_payload(row) for row in rows]})

    @idempotent(projection=("id", "status"))
    def post(self, request):
        try:
            plan = cooperative_settlement.create_plan(_body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(plan_payload(_plans().get(pk=plan.pk)), status=status.HTTP_201_CREATED)


class PlanDetailView(APIView):
    permission_classes = [SETTLEMENT]

    def get(self, request, pk):
        try:
            return Response(plan_payload(_one(_plans(), pk, "Piano")))
        except PurchaseError as exc:
            return _error(exc)

    @idempotent(projection=("id", "status"))
    def patch(self, request, pk):
        try:
            cooperative_settlement.update_plan(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(plan_payload(_plans().get(pk=pk)))

    def delete(self, request, pk):
        try:
            cooperative_settlement.delete_plan(pk, actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PlanComputeView(APIView):
    permission_classes = [SETTLEMENT]

    @idempotent(projection=("id", "status"))
    def post(self, request, pk):
        try:
            plan, warnings, errors = cooperative_settlement.compute_plan(pk, actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(plan_payload(_plans().get(pk=plan.pk), result={"warnings": warnings, "errors": errors}))


class PlanApproveView(APIView):
    """POST ``{acknowledge?, reason?}``: the plan frozen, the members' balances written."""

    permission_classes = [SETTLEMENT]

    @idempotent(projection=("id", "status"))
    def post(self, request, pk):
        try:
            plan, warnings = cooperative_settlement.approve_plan(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(plan_payload(_plans().get(pk=plan.pk), result={"warnings": warnings, "errors": []}))


class PlanAdjustmentView(APIView):
    permission_classes = [SETTLEMENT]

    @idempotent(projection=("id", "status"))
    def post(self, request, pk):
        try:
            plan = cooperative_settlement.create_adjustment(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(plan_payload(_plans().get(pk=plan.pk)), status=status.HTTP_201_CREATED)


# --- advances, settlements, payments ------------------------------------------------------------------------


class AdvancesView(APIView):
    """POST ``{member_id, campaign_id?, plan_id?, basis: flat|per_kg, amount? | rate_per_kg?, due_on?, acknowledge?,
    reason?}``."""

    permission_classes = [SETTLEMENT]

    @idempotent(projection=("id", "kind", "amount"))
    def post(self, request):
        try:
            settlement, warnings = cooperative_settlement.create_advance(_body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(settlement_payload(_settlements().get(pk=settlement.pk), warnings=warnings),
                        status=status.HTTP_201_CREATED)


class SettlementsView(APIView):
    permission_classes = [SETTLEMENT]

    def get(self, request):
        try:
            campaign = _campaign(request)
            member_id = _int_param(request, "member_id")
        except PurchaseError as exc:
            return _error(exc)
        queryset = _settlements().filter(campaign=campaign)
        if member_id:
            queryset = queryset.filter(member_id=member_id)
        kind = request.query_params.get("kind")
        if kind:
            queryset = queryset.filter(kind=kind)
        if not _flag(request, "include_voided"):
            queryset = queryset.filter(voided_at__isnull=True)
        today = timezone.localdate()
        return _paginate(self, request, queryset.order_by("due_on", "id"), lambda row: settlement_payload(row, today=today))


class SettlementDetailView(APIView):
    permission_classes = [SETTLEMENT]

    def get(self, request, pk):
        try:
            return Response(settlement_payload(_one(_settlements(), pk, "Liquidazione")))
        except PurchaseError as exc:
            return _error(exc)


def _settlement_action(name, call, doc, *, created=False):
    class SettlementActionView(APIView):
        __doc__ = doc
        permission_classes = [SETTLEMENT]

        @idempotent(projection=("id", "kind", "amount", "voided_at"))
        def post(self, request, pk):
            try:
                warnings = call(pk, _body(request), request.user)
            except PurchaseError as exc:
                return _error(exc)
            return Response(settlement_payload(_settlements().get(pk=pk), warnings=warnings),
                            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    SettlementActionView.__name__ = f"Settlement{name}View"
    return SettlementActionView


def _void(pk, body, user):
    cooperative_settlement.void_settlement(pk, body, actor=user)
    return None


def _pay(pk, body, user):
    _payment, warnings = cooperative_settlement.pay_settlement(pk, body, actor=user)
    return warnings


def _link(pk, body, user):
    cooperative_settlement.link_member_invoice(pk, body, actor=user)
    return None


SettlementVoidView = _settlement_action("Void", _void, "POST ``{reason}``: an unpaid advance voided.")
SettlementPayView = _settlement_action("Pay", _pay, "POST ``{method, amount?, paid_on?, reference?, member_vat_rate?}``: a "
                                       "SupplierPayment of the settlement (its residual by default).", created=True)
SettlementInvoiceView = _settlement_action("Invoice", _link, "POST ``{document_id, supplier_payment_id?}``: the member's "
                                           "own invoice of its payments (``member_issues``).")


class PaymentInvoiceView(APIView):
    """POST (``cooperative.settlement``) ``{member_vat_rate?}``: the invoice on the member's behalf of a payment
    recorded without it (``member_invoice_not_created``): 201 ``{einvoice_id, supplier_payment_id,
    result_warnings}``; the draft's refusals 409 (domain review M-2)."""

    permission_classes = [SETTLEMENT]

    @idempotent(projection=("einvoice_id", "supplier_payment_id"))
    def post(self, request, pk):
        try:
            einvoice, warnings = cooperative_settlement.create_payment_invoice(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response({"einvoice_id": einvoice.id, "supplier_payment_id": pk, "status": einvoice.status,
                         "total_amount": text(einvoice.total_amount), "taxable_amount": text(einvoice.taxable_amount),
                         "vat_amount": text(einvoice.vat_amount), "result_warnings": warnings},
                        status=status.HTTP_201_CREATED)


# --- ristorni -----------------------------------------------------------------------------------------------


def _ristorni():
    return Ristorno.objects.select_related("campaign")


class RistorniView(APIView):
    permission_classes = [SETTLEMENT]

    def get(self, request):
        try:
            campaign = _campaign(request)
        except PurchaseError as exc:
            return _error(exc)
        rows = _ristorni().filter(campaign=campaign).order_by("-resolution_date", "-id")
        return Response({"campaign": _campaign_payload(campaign), "results": [ristorno_payload(row) for row in rows]})

    @idempotent(projection=("id", "status"))
    def post(self, request):
        try:
            ristorno = cooperative_settlement.create_ristorno(_body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(ristorno_payload(_ristorni().get(pk=ristorno.pk)), status=status.HTTP_201_CREATED)


class RistornoDetailView(APIView):
    permission_classes = [SETTLEMENT]

    def get(self, request, pk):
        try:
            return Response(ristorno_payload(_one(_ristorni(), pk, "Ristorno")))
        except PurchaseError as exc:
            return _error(exc)

    def delete(self, request, pk):
        try:
            cooperative_settlement.delete_ristorno(pk, actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class RistornoAllocateView(APIView):
    """POST ``{allocations?: [{member_id, amount}]}``: automatic by the basis without them."""

    permission_classes = [SETTLEMENT]

    @idempotent(projection=("id", "status"))
    def post(self, request, pk):
        try:
            ristorno, warnings = cooperative_settlement.allocate_ristorno(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(ristorno_payload(_ristorni().get(pk=ristorno.pk), warnings=warnings))


class RistornoApproveView(APIView):
    permission_classes = [SETTLEMENT]

    @idempotent(projection=("id", "status"))
    def post(self, request, pk):
        try:
            ristorno, warnings = cooperative_settlement.approve_ristorno(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(ristorno_payload(_ristorni().get(pk=ristorno.pk), warnings=warnings))


urlpatterns = [
    path("admin-policy/cooperative/", section_view("cooperative").as_view(), name="admin-policy-cooperative"),
    path("cooperative/overview/", OverviewView.as_view(), name="cooperative-overview"),
    path("cooperative/members/", MembersView.as_view(), name="cooperative-members"),
    path("cooperative/members/<int:pk>/", MemberDetailView.as_view(), name="cooperative-member"),
    path("cooperative/members/<int:pk>/exit/", MemberExitView.as_view(), name="cooperative-member-exit"),
    path("cooperative/members/<int:pk>/shares/", MemberSharesView.as_view(), name="cooperative-member-shares"),
    path("cooperative/members/<int:pk>/documents/<str:slot>/", MemberDocumentView.as_view(), name="cooperative-member-document"),
    path("cooperative/members/<int:pk>/statement/", MemberStatementView.as_view(), name="cooperative-member-statement"),
    path("cooperative/share-movements/<int:pk>/void/", ShareMovementVoidView.as_view(), name="cooperative-share-void"),
    path("cooperative/commitments/", CommitmentsView.as_view(), name="cooperative-commitments"),
    path("cooperative/commitments/<int:pk>/", CommitmentDetailView.as_view(), name="cooperative-commitment"),
    path("cooperative/weighings/<int:pk>/delivery/", WeighingDeliveryView.as_view(), name="cooperative-weighing-delivery"),
    path("cooperative/contributions/", ContributionsView.as_view(), name="cooperative-contributions"),
    path("cooperative/prevalence/", PrevalenceView.as_view(), name="cooperative-prevalence"),
    path("cooperative/plans/", PlansView.as_view(), name="cooperative-plans"),
    path("cooperative/plans/<int:pk>/", PlanDetailView.as_view(), name="cooperative-plan"),
    path("cooperative/plans/<int:pk>/compute/", PlanComputeView.as_view(), name="cooperative-plan-compute"),
    path("cooperative/plans/<int:pk>/approve/", PlanApproveView.as_view(), name="cooperative-plan-approve"),
    path("cooperative/plans/<int:pk>/adjustment/", PlanAdjustmentView.as_view(), name="cooperative-plan-adjustment"),
    path("cooperative/advances/", AdvancesView.as_view(), name="cooperative-advances"),
    path("cooperative/settlements/", SettlementsView.as_view(), name="cooperative-settlements"),
    path("cooperative/settlements/<int:pk>/", SettlementDetailView.as_view(), name="cooperative-settlement"),
    path("cooperative/settlements/<int:pk>/void/", SettlementVoidView.as_view(), name="cooperative-settlement-void"),
    path("cooperative/settlements/<int:pk>/pay/", SettlementPayView.as_view(), name="cooperative-settlement-pay"),
    path("cooperative/settlements/<int:pk>/member-invoice/", SettlementInvoiceView.as_view(),
         name="cooperative-settlement-invoice"),
    path("cooperative/payments/<int:pk>/member-invoice/", PaymentInvoiceView.as_view(), name="cooperative-payment-invoice"),
    path("cooperative/ristorni/", RistorniView.as_view(), name="cooperative-ristorni"),
    path("cooperative/ristorni/<int:pk>/", RistornoDetailView.as_view(), name="cooperative-ristorno"),
    path("cooperative/ristorni/<int:pk>/allocate/", RistornoAllocateView.as_view(), name="cooperative-ristorno-allocate"),
    path("cooperative/ristorni/<int:pk>/approve/", RistornoApproveView.as_view(), name="cooperative-ristorno-approve"),
]
