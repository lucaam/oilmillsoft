"""WH-P, the own account (conto proprio): contracts and prices, own weighings and olive intakes, own
partite, bulk oil bought and sold, suppliers' documents, payments to the suppliers
(docs/specs/parere-ondata-h.md §1). The logic is in services.purchases and services.bulk_oil.

Included by config/urls.py under /api/v1/ before the router (FEATURE_URL_MODULES). Permissions are
declarative (oilmill.permissions): ``purchases.write`` (STAFF), ``purchases.prices`` (ADMINS, STAFF
reading the contracts), ``supplier_payments.write`` (STAFF), the void of a supplier payment
``policy_roles("supplier_payment_void_roles")``; tablet, forklift, viewer and anonymous users get 403
(401 without a session). Errors ``{detail, code, ...}``: 400 validation, 404, 409 rules and
confirmations (``confirmation_required`` with ``warnings``). Decimals are strings (kg 2 decimals, the
intakes' kg 3, prices 4, amounts 2). The writes accept ``Idempotency-Key``. The staff payloads name the
counterparty (id, number, name); the audit and the events never do.

- ``admin-policy/own_account/`` GET (STAFF), PATCH (ADMINS, ``own_account.policy``);
- ``purchases/contracts/`` GET (STAFF; ``counterparty_id``, ``subject``, ``active_on``,
  ``include_voided``), POST (``purchases.prices``); ``purchases/contracts/{id}/`` GET, PATCH;
  ``.../prices/`` POST; ``.../void/`` POST; ``.../signed-file/`` GET (STAFF, ``no-store``), POST
  (multipart ``file``);
- ``purchases/weighings/{id}/account/`` POST (``purchases.write``): ``{account, trader_acquired_at?,
  trader_acquisitions?}``; ``purchases/weighings/{id}/checks/`` GET: the olive trader's six hours;
- ``purchases/intakes/`` GET (``supplier_id``, ``price_status``, ``free``, ``ticket_id``,
  ``date_from``, ``date_to``, ``include_voided``), POST ``{weighing_id, kind?}``;
  ``purchases/intakes/{id}/`` GET, PATCH ``{contract_id?, trader_acquired_at?}``; ``.../confirm/``,
  ``.../void/``, ``.../price/`` POST (``purchases.write``); ``.../approve/``, ``.../revoke-approval/``
  POST (``purchases.prices``);
- ``purchases/partite/`` POST ``{weighing_ids | intake_ids}``; ``purchases/partite/{ticket id}/weighings/``
  POST (``purchases.write``);
- ``purchases/oil-purchases/`` GET, POST; ``{id}/`` GET; ``{id}/void/`` POST (``purchases.write``);
- ``purchases/bulk-sales/`` GET, POST; ``{id}/`` GET; ``{id}/void/``, ``{id}/delivery-note/`` POST;
- ``purchases/documents/`` GET, POST (JSON, or multipart with ``file``); ``{id}/`` GET; ``{id}/void/``
  POST; ``{id}/file/`` GET; ``purchases/documents/missing/`` GET (``PURCHASE_DOCUMENT_MISSING``);
- ``supplier-payments/`` GET, POST (``supplier_payments.write``); ``{id}/`` GET; ``{id}/void/`` POST
  (``supplier_payment_void_roles``); ``supplier-payments/payables/`` GET (``supplier_id``,
  ``include_settled``).
"""

import json
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.db.models import DecimalField, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.urls import path
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import (
    AdminPolicy,
    BulkOilSale,
    Customer,
    OilPurchase,
    OliveIntake,
    PaymentAllocation,
    PurchaseContract,
    PurchaseDocument,
    SupplierPayment,
    Weighing,
)
from ..pagination import StandardPagination
from ..permissions import STAFF, capability, has_capability, policy_roles
from ..services import bulk_oil, cooperative, credits, purchases
from ..services.purchases import PurchaseError, kg_text, price_text, text
from .archive import ProtectedFileView
from .policy_sections import section_view

WRITE = capability("purchases.write")
PRICES = capability("purchases.prices", read=STAFF)
PAYMENTS = capability("supplier_payments.write")
JSON_FIELDS = frozenset({"intake_ids", "oil_purchase_ids"})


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


def _upload(request):
    files = getattr(request, "FILES", None)
    return files.get("file") if files else None


def _flag(request, name, default=False):
    value = request.query_params.get(name)
    if value in (None, ""):
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _int_param(request, name):
    value = request.query_params.get(name)
    if value in (None, ""):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        raise PurchaseError(400, "invalid_parameter", f"Parametro non valido: {name}.", field=name) from None


def _date_param(request, name):
    value = request.query_params.get(name)
    if value in (None, ""):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise PurchaseError(400, "invalid_date", f"Data non valida (AAAA-MM-GG): {name}.", field=name) from None


def _start(day):
    return timezone.make_aware(datetime.combine(day, time.min))


def _paginate(view, request, queryset, serialize):
    paginator = StandardPagination()
    page = paginator.paginate_queryset(queryset, request, view=view)
    return paginator.get_paginated_response([serialize(row) for row in page])


def _party(customer):
    """The counterparty as the staff pages show it (never in the audit nor in events)."""
    if customer is None:
        return None
    return {"id": customer.id, "customer_number": customer.customer_number, "full_name": customer.full_name,
            "country_code": customer.country_code, "vat_regime": customer.vat_regime,
            "is_olive_trader": customer.is_olive_trader}


def _with_suppliers(rows):
    """``rows`` (with ``supplier_id``) with ``supplier: {id, customer_number, full_name}`` (the STAFF's
    pages only: never in the audit nor in events), in one query."""
    ids = {row.get("supplier_id") for row in rows if row.get("supplier_id")}
    suppliers = {customer.id: customer for customer in Customer.objects.filter(pk__in=ids).only("id", "customer_number", "full_name")}
    for row in rows:
        customer = suppliers.get(row.get("supplier_id"))
        row["supplier"] = ({"id": customer.id, "customer_number": customer.customer_number, "full_name": customer.full_name}
                           if customer is not None else None)
    return rows


def _file(protected):
    if protected is None:
        return None
    return {"id": protected.id, "filename": protected.filename, "content_type": protected.content_type,
            "size_bytes": protected.size_bytes}


# --- payloads ------------------------------------------------------------------------------------


def contract_payload(contract, *, warnings=None):
    data = {
        "id": contract.id, "number": contract.number, "year": contract.year, "number_text": f"{contract.number}/{contract.year}",
        "counterparty": _party(contract.counterparty), "campaign": contract.campaign.label, "subject": contract.subject,
        "start_date": _day(contract.start_date), "end_date": _day(contract.end_date),
        "expected_kg": kg_text(contract.expected_kg), "max_kg": kg_text(contract.max_kg),
        "cultivar_id": contract.cultivar_id, "cultivar": contract.cultivar.name if contract.cultivar_id else None,
        "is_organic": contract.is_organic, "certification": contract.certification,
        "certification_name": contract.certification_name, "harvest_method": contract.harvest_method,
        "max_days_harvest_to_delivery": contract.max_days_harvest_to_delivery, "price_mode": contract.price_mode,
        "price_criterion": contract.price_criterion, "price_fixing_date": _day(contract.price_fixing_date),
        "yield_basis": contract.yield_basis, "conventional_yield_percent": text(contract.conventional_yield_percent),
        "payment_terms_days": contract.payment_terms_days, "payment_terms": contract.payment_terms,
        "delivery_terms": contract.delivery_terms, "signed_on": _day(contract.signed_on), "signed_file": _file(contract.signed_file),
        "derogation_reason": contract.derogation_reason, "notes": contract.notes,
        "duration_warning": (purchases.duration_warning(contract.start_date, contract.end_date, contract.derogation_reason)
                             if contract.start_date else None),
        # domain fix B-6 (D.Lgs. 198/2021 art. 3 c. 4): the end the law gives a short contract without a derogation
        "conventional_end_date": _day(purchases.conventional_end(contract)),
        "prices": [{"id": row.id, "valid_from": _day(row.valid_from), "kind": row.kind, "category": row.category,
                    "premium": row.premium, "cultivar_id": row.cultivar_id, "unit_price": price_text(row.unit_price)}
                   for row in contract.prices.order_by("-valid_from", "kind", "category", "premium", "id")],
        "voided_at": _iso(contract.voided_at), "void_reason": contract.void_reason, "created_at": _iso(contract.created_at),
    }
    if warnings is not None:
        data["warnings"] = warnings
    return data


def _contracts():
    return PurchaseContract.objects.select_related("counterparty", "campaign", "cultivar", "signed_file").prefetch_related("prices")


def intake_payload(intake, *, warnings=None, today=None):
    weighing = intake.weighing
    receipt = getattr(weighing, "receipt", None)
    policy = AdminPolicy.get_current()
    today = today or timezone.localdate()
    missing = purchases.document_missing(intake, kind="intake_id", supplier=intake.supplier,
                                         delivered=purchases.local_day(intake.received_at), policy=policy, today=today)
    payable = purchases.payable_of(intake, policy=policy, today=today)
    data = {
        "id": intake.id, "weighing_id": intake.weighing_id, "kind": intake.kind, "supplier": _party(intake.supplier),
        "contract_id": intake.contract_id,
        "contract_number": f"{intake.contract.number}/{intake.contract.year}" if intake.contract_id else None,
        "campaign": intake.campaign.label, "kg": kg_text(intake.kg), "received_at": _iso(intake.received_at),
        "queue_ticket_id": weighing.queue_ticket_id, "receipt_number": receipt.number if receipt else None,
        "is_organic": weighing.is_organic, "certification": weighing.certification,
        "trader_acquired_at": _iso(weighing.trader_acquired_at),
        "price_status": intake.price_status, "price_mode": intake.price_mode or None, "yield_percent": text(intake.yield_percent),
        "yield_basis": intake.yield_basis or None, "oil_kg": text(intake.oil_kg), "category": intake.category or None,
        "analysis_id": intake.analysis_id, "unit_price": price_text(intake.unit_price), "amount": text(intake.amount),
        "amount_fixed_on": _day(intake.amount_fixed_on), "price_lines": intake.price_lines,
        "priced_at": _iso(intake.priced_at), "approved_at": _iso(intake.approved_at),
        "warnings": intake.warnings, "acknowledged": intake.acknowledged,
        "pending_confirmations": purchases.pending_confirmations(intake), "confirmation_reason": intake.confirmation_reason,
        "sian_key": intake.sian_key, "payable": payable,
        "document_missing": missing, "voided_at": _iso(intake.voided_at), "void_reason": intake.void_reason,
    }
    if warnings is not None:
        data["result_warnings"] = warnings
    return data


def _intakes():
    return OliveIntake.objects.select_related("weighing__receipt", "supplier", "contract", "campaign")


def oil_purchase_payload(purchase, *, warnings=None):
    data = {
        "id": purchase.id, "source": purchase.source, "supplier": _party(purchase.supplier), "contract_id": purchase.contract_id,
        "campaign": purchase.campaign.label, "purchased_at": _iso(purchase.purchased_at), "tank_id": purchase.tank_id,
        "tank_code": purchase.tank.code, "kg": text(purchase.kg), "category": purchase.category,
        "declared_origin_code": purchase.declared_origin_code, "declared_origin_specific": purchase.declared_origin_specific,
        "origin_code": purchase.origin_code, "origin_specific": purchase.origin_specific, "is_organic": purchase.is_organic,
        "certification": purchase.certification, "certification_name": purchase.certification_name,
        "ddt_number": purchase.ddt_number, "ddt_date": _day(purchase.ddt_date), "unit_price": price_text(purchase.unit_price),
        "amount": text(purchase.amount), "amount_fixed_on": _day(purchase.amount_fixed_on), "from_tank_id": purchase.from_tank_id,
        "ticket_id": purchase.ticket_id, "load_movement_id": purchase.load_movement_id,
        "unload_movement_id": purchase.unload_movement_id, "warnings": purchase.warnings, "acknowledged": purchase.acknowledged,
        "confirmation_reason": purchase.confirmation_reason, "notes": purchase.notes,
        "payable": purchases.payable_of(purchase, policy=AdminPolicy.get_current(), today=timezone.localdate()),
        "voided_at": _iso(purchase.voided_at), "void_reason": purchase.void_reason,
    }
    if warnings is not None:
        data["result_warnings"] = warnings
    return data


def _oil_purchases():
    return OilPurchase.objects.select_related("supplier", "campaign", "tank", "contract")


def sale_payload(sale, *, warnings=None):
    note = sale.delivery_note
    paid = getattr(sale, "paid_total", None)
    if paid is None:
        paid = credits.bulk_sale_allocated(sale)
    data = {
        "id": sale.id, "destination": sale.destination, "buyer": _party(sale.buyer), "recipient": _party(sale.recipient),
        "contract_id": sale.contract_id, "campaign": sale.campaign.label, "delivered_at": _iso(sale.delivered_at),
        "taxable_amount": text(sale.taxable_amount), "vat_amount": text(sale.vat_amount), "total_amount": text(sale.total_amount),
        "delivery_note": {"id": note.id, "number": note.number, "year": note.year, "status": note.status,
                          "issued_on": _day(note.issued_on)} if note is not None else None,
        "lines": [{"id": line.id, "tank_id": line.tank_id, "tank_code": line.tank.code, "kg": text(line.kg),
                   "category": line.category, "origin_code": line.origin_code, "origin_specific": line.origin_specific,
                   "is_organic": line.is_organic, "certification": line.certification,
                   "certification_name": line.certification_name, "analysis_id": line.analysis_id,
                   "unit_price": price_text(line.unit_price), "amount": text(line.amount), "vat_rate": text(line.vat_rate),
                   "vat_nature": line.vat_nature, "movement_id": line.tank_movement_id}
                  for line in sale.lines.select_related("tank").order_by("id")],
        "warnings": sale.warnings, "acknowledged": sale.acknowledged, "confirmation_reason": sale.confirmation_reason,
        "notes": sale.notes, "voided_at": _iso(sale.voided_at), "void_reason": sale.void_reason,
        # the incoming payments allocated to it (PaymentAllocation.bulk_sale) and what is left to collect
        "paid": text(paid), "residual": text(max(sale.total_amount - paid, Decimal("0.00"))) if sale.total_amount is not None else None,
    }
    if warnings is not None:
        data["result_warnings"] = warnings
    return data


def _sales():
    # the payments' allocations not voided in one subquery (sale_payload's ``paid``)
    paid = (PaymentAllocation.objects.filter(bulk_sale=OuterRef("pk"), payment__voided_at__isnull=True).order_by()
            .values("bulk_sale").annotate(total=Sum("amount")).values("total"))
    return BulkOilSale.objects.select_related("buyer", "recipient", "campaign", "delivery_note").annotate(
        paid_total=Coalesce(Subquery(paid), Value(Decimal("0.00")), output_field=DecimalField(max_digits=12, decimal_places=2)))


def document_payload(document, *, warnings=None):
    data = {
        "id": document.id, "supplier": _party(document.supplier), "document_type": document.document_type,
        "number": document.number, "issued_on": _day(document.issued_on), "received_on": _day(document.received_on),
        "taxable_amount": text(document.taxable_amount), "vat_amount": text(document.vat_amount),
        "total_amount": text(document.total_amount), "file": _file(document.file), "notes": document.notes,
        "intake_ids": sorted(link.intake_id for link in document.links.all() if link.intake_id),
        "oil_purchase_ids": sorted(link.oil_purchase_id for link in document.links.all() if link.oil_purchase_id),
        "voided_at": _iso(document.voided_at), "void_reason": document.void_reason,
    }
    if warnings is not None:
        data["result_warnings"] = warnings
    return data


def _documents():
    return PurchaseDocument.objects.select_related("supplier", "file").prefetch_related("links")


def payment_payload(payment, *, warnings=None):
    data = {
        "id": payment.id, "supplier": _party(payment.supplier), "campaign": payment.campaign.label,
        "paid_on": _day(payment.paid_on), "amount": text(payment.amount), "method": payment.method,
        "reference": payment.reference, "notes": payment.notes,
        "allocations": [{"id": row.id, "intake_id": row.intake_id, "oil_purchase_id": row.oil_purchase_id,
                         "member_settlement_id": row.member_settlement_id, "amount": text(row.amount)}
                        for row in payment.allocations.order_by("id")],
        "allocated": text(payment.allocations.aggregate(total=Sum("amount"))["total"] or 0),
        "recorded_at": _iso(payment.recorded_at), "voided_at": _iso(payment.voided_at), "void_reason": payment.void_reason,
        "void_kind": payment.void_kind,
    }
    if warnings is not None:
        data["result_warnings"] = warnings
    return data


def _payments(user=None):
    """The supplier payments; those of a member's settlement only for the holders of ``cooperative.settlement``
    (WH-C code review M2: the members' settlements are the ADMINS')."""
    queryset = SupplierPayment.objects.select_related("supplier", "campaign")
    if user is not None and not has_capability(user, "cooperative.settlement"):
        queryset = queryset.exclude(allocations__member_settlement__isnull=False)
    return queryset


def _one(queryset, pk, what):
    row = queryset.filter(pk=pk).first()
    if row is None:
        raise PurchaseError(404, "not_found", f"{what} non trovato.")
    return row


# --- contracts -------------------------------------------------------------------------------------


class ContractsView(APIView):
    """GET (STAFF) the contracts; POST (``purchases.prices``) one, with its first ``prices``."""

    permission_classes = [PRICES]

    def get(self, request):
        try:
            queryset = _contracts()
            counterparty = _int_param(request, "counterparty_id")
            if counterparty:
                queryset = queryset.filter(counterparty_id=counterparty)
            subject = request.query_params.get("subject")
            if subject:
                queryset = queryset.filter(subject=subject)
            active_on = _date_param(request, "active_on")
            if active_on:
                queryset = queryset.filter(start_date__lte=active_on, end_date__gte=active_on)
            if not _flag(request, "include_voided"):
                queryset = queryset.filter(voided_at__isnull=True)
            return _paginate(self, request, queryset.order_by("-start_date", "-id"), contract_payload)
        except PurchaseError as exc:
            return _error(exc)

    @idempotent(projection=("id", "number", "year"))
    def post(self, request):
        try:
            contract, warnings = purchases.create_contract(_body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(contract_payload(_contracts().get(pk=contract.pk), warnings=warnings), status=status.HTTP_201_CREATED)


class ContractDetailView(APIView):
    """GET (STAFF); PATCH (``purchases.prices``): the editable fields."""

    permission_classes = [PRICES]

    def get(self, request, pk):
        try:
            return Response(contract_payload(_one(_contracts(), pk, "Contratto")))
        except PurchaseError as exc:
            return _error(exc)

    @idempotent(projection=("id", "number", "year"))
    def patch(self, request, pk):
        try:
            contract, warnings = purchases.update_contract(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(contract_payload(_contracts().get(pk=contract.pk), warnings=warnings))


class ContractPricesView(APIView):
    """POST (``purchases.prices``): a price from a day."""

    permission_classes = [capability("purchases.prices")]

    @idempotent(projection=("id", "number", "year"))
    def post(self, request, pk):
        try:
            purchases.add_price(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(contract_payload(_contracts().get(pk=pk)), status=status.HTTP_201_CREATED)


class ContractVoidView(APIView):
    permission_classes = [capability("purchases.prices")]

    @idempotent(projection=("id", "number", "year", "voided_at"))
    def post(self, request, pk):
        try:
            purchases.void_contract(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(contract_payload(_contracts().get(pk=pk)))


class ContractFileView(ProtectedFileView):
    """GET (STAFF, ``no-store``): the signed copy; POST (``purchases.prices``, multipart ``file``)."""

    def get_permissions(self):
        if self.request.method == "POST":
            return [capability("purchases.prices")()]
        return super().get_permissions()

    def get_file(self, request, pk=None, **kwargs):
        contract = PurchaseContract.objects.select_related("signed_file").filter(pk=pk).first()
        return contract.signed_file if contract is not None else None

    def post(self, request, pk):
        try:
            purchases.attach_signed_file(pk, _upload(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(contract_payload(_contracts().get(pk=pk)), status=status.HTTP_201_CREATED)


# --- weighings and intakes ---------------------------------------------------------------------------


class WeighingAccountView(APIView):
    """POST (``purchases.write``): the account of a delivery before its validation."""

    permission_classes = [WRITE]

    @idempotent(projection=("id", "account", "version"))
    def post(self, request, pk):
        try:
            weighing = purchases.set_weighing_account(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response({"id": weighing.id, "account": weighing.account, "version": weighing.version,
                         "trader_acquired_at": _iso(weighing.trader_acquired_at),
                         "warnings": purchases.trader_warnings(weighing, weighing.customer)})


class WeighingChecksView(APIView):
    """GET (``purchases.write``): the olive trader's checks of a delivery of either account."""

    permission_classes = [WRITE]

    def get(self, request, pk):
        try:
            warnings = purchases.weighing_checks(pk)
            # WH-C: what the validation will make of a member's weighing, read only (contribution or service)
            weighing = Weighing.objects.filter(pk=pk).first()
            return Response({"weighing_id": pk, "warnings": warnings,
                             "member_delivery": cooperative.delivery_preview(weighing) if weighing is not None else None})
        except PurchaseError as exc:
            return _error(exc)


class IntakesView(APIView):
    """GET the intakes; POST ``{weighing_id, kind?}``: the intake of a validated own weighing."""

    permission_classes = [WRITE]

    def get(self, request):
        try:
            queryset = _intakes()
            supplier = _int_param(request, "supplier_id")
            if supplier:
                queryset = queryset.filter(supplier_id=supplier)
            price_status = request.query_params.get("price_status")
            if price_status:
                queryset = queryset.filter(price_status=price_status)
            ticket = _int_param(request, "ticket_id")
            if ticket:
                queryset = queryset.filter(weighing__queue_ticket_id=ticket)
            if _flag(request, "free"):
                queryset = queryset.filter(weighing__queue_ticket__isnull=True)
            date_from, date_to = _date_param(request, "date_from"), _date_param(request, "date_to")
            if date_from:
                queryset = queryset.filter(received_at__gte=_start(date_from))
            if date_to:
                queryset = queryset.filter(received_at__lt=_start(date_to + timedelta(days=1)))
            if not _flag(request, "include_voided"):
                queryset = queryset.filter(voided_at__isnull=True)
            today = timezone.localdate()
            return _paginate(self, request, queryset.order_by("-received_at", "-id"),
                             lambda row: intake_payload(row, today=today))
        except PurchaseError as exc:
            return _error(exc)

    @idempotent(projection=("id", "price_status"))
    def post(self, request):
        body = _body(request)
        try:
            weighing_id = purchases.parse_id(body.get("weighing_id"), "weighing_id")
            kind = body.get("kind") or None
            intake = purchases.record_intake(weighing_id, actor=request.user, kind=kind)
        except PurchaseError as exc:
            return _error(exc)
        return Response(intake_payload(_intakes().get(pk=intake.pk)), status=status.HTTP_201_CREATED)


class IntakeDetailView(APIView):
    """GET; PATCH ``{contract_id?, trader_acquired_at?}`` (``purchases.write``)."""

    permission_classes = [WRITE]

    def get(self, request, pk):
        try:
            return Response(intake_payload(_one(_intakes(), pk, "Assunzione")))
        except PurchaseError as exc:
            return _error(exc)

    @idempotent(projection=("id", "price_status"))
    def patch(self, request, pk):
        try:
            purchases.update_intake(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(intake_payload(_intakes().get(pk=pk)))


def _intake_action(name, call, permission, doc):
    class IntakeActionView(APIView):
        __doc__ = doc
        permission_classes = [permission]

        @idempotent(projection=("id", "price_status", "voided_at"))
        def post(self, request, pk):
            try:
                result = call(pk, _body(request), request.user)
            except PurchaseError as exc:
                return _error(exc)
            warnings = result[1] if isinstance(result, tuple) else None
            return Response(intake_payload(_intakes().get(pk=pk), warnings=warnings))

    IntakeActionView.__name__ = f"Intake{name}View"
    return IntakeActionView


IntakeConfirmView = _intake_action("Confirm", lambda pk, body, user: purchases.confirm_intake(pk, body, actor=user), WRITE,
                                   "POST (purchases.write): ``{acknowledge, reason}`` of the intake's warnings.")
IntakeVoidView = _intake_action("Void", lambda pk, body, user: purchases.void_intake(pk, body, actor=user), WRITE,
                                "POST (purchases.write): ``{reason}``; the A1 cancelled.")
IntakePriceView = _intake_action("Price", lambda pk, body, user: purchases.price_intake(pk, body, actor=user), WRITE,
                                 "POST (purchases.write): ``{yield_basis?, yield_percent?, analysis_id?, unit_price?}``.")
IntakeApproveView = _intake_action("Approve", lambda pk, body, user: purchases.approve_intake(pk, actor=user),
                                   capability("purchases.prices"), "POST (purchases.prices): the valuation frozen.")
IntakeRevokeView = _intake_action("Revoke", lambda pk, body, user: purchases.revoke_approval(pk, body, actor=user),
                                  capability("purchases.prices"), "POST (purchases.prices): ``{reason}``.")


# --- own partite -----------------------------------------------------------------------------------


def _ticket_payload(ticket, event=None):
    return {"id": ticket.id, "queue_number": ticket.queue_number, "account": ticket.account, "status": ticket.status,
            "olives_kg": str(ticket.olives_kg), "weighing_ids": sorted(ticket.weighings.values_list("id", flat=True)),
            "event_id": event.id if event is not None else None}


class OwnPartiteView(APIView):
    """POST (``purchases.write``) ``{weighing_ids | intake_ids}``: an own partita queued."""

    permission_classes = [WRITE]

    @idempotent()
    def post(self, request):
        try:
            ticket, event = purchases.create_own_partita(_body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(_ticket_payload(ticket, event), status=status.HTTP_201_CREATED)


class OwnPartitaWeighingsView(APIView):
    """POST (``purchases.write``) ``{weighing_ids | intake_ids}``: more own weighings in the partita."""

    permission_classes = [WRITE]

    @idempotent()
    def post(self, request, pk):
        try:
            ticket = purchases.attach_to_own_partita(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(_ticket_payload(ticket))


# --- oil purchases and bulk sales ------------------------------------------------------------------


class OilPurchasesView(APIView):
    """GET (``supplier_id``, ``tank_id``, ``source``, ``include_voided``); POST (module doc of
    services.bulk_oil)."""

    permission_classes = [WRITE]

    def get(self, request):
        try:
            queryset = _oil_purchases()
            for param, field in (("supplier_id", "supplier_id"), ("tank_id", "tank_id")):
                value = _int_param(request, param)
                if value:
                    queryset = queryset.filter(**{field: value})
            source = request.query_params.get("source")
            if source:
                queryset = queryset.filter(source=source)
            if not _flag(request, "include_voided"):
                queryset = queryset.filter(voided_at__isnull=True)
            return _paginate(self, request, queryset.order_by("-purchased_at", "-id"), oil_purchase_payload)
        except PurchaseError as exc:
            return _error(exc)

    @idempotent(projection=("id", "load_movement_id", "unload_movement_id"))
    def post(self, request):
        try:
            purchase, warnings = bulk_oil.record_oil_purchase(_body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(oil_purchase_payload(_oil_purchases().get(pk=purchase.pk), warnings=warnings),
                        status=status.HTTP_201_CREATED)


class OilPurchaseDetailView(APIView):
    permission_classes = [WRITE]

    def get(self, request, pk):
        try:
            return Response(oil_purchase_payload(_one(_oil_purchases(), pk, "Acquisto")))
        except PurchaseError as exc:
            return _error(exc)


class OilPurchaseVoidView(APIView):
    permission_classes = [WRITE]

    @idempotent(projection=("id", "voided_at"))
    def post(self, request, pk):
        try:
            bulk_oil.void_oil_purchase(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(oil_purchase_payload(_oil_purchases().get(pk=pk)))


class BulkSalesView(APIView):
    """GET (``buyer_id``, ``include_voided``, ``without_note``); POST a sale."""

    permission_classes = [WRITE]

    def get(self, request):
        try:
            queryset = _sales()
            buyer = _int_param(request, "buyer_id")
            if buyer:
                queryset = queryset.filter(buyer_id=buyer)
            if _flag(request, "without_note"):
                queryset = queryset.filter(Q(delivery_note__isnull=True) | ~Q(delivery_note__status="issued"))
            if not _flag(request, "include_voided"):
                queryset = queryset.filter(voided_at__isnull=True)
            return _paginate(self, request, queryset.order_by("-delivered_at", "-id"), sale_payload)
        except PurchaseError as exc:
            return _error(exc)

    @idempotent(projection=("id",))
    def post(self, request):
        try:
            sale, warnings = bulk_oil.record_bulk_sale(_body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(sale_payload(_sales().get(pk=sale.pk), warnings=warnings), status=status.HTTP_201_CREATED)


class BulkSaleDetailView(APIView):
    permission_classes = [WRITE]

    def get(self, request, pk):
        try:
            return Response(sale_payload(_one(_sales(), pk, "Vendita")))
        except PurchaseError as exc:
            return _error(exc)


class BulkSaleVoidView(APIView):
    permission_classes = [WRITE]

    @idempotent(projection=("id", "voided_at"))
    def post(self, request, pk):
        try:
            bulk_oil.void_bulk_sale(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(sale_payload(_sales().get(pk=pk)))


class BulkSaleNoteView(APIView):
    """POST (``purchases.write``) ``{issued_on?, backdate_reason?, reason?, transport_by?, carrier_name?,
    packages_count?, notes?}``: the DDT ``oil_sale`` of the sale."""

    permission_classes = [WRITE]

    @idempotent(projection=("id",))
    def post(self, request, pk):
        try:
            note, warnings = bulk_oil.issue_sale_note(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response({**sale_payload(_sales().get(pk=pk), warnings=warnings), "note_id": note.id},
                        status=status.HTTP_201_CREATED)


# --- suppliers' documents ----------------------------------------------------------------------------


class DocumentsView(APIView):
    """GET (``supplier_id``, ``include_voided``); POST (JSON, or multipart with ``file``)."""

    permission_classes = [WRITE]

    def get(self, request):
        try:
            queryset = _documents()
            supplier = _int_param(request, "supplier_id")
            if supplier:
                queryset = queryset.filter(supplier_id=supplier)
            if not _flag(request, "include_voided"):
                queryset = queryset.filter(voided_at__isnull=True)
            return _paginate(self, request, queryset.order_by("-issued_on", "-id"), document_payload)
        except PurchaseError as exc:
            return _error(exc)

    @idempotent(projection=("id",))
    def post(self, request):
        try:
            document, warnings = purchases.record_purchase_document(_body(request), actor=request.user, upload=_upload(request))
        except PurchaseError as exc:
            return _error(exc)
        return Response(document_payload(_documents().get(pk=document.pk), warnings=warnings), status=status.HTTP_201_CREATED)


class DocumentDetailView(APIView):
    permission_classes = [WRITE]

    def get(self, request, pk):
        try:
            return Response(document_payload(_one(_documents(), pk, "Documento")))
        except PurchaseError as exc:
            return _error(exc)


class DocumentVoidView(APIView):
    permission_classes = [WRITE]

    @idempotent(projection=("id", "voided_at"))
    def post(self, request, pk):
        try:
            purchases.void_purchase_document(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(document_payload(_documents().get(pk=pk)))


class DocumentFileView(ProtectedFileView):
    """GET (STAFF, ``no-store``): the file of a supplier's document."""

    def get_file(self, request, pk=None, **kwargs):
        document = PurchaseDocument.objects.select_related("file").filter(pk=pk).first()
        return document.file if document is not None else None


class MissingDocumentsView(APIView):
    """GET (``purchases.write``; ``supplier_id``): the ``PURCHASE_DOCUMENT_MISSING`` open today, each with
    its ``supplier`` (``{id, customer_number, full_name}``)."""

    permission_classes = [WRITE]

    def get(self, request):
        try:
            items = purchases.missing_documents(supplier_id=_int_param(request, "supplier_id"))
        except PurchaseError as exc:
            return _error(exc)
        return Response({"count": len(items), "results": _with_suppliers(items)})


# --- supplier payments ---------------------------------------------------------------------------------


class SupplierPaymentsView(APIView):
    """GET (``supplier_id``, ``include_voided``); POST ``{supplier_id, amount, method, paid_on?, reference?,
    notes?, allocations?: [{intake_id | oil_purchase_id, amount}], auto_allocate?}``."""

    permission_classes = [PAYMENTS]

    def get(self, request):
        try:
            queryset = _payments(request.user)
            supplier = _int_param(request, "supplier_id")
            if supplier:
                queryset = queryset.filter(supplier_id=supplier)
            if not _flag(request, "include_voided"):
                queryset = queryset.filter(voided_at__isnull=True)
            return _paginate(self, request, queryset.order_by("-paid_on", "-id"), payment_payload)
        except PurchaseError as exc:
            return _error(exc)

    @idempotent(projection=("id", "amount", "method"))
    def post(self, request):
        try:
            payment, warnings = purchases.record_supplier_payment(_body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(payment_payload(_payments().get(pk=payment.pk), warnings=warnings), status=status.HTTP_201_CREATED)


class SupplierPaymentDetailView(APIView):
    permission_classes = [PAYMENTS]

    def get(self, request, pk):
        try:
            return Response(payment_payload(_one(_payments(request.user), pk, "Pagamento")))
        except PurchaseError as exc:
            return _error(exc)


class SupplierPaymentVoidView(APIView):
    """POST (``supplier_payment_void_roles``) ``{void_kind, reason}``."""

    permission_classes = [capability("supplier_payments.write"), policy_roles("supplier_payment_void_roles")]

    @idempotent(projection=("id", "voided_at"))
    def post(self, request, pk):
        try:
            purchases.void_supplier_payment(pk, _body(request), actor=request.user)
        except PurchaseError as exc:
            return _error(exc)
        return Response(payment_payload(_payments().get(pk=pk)))


class PayablesView(APIView):
    """GET (``supplier_payments.write``; ``supplier_id``, ``include_settled``): the due dates, each with its
    ``supplier`` (``{id, customer_number, full_name}``)."""

    permission_classes = [PAYMENTS]

    def get(self, request):
        try:
            rows = purchases.payables(supplier_id=_int_param(request, "supplier_id"),
                                      include_settled=_flag(request, "include_settled"),
                                      include_members=has_capability(request.user, "cooperative.settlement"))
        except PurchaseError as exc:
            return _error(exc)
        return Response({"count": len(rows), "results": _with_suppliers(rows)})


urlpatterns = [
    path("admin-policy/own_account/", section_view("own_account").as_view(), name="admin-policy-own-account"),
    path("purchases/contracts/", ContractsView.as_view(), name="purchase-contracts"),
    path("purchases/contracts/<int:pk>/", ContractDetailView.as_view(), name="purchase-contract"),
    path("purchases/contracts/<int:pk>/prices/", ContractPricesView.as_view(), name="purchase-contract-prices"),
    path("purchases/contracts/<int:pk>/void/", ContractVoidView.as_view(), name="purchase-contract-void"),
    path("purchases/contracts/<int:pk>/signed-file/", ContractFileView.as_view(), name="purchase-contract-file"),
    path("purchases/weighings/<int:pk>/account/", WeighingAccountView.as_view(), name="purchase-weighing-account"),
    path("purchases/weighings/<int:pk>/checks/", WeighingChecksView.as_view(), name="purchase-weighing-checks"),
    path("purchases/intakes/", IntakesView.as_view(), name="purchase-intakes"),
    path("purchases/intakes/<int:pk>/", IntakeDetailView.as_view(), name="purchase-intake"),
    path("purchases/intakes/<int:pk>/confirm/", IntakeConfirmView.as_view(), name="purchase-intake-confirm"),
    path("purchases/intakes/<int:pk>/void/", IntakeVoidView.as_view(), name="purchase-intake-void"),
    path("purchases/intakes/<int:pk>/price/", IntakePriceView.as_view(), name="purchase-intake-price"),
    path("purchases/intakes/<int:pk>/approve/", IntakeApproveView.as_view(), name="purchase-intake-approve"),
    path("purchases/intakes/<int:pk>/revoke-approval/", IntakeRevokeView.as_view(), name="purchase-intake-revoke"),
    path("purchases/partite/", OwnPartiteView.as_view(), name="purchase-partite"),
    path("purchases/partite/<int:pk>/weighings/", OwnPartitaWeighingsView.as_view(), name="purchase-partita-weighings"),
    path("purchases/oil-purchases/", OilPurchasesView.as_view(), name="purchase-oil-purchases"),
    path("purchases/oil-purchases/<int:pk>/", OilPurchaseDetailView.as_view(), name="purchase-oil-purchase"),
    path("purchases/oil-purchases/<int:pk>/void/", OilPurchaseVoidView.as_view(), name="purchase-oil-purchase-void"),
    path("purchases/bulk-sales/", BulkSalesView.as_view(), name="purchase-bulk-sales"),
    path("purchases/bulk-sales/<int:pk>/", BulkSaleDetailView.as_view(), name="purchase-bulk-sale"),
    path("purchases/bulk-sales/<int:pk>/void/", BulkSaleVoidView.as_view(), name="purchase-bulk-sale-void"),
    path("purchases/bulk-sales/<int:pk>/delivery-note/", BulkSaleNoteView.as_view(), name="purchase-bulk-sale-note"),
    path("purchases/documents/", DocumentsView.as_view(), name="purchase-documents"),
    path("purchases/documents/missing/", MissingDocumentsView.as_view(), name="purchase-documents-missing"),
    path("purchases/documents/<int:pk>/", DocumentDetailView.as_view(), name="purchase-document"),
    path("purchases/documents/<int:pk>/void/", DocumentVoidView.as_view(), name="purchase-document-void"),
    path("purchases/documents/<int:pk>/file/", DocumentFileView.as_view(), name="purchase-document-file"),
    path("supplier-payments/", SupplierPaymentsView.as_view(), name="supplier-payments"),
    path("supplier-payments/payables/", PayablesView.as_view(), name="supplier-payables"),
    path("supplier-payments/<int:pk>/", SupplierPaymentDetailView.as_view(), name="supplier-payment"),
    path("supplier-payments/<int:pk>/void/", SupplierPaymentVoidView.as_view(), name="supplier-payment-void"),
]
