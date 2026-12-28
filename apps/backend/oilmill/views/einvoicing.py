"""WG-F, e-invoicing: the FatturaPA drafts, their generation with the number of the series, the XML,
the manual sending, the SdI receipts, the credit notes; the commercial documents of the cash
register through the RT abstraction (docs/specs/parere-ondata-g.md §3).

Paths (under /api/v1/, before the router; FEATURE_URL_MODULES):

- ``einvoices/`` GET (STAFF, paginated; filters ``status`` (one or more, comma separated),
  ``document_type``, ``source``, ``series``, ``customer_id``, ``ticket_id``, ``fiscal_document_id``,
  ``date_from``, ``date_to`` (the invoice's date), ``courtesy_copy=pending``, ``q`` (the number as
  printed, ``A/12``, the customer's number or name); each row says whether a certifying credit
  note reversed it, ``credited``), POST (``einvoice.issue``): a draft from
  ``source`` ``partita``, ``byproduct_sale``, ``free``, ``self_invoice``, from WH-P ``bulk_sale``
  (``{sale_ids, document_type?}``: TD01 or TD24 by the policy ``bulk_sale_invoice_mode``) and
  ``purchase`` (``{intake_ids?, oil_purchase_ids?}``: the self-invoice AF of an exempt producer), and from
  WH-R ``retail_sale`` (the invoice of a counter sale, ``{sale_id}``); ``override_reason`` (an invoice of
  partite already certified) only for the ADMINS;
- ``einvoices/candidates/?customer_id=&source=partita|self_invoice|bulk_sale|purchase`` GET (STAFF): the
  partite the customer can be billed for, with their olives' kg and the gross total of their charges
  (``olives_kg``, ``charges_total``) and the e-invoice that already bills each; wave H (WH-P): the
  customer's bulk oil sales (``bulk_sale``: ``sale_id``, kg, amounts, DDT) or, for an exempt
  producer, its approved intakes and priced oil purchases (``purchase``: ``kind`` ``intake`` or
  ``oil_purchase``, kg, amount), each with ``einvoice_id``, ``einvoice_status``,
  ``einvoice_document_type``, ``einvoice_number_text`` (None when free), in constant queries;
- ``einvoices/{id}/`` GET (STAFF), PATCH (``einvoice.issue``: a draft's header, a free draft's
  customer and lines, the lines' descriptions), DELETE (``einvoice.issue``: a draft, 204);
- ``einvoices/{id}/checks/`` GET (STAFF): what the generation would refuse and warn now (among
  them a date before the last invoice of the series, ``date_before_previous``);
- ``einvoices/{id}/refresh/``, ``generate/``, ``regenerate/``, ``mark-sent/``, ``courtesy-copy/``
  POST (``einvoice.issue``); ``credit-note/`` and ``discard/`` POST (``einvoice.void``, ADMINS);
- ``einvoices/{id}/xml/`` GET (STAFF): the current file, an attachment with ``no-store``;
  ``einvoices/{id}/pdf/`` GET (STAFF): the courtesy copy in PDF (not the fiscal document);
  ``einvoices/{id}/transmissions/{tid}/xml/`` the file of a transmission;
  ``einvoices/{id}/receipts/{rid}/file/`` a receipt's file;
- ``einvoices/receipts/`` POST (``einvoice.issue``, multipart: one or more ``file``, optional
  ``einvoice_id``): the SdI receipts; ``einvoices/export-zip/`` POST (``einvoice.issue``,
  ``{ids}``): the files in a ZIP named for the SdI;
- ``einvoices/series/`` GET (STAFF; each series with ``default_for``, the document types it is the
  default of), ``einvoices/code-tables/?date=`` GET (STAFF);
- ``einvoices/customers/{id}/check/`` GET (STAFF): the FatturaPA data a customer misses, POST
  (``einvoice.issue``): checked with the customer (``einvoice_checked_at``);
- ``rt-documents/`` POST (``einvoice.issue``; ``rt_original_id``, i.e. a void or a return, only
  for the ADMINS): a commercial document of the cash register;
- ``admin-policy/einvoicing/`` GET (STAFF), PATCH (ADMINS): ``einvoice_adapter``
  (``manual_xml_v1``), ``rt_adapter`` (``manual``), ``einvoice_retention_years`` (10),
  ``bollo_charged_to_customer`` (false); an adapter that does not exist is refused; the answer
  names the adapters that exist (``adapters``, ``rt_adapters``: read-only).

Tablet, forklift, viewer and anonymous users get 403 (401 without a session). Errors ``{detail,
code, ...}``: 400 validation, 404, 409 rules and states. Amounts are decimal strings (2 decimals;
unit prices 8, quantities 3, rates 2). The writes with a JSON body accept ``Idempotency-Key``.
"""

from datetime import date

from django.db.models import CharField, F, Q, Value
from django.db.models.functions import Cast, Concat
from django.http import HttpResponse
from django.urls import path
from django.utils import timezone
from django.utils.http import content_disposition_header
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import (
    AdminPolicy,
    Customer,
    EInvoice,
    EInvoiceReceipt,
    EInvoiceSeries,
    EInvoiceTransmission,
    FiscalRegimeCode,
    TaxLegalReference,
)
from ..permissions import ADMINS, CAPABILITIES, STAFF, capability, fields_require, has_capability, roles_required
from ..services import archive
from ..services.audit import record as audit
from ..services.common import text, username
from ..services.einvoicing import amounts, courtesy, drafts, issue, rt, starts, tables
from ..services.einvoicing.common import EInvoiceError, iso, price_text, quantity_text
from .archive import ProtectedFileView, no_store
from .common import int_param, request_body
from .credits import document_brief
from .policy_sections import section_view

DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 200
SEARCH_MAX_LENGTH = 100
# what @idempotent keeps of a successful body: ids, states, numbers, dates, amounts and codes
EINVOICE_PROJECTION = ("id", "status", "document_type", "source", "series", "year", "number", "number_text", "issued_on",
                       "total_amount", "fiscal_document_id", "warnings", "linked_payment_ids")
RT_PROJECTION = ("id", "kind", "rt_document_kind", "number", "issued_on", "amount", "warnings")
LIST_STATUSES = {code for code, _label in EInvoice.STATUS_CHOICES}
MEMBER_CAPABILITY = "cooperative.settlement"


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _date_param(request, name):
    value = request.query_params.get(name)
    if value in (None, ""):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise EInvoiceError(400, "invalid_date", f"Data non valida (AAAA-MM-GG): {name}.", field=name) from None


def _page(request, queryset, serialize):
    page = max(1, int_param(request, "page") or 1)
    size = min(MAX_PAGE_SIZE, max(1, int_param(request, "page_size") or DEFAULT_PAGE_SIZE))
    start = (page - 1) * size
    return {"count": queryset.count(), "page": page, "page_size": size,
            "results": [serialize(row) for row in queryset[start:start + size]]}


# --- payloads -----------------------------------------------------------------------------------


def _brief_ref(einvoice):
    if einvoice is None:
        return None
    return {"id": einvoice.id, "document_type": einvoice.document_type, "status": einvoice.status,
            "number_text": drafts.number_text(einvoice), "issued_on": iso(einvoice.issued_on)}


def line_payload(line):
    return {
        "id": line.id,
        "line_number": line.line_number,
        "kind": line.kind,
        "description": line.description,
        "quantity": quantity_text(line.quantity),
        "unit_of_measure": line.unit_of_measure,
        "unit_price": price_text(line.unit_price),
        "total_price": text(line.total_price),
        "amount_gross": text(line.amount_gross),
        "vat_rate": text(line.vat_rate),
        "vat_nature": line.vat_nature,
        "ticket_id": line.ticket_id,
        "queue_number": line.ticket.queue_number if line.ticket_id else None,
        "charge_id": line.charge_id,
        "delivery_note_id": line.delivery_note_id,
        # WH-P: the bulk sale line, the intake or the oil purchase a line bills
        "bulk_sale_line_id": line.bulk_sale_line_id,
        "olive_intake_id": line.olive_intake_id,
        "oil_purchase_id": line.oil_purchase_id,
        "settled_in_oil": any(isinstance(item, dict) and item.get("type") == "MOLENDA" for item in line.other_data or []),
        "other_data": line.other_data,
    }


def receipt_payload(receipt):
    return {
        "id": receipt.id, "kind": receipt.kind, "sdi_id": receipt.sdi_id, "received_at": iso(receipt.received_at),
        "imported_at": iso(receipt.imported_at), "imported_by": username(receipt.imported_by),
        "errors": receipt.errors, "transmission_id": receipt.transmission_id, "file_id": receipt.file_id,
    }


def transmission_payload(transmission, current_name):
    return {
        "id": transmission.id, "file_name": transmission.file_name, "progressive": transmission.progressive,
        "schema_version": transmission.schema_version, "spec_version": transmission.spec_version,
        "sha256": transmission.sha256, "generated_at": iso(transmission.generated_at),
        "generated_by": username(transmission.generated_by), "sent_at": iso(transmission.sent_at),
        "sdi_id": transmission.sdi_id, "current": transmission.file_name == current_name,
    }


def _actions(einvoice, credit_notes=()):
    status_ = einvoice.status
    actions = {
        EInvoice.STATUS_DRAFT: ["edit", "delete", "checks", "generate"],
        EInvoice.STATUS_GENERATED: ["download", "mark_sent", "import_receipt"],
        EInvoice.STATUS_SENT: ["download", "import_receipt"],
        EInvoice.STATUS_DELIVERED: ["download"],
        EInvoice.STATUS_ISSUED_NOT_DELIVERED: ["download"],
        EInvoice.STATUS_REJECTED: ["download", "checks", "regenerate", "discard"],
        EInvoice.STATUS_DISCARDED: ["download"],
    }[status_][:]
    if status_ == EInvoice.STATUS_DRAFT and einvoice.source != EInvoice.SOURCE_FREE \
            and einvoice.source != EInvoice.SOURCE_CREDIT_NOTE:
        actions.append("refresh")
    if status_ != EInvoice.STATUS_DRAFT:
        actions.append("pdf")
    if status_ in EInvoice.CERTIFYING_STATUSES and einvoice.document_type != EInvoice.TD04 and not einvoice.self_invoice \
            and not any(note.status != EInvoice.STATUS_DISCARDED for note in credit_notes):
        actions.append("credit_note")
    if issue.courtesy_copy_required(einvoice) and einvoice.courtesy_copy_done_at is None:
        actions.append("courtesy_copy")
    return actions


def _credited(einvoice):
    """Reversed by a certifying credit note (TD04): ``is_credited``, the ``drafts.credited()``
    annotation of ``_queryset`` (no query per row), else read."""
    value = getattr(einvoice, "is_credited", None)
    if value is None:
        value = EInvoice.objects.filter(pk=einvoice.pk).filter(drafts.credited()).exists()
    return bool(value)


def einvoice_brief(einvoice):
    customer = einvoice.customer
    return {
        "id": einvoice.id,
        "document_type": einvoice.document_type,
        "source": einvoice.source,
        "status": einvoice.status,
        "self_invoice": einvoice.self_invoice,
        "series": einvoice.series.code,
        "year": einvoice.year,
        "number": einvoice.number,
        "number_text": drafts.number_text(einvoice),
        "issued_on": iso(einvoice.issued_on),
        "customer_id": einvoice.customer_id,
        "customer_number": customer.customer_number,
        "customer_name": customer.full_name,
        "taxable_amount": text(einvoice.taxable_amount),
        "vat_amount": text(einvoice.vat_amount),
        "total_amount": text(einvoice.total_amount),
        "stamp_duty_amount": text(einvoice.stamp_duty_amount) if einvoice.stamp_duty_virtual else None,
        "file_name": einvoice.file_name,
        "sdi_id": einvoice.sdi_id,
        "fiscal_document_id": einvoice.fiscal_document_id,
        "corrects_id": einvoice.corrects_id,
        # reversed by a certifying credit note (TD04): its partite and sale can be invoiced again
        "credited": _credited(einvoice),
        "created_at": iso(einvoice.created_at),
        "generated_at": iso(einvoice.generated_at),
        "sent_at": iso(einvoice.sent_at),
        "courtesy_copy_required": issue.courtesy_copy_required(einvoice),
        "courtesy_copy_done_at": iso(einvoice.courtesy_copy_done_at),
        "vat_included": True,
    }


def einvoice_payload(einvoice, *, warnings=None, policy=None, with_checks=True):
    lines = list(einvoice.lines.select_related("ticket").order_by("line_number"))
    credit_notes = list(einvoice.credit_notes.select_related("series").order_by("id"))
    data = einvoice_brief(einvoice)
    data.update({
        "prices_include_vat": einvoice.prices_include_vat,
        "schema_version": einvoice.schema_version,
        "spec_version": einvoice.spec_version,
        "transmission_progressive": einvoice.transmission_progressive,
        "stamp_duty": {"virtual": einvoice.stamp_duty_virtual, "amount": text(einvoice.stamp_duty_amount)},
        "summary": [{"vat_rate": text(row["vat_rate"]), "nature": row["nature"], "taxable": text(row["taxable"]),
                     "vat": text(row["vat"]), "gross": text(row["gross"])} for row in amounts.summary(lines)],
        "lines": [line_payload(line) for line in lines],
        "ticket_ids": sorted({line.ticket_id for line in lines if line.ticket_id}),
        "byproduct_sale_id": einvoice.byproduct_sale_id,
        "retail_sale_id": einvoice.retail_sale_id,  # wave H (WH-R): the invoice of a counter sale
        "notes": einvoice.notes,
        "payment_method": einvoice.payment_method,
        "payment_due_date": iso(einvoice.payment_due_date),
        "certification_override_reason": einvoice.certification_override_reason,
        "fiscal_document": document_brief(einvoice.fiscal_document),
        "corrects": _brief_ref(einvoice.corrects),
        "credit_notes": [_brief_ref(note) for note in credit_notes],
        "replaces": _brief_ref(einvoice.replaces),
        "replaced_by": [_brief_ref(row) for row in einvoice.replaced_by.order_by("id")],
        "recipient_snapshot": einvoice.recipient_snapshot or None,
        "created_by": username(einvoice.created_by),
        "generated_by": username(einvoice.generated_by),
        "sent_by": username(einvoice.sent_by),
        "rejected_at": iso(einvoice.rejected_at),
        "discarded_at": iso(einvoice.discarded_at),
        "discarded_by": username(einvoice.discarded_by),
        "discard_reason": einvoice.discard_reason,
        "courtesy_copy_done_by": username(einvoice.courtesy_copy_done_by),
        "transmissions": [transmission_payload(row, einvoice.file_name)
                          for row in einvoice.transmissions.select_related("generated_by").order_by("generated_at", "id")],
        "receipts": [receipt_payload(row) for row in einvoice.receipts.select_related("imported_by").order_by("id")],
        "retention": {"years": (policy or AdminPolicy.get_current()).einvoice_retention_years,
                      "until": iso(issue.retention_until(einvoice, policy)), "legal_preservation": "external"},
        "actions": _actions(einvoice, credit_notes),
    })
    if with_checks and einvoice.status in (EInvoice.STATUS_DRAFT, EInvoice.STATUS_REJECTED):
        try:
            data["checks"] = issue.public_checks(issue.checks(einvoice, regenerate=einvoice.status == EInvoice.STATUS_REJECTED))
        except EInvoiceError as exc:
            data["checks"] = {"errors": [exc.as_dict()], "warnings": [], "schema_version": None}
    if warnings is not None:
        data["warnings"] = warnings
    return data


def visible(user):
    """The e-invoices ``user`` may see: those on a member's behalf (series AS) name the members'
    settlements, only for the holders of ``cooperative.settlement`` (GDPR art. 5 c. 1 lett. c)."""
    queryset = EInvoice.objects.all()
    if not has_capability(user, MEMBER_CAPABILITY):
        queryset = queryset.exclude(source=EInvoice.SOURCE_MEMBER_SETTLEMENT)
    return queryset


def _queryset(user):
    return visible(user).select_related(
        "customer", "series", "fiscal_document", "corrects__series", "replaces__series", "created_by", "generated_by",
        "sent_by", "discarded_by", "courtesy_copy_done_by",
    ).annotate(is_credited=drafts.credited())


def _get(einvoice_id, user):
    einvoice = _queryset(user).filter(pk=einvoice_id).first()
    if einvoice is None:
        raise EInvoiceError(404, "not_found", "Fattura elettronica non trovata.")
    return einvoice


def _require_visible(einvoice_id, user):
    if not visible(user).filter(pk=einvoice_id).exists():
        raise EInvoiceError(404, "not_found", "Fattura elettronica non trovata.")


def _detail(einvoice_id, user, *, warnings=None, status_code=200, **extra):
    data = einvoice_payload(_get(einvoice_id, user), warnings=warnings)
    data.update(extra)
    return Response(data, status=status_code)


# --- views --------------------------------------------------------------------------------------


class EInvoicesView(APIView):
    """GET (STAFF): the e-invoices; POST (``einvoice.issue``; ``override_reason`` ADMINS): a draft."""

    # a draft on a member's behalf names its payment (``supplier_payment_id``)
    permission_classes = [capability("einvoice.issue", read=STAFF), fields_require(ADMINS, "override_reason"),
                          fields_require(CAPABILITIES[MEMBER_CAPABILITY], "supplier_payment_id")]

    def get(self, request):
        queryset = _queryset(request.user).order_by("-created_at", "-id")
        statuses = [value for value in (request.query_params.get("status") or "").split(",") if value]
        if any(value not in LIST_STATUSES for value in statuses):
            raise EInvoiceError(400, "invalid_parameter", "Stato non valido.", field="status")
        if statuses:
            queryset = queryset.filter(status__in=statuses)
        for field in ("document_type", "source"):
            value = request.query_params.get(field)
            if value:
                queryset = queryset.filter(**{field: value})
        if request.query_params.get("series"):
            queryset = queryset.filter(series__code=request.query_params["series"])
        customer_id = int_param(request, "customer_id")
        if customer_id is not None:
            queryset = queryset.filter(customer_id=customer_id)
        ticket_id = int_param(request, "ticket_id")
        if ticket_id is not None:
            queryset = queryset.filter(lines__ticket_id=ticket_id).distinct()
        fiscal_document_id = int_param(request, "fiscal_document_id")
        if fiscal_document_id is not None:
            queryset = queryset.filter(fiscal_document_id=fiscal_document_id)
        term = (request.query_params.get("q") or "").strip()[:SEARCH_MAX_LENGTH]
        if term:
            # the number as printed (``A/12``), the customer's number or name
            queryset = queryset.annotate(
                search_number=Concat(F("series__code"), Value("/"), Cast("number", CharField()), output_field=CharField()),
            ).filter(Q(search_number__icontains=term) | Q(customer__customer_number__icontains=term)
                     | Q(customer__full_name__icontains=term))
        date_from, date_to = _date_param(request, "date_from"), _date_param(request, "date_to")
        if date_from:
            queryset = queryset.filter(issued_on__gte=date_from)
        if date_to:
            queryset = queryset.filter(issued_on__lte=date_to)
        if request.query_params.get("courtesy_copy") == "pending":
            queryset = queryset.filter(courtesy_copy_done_at__isnull=True).exclude(
                status__in=[EInvoice.STATUS_DRAFT, EInvoice.STATUS_REJECTED, EInvoice.STATUS_DISCARDED]).filter(
                Q(recipient_snapshot__courtesy_copy=True) | Q(self_invoice=True)
                | Q(status=EInvoice.STATUS_ISSUED_NOT_DELIVERED))
        return Response(_page(request, queryset, einvoice_brief))

    @idempotent(projection=EINVOICE_PROJECTION)
    def post(self, request):
        einvoice, warnings = drafts.create(request_body(request), actor=request.user)
        return _detail(einvoice.id, request.user, warnings=warnings, status_code=status.HTTP_201_CREATED)


class EInvoiceDetailView(APIView):
    """GET (STAFF), PATCH and DELETE (``einvoice.issue``) of an e-invoice (a draft for the writes)."""

    permission_classes = [capability("einvoice.issue", read=STAFF)]

    def get(self, request, pk):
        return _detail(pk, request.user)

    @idempotent(projection=EINVOICE_PROJECTION)
    def patch(self, request, pk):
        _require_visible(pk, request.user)
        einvoice, warnings = drafts.update(pk, request_body(request), actor=request.user)
        return _detail(einvoice.id, request.user, warnings=warnings)

    def delete(self, request, pk):
        _require_visible(pk, request.user)
        drafts.delete(pk, actor=request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class EInvoiceChecksView(APIView):
    """GET (STAFF): the refusals and warnings the generation (or the new sending) would give now."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        einvoice = _get(pk, request.user)
        if einvoice.status not in (EInvoice.STATUS_DRAFT, EInvoice.STATUS_REJECTED):
            raise EInvoiceError(409, "document_immutable", "La fattura è già generata.", status=einvoice.status)
        result = issue.checks(einvoice, regenerate=einvoice.status == EInvoice.STATUS_REJECTED)
        return Response(issue.public_checks(result))


def _action_view(name, call, permission, *, doc):
    class ActionView(APIView):
        permission_classes = [permission]

        @idempotent(projection=EINVOICE_PROJECTION)
        def post(self, request, pk):
            _require_visible(pk, request.user)
            einvoice, warnings, extra = call(pk, request_body(request), request.user)
            return _detail(einvoice.id, request.user, warnings=warnings, **extra)

    ActionView.__name__ = f"EInvoice{name}View"
    ActionView.__doc__ = doc
    return ActionView


def _refresh(pk, data, actor):
    einvoice, warnings = drafts.refresh(pk, actor=actor)
    return einvoice, warnings, {}


def _generate(pk, data, actor):
    link_payments = data.get("link_payments", True)
    if not isinstance(link_payments, bool):
        raise EInvoiceError(400, "invalid_boolean", "link_payments: vero o falso.", field="link_payments")
    einvoice, warnings, linked = issue.generate(pk, actor=actor, link_payments=link_payments)
    return einvoice, warnings, {"linked_payment_ids": linked}


def _regenerate(pk, data, actor):
    einvoice, warnings = issue.regenerate(pk, actor=actor)
    return einvoice, warnings, {}


def _mark_sent(pk, data, actor):
    return issue.mark_sent(pk, data, actor=actor), [], {}


def _discard(pk, data, actor):
    return issue.discard(pk, data, actor=actor), [], {}


def _courtesy_copy(pk, data, actor):
    return issue.courtesy_copy_done(pk, actor=actor), [], {}


ISSUE = capability("einvoice.issue")
VOID = capability("einvoice.void")
RefreshView = _action_view("Refresh", _refresh, ISSUE, doc="POST (einvoice.issue): the draft's lines from its source.")
GenerateView = _action_view("Generate", _generate, ISSUE,
                            doc="POST (einvoice.issue): number, file, FiscalDocument; ``{link_payments?}``.")
RegenerateView = _action_view("Regenerate", _regenerate, ISSUE,
                              doc="POST (einvoice.issue): a new file of a rejected invoice, same number and date.")
MarkSentView = _action_view("MarkSent", _mark_sent, ISSUE, doc="POST (einvoice.issue): uploaded to the SdI; ``{sdi_id?}``.")
DiscardView = _action_view("Discard", _discard, VOID, doc="POST (einvoice.void, ADMINS): a rejected invoice discarded; "
                           "``{reason}``.")
CourtesyCopyView = _action_view("CourtesyCopy", _courtesy_copy, ISSUE, doc="POST (einvoice.issue): the copy given.")


class CreditNoteView(APIView):
    """POST (``einvoice.void``, ADMINS): the TD04 draft of an issued invoice ``{reason, issued_on?,
    customer_id?, series?}``."""

    permission_classes = [VOID]

    @idempotent(projection=EINVOICE_PROJECTION)
    def post(self, request, pk):
        _require_visible(pk, request.user)
        einvoice, warnings = drafts.credit_note(pk, request_body(request), actor=request.user)
        return _detail(einvoice.id, request.user, warnings=warnings, status_code=status.HTTP_201_CREATED)


class EInvoiceXmlView(ProtectedFileView):
    """GET (STAFF): the current FatturaPA file."""

    def get_file(self, request, pk):
        einvoice = visible(request.user).select_related("xml_file").filter(pk=pk).first()
        return einvoice.xml_file if einvoice is not None else None


class CourtesyCopyPdfView(APIView):
    """GET (STAFF): the courtesy copy in PDF (not the fiscal document), drawn from the immutable
    data; an attachment with ``no-store``, audited ``einvoice.copy_printed``."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        einvoice = _queryset(request.user).filter(pk=pk).first()
        if einvoice is None or einvoice.status == EInvoice.STATUS_DRAFT:
            return no_store(Response({"detail": "Copia non disponibile: la fattura non è generata.", "code": "not_found"},
                                     status=404))
        filename, content = courtesy.courtesy_copy(einvoice)
        audit("einvoice.copy_printed", {"einvoice_id": einvoice.id, "number": einvoice.number, "series": einvoice.series.code,
                                        "year": einvoice.year, "size_bytes": len(content)}, actor=request.user,
              target=einvoice)
        response = HttpResponse(content, content_type="application/pdf")
        response["Content-Disposition"] = content_disposition_header(True, filename)
        response["Content-Length"] = str(len(content))
        response["X-Content-Type-Options"] = "nosniff"
        return no_store(response)


class TransmissionXmlView(ProtectedFileView):
    """GET (STAFF): the file of a transmission (an earlier one after a rejection)."""

    def get_file(self, request, pk, transmission_id):
        row = EInvoiceTransmission.objects.select_related("file").filter(
            pk=transmission_id, einvoice_id=pk, einvoice__in=visible(request.user)).first()
        return row.file if row is not None else None


class ReceiptFileView(ProtectedFileView):
    """GET (STAFF): the file of an SdI receipt."""

    def get_file(self, request, pk, receipt_id):
        row = EInvoiceReceipt.objects.select_related("file").filter(
            pk=receipt_id, einvoice_id=pk, einvoice__in=visible(request.user)).first()
        return row.file if row is not None else None


class ReceiptsUploadView(APIView):
    """POST (``einvoice.issue``, multipart): SdI receipts, one or more ``file``; ``einvoice_id``
    optional. 201 ``{results: [{file, ok, receipt?, einvoice?, warnings?, error?}]}`` when at least
    one was imported, else 400 with the same body (one file alone: its error)."""

    permission_classes = [ISSUE]

    def post(self, request):
        files = request.FILES.getlist("file") if hasattr(request, "FILES") else []
        if not files:
            return Response({"detail": "Allega almeno un file di ricevuta.", "code": "file_required"}, status=400)
        if len(files) > 50:
            return Response({"detail": "Al massimo 50 ricevute per volta.", "code": "too_many_files"}, status=400)
        einvoice_id = request.data.get("einvoice_id")
        try:
            einvoice_id = int(einvoice_id) if einvoice_id not in (None, "") else None
        except (TypeError, ValueError):
            return Response({"detail": "einvoice_id non valido.", "code": "invalid_id", "field": "einvoice_id"}, status=400)
        results = []
        limit = archive.max_bytes()
        for upload in files:
            try:
                if upload.size is not None and upload.size > limit:
                    raise EInvoiceError(400, "file_too_large", "File troppo grande.", max_bytes=limit)
                # never more than the limit in memory (review #11): one byte beyond it is enough to refuse
                content = upload.read(limit + 1)
                receipt, einvoice, warnings = issue.import_receipt(content, filename=upload.name, actor=request.user,
                                                                   einvoice_id=einvoice_id, visible=visible(request.user))
                results.append({"ok": True, "receipt": receipt_payload(receipt),
                                "einvoice": einvoice_brief(_get(einvoice.id, request.user)),
                                "warnings": warnings})
            except EInvoiceError as exc:
                results.append({"ok": False, "error": exc.as_dict(), "status": exc.status})
        if len(results) == 1 and not results[0]["ok"]:
            return Response({**results[0]["error"], "results": results}, status=results[0]["status"])
        imported = any(result["ok"] for result in results)
        return Response({"results": results, "imported": sum(1 for result in results if result["ok"])},
                        status=status.HTTP_201_CREATED if imported else status.HTTP_400_BAD_REQUEST)


class ExportZipView(APIView):
    """POST (``einvoice.issue``) ``{ids}``: the current files in a ZIP (attachment, ``no-store``)."""

    permission_classes = [ISSUE]

    def post(self, request):
        try:
            name, content = issue.export_zip(request_body(request).get("ids"), actor=request.user,
                                             visible=visible(request.user))
        except EInvoiceError as exc:
            return no_store(_error(exc))
        response = HttpResponse(content, content_type="application/zip")
        response["Content-Disposition"] = content_disposition_header(True, name)
        response["Content-Length"] = str(len(content))
        response["X-Content-Type-Options"] = "nosniff"
        return no_store(response)


class SeriesView(APIView):
    """GET (STAFF): the numbering series, each with ``default_for``: the document types a new draft
    takes it for when the office names no series (``drafts.default_types``, the rule of
    ``drafts.series_for``; for a series of the self-invoices, their TD01)."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        rows = list(EInvoiceSeries.objects.order_by("code"))
        defaults = drafts.default_types(rows)
        return Response([{"code": row.code, "description": row.description, "self_invoice": row.self_invoice,
                          "document_types": row.document_types, "is_active": row.is_active,
                          "default_for": defaults.get(row.code, [])}
                         for row in rows])


class CodeTablesView(APIView):
    """GET (STAFF) ``?date=``: the schema of a file made that day, the fiscal regimes and the VAT
    natures it accepts, the legal references in force."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        day = _date_param(request, "date") or timezone.localdate()
        schema, spec = tables.schema_for(day)
        regimes = []
        for code in sorted(set(FiscalRegimeCode.objects.values_list("code", flat=True))):
            row = tables.regime(code, day, schema)
            if row is not None:
                regimes.append({"code": row.code, "description": row.description, "verified": row.verified})
        natures = [{"code": row.code, "description": row.description, "stamp_duty": row.stamp_duty,
                    "verified": row.verified} for _code, row in sorted(tables.natures(day, schema).items())]
        references = []
        for concept in sorted(set(TaxLegalReference.objects.values_list("concept", flat=True))):
            reference = TaxLegalReference.objects.filter(concept=concept, valid_from__lte=day).filter(
                Q(valid_to__isnull=True) | Q(valid_to__gte=day)).order_by("-valid_from").first()
            if reference is not None:
                references.append({"concept": concept, "text": reference.text, "verified": reference.verified,
                                   "valid_from": reference.valid_from.isoformat()})
        return Response({"date": day.isoformat(), "schema_version": schema, "spec_version": spec,
                         "fiscal_regimes": regimes, "vat_natures": natures, "legal_references": references,
                         "payment_methods": list(drafts.PAYMENT_METHODS)})


class CandidatesView(APIView):
    """GET (STAFF) ``?customer_id=&source=partita|self_invoice|bulk_sale|purchase``: what the customer can
    be billed for (services.einvoicing.drafts.candidates). 400 ``invalid_parameter`` without the
    customer, ``invalid_source``; 404 for a customer that does not exist."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        customer_id = int_param(request, "customer_id")
        if customer_id is None:
            raise EInvoiceError(400, "invalid_parameter", "Indica il cliente.", field="customer_id")
        customer = Customer.objects.filter(pk=customer_id).first()
        if customer is None:
            raise EInvoiceError(404, "not_found", "Cliente non trovato.")
        source = request.query_params.get("source") or EInvoice.SOURCE_PARTITA
        results = drafts.candidates(customer, source)
        return Response({"customer_id": customer.id, "customer_number": customer.customer_number, "source": source,
                         "limit": drafts.CANDIDATES_LIMIT, "results": results})


_EInvoicingPolicyView = section_view("einvoicing")


class EInvoicingPolicyView(_EInvoicingPolicyView):
    """GET (STAFF) and PATCH (ADMINS) of the ``einvoicing`` section, with the read-only names of the
    adapters that exist (``adapters``: the e-invoices', ``rt_adapters``: the cash register's)."""

    @staticmethod
    def _adapters(response):
        if response.status_code == 200 and isinstance(response.data, dict):
            from ..services import einvoicing

            response.data["adapters"] = sorted(einvoicing.ADAPTERS)
            response.data["rt_adapters"] = sorted(rt.RT_ADAPTERS)
        return response

    def get(self, request):
        return self._adapters(super().get(request))

    def patch(self, request):
        return self._adapters(super().patch(request))


def customer_check_payload(check):
    return {**check, "einvoice_checked_at": iso(check["einvoice_checked_at"])}


class CustomerCheckView(APIView):
    """GET (STAFF): the FatturaPA data a customer misses; POST (``einvoice.issue``): the office
    checked them with the customer (``einvoice_checked_at``)."""

    permission_classes = [capability("einvoice.issue", read=STAFF)]

    def get(self, request, customer_id):
        customer = Customer.objects.filter(pk=customer_id).first()
        if customer is None:
            return Response({"detail": "Cliente non trovato.", "code": "not_found"}, status=404)
        return Response(customer_check_payload(issue.customer_check(customer)))

    def post(self, request, customer_id):
        customer = issue.mark_customer_checked(customer_id, actor=request.user)
        return Response(customer_check_payload(issue.customer_check(customer)))


def rt_document_payload(document, warnings):
    return {
        **document_brief(document),
        "rt_document_kind": document.rt_document_kind,
        "rt_original_id": document.rt_original_id,
        "customer_id": document.customer_id,
        "amount_cash": text(document.amount_cash),
        "amount_electronic": text(document.amount_electronic),
        "amount_not_collected": text(document.amount_not_collected),
        "vat_breakdown": document.vat_breakdown,
        "warnings": warnings,
    }


class RtDocumentsView(APIView):
    """POST (``einvoice.issue``; a void or a return, ``rt_original_id``, ADMINS): a commercial
    document of the cash register (services.einvoicing.rt)."""

    permission_classes = [ISSUE, fields_require(ADMINS, "rt_original_id")]

    @idempotent(projection=RT_PROJECTION)
    def post(self, request):
        document, warnings = rt.record(request_body(request), actor=request.user)
        return Response(rt_document_payload(document, warnings), status=status.HTTP_201_CREATED)


NUMBERING = capability("einvoicing.policy", read=STAFF)


class NumberingStartView(APIView):
    """GET (STAFF) ``?series=&year=``, PUT (ADMINS) ``{series, year, last_number, last_date, reason}``:
    the last document of the previous program in a series (an e-invoice series or ``DDT``) and year."""

    permission_classes = [NUMBERING]

    def get(self, request):
        return Response(starts.series_start(request.query_params.get("series"), request.query_params.get("year"),
                                            user=request.user))

    @idempotent(projection=("series", "year", "last_number", "last_date", "editable"))
    def put(self, request):
        return Response(starts.set_series_start(request_body(request), actor=request.user))


class ProgressiveView(APIView):
    """GET (STAFF), PUT (ADMINS) ``{last_progressive, reason}``: the progressive of the SdI files, only forward."""

    permission_classes = [NUMBERING]

    def get(self, request):
        return Response(starts.progressive(user=request.user))

    @idempotent(projection=("last_progressive", "next_progressive", "next_name", "editable"))
    def put(self, request):
        return Response(starts.set_progressive(request_body(request), actor=request.user))


urlpatterns = [
    path("numbering/start/", NumberingStartView.as_view(), name="numbering-start"),
    path("numbering/progressive/", ProgressiveView.as_view(), name="numbering-progressive"),
    path("admin-policy/einvoicing/", EInvoicingPolicyView.as_view(), name="admin-policy-einvoicing"),
    path("einvoices/", EInvoicesView.as_view(), name="einvoices"),
    path("einvoices/candidates/", CandidatesView.as_view(), name="einvoice-candidates"),
    path("einvoices/series/", SeriesView.as_view(), name="einvoice-series"),
    path("einvoices/code-tables/", CodeTablesView.as_view(), name="einvoice-code-tables"),
    path("einvoices/receipts/", ReceiptsUploadView.as_view(), name="einvoice-receipts"),
    path("einvoices/export-zip/", ExportZipView.as_view(), name="einvoice-export-zip"),
    path("einvoices/customers/<int:customer_id>/check/", CustomerCheckView.as_view(), name="einvoice-customer-check"),
    path("einvoices/<int:pk>/", EInvoiceDetailView.as_view(), name="einvoice-detail"),
    path("einvoices/<int:pk>/checks/", EInvoiceChecksView.as_view(), name="einvoice-checks"),
    path("einvoices/<int:pk>/refresh/", RefreshView.as_view(), name="einvoice-refresh"),
    path("einvoices/<int:pk>/generate/", GenerateView.as_view(), name="einvoice-generate"),
    path("einvoices/<int:pk>/regenerate/", RegenerateView.as_view(), name="einvoice-regenerate"),
    path("einvoices/<int:pk>/mark-sent/", MarkSentView.as_view(), name="einvoice-mark-sent"),
    path("einvoices/<int:pk>/discard/", DiscardView.as_view(), name="einvoice-discard"),
    path("einvoices/<int:pk>/courtesy-copy/", CourtesyCopyView.as_view(), name="einvoice-courtesy-copy"),
    path("einvoices/<int:pk>/credit-note/", CreditNoteView.as_view(), name="einvoice-credit-note"),
    path("einvoices/<int:pk>/xml/", EInvoiceXmlView.as_view(), name="einvoice-xml"),
    path("einvoices/<int:pk>/pdf/", CourtesyCopyPdfView.as_view(), name="einvoice-pdf"),
    path("einvoices/<int:pk>/transmissions/<int:transmission_id>/xml/", TransmissionXmlView.as_view(),
         name="einvoice-transmission-xml"),
    path("einvoices/<int:pk>/receipts/<int:receipt_id>/file/", ReceiptFileView.as_view(), name="einvoice-receipt-file"),
    path("rt-documents/", RtDocumentsView.as_view(), name="rt-documents"),
]
