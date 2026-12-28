"""The drafts of the e-invoices (WG-F, docs/specs/parere-ondata-g.md §3.2-§3.4, §3.9): built from what
they bill, edited while they are drafts, never numbered (the number comes at the generation).

``create(data, *, actor) -> (einvoice, warnings)``, ``source``:

- ``partita`` ``{ticket_ids, document_type: TD01|TD24}``: the closed charges of the partite of one
  customer (409 ``charges_open``), each line gross as the partita's summary says (review C2: what
  the customer pays), the molenda's lines too: the service is invoiced for its total, cash plus
  the value of the oil (permuta, review C1). A partita already in an e-invoice that is not
  discarded nor credited (a credit note TD04 that certifies reverses it: the partita can be
  invoiced again): 409 ``already_invoiced {ticket_id, einvoice_id, status}``; already certified by
  another document (an import from Fatture in Cloud, a manual one): 409 ``already_certified``,
  unless an administrator gives ``override_reason`` (the view lets only the ADMINS send it). A
  line whose item is not the milling and has no rate of its own: 400 ``vat_rate_required`` (the
  default rate is the oil's, for the milling only); a rate of zero: 400 ``vat_nature_required``.
  The default date (``issued_on``): a TD01 the day of the effettuazione (review F-1: a service is
  effected at its payment, DPR 633/72 art. 6 c. 3, from 2027 TU IVA art. 72: the latest payment of
  the partite, the delivery of the molenda's oil a payment in kind, else ``operation_date``), or
  the date of the last numbered invoice of its series in that year when that is later (the final
  review of wave G: the default never fails ``date_before_previous``; the info warning
  ``date_after_effettuazione {effettuazione, previous_number, previous_date}``, and the file states
  the payments' effettuazione in its Causale, art. 21 c. 2 lett. g-bis); a TD24 the last operation
  of the month. A date the office gives is never changed;
- ``byproduct_sale`` ``{sale_id, document_type?}``: the lines of a sale (their frozen VAT and
  gross), a sale with a customer (400 ``customer_required``), not voided, not certified already;
- ``retail_sale`` ``{sale_id}`` (wave H, WH-R, docs/specs/parere-ondata-h.md §5.2 point 5): the
  invoice a customer asks for at the counter, a TD01 with the lines of the counter sale (an article
  with its lot, a by-product; their frozen rate and gross) and the commercial document it refers to
  in its Causale (``notes``); a sale confirmed, not voided, with its customer (400
  ``customer_required``), not in another live invoice (409 ``already_invoiced``). Its commercial
  document certifies the sale anyway: how not to count the fees twice is to be verified (the
  counter warns ``invoice_double_count_unverified``);
- ``free`` ``{customer_id, prices_include_vat?, lines: [{description, quantity?, unit?,
  unit_price, vat_rate, vat_nature?, delivery_note_id?}]}``: lines entered by the office (gross
  or net per ``prices_include_vat``, default the price list's policy), a DDT of the customer per
  line for a TD24 of goods;
- ``self_invoice`` ``{ticket_id, unit_price?}``: the self-invoice of the oil of the molenda given by
  an exempt agricultural producer (DPR 633/72 art. 34 c. 6; from 2027 TU IVA art. 133 c. 5):
  TD01 in the series of the self-invoices (AF), the producer as the seller and the mill as the
  buyer, SoggettoEmittente CC; quantity the molenda's kg, the value per kg the delivery's (the
  price list's ``oil_value_per_kg``) unless given, the taxable kg × value at the cent, the VAT at
  the compensation rate ``AGRI_COMPENSATION_OLIVE_OIL`` (409 ``compensation_rate_missing`` while
  it is not set: the opinion did not read the table); 409 ``self_invoice_not_exempt`` for a
  producer that is not ``agri_exempt``, ``no_molenda`` without a molenda;
- ``credit_note(original_id, data, *, actor)`` (ADMINS): the TD04 of an issued invoice (delivered or
  issued without delivery: 409 ``original_not_issued``), its lines copied, the original named
  (DatiFattureCollegate), ``reason`` required; 400 ``credit_note_requires_original``,
  ``credit_note_customer_mismatch``; 409 ``already_credited``. Its certification voids the
  original's FiscalDocument (``fiscal_cancellation`` with the TD04's number and date).

Common fields: ``issued_on`` (never in the future), ``series`` (a code among the active series
that number the document type; default ``A``, ``D`` for a TD24 (review F-2: the deferred invoices
dated in the previous month never follow a TD01 of this month in the same series; migration 0108),
``AF`` for the self-invoices; a change of ``document_type`` alone moves the series and the date to
the new type's defaults only while they are the previous type's defaults, or when the series does
not number the new type: what the office chose stays, and a type without a default date never
clears one), ``notes`` (printed as Causale), ``payment_method`` (MPxx) and ``payment_due_date``
(DatiPagamento).

``update(einvoice_id, data, *, actor)``: a draft's header fields, its customer and lines when it is
``free``, a line's ``description``; ``refresh`` rebuilds the lines from the source; ``delete``
removes a draft (it consumed no number). From ``generated`` on: 409 ``document_immutable``.

Every change recomputes the amounts (services.einvoicing.amounts) and the stamp duty (§3.3: the
lines whose nature counts for it above ``BOLLO_THRESHOLD`` give ``BOLLO_AMOUNT`` virtual; with the
policy ``bollo_charged_to_customer`` a line "Rimborso imposta di bollo" N1 bills it; never on a
self-invoice). Audit ``einvoice.draft_created`` / ``draft_updated`` / ``draft_deleted`` with ids,
codes and amounts.
"""

from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import Exists, Min, OuterRef, Prefetch, Q, Sum
from django.utils import timezone

from ... import realtime
from ...consumers import user_group
from ...models import (
    AdminPolicy,
    AppConfiguration,
    ByProductSale,
    Customer,
    DeliveryNote,
    EInvoice,
    EInvoiceLine,
    EInvoiceSeries,
    MillingBatch,
    OilSettlement,
    PartitaCharge,
    PaymentAllocation,
    PriceList,
    PriceListItem,
    QueueTicket,
    UserProfile,
)
from ...permissions import CAPABILITIES
from .. import credits, pricing, staff_alerts, thresholds
from ..audit import record as audit
from ..common import quantize, text, user_or_none
from ..partita import require_third_party
from . import amounts, starts, tables
from .common import (
    GRAM,
    MAX_QUANTITY,
    MAX_UNIT_PRICE,
    PRICE_STEP,
    ZERO,
    EInvoiceError,
    optional_text,
    parse_day,
    parse_decimal,
    parse_id,
    quantity_text,
    reason_text,
)
from .parties import latin

MAX_LINES = 200
DRAFT_SOURCES = (EInvoice.SOURCE_PARTITA, EInvoice.SOURCE_BYPRODUCT_SALE, EInvoice.SOURCE_FREE, EInvoice.SOURCE_SELF_INVOICE,
                 # WH-P: the bulk oil sold, the self-invoice of the olives or the oil bought from an exempt producer
                 EInvoice.SOURCE_BULK_SALE, EInvoice.SOURCE_PURCHASE,
                 # WH-R: the invoice a customer asks for at the counter
                 EInvoice.SOURCE_RETAIL_SALE,
                 # WH-C: the invoice on a contributing member's behalf at a payment (art. 34 c. 7)
                 EInvoice.SOURCE_MEMBER_SETTLEMENT)
# the sources of a self-invoice (art. 34 c. 6: series AF, SoggettoEmittente CC, TD01); WH-C: the invoice on
# a member's behalf has the same shape (the member the seller, CC, TD01), in its own series (AS)
SELF_INVOICE_SOURCES = (EInvoice.SOURCE_SELF_INVOICE, EInvoice.SOURCE_PURCHASE, EInvoice.SOURCE_MEMBER_SETTLEMENT)
INVOICE_TYPES = (EInvoice.TD01, EInvoice.TD24)
BILLING_TYPES = (EInvoice.TD01, EInvoice.TD02, EInvoice.TD24)
UNITS = {
    PriceListItem.UNIT_KG: "kg", PriceListItem.UNIT_QUINTAL: "q.le", PriceListItem.UNIT_HOUR: "ore",
    PriceListItem.UNIT_PIECE: "pz", PriceListItem.UNIT_KG_MONTH: "kg/mese",
}
PAYMENT_METHODS = tuple(f"MP{n:02d}" for n in range(1, 24))
STAMP_DUTY_DESCRIPTION = "Rimborso imposta di bollo"
STAMP_DUTY_NATURE = "N1"
OIL_DESCRIPTION = "Olio di oliva ceduto in permuta (molenda)"
DEFAULT_SERIES = "A"
SELF_INVOICE_SERIES = "AF"
# review F-2: the series of the deferred invoices (seeded by migration 0108): a TD24 dated in the
# previous month never follows, in its series, a TD01 of this month
DEFERRED_SERIES = "D"
# the document types a new draft takes a default series for, by the series' ``self_invoice`` (the
# self-invoice is a TD01); a credit note takes its original's series when that numbers a TD04
DRAFT_TYPES = {False: INVOICE_TYPES, True: (EInvoice.TD01,)}


def publish(einvoice, actor=None):
    """``einvoice.updated {id, status}`` after the commit: to the office, or for an invoice on a
    member's behalf only to the sockets of the holders of ``cooperative.settlement``."""
    if einvoice.source != EInvoice.SOURCE_MEMBER_SETTLEMENT:
        staff_alerts.publish("einvoice.updated", actor=actor, id=einvoice.id, status=einvoice.status)
        return
    holders = UserProfile.objects.filter(role__in=CAPABILITIES["cooperative.settlement"], user__is_active=True)
    payload = {"event": "einvoice.updated", "id": einvoice.id, "status": einvoice.status}
    if getattr(actor, "is_authenticated", False):
        payload["actor_id"] = actor.pk
    groups = [user_group(user_id) for user_id in holders.values_list("user_id", flat=True)]
    if groups:
        realtime.publish_after_commit(groups, payload)


def _immutable(einvoice):
    return EInvoiceError(409, "document_immutable",
                         "La fattura è già generata: si annulla con una nota di credito, o si corregge e si reinvia "
                         "dopo uno scarto.", einvoice_id=einvoice.id, status=einvoice.status)


def locked(einvoice_id):
    einvoice = EInvoice.objects.select_for_update(of=("self",)).select_related("customer", "series").filter(
        pk=einvoice_id).first()
    if einvoice is None:
        raise EInvoiceError(404, "not_found", "Fattura elettronica non trovata.")
    return einvoice


def number_text(einvoice):
    """The Numero of the file: ``A/12`` (series and number; the year is the date's)."""
    if einvoice.number is None:
        return None
    return f"{einvoice.series.code}/{einvoice.number}"


# --- series and header fields ------------------------------------------------------------------


def default_code(document_type, *, self_invoice):
    """The code of the series a document takes when the office names none: ``AF`` for a
    self-invoice, ``D`` for a TD24 (review F-2), else ``A``."""
    if self_invoice:
        return SELF_INVOICE_SERIES
    return DEFERRED_SERIES if document_type == EInvoice.TD24 else DEFAULT_SERIES


def default_series(rows, document_type, *, self_invoice):
    """The default series of ``document_type`` among ``rows`` (series ordered by code): of the
    active ones that number it for ``self_invoice``, the one of ``default_code``, else the base one
    (``A``, ``AF`` for the self-invoices), else the first by code; None without any."""
    usable = [row for row in rows if row.is_active and row.self_invoice == self_invoice
              and document_type in (row.document_types or [])]
    by_code = {row.code: row for row in usable}
    base = SELF_INVOICE_SERIES if self_invoice else DEFAULT_SERIES
    return by_code.get(default_code(document_type, self_invoice=self_invoice)) or by_code.get(base) or (
        usable[0] if usable else None)


def default_types(rows):
    """``{code: [document types]}``: the types each series of ``rows`` (ordered by code) is the
    default of for a new draft (``DRAFT_TYPES``, ``default_series``): ``GET /einvoices/series/``
    names them as ``default_for``."""
    found = {}
    for self_invoice, kinds in DRAFT_TYPES.items():
        for kind in kinds:
            series = default_series(rows, kind, self_invoice=self_invoice)
            if series is not None:
                found.setdefault(series.code, []).append(kind)
    return found


def series_for(code, document_type, *, self_invoice):
    queryset = EInvoiceSeries.objects.filter(is_active=True, self_invoice=self_invoice,
                                             document_types__contains=[document_type])
    if code not in (None, ""):
        series = queryset.filter(code=code).first() if isinstance(code, str) else None
        if series is None:
            raise EInvoiceError(400, "invalid_series", "Serie non attiva o che non numera questo tipo di documento.",
                                field="series", document_type=document_type)
        return series
    series = default_series(list(queryset.order_by("code")), document_type, self_invoice=self_invoice)
    if series is None:
        raise EInvoiceError(409, "series_missing", "Nessuna serie attiva numera questo tipo di documento.",
                            document_type=document_type)
    return series


def _default_series_id(document_type, *, self_invoice):
    """The id of the series ``series_for(None, ...)`` would give ``document_type``, or None."""
    rows = EInvoiceSeries.objects.filter(is_active=True, self_invoice=self_invoice, document_types__contains=[document_type])
    series = default_series(list(rows.order_by("code")), document_type, self_invoice=self_invoice)
    return series.pk if series is not None else None


def _header(data, einvoice, *, allow_type=True):
    """The header fields of ``data`` on ``einvoice`` (not saved). A new ``document_type`` without
    ``series``: the series follows the new type (its default) only while it is the previous type's
    default, or when it does not number the new type; one the office chose stays (the final review
    of wave G)."""
    type_changed = False
    previous_default = None
    if "document_type" in data:
        kind = data.get("document_type")
        allowed = INVOICE_TYPES if allow_type else (einvoice.document_type,)
        if kind not in allowed:
            raise EInvoiceError(400, "invalid_document_type", "Tipo di documento non ammesso qui.", field="document_type",
                                allowed=list(allowed))
        type_changed = einvoice.series_id is not None and kind != einvoice.document_type
        if type_changed and "series" not in data:
            previous_default = _default_series_id(einvoice.document_type, self_invoice=einvoice.self_invoice)
        einvoice.document_type = kind
    if "issued_on" in data:
        einvoice.issued_on = parse_day(data.get("issued_on"), "issued_on") if data.get("issued_on") not in (None, "") else None
    if "notes" in data:
        einvoice.notes = optional_text(data.get("notes"), "notes", 1000)
    if "payment_method" in data:
        method = data.get("payment_method") or ""
        if method and method not in PAYMENT_METHODS:
            raise EInvoiceError(400, "invalid_payment_method", "Modalità di pagamento: MP01-MP23.", field="payment_method")
        einvoice.payment_method = method
    if "payment_due_date" in data:
        value = data.get("payment_due_date")
        einvoice.payment_due_date = parse_day(value, "payment_due_date", allow_future=True) if value not in (None, "") else None
    if "series" in data or einvoice.series_id is None:
        einvoice.series = series_for(data.get("series"), einvoice.document_type, self_invoice=einvoice.self_invoice)
    elif (type_changed and einvoice.series_id == previous_default) or (
            einvoice.document_type not in (einvoice.series.document_types or [])):
        # the new type's default series (a TD24 goes to D, back to A as a TD01)
        einvoice.series = series_for(None, einvoice.document_type, self_invoice=einvoice.self_invoice)
    if einvoice.payment_due_date is not None and not einvoice.payment_method:
        raise EInvoiceError(400, "invalid_payment_method", "La scadenza richiede la modalità di pagamento.",
                            field="payment_method")


# --- lines of a partita --------------------------------------------------------------------------


def operation_date(ticket):
    """The day of a partita's operation: its delivery, else the end of its milling, else its day."""
    settlement = OilSettlement.objects.filter(ticket_id=ticket.id).only("delivered_at").first()
    if settlement is not None and settlement.delivered_at is not None:
        return timezone.localtime(settlement.delivered_at).date()
    completed = MillingBatch.objects.filter(ticket_id=ticket.id).values_list("completed_at", flat=True).first()
    if completed is not None:
        return timezone.localtime(completed).date()
    return pricing.partita_day(ticket)


def payment_days(ticket):
    """The days of the payments of a partita: the payments not voided allocated to its credits, and
    the delivery of the molenda's oil (a payment in kind, the permuta: review C1), sorted."""
    days = set(PaymentAllocation.objects.filter(credit__ticket_id=ticket.id, payment__voided_at__isnull=True)
               .values_list("payment__received_on", flat=True))
    settlement = OilSettlement.objects.filter(ticket_id=ticket.id).only(
        "delivered_at", "molenda_kg", "amount_settled_in_oil").first()
    if settlement is not None and settlement.delivered_at is not None and (
            (settlement.molenda_kg or 0) > 0 or (settlement.amount_settled_in_oil or 0) > 0):
        days.add(timezone.localtime(settlement.delivered_at).date())
    return sorted(days)


def effettuazione(ticket):
    """``(first, last)``: the days a partita's service is effected (review F-1; DPR 633/72 art. 6
    c. 3, from 2027 TU IVA art. 72): at its payments (``payment_days``), else the day of its
    operation (``operation_date``). An immediate invoice (TD01) is dated ``last`` by default and
    is late more than ``INVOICE_ISSUE_DAYS`` after ``first`` (every payment is an effettuazione
    for its amount).

    For an unpaid service the ``operation_date`` fallback is a convenience (the default date, the
    ``invoice_late`` term, ``date_after_effettuazione``), not the legal effettuazione: an invoice
    issued before any payment effects the operation itself, at the invoice's date (art. 6 c. 4).
    The Causale's "Data di effettuazione" (``issue.effettuazione_days``) states payments only."""
    days = payment_days(ticket)
    if not days:
        day = operation_date(ticket)
        return day, day
    return days[0], days[-1]


def credited():
    """The ``Exists`` of a certifying credit note (TD04) of the invoice ``OuterRef("pk")``: it
    reverses the invoice, whose partite and sale can be invoiced again (review #1)."""
    return Exists(EInvoice.objects.filter(corrects_id=OuterRef("pk"), document_type=EInvoice.TD04,
                                          status__in=EInvoice.CERTIFYING_STATUSES))


def live_invoices():
    """The e-invoices that bill what they name: not discarded, not reversed by a certifying TD04."""
    return EInvoice.objects.exclude(status=EInvoice.STATUS_DISCARDED).exclude(credited())


def _active_lines(ticket_ids, *, kinds, exclude=None):
    queryset = EInvoiceLine.objects.filter(ticket_id__in=list(ticket_ids), kind__in=kinds,
                                           einvoice__in=live_invoices()).select_related("einvoice")
    if exclude is not None:
        queryset = queryset.exclude(einvoice_id=exclude)
    return queryset


def invoiced_line(ticket_id):
    """The first line of a live e-invoice (``live_invoices``, a draft too) that bills a charge of the
    partita ``ticket_id``, or None: pricing.reopen refuses with 409 ``charges_invoiced`` (its
    automatic charges are the lines' ``charge``, PROTECT)."""
    return _active_lines([ticket_id], kinds=[EInvoiceLine.KIND_CHARGE]).order_by("einvoice_id", "line_number").first()


def check_partite_free(ticket_ids, *, exclude=None, override_reason=""):
    """409 ``already_invoiced`` / ``already_certified`` (see the module) for ``ticket_ids``."""
    busy = _active_lines(ticket_ids, kinds=[EInvoiceLine.KIND_CHARGE], exclude=exclude).filter(
        einvoice__document_type__in=BILLING_TYPES).order_by("ticket_id", "einvoice_id").first()
    if busy is not None:
        raise EInvoiceError(409, "already_invoiced", "La partita è già in una fattura elettronica.",
                            ticket_id=busy.ticket_id, einvoice_id=busy.einvoice_id, status=busy.einvoice.status)
    if override_reason:
        return
    states = credits.certification(ticket_ids)
    for ticket_id in sorted(ticket_ids):
        state = states.get(ticket_id)
        if state is not None and state["certified"] > 0:
            raise EInvoiceError(409, "already_certified",
                                "La partita è già certificata da un altro documento fiscale: solo un amministratore, "
                                "con un motivo, può emettere comunque la fattura.",
                                ticket_id=ticket_id, certified=text(state["certified"]))


CANDIDATE_SOURCES = (EInvoice.SOURCE_PARTITA, EInvoice.SOURCE_SELF_INVOICE, EInvoice.SOURCE_BULK_SALE,
                     EInvoice.SOURCE_PURCHASE)
CANDIDATES_LIMIT = 200


def _billing(row):
    """The live e-invoice of a candidate (``live_invoices``, a draft too), or the nulls when it is free."""
    number = row["einvoice__number"] if row else None
    return {
        "einvoice_id": row["einvoice_id"] if row else None, "einvoice_status": row["einvoice__status"] if row else None,
        "einvoice_document_type": row["einvoice__document_type"] if row else None,
        "einvoice_number_text": f"{row['einvoice__series__code']}/{number}" if number is not None else None,
    }


BILLING_VALUES = ("einvoice_id", "einvoice__status", "einvoice__document_type", "einvoice__series__code", "einvoice__number")


def _bulk_sale_candidates(customer, limit):
    """WH-P: the customer's bulk oil sales (``destination=sale``, not voided), the newest first: kg, the
    amounts, the DDT (a TD24 needs it issued) and the live e-invoice that bills them."""
    from ...models import BulkOilSale

    sales = list(BulkOilSale.objects.filter(buyer=customer, destination=BulkOilSale.DEST_SALE, voided_at__isnull=True)
                 .select_related("campaign", "delivery_note").annotate(total_kg=Sum("lines__kg"))
                 .order_by("-delivered_at", "-id")[:limit])
    busy = {}
    for row in (EInvoiceLine.objects.filter(bulk_sale_line__sale_id__in=[sale.id for sale in sales], einvoice__in=live_invoices())
                .order_by("bulk_sale_line__sale_id", "einvoice_id").values("bulk_sale_line__sale_id", *BILLING_VALUES)):
        busy.setdefault(row["bulk_sale_line__sale_id"], row)
    results = []
    for sale in sales:
        note = sale.delivery_note
        results.append({
            "kind": "bulk_sale", "sale_id": sale.id, "campaign": sale.campaign.label,
            "delivered_at": timezone.localtime(sale.delivered_at).isoformat(),
            "kg": text(sale.total_kg), "taxable_amount": text(sale.taxable_amount), "vat_amount": text(sale.vat_amount),
            "total_amount": text(sale.total_amount), "priced": sale.total_amount is not None,
            "delivery_note": {"id": note.id, "number": note.number, "year": note.year, "status": note.status,
                              "issued_on": note.issued_on.isoformat()} if note is not None else None,
            **_billing(busy.get(sale.id)),
        })
    return results


def _purchase_candidates(customer, limit):
    """WH-P: what the mill self-invoices to the exempt producer ``customer``: its approved intakes and its
    priced oil purchases (not voided), the newest first, with the live self-invoice that bills each."""
    from ...models import OilPurchase, OliveIntake

    intakes = list(OliveIntake.objects.filter(supplier=customer, price_status=OliveIntake.PRICE_APPROVED, voided_at__isnull=True,
                                              amount__isnull=False).select_related("campaign").order_by("-received_at", "-id")[:limit])
    purchases = list(OilPurchase.objects.filter(supplier=customer, amount__isnull=False, voided_at__isnull=True)
                     .select_related("campaign").order_by("-purchased_at", "-id")[:limit])
    busy = {}
    for row in (EInvoiceLine.objects.filter(Q(olive_intake__in=[intake.id for intake in intakes])
                                            | Q(oil_purchase__in=[purchase.id for purchase in purchases]),
                                            einvoice__in=live_invoices())
                .order_by("einvoice_id").values("olive_intake_id", "oil_purchase_id", *BILLING_VALUES)):
        busy.setdefault(("intake", row["olive_intake_id"]) if row["olive_intake_id"] else ("oil_purchase", row["oil_purchase_id"]), row)
    results = [{
        "kind": "intake", "intake_id": intake.id, "weighing_id": intake.weighing_id, "campaign": intake.campaign.label,
        "delivered_at": timezone.localtime(intake.received_at).isoformat(), "kg": quantity_text(intake.kg),
        "amount": text(intake.amount), **_billing(busy.get(("intake", intake.id))),
    } for intake in intakes]
    results += [{
        "kind": "oil_purchase", "oil_purchase_id": purchase.id, "campaign": purchase.campaign.label,
        "delivered_at": timezone.localtime(purchase.purchased_at).isoformat(), "kg": text(purchase.kg),
        "amount": text(purchase.amount), **_billing(busy.get(("oil_purchase", purchase.id))),
    } for purchase in purchases]
    return sorted(results, key=lambda row: row["delivered_at"], reverse=True)[:limit]


def candidates(customer, source, *, limit=CANDIDATES_LIMIT):
    """What ``customer`` can be billed for, for the picker of a new draft, in a constant number of
    queries: its partite from the milling on (``pricing.CHARGEABLE_STATUSES``), the newest first,
    at most ``limit``; for ``self_invoice`` only those with a molenda delivered (``molenda_kg``).
    Each: ``ticket_id``, ``queue_number``, ``campaign``, ``ticket_status``, ``charges_closed``, the
    olives' ``olives_kg`` (3 decimals), the gross total of its charges ``charges_total``
    (``pricing.gross_total``: the stored lines once closed, else computed now; None while a gross
    is unknown), the live e-invoice that already bills it (``live_invoices``, a draft too:
    ``einvoice_id``, ``einvoice_status``, ``einvoice_document_type``, ``einvoice_number_text``; None
    when free) and, for ``partita``, what other documents certify of it (``certified``: an override
    is needed above zero). Ids, numbers, states, kg and amounts only. 400 ``invalid_source``."""
    if source not in CANDIDATE_SOURCES:
        raise EInvoiceError(400, "invalid_source", "Origine: partita, self_invoice, bulk_sale o purchase.", field="source",
                            allowed=list(CANDIDATE_SOURCES))
    if source == EInvoice.SOURCE_BULK_SALE:
        return _bulk_sale_candidates(customer, limit)
    if source == EInvoice.SOURCE_PURCHASE:
        return _purchase_candidates(customer, limit)
    self_invoice = source == EInvoice.SOURCE_SELF_INVOICE
    tickets = QueueTicket.objects.filter(customer=customer, status__in=pricing.CHARGEABLE_STATUSES)
    if self_invoice:
        tickets = tickets.filter(settlement__molenda_kg__gt=0)
    # what pricing.gross_total reads, prefetched: no query per partita
    tickets = list(
        tickets.select_related("campaign", "customer").annotate(first_weighing_at=Min("weighings__occurred_at"))
        .prefetch_related("weighings", Prefetch("charges", queryset=PartitaCharge.objects.select_related("item")))
        .order_by("-id")[:limit]
    )
    ids = [ticket.id for ticket in tickets]
    vat = pricing.VatContext(eager=True)
    catalog = pricing.PriceCatalog()
    config = AppConfiguration.get_current()
    kind = EInvoiceLine.KIND_MOLENDA_OIL if self_invoice else EInvoiceLine.KIND_CHARGE
    busy = {}
    for row in _active_lines(ids, kinds=[kind]).order_by("ticket_id", "einvoice_id").values("ticket_id", *BILLING_VALUES):
        busy.setdefault(row["ticket_id"], row)
    molenda = dict(OilSettlement.objects.filter(ticket_id__in=ids).values_list("ticket_id", "molenda_kg")) \
        if self_invoice else {}
    states = {} if self_invoice else credits.certification(ids, vat=vat)
    results = []
    for ticket in tickets:
        entry = {
            "ticket_id": ticket.id, "queue_number": ticket.queue_number, "campaign": ticket.campaign.label,
            "ticket_status": ticket.status, "charges_closed": ticket.charges_closed_at is not None,
            "olives_kg": quantity_text(ticket.olives_kg),
            "charges_total": text(pricing.gross_total(ticket, vat=vat, catalog=catalog, config=config)),
            **_billing(busy.get(ticket.id)),
        }
        if self_invoice:
            entry["molenda_kg"] = str(Decimal(molenda[ticket.id]).quantize(GRAM)) if ticket.id in molenda else None
        else:
            state = states.get(ticket.id)
            entry["certified"] = text(state["certified"]) if state is not None else None
        results.append(entry)
    return results


def _lock_tickets(ticket_ids):
    """The partite locked by id; 409 ``own_partita_not_supported`` for an own one (wave H, H0-1: the
    mill invoices no charge and no molenda of its own olives)."""
    tickets = {ticket.id: ticket for ticket in QueueTicket.objects.select_for_update(of=("self",)).filter(
        pk__in=list(ticket_ids)).select_related("customer", "campaign", "charges_closed_by").order_by("id")}
    for ticket in tickets.values():
        require_third_party(ticket)
    return tickets


def _partita_lines(tickets):
    lines = []
    for ticket in tickets:
        if ticket.charges_closed_at is None:
            raise EInvoiceError(409, "charges_open", "Chiudi gli addebiti della partita prima di fatturarla.",
                                ticket_id=ticket.id)
        summary = pricing.summary(ticket)
        charges = {charge.id: charge for charge in ticket.charges.select_related("item")}
        for line in summary["lines"]:
            charge = charges.get(line["id"])
            item = charge.item if charge is not None else None
            if line["vat_rate"] is None or (item is not None and item.kind != PriceListItem.KIND_MILLING
                                            and item.vat_rate is None):
                raise EInvoiceError(400, "vat_rate_required",
                                    "La voce non ha un'aliquota IVA propria: quella di default vale solo per la molitura.",
                                    ticket_id=ticket.id, charge_id=line["id"])
            rate = Decimal(line["vat_rate"])
            if rate == 0:
                raise EInvoiceError(400, "vat_nature_required", "Una voce ad aliquota zero richiede la natura IVA.",
                                    ticket_id=ticket.id, charge_id=line["id"])
            if line["amount_gross"] is None:
                raise EInvoiceError(409, "threshold_missing", "Aliquota IVA di default non definita.",
                                    threshold=thresholds.DEFAULT_VAT_RATE)
            gross = quantize(line["amount_gross"])
            if gross <= 0:
                continue
            quantity = Decimal(line["quantity"])
            description = latin(f"{line['description']} - partita n. {ticket.queue_number} ({ticket.campaign.label})", 1000)
            lines.append(EInvoiceLine(
                kind=EInvoiceLine.KIND_CHARGE, description=description,
                quantity=quantity if quantity > 0 and line["unit"] != PriceListItem.UNIT_FLAT else None,
                unit_of_measure=UNITS.get(line["unit"], "") if quantity > 0 else "", unit_price=None, total_price=ZERO,
                vat_rate=rate, vat_nature="", ticket=ticket, charge=charge, amount_gross=gross,
                other_data=[{"type": "MOLENDA", "text": "Regolato in olio (permuta)"}] if line.get("settled_in_oil") else [],
            ))
    return lines


# --- lines of a sale, free lines, the self-invoice -------------------------------------------------


def _sale_lines(sale):
    lines = []
    for line in sale.lines.select_related("product").order_by("id"):
        if Decimal(line.vat_rate) == 0:
            raise EInvoiceError(400, "vat_nature_required", "Una riga ad aliquota zero richiede la natura IVA.",
                                sale_line_id=line.id)
        lines.append(EInvoiceLine(
            kind=EInvoiceLine.KIND_BYPRODUCT, description=latin(line.product.name, 1000), quantity=Decimal(line.units),
            unit_of_measure="pz", unit_price=None, total_price=ZERO, vat_rate=Decimal(line.vat_rate), vat_nature="",
            amount_gross=quantize(line.amount_gross),
        ))
    return lines


def _nature_value(value, rate, field, day):
    nature = value.strip().upper() if isinstance(value, str) else ""
    if rate == 0:
        if not nature:
            raise EInvoiceError(400, "vat_nature_required", "Aliquota zero: indica la natura IVA (N1…N7).", field=field)
        schema, _spec = tables.schema_for(day)
        if tables.nature(nature, day, schema) is None:
            raise EInvoiceError(400, "vat_nature_invalid", "Natura IVA non valida a questa data.", field=field,
                                nature=nature)
        return nature
    if nature:
        raise EInvoiceError(400, "vat_nature_not_allowed", "La natura IVA si indica solo con aliquota zero.", field=field)
    return ""


def _free_lines(raw, customer, *, prices_include_vat, day):
    if not isinstance(raw, list) or not raw:
        raise EInvoiceError(400, "lines_required", "Indica almeno una riga.", field="lines")
    if len(raw) > MAX_LINES:
        raise EInvoiceError(400, "too_many_lines", f"Al massimo {MAX_LINES} righe.", field="lines")
    notes = {}
    lines = []
    for index, entry in enumerate(raw):
        if not isinstance(entry, dict):
            raise EInvoiceError(400, "invalid_line", "Riga non valida.", index=index)
        description = latin(entry.get("description"), 1000) if isinstance(entry.get("description"), str) else ""
        if not description:
            raise EInvoiceError(400, "invalid_line", "Descrizione mancante.", index=index, field="description")
        quantity = parse_decimal(entry.get("quantity"), f"lines[{index}].quantity", places=3, minimum=GRAM,
                                 maximum=MAX_QUANTITY, required=False)
        price = parse_decimal(entry.get("unit_price"), f"lines[{index}].unit_price", places=8, minimum=ZERO,
                              maximum=MAX_UNIT_PRICE)
        if entry.get("vat_rate") in (None, ""):
            raise EInvoiceError(400, "vat_rate_required", "Indica l'aliquota IVA della riga.", index=index)
        rate = parse_decimal(entry.get("vat_rate"), f"lines[{index}].vat_rate", places=2, minimum=ZERO,
                             maximum=Decimal("100"))
        nature = _nature_value(entry.get("vat_nature"), rate, f"lines[{index}].vat_nature", day)
        unit = optional_text(entry.get("unit"), f"lines[{index}].unit", 10)
        amount = quantize(price * quantity) if quantity is not None else quantize(price)
        note = None
        if entry.get("delivery_note_id") not in (None, ""):
            note_id = parse_id(entry.get("delivery_note_id"), f"lines[{index}].delivery_note_id")
            note = notes.get(note_id) or DeliveryNote.objects.filter(pk=note_id).first()
            if note is None or note.customer_id != customer.id or note.status != DeliveryNote.STATUS_ISSUED:
                raise EInvoiceError(400, "invalid_delivery_note", "DDT non trovato, annullato o di un altro cliente.",
                                    index=index, delivery_note_id=note_id)
            notes[note_id] = note
        line = EInvoiceLine(kind=EInvoiceLine.KIND_FREE, description=description, quantity=quantity,
                            unit_of_measure=unit if quantity is not None else "", vat_rate=rate, vat_nature=nature,
                            delivery_note=note, total_price=ZERO, unit_price=None)
        if prices_include_vat:
            line.amount_gross = amount
        else:
            line.total_price = amount
            line.unit_price = price
        lines.append(line)
    return lines


def oil_value_per_kg(settlement):
    """The value per kg of the molenda's oil at the delivery: the rate of a delivery in ``value`` mode,
    else the price list's ``oil_value_per_kg`` of the partita, else None."""
    if settlement.molenda_mode == PriceList.MOLENDA_VALUE and settlement.molenda_rate:
        return Decimal(settlement.molenda_rate)
    summary_list = pricing.summary(settlement.ticket)["price_list"]
    price_list = PriceList.objects.filter(pk=summary_list["id"]).first() if summary_list else None
    if price_list is not None and price_list.oil_value_per_kg:
        return Decimal(price_list.oil_value_per_kg)
    return None


def compensation_rate(day, code=thresholds.AGRI_COMPENSATION_OLIVE_OIL):
    """The compensation rate ``code`` in force on ``day`` (the oil's by default; WH-P the olives'
    ``AGRI_COMPENSATION_OLIVES``): 409 ``compensation_rate_missing {threshold}`` while it is not set."""
    try:
        value = thresholds.value(code, on=day)
    except thresholds.ThresholdMissing:
        value = None
    if value is None or value <= 0:
        what = "delle olive" if code == thresholds.AGRI_COMPENSATION_OLIVES else "dell'olio"
        raise EInvoiceError(409, "compensation_rate_missing",
                            f"Percentuale di compensazione {what} non definita: si chiede al commercialista.", threshold=code)
    return Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


# the compensation rate of each kind of line of a self-invoice (WH-P, §1.2 point 8)
SELF_INVOICE_RATES = {
    EInvoiceLine.KIND_MOLENDA_OIL: thresholds.AGRI_COMPENSATION_OLIVE_OIL,
    EInvoiceLine.KIND_OIL_PURCHASE: thresholds.AGRI_COMPENSATION_OLIVE_OIL,
    EInvoiceLine.KIND_OLIVES_PURCHASE: thresholds.AGRI_COMPENSATION_OLIVES,
}


def self_invoice_rates(lines, day) -> dict:
    """``{line kind: rate}`` of the kinds of ``lines`` (409 ``compensation_rate_missing`` for one not
    set); the oil's alone for a self-invoice without lines yet."""
    codes = {SELF_INVOICE_RATES[line.kind] for line in lines if line.kind in SELF_INVOICE_RATES} or {
        thresholds.AGRI_COMPENSATION_OLIVE_OIL}
    rates = {code: compensation_rate(day, code) for code in sorted(codes)}
    return {kind: rates[code] for kind, code in SELF_INVOICE_RATES.items() if code in rates}


def _self_invoice_line(ticket, data, day):
    customer = ticket.customer
    if customer.vat_regime != Customer.VAT_REGIME_AGRI_EXEMPT:
        raise EInvoiceError(409, "self_invoice_not_exempt",
                            "L'autofattura vale solo per un produttore agricolo esonerato (art. 34 c. 6).",
                            vat_regime=customer.vat_regime)
    settlement = OilSettlement.objects.select_related("ticket").filter(ticket_id=ticket.id).first()
    if settlement is None or not settlement.molenda_kg or settlement.molenda_kg <= 0:
        raise EInvoiceError(409, "no_molenda", "La partita non ha una molenda consegnata.", ticket_id=ticket.id)
    rate = compensation_rate(day)
    price = parse_decimal(data.get("unit_price"), "unit_price", places=8, minimum=Decimal("0.00000001"),
                          maximum=MAX_UNIT_PRICE, required=False)
    if price is None:
        price = oil_value_per_kg(settlement)
    if price is None:
        raise EInvoiceError(400, "oil_value_required", "Indica il valore al kg dell'olio della molenda.", field="unit_price")
    quantity = Decimal(settlement.molenda_kg).quantize(GRAM)
    return EInvoiceLine(
        kind=EInvoiceLine.KIND_MOLENDA_OIL,
        description=latin(f"{OIL_DESCRIPTION} - partita n. {ticket.queue_number} ({ticket.campaign.label})", 1000),
        quantity=quantity, unit_of_measure="kg", unit_price=Decimal(price).quantize(PRICE_STEP),
        total_price=quantize(quantity * price), vat_rate=rate, vat_nature="", ticket=ticket,
    )


# --- amounts and stamp duty ----------------------------------------------------------------------


def _day(einvoice):
    return einvoice.issued_on or timezone.localdate()


def apply_amounts(einvoice, lines, policy=None):
    """Recompute ``lines`` and the stamp duty of ``einvoice`` (not saved): returns ``(lines,
    warnings)`` with the stamp duty's line added or removed."""
    policy = policy or AdminPolicy.get_current()
    day = _day(einvoice)
    lines = [line for line in lines if line.kind != EInvoiceLine.KIND_STAMP_DUTY]
    warnings = []
    einvoice.stamp_duty_virtual, einvoice.stamp_duty_amount = False, None
    if not einvoice.self_invoice:
        schema, _spec = tables.schema_for(timezone.localdate())
        duty_natures = {code for code, row in tables.natures(day, schema).items() if row.stamp_duty}
        amounts.reprice(lines, prices_include_vat=einvoice.prices_include_vat)
        base = amounts.stamp_duty_base(lines, duty_natures)
        if base > 0:
            try:
                limit = thresholds.value(thresholds.BOLLO_THRESHOLD, on=day)
                duty = quantize(thresholds.value(thresholds.BOLLO_AMOUNT, on=day))
            except thresholds.ThresholdMissing as exc:
                raise EInvoiceError(409, "threshold_missing", str(exc), threshold=exc.code) from None
            if base > limit:
                einvoice.stamp_duty_virtual, einvoice.stamp_duty_amount = True, duty
                warnings.append({"code": "bollo_applied", "severity": "info", "amount": text(duty)})
                if policy.bollo_charged_to_customer:
                    lines.append(EInvoiceLine(
                        kind=EInvoiceLine.KIND_STAMP_DUTY, description=STAMP_DUTY_DESCRIPTION, quantity=None,
                        unit_of_measure="", unit_price=duty, total_price=duty, amount_gross=duty, vat_rate=ZERO,
                        vat_nature=STAMP_DUTY_NATURE,
                    ))
    rows = amounts.reprice(lines, prices_include_vat=einvoice.prices_include_vat)
    total = amounts.totals(rows)
    einvoice.taxable_amount, einvoice.vat_amount, einvoice.total_amount = total["taxable"], total["vat"], total["total"]
    return lines, warnings


def save_lines(einvoice, lines):
    einvoice.lines.all().delete()
    for number, line in enumerate(lines, start=1):
        line.pk = None
        line.einvoice = einvoice
        line.line_number = number
    EInvoiceLine.objects.bulk_create(lines)


def _snapshot(einvoice):
    return {"einvoice_id": einvoice.id, "document_type": einvoice.document_type, "source": einvoice.source,
            "series": einvoice.series.code, "customer_number": einvoice.customer.customer_number,
            "issued_on": einvoice.issued_on.isoformat() if einvoice.issued_on else None,
            "self_invoice": einvoice.self_invoice, "taxable_amount": text(einvoice.taxable_amount),
            "vat_amount": text(einvoice.vat_amount), "total_amount": text(einvoice.total_amount),
            "stamp_duty_amount": text(einvoice.stamp_duty_amount),
            "ticket_ids": sorted({line.ticket_id for line in einvoice.lines.all() if line.ticket_id}),
            "byproduct_sale_id": einvoice.byproduct_sale_id, "retail_sale_id": einvoice.retail_sale_id,
            "corrects_id": einvoice.corrects_id, "replaces_id": einvoice.replaces_id}


# --- the writes -----------------------------------------------------------------------------------


def _ticket_ids(data):
    raw = data.get("ticket_ids")
    if raw in (None, "") and data.get("ticket_id") not in (None, ""):
        raw = [data.get("ticket_id")]
    if not isinstance(raw, list) or not raw:
        raise EInvoiceError(400, "ticket_ids_required", "Indica le partite da fatturare.", field="ticket_ids")
    ids = [parse_id(value, "ticket_ids") for value in raw]
    if len(set(ids)) != len(ids):
        raise EInvoiceError(400, "invalid_id", "Una partita compare due volte.", field="ticket_ids")
    if len(ids) > MAX_LINES:
        raise EInvoiceError(400, "too_many_lines", "Troppe partite in una fattura.", field="ticket_ids")
    return ids


def _build_source(einvoice, data, *, policy, actor):
    """The lines of ``einvoice`` from its source (``data``: the creation's body)."""
    source = einvoice.source
    if source == EInvoice.SOURCE_PARTITA:
        ids = _ticket_ids(data)
        tickets = _lock_tickets(ids)
        missing = [pk for pk in ids if pk not in tickets]
        if missing:
            raise EInvoiceError(400, "invalid_ticket", "Partita non trovata.", ticket_id=missing[0])
        customers = {ticket.customer_id for ticket in tickets.values()}
        if len(customers) != 1:
            raise EInvoiceError(400, "customer_mismatch", "Le partite di una fattura sono di un solo cliente.")
        einvoice.customer = next(iter(tickets.values())).customer
        check_partite_free(ids, exclude=einvoice.pk, override_reason=einvoice.certification_override_reason)
        einvoice.prices_include_vat = True
        return _partita_lines([tickets[pk] for pk in sorted(ids)])
    if source == EInvoice.SOURCE_BYPRODUCT_SALE:
        sale = einvoice.byproduct_sale
        if sale is None:
            sale_id = parse_id(data.get("sale_id"), "sale_id")
            sale = ByProductSale.objects.select_for_update(of=("self",)).select_related("customer", "fiscal_document").filter(
                pk=sale_id).first()
            if sale is None:
                raise EInvoiceError(400, "invalid_sale", "Vendita non trovata.", sale_id=sale_id)
        if sale.voided_at is not None:
            raise EInvoiceError(409, "sale_voided", "La vendita è stornata.", sale_id=sale.id)
        if sale.customer_id is None:
            raise EInvoiceError(400, "customer_required", "Una fattura richiede il cliente della vendita.", sale_id=sale.id)
        busy = live_invoices().filter(byproduct_sale=sale)
        if einvoice.pk:
            busy = busy.exclude(pk=einvoice.pk)
        busy = busy.first()
        if busy is not None:
            raise EInvoiceError(409, "already_invoiced", "La vendita è già in una fattura elettronica.", sale_id=sale.id,
                                einvoice_id=busy.id, status=busy.status)
        if sale.fiscal_document is not None and sale.fiscal_document.certifies and not einvoice.certification_override_reason:
            raise EInvoiceError(409, "already_certified", "La vendita è già certificata da un altro documento fiscale.",
                                sale_id=sale.id, document_id=sale.fiscal_document_id)
        einvoice.byproduct_sale, einvoice.customer = sale, sale.customer
        einvoice.prices_include_vat = True
        return _sale_lines(sale)
    if source == EInvoice.SOURCE_RETAIL_SALE:
        return _retail_sale_lines(einvoice, data)
    if source == EInvoice.SOURCE_SELF_INVOICE:
        ids = _ticket_ids(data) if einvoice.pk is None else sorted({line.ticket_id for line in einvoice.lines.all()})
        if len(ids) != 1:
            raise EInvoiceError(400, "invalid_ticket", "L'autofattura riguarda la molenda di una partita.")
        tickets = _lock_tickets(ids)
        ticket = tickets.get(ids[0])
        if ticket is None:
            raise EInvoiceError(400, "invalid_ticket", "Partita non trovata.", ticket_id=ids[0])
        busy = _active_lines([ticket.id], kinds=[EInvoiceLine.KIND_MOLENDA_OIL], exclude=einvoice.pk).first()
        if busy is not None:
            raise EInvoiceError(409, "already_invoiced", "La molenda della partita ha già un'autofattura.",
                                ticket_id=ticket.id, einvoice_id=busy.einvoice_id, status=busy.einvoice.status)
        einvoice.customer = ticket.customer
        einvoice.prices_include_vat = False
        return [_self_invoice_line(ticket, data, _day(einvoice))]
    if source == EInvoice.SOURCE_BULK_SALE:
        return _bulk_sale_lines(einvoice, data, policy=policy)
    if source == EInvoice.SOURCE_PURCHASE:
        return _purchase_lines(einvoice, data)
    if source == EInvoice.SOURCE_MEMBER_SETTLEMENT:
        from ..cooperative_settlement import member_invoice_lines
        from ..purchases import PurchaseError

        try:
            return member_invoice_lines(einvoice, data)
        except PurchaseError as exc:  # the cooperative's refusals and its parsers
            raise EInvoiceError(exc.status, exc.code, str(exc), **exc.extra) from None
    raise EInvoiceError(400, "invalid_source", "Origine della bozza non valida.", field="source")


# --- WH-P: the bulk oil sold and the self-invoice of a purchase (docs/specs/parere-ondata-h.md §1.2) ---


def bulk_sale_document_type(data, policy):
    """TD01 or TD24 of a bulk sale: the body's, else the policy ``bulk_sale_invoice_mode`` (``ask``: 400
    ``document_type_required`` with the choices)."""
    kind = data.get("document_type")
    if kind in (None, ""):
        kind = {AdminPolicy.INVOICE_TD01: EInvoice.TD01, AdminPolicy.INVOICE_TD24: EInvoice.TD24}.get(
            policy.bulk_sale_invoice_mode)
    if kind not in INVOICE_TYPES:
        raise EInvoiceError(400, "document_type_required", "Scegli fattura immediata (TD01) o differita con i DDT (TD24).",
                            field="document_type", allowed=list(INVOICE_TYPES))
    return kind


def _ids(data, field, existing):
    raw = data.get(field)
    if raw in (None, "") and existing is not None:
        return sorted(existing)
    if raw in (None, ""):
        return []
    if not isinstance(raw, list):
        raise EInvoiceError(400, "invalid_id", f"{field}: un elenco di identificativi.", field=field)
    ids = [parse_id(value, field) for value in raw]
    if len(set(ids)) != len(ids):
        raise EInvoiceError(400, "invalid_id", "Un elemento compare due volte.", field=field)
    return ids


def _busy(exclude, **target):
    """The first line of a live e-invoice (``live_invoices``: not discarded, not reversed by a certifying
    TD04) that bills ``target`` (a bulk sale's line, an intake, an oil purchase), but ``exclude``'s."""
    lines = EInvoiceLine.objects.filter(**target, einvoice__in=live_invoices())
    if exclude is not None:
        lines = lines.exclude(einvoice_id=exclude)
    return lines.select_related("einvoice").first()


def _bulk_sale_lines(einvoice, data, *, policy):
    """The lines of the bulk sales ``sale_ids`` of one buyer (their tanks' kg, prices and rates; for a
    TD24 their DDT in DatiDDT): 400 ``sale_ids_required``, ``customer_mismatch``, ``price_missing``; 409
    ``sale_voided``, ``not_a_sale``, ``ddt_required`` (TD24), ``already_invoiced``. With the policy
    ``einvoice_ali_comp`` on, ``ALI-COMP`` and the compensation rate in AltriDatiGestionali (AdE guide
    v1.10 pp. 41-42; 409 ``compensation_rate_missing`` without it)."""
    from ... import oil_categories
    from ...models import BulkOilSale, BulkOilSaleLine

    existing = None
    if einvoice.pk is not None:
        existing = set(einvoice.lines.exclude(bulk_sale_line__isnull=True).values_list("bulk_sale_line__sale_id", flat=True))
    ids = _ids(data, "sale_ids", existing)
    if not ids:
        raise EInvoiceError(400, "sale_ids_required", "Indica le vendite di olio sfuso da fatturare.", field="sale_ids")
    sales = {sale.id: sale for sale in BulkOilSale.objects.select_for_update(of=("self",)).select_related(
        "buyer", "delivery_note").filter(pk__in=ids).order_by("id")}
    missing = [pk for pk in ids if pk not in sales]
    if missing:
        raise EInvoiceError(400, "invalid_sale", "Vendita non trovata.", sale_id=missing[0])
    if len({sale.buyer_id for sale in sales.values()}) != 1:
        raise EInvoiceError(400, "customer_mismatch", "Le vendite di una fattura sono di un solo acquirente.")
    ali_comp = compensation_rate(_day(einvoice)) if policy.einvoice_ali_comp == AdminPolicy.ON else None
    lines = []
    for sale in (sales[pk] for pk in sorted(ids)):
        if sale.voided_at is not None:
            raise EInvoiceError(409, "sale_voided", "La vendita è stornata.", sale_id=sale.id)
        if sale.destination != BulkOilSale.DEST_SALE:
            raise EInvoiceError(409, "not_a_sale", "Un trasferimento o un deposito non si fattura.", sale_id=sale.id)
        note = sale.delivery_note if sale.delivery_note_id and sale.delivery_note.status == DeliveryNote.STATUS_ISSUED else None
        if einvoice.document_type == EInvoice.TD24 and note is None:
            raise EInvoiceError(409, "ddt_required", "La fattura differita (TD24) richiede il DDT della vendita.", sale_id=sale.id)
        for row in BulkOilSaleLine.objects.filter(sale=sale).select_related("tank").order_by("id"):
            if row.unit_price is None or row.vat_rate is None:
                raise EInvoiceError(400, "price_missing", "La vendita ha una riga senza prezzo o aliquota.", sale_id=sale.id,
                                    line_id=row.id)
            busy = _busy(einvoice.pk, bulk_sale_line=row)
            if busy is not None:
                raise EInvoiceError(409, "already_invoiced", "La vendita è già in una fattura elettronica.", sale_id=sale.id,
                                    einvoice_id=busy.einvoice_id, status=busy.einvoice.status)
            label = oil_categories.label(row.category) or "Olio di oliva"
            where = f", DDT n. {note.number}/{note.year}" if note is not None else ""
            quantity = Decimal(row.kg).quantize(GRAM)
            other = [{"type": "ALI-COMP", "text": "Aliquota di compensazione", "number": str(ali_comp)}] if ali_comp else []
            lines.append(EInvoiceLine(
                kind=EInvoiceLine.KIND_OIL_SALE,
                description=latin(f"{label} sfuso - botte {row.tank.code}{where}", 1000),
                quantity=quantity, unit_of_measure="kg", unit_price=Decimal(row.unit_price).quantize(PRICE_STEP),
                total_price=quantize(row.amount if row.amount is not None else quantity * row.unit_price),
                vat_rate=row.vat_rate, vat_nature=row.vat_nature if row.vat_rate == 0 else "", bulk_sale_line=row,
                delivery_note=note if einvoice.document_type == EInvoice.TD24 else None, other_data=other,
            ))
    einvoice.customer = next(iter(sales.values())).buyer
    einvoice.prices_include_vat = False
    return lines


def _purchase_lines(einvoice, data):
    """The self-invoice (art. 34 c. 6, from 2027 TU IVA art. 133 c. 5) of the approved intakes
    (``intake_ids``) and the priced oil purchases (``oil_purchase_ids``) of one exempt producer: TD01 in
    the series AF, the producer the seller, at the compensation rates ``AGRI_COMPENSATION_OLIVES`` (the
    olives) and ``AGRI_COMPENSATION_OLIVE_OIL`` (the oil); 409 ``self_invoice_not_exempt``,
    ``intake_not_approved``, ``amount_missing``, ``already_invoiced``, ``compensation_rate_missing``;
    400 ``customer_mismatch``."""
    from ...models import OilPurchase, OliveIntake

    existing_intakes = existing_purchases = None
    if einvoice.pk is not None:
        existing_intakes = set(einvoice.lines.exclude(olive_intake__isnull=True).values_list("olive_intake_id", flat=True))
        existing_purchases = set(einvoice.lines.exclude(oil_purchase__isnull=True).values_list("oil_purchase_id", flat=True))
    intake_ids = _ids(data, "intake_ids", existing_intakes)
    purchase_ids = _ids(data, "oil_purchase_ids", existing_purchases)
    if not intake_ids and not purchase_ids:
        raise EInvoiceError(400, "lines_required", "Indica le assunzioni o gli acquisti di olio da autofatturare.",
                            field="intake_ids")
    intakes = list(OliveIntake.objects.select_for_update(of=("self",)).select_related("supplier")
                   .filter(pk__in=intake_ids).order_by("id"))
    purchases = list(OilPurchase.objects.select_for_update(of=("self",)).select_related("supplier")
                     .filter(pk__in=purchase_ids).order_by("id"))
    if len(intakes) != len(intake_ids) or len(purchases) != len(purchase_ids):
        raise EInvoiceError(400, "invalid_id", "Assunzione o acquisto non trovato.")
    suppliers = {row.supplier_id for row in [*intakes, *purchases]}
    if len(suppliers) != 1 or None in suppliers:
        raise EInvoiceError(400, "customer_mismatch", "Un'autofattura è di un solo produttore.")
    supplier = (intakes or purchases)[0].supplier
    if supplier.vat_regime != Customer.VAT_REGIME_AGRI_EXEMPT:
        raise EInvoiceError(409, "self_invoice_not_exempt", "L'autofattura vale solo per un produttore agricolo esonerato "
                            "(art. 34 c. 6).", vat_regime=supplier.vat_regime)
    day = _day(einvoice)
    lines = []
    olives_rate = compensation_rate(day, thresholds.AGRI_COMPENSATION_OLIVES) if intakes else None
    for intake in intakes:
        if intake.voided_at is not None or intake.price_status != OliveIntake.PRICE_APPROVED or intake.amount is None:
            raise EInvoiceError(409, "intake_not_approved", "Si autofattura un'assunzione con la valorizzazione approvata.",
                                intake_id=intake.id)
        busy = _busy(einvoice.pk, olive_intake=intake)
        if busy is not None:
            raise EInvoiceError(409, "already_invoiced", "L'assunzione è già in un'autofattura.", intake_id=intake.id,
                                einvoice_id=busy.einvoice_id, status=busy.einvoice.status)
        quantity = Decimal(intake.kg).quantize(GRAM)
        delivered = timezone.localtime(intake.received_at).strftime("%d/%m/%Y")
        lines.append(EInvoiceLine(
            kind=EInvoiceLine.KIND_OLIVES_PURCHASE,
            description=latin(f"Olive da olio - consegna del {delivered} (pesata n. {intake.weighing_id})", 1000),
            quantity=quantity, unit_of_measure="kg", unit_price=(Decimal(intake.amount) / quantity).quantize(PRICE_STEP),
            total_price=quantize(intake.amount), vat_rate=olives_rate, vat_nature="", olive_intake=intake,
        ))
    oil_rate = compensation_rate(day) if purchases else None
    for purchase in purchases:
        if purchase.voided_at is not None or purchase.amount is None:
            raise EInvoiceError(409, "amount_missing", "L'acquisto di olio non ha un importo.", oil_purchase_id=purchase.id)
        busy = _busy(einvoice.pk, oil_purchase=purchase)
        if busy is not None:
            raise EInvoiceError(409, "already_invoiced", "L'acquisto è già in un'autofattura.", oil_purchase_id=purchase.id,
                                einvoice_id=busy.einvoice_id, status=busy.einvoice.status)
        quantity = Decimal(purchase.kg).quantize(GRAM)
        bought = timezone.localtime(purchase.purchased_at).strftime("%d/%m/%Y")
        lines.append(EInvoiceLine(
            kind=EInvoiceLine.KIND_OIL_PURCHASE, description=latin(f"Olio di oliva sfuso - acquisto del {bought}", 1000),
            quantity=quantity, unit_of_measure="kg", unit_price=(Decimal(purchase.amount) / quantity).quantize(PRICE_STEP),
            total_price=quantize(purchase.amount), vat_rate=oil_rate, vat_nature="", oil_purchase=purchase,
        ))
    einvoice.customer = supplier
    einvoice.prices_include_vat = False
    return lines


def _retail_sale_lines(einvoice, data):
    """The lines of the invoice of a counter sale (wave H, WH-R): see the module."""
    from ...models import RetailSale
    from .. import retail

    sale = einvoice.retail_sale
    if sale is None:
        sale_id = parse_id(data.get("sale_id"), "sale_id")
        sale = RetailSale.objects.select_for_update(of=("self",)).select_related("customer", "fiscal_document").filter(
            pk=sale_id).first()
        if sale is None:
            raise EInvoiceError(400, "invalid_sale", "Vendita al banco non trovata.", sale_id=sale_id)
    if sale.status == RetailSale.STATUS_VOIDED:
        raise EInvoiceError(409, "sale_voided", "La vendita al banco è annullata.", sale_id=sale.id)
    if sale.status != RetailSale.STATUS_CONFIRMED:
        raise EInvoiceError(409, "sale_not_confirmed", "La vendita al banco non è confermata.", sale_id=sale.id)
    if sale.customer_id is None:
        raise EInvoiceError(400, "customer_required", "Una fattura richiede il cliente della vendita.", sale_id=sale.id)
    busy = live_invoices().filter(retail_sale=sale)
    if einvoice.pk:
        busy = busy.exclude(pk=einvoice.pk)
    busy = busy.first()
    if busy is not None:
        raise EInvoiceError(409, "already_invoiced", "La vendita è già in una fattura elettronica.", sale_id=sale.id,
                            einvoice_id=busy.id, status=busy.status)
    einvoice.retail_sale, einvoice.customer = sale, sale.customer
    einvoice.prices_include_vat = True
    if not einvoice.notes:
        einvoice.notes = retail.invoice_note(sale)
    try:
        rows = retail.invoice_lines(sale)
    except retail.RetailError as exc:
        raise EInvoiceError(exc.status, exc.code, str(exc), **exc.extra) from None
    return [EInvoiceLine(kind=EInvoiceLine.KIND_FREE, description=row["description"], quantity=row["quantity"],
                         unit_of_measure=row["unit"], unit_price=None, total_price=ZERO, vat_rate=row["vat_rate"], vat_nature="",
                         amount_gross=row["amount_gross"]) for row in rows]


def create(data, *, actor):
    data = data if isinstance(data, dict) else {}
    source = data.get("source")
    if source not in DRAFT_SOURCES:
        raise EInvoiceError(400, "invalid_source", "Origine: partita, byproduct_sale, free, self_invoice o retail_sale (la "
                            "nota di credito ha il suo endpoint).", field="source", allowed=list(DRAFT_SOURCES))
    policy = AdminPolicy.get_current()
    override = data.get("override_reason")
    with transaction.atomic():
        einvoice = EInvoice(source=source, status=EInvoice.STATUS_DRAFT, created_by=user_or_none(actor),
                            self_invoice=source in SELF_INVOICE_SOURCES,
                            document_type=EInvoice.TD01)
        if override not in (None, ""):
            einvoice.certification_override_reason = reason_text(override, field="override_reason")
        if source in SELF_INVOICE_SOURCES and data.get("document_type") not in (None, "", EInvoice.TD01):
            raise EInvoiceError(400, "invalid_document_type", "L'autofattura è un TD01.", field="document_type")
        header = {key: value for key, value in data.items() if key != "series"}
        if source == EInvoice.SOURCE_BULK_SALE:
            header["document_type"] = bulk_sale_document_type(data, policy)
        _header(header, einvoice, allow_type=source not in SELF_INVOICE_SOURCES)
        if source == EInvoice.SOURCE_FREE:
            customer_id = parse_id(data.get("customer_id"), "customer_id")
            customer = Customer.objects.filter(pk=customer_id).first()
            if customer is None:
                raise EInvoiceError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
            einvoice.customer = customer
            mode = data.get("prices_include_vat")
            if mode is None:
                mode = policy.price_list_vat_mode != AdminPolicy.VAT_EXCLUDED
            if not isinstance(mode, bool):
                raise EInvoiceError(400, "invalid_boolean", "prices_include_vat: vero o falso.", field="prices_include_vat")
            einvoice.prices_include_vat = mode
            lines = _free_lines(data.get("lines"), customer, prices_include_vat=mode, day=_day(einvoice))
        else:
            lines = _build_source(einvoice, data, policy=policy, actor=actor)
        if not lines:
            raise EInvoiceError(400, "lines_required", "Niente da fatturare: nessuna riga con un importo.")
        einvoice.series = series_for(data.get("series"), einvoice.document_type, self_invoice=einvoice.self_invoice)
        einvoice.replaces = _replaced(data, einvoice, lines)
        if einvoice.issued_on is None:
            einvoice.issued_on = default_date(einvoice, lines)
        lines, warnings = apply_amounts(einvoice, lines, policy)
        warnings = _with_date_warning(einvoice, lines, warnings)
        einvoice.save()
        save_lines(einvoice, lines)
        payload = _snapshot(einvoice)
        if einvoice.certification_override_reason:
            payload["certification_override"] = True
        audit("einvoice.draft_created", payload, actor=actor, target=einvoice)
        publish(einvoice, actor)
    return einvoice, warnings


# what a line bills: a discarded invoice that billed one of them is replaced by the new draft
BILLED_FIELDS = ("ticket_id", "bulk_sale_line_id", "olive_intake_id", "oil_purchase_id", "member_allocation_id")


def _not_replaced():
    return ~Exists(EInvoice.objects.filter(replaces_id=OuterRef("pk")).exclude(status=EInvoice.STATUS_DISCARDED))


def _replaced(data, einvoice, lines):
    """The discarded invoice the new draft replaces: ``replaces_id``, else the only discarded invoice of
    the customer, not replaced yet, that billed the same operations; None."""
    if data.get("replaces_id") not in (None, ""):
        original = EInvoice.objects.filter(pk=parse_id(data["replaces_id"], "replaces_id")).first()
        if original is None:
            raise EInvoiceError(400, "invalid_id", "Fattura da sostituire non trovata.", field="replaces_id")
        if original.status != EInvoice.STATUS_DISCARDED:
            raise EInvoiceError(409, "replaces_not_discarded", "Si sostituisce solo una fattura scartata.",
                                field="replaces_id", status=original.status)
        if original.customer_id != einvoice.customer_id:
            raise EInvoiceError(400, "replaces_customer_mismatch", "La fattura da sostituire è di un altro cliente.",
                                field="replaces_id")
        replacement = EInvoice.objects.filter(replaces=original).exclude(status=EInvoice.STATUS_DISCARDED).first()
        if replacement is not None:
            raise EInvoiceError(409, "already_replaced", "La fattura scartata ha già una fattura che la sostituisce.",
                                field="replaces_id", einvoice_id=replacement.id)
        return original
    billed = Q()
    for field in BILLED_FIELDS:
        ids = {getattr(line, field) for line in lines if getattr(line, field)}
        if ids:
            billed |= Q(**{f"lines__{field}__in": ids})
    for field in ("byproduct_sale_id", "retail_sale_id"):
        if getattr(einvoice, field):
            billed |= Q(**{field: getattr(einvoice, field)})
    if not billed:
        return None
    found = list(EInvoice.objects.filter(billed, status=EInvoice.STATUS_DISCARDED, customer_id=einvoice.customer_id)
                 .filter(_not_replaced()).distinct().order_by("id")[:2])
    return found[0] if len(found) == 1 else None


def default_deferred_date(lines):
    """A TD24's date: the last operation of its lines (§3.4), never after today."""
    days = []
    for line in lines:
        if line.ticket_id:
            days.append(operation_date(line.ticket))
        if line.delivery_note_id:
            days.append(line.delivery_note.issued_on)
    day = max(days) if days else timezone.localdate()
    return min(day, timezone.localdate())


def _line_tickets(lines):
    tickets = {}
    for line in lines:
        if line.ticket_id and line.kind == EInvoiceLine.KIND_CHARGE:
            tickets.setdefault(line.ticket_id, line.ticket)
    return [tickets[pk] for pk in sorted(tickets)]


def last_of_series(einvoice, year):
    """``(number_text, date)`` of the last document of ``einvoice``'s series in ``year``: its last
    numbered e-invoice (by date, then number; never ``einvoice``), else the last one of the previous
    program (``starts``); None without either. The dates of a series follow its numbers."""
    if einvoice.series_id is None:
        return None
    previous = (EInvoice.objects.filter(series_id=einvoice.series_id, year=year, number__isnull=False)
                .exclude(pk=einvoice.pk).select_related("series").order_by("-issued_on", "-number").first())
    if previous is not None:
        return number_text(previous), previous.issued_on
    return starts.last_declared(einvoice.series.code, year)


def immediate_effettuazione(lines):
    """The effettuazione of a TD01 of partite (review F-1): the latest of its partite (their last
    payment, else their operation), never after today; None without partite."""
    tickets = _line_tickets(lines)
    if not tickets:
        return None
    return min(max(effettuazione(ticket)[1] for ticket in tickets), timezone.localdate())


def is_immediate_of_partite(einvoice) -> bool:
    """A TD01 of partite (not a self-invoice): the invoice dated at its effettuazione."""
    return (einvoice.document_type == EInvoice.TD01 and not einvoice.self_invoice
            and einvoice.source == EInvoice.SOURCE_PARTITA)


def default_immediate_date(einvoice, lines):
    """A TD01's date for partite (review F-1; the final review of wave G): its effettuazione
    (``immediate_effettuazione``), or the date of the last numbered invoice of its series in that
    year when that is later, so that the checks never refuse the default with
    ``date_before_previous`` (``date_after_effettuazione`` says so, and the file states the
    payments' effettuazione in its Causale); never after today; None without partite (the
    generation day)."""
    day = immediate_effettuazione(lines)
    if day is None:
        return None
    previous = last_of_series(einvoice, day.year)
    if previous is not None and previous[1] > day:
        return min(previous[1], timezone.localdate())
    return day


def date_after_effettuazione(einvoice, lines=None):
    """The info warning ``date_after_effettuazione {effettuazione, previous_number, previous_date}``
    of a TD01 of partite dated after its effettuazione because the last numbered invoice of its
    series in that year is later (``default_immediate_date``), else None. ``invoice_late`` still
    runs from the effettuazione."""
    if not is_immediate_of_partite(einvoice) or einvoice.issued_on is None:
        return None
    if lines is None:
        lines = list(einvoice.lines.select_related("ticket").filter(kind=EInvoiceLine.KIND_CHARGE))
    day = immediate_effettuazione(lines)
    if day is None or einvoice.issued_on <= day:
        return None
    previous = last_of_series(einvoice, einvoice.issued_on.year)
    if previous is None or not day < previous[1] <= einvoice.issued_on:
        return None
    return {"code": "date_after_effettuazione", "severity": "info", "effettuazione": day.isoformat(),
            "previous_number": previous[0], "previous_date": previous[1].isoformat()}


def default_date(einvoice, lines):
    """The date a draft takes when the office gives none: a TD24 its last operation, a TD01 of
    partite its effettuazione (``default_immediate_date``), else None (the day of the generation)."""
    if einvoice.document_type == EInvoice.TD24:
        return default_deferred_date(lines)
    if is_immediate_of_partite(einvoice):
        return default_immediate_date(einvoice, lines)
    return None


def _with_date_warning(einvoice, lines, warnings):
    warning = date_after_effettuazione(einvoice, lines)
    return [*warnings, warning] if warning is not None else warnings


def _apply_descriptions(data, lines):
    """``descriptions`` (``{line number: text}``) of a PATCH on ``lines`` (numbered, or in their order for
    lines not saved yet): 400 ``invalid_line``."""
    if "descriptions" not in data:
        return
    raw = data.get("descriptions")
    if not isinstance(raw, dict):
        raise EInvoiceError(400, "invalid_line", "descriptions: {numero di riga: testo}.", field="descriptions")
    by_number = {line.line_number or index: line for index, line in enumerate(lines, start=1)}
    for key, value in raw.items():
        line = by_number.get(int(key)) if str(key).isdigit() else None
        description = latin(value, 1000) if isinstance(value, str) else ""
        if line is None or not description or line.kind == EInvoiceLine.KIND_STAMP_DUTY:
            raise EInvoiceError(400, "invalid_line", "Riga o descrizione non valida.", line_number=key)
        line.description = description


def update(einvoice_id, data, *, actor):
    data = data if isinstance(data, dict) else {}
    policy = AdminPolicy.get_current()
    with transaction.atomic():
        einvoice = locked(einvoice_id)
        if einvoice.status != EInvoice.STATUS_DRAFT:
            raise _immutable(einvoice)
        before = _snapshot(einvoice)
        allowed_type = einvoice.source in (EInvoice.SOURCE_PARTITA, EInvoice.SOURCE_FREE, EInvoice.SOURCE_BYPRODUCT_SALE,
                                           EInvoice.SOURCE_BULK_SALE)
        previous_type = einvoice.document_type
        lines = list(einvoice.lines.select_related("ticket", "delivery_note").order_by("line_number"))
        # the previous type's default date, before the header changes the type and the series
        retype = allowed_type and "document_type" in data and data.get("document_type") != previous_type
        previous_default = default_date(einvoice, lines) if retype and "issued_on" not in data else None
        _header(data, einvoice, allow_type=allowed_type)
        if einvoice.source == EInvoice.SOURCE_BULK_SALE and einvoice.document_type != previous_type:
            # TD01 ↔ TD24 (wave H, WH-P): the lines again from the sales, a TD24's with their DDT in
            # DatiDDT (409 ddt_required without one), a TD01's without; the descriptions of this PATCH
            # apply to the new lines, and the new type's default date reads them
            lines = _build_source(einvoice, {}, policy=policy, actor=actor)
        if einvoice.source == EInvoice.SOURCE_FREE:
            if "customer_id" in data:
                customer = Customer.objects.filter(pk=parse_id(data.get("customer_id"), "customer_id")).first()
                if customer is None:
                    raise EInvoiceError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
                einvoice.customer = customer
            if "prices_include_vat" in data:
                if not isinstance(data.get("prices_include_vat"), bool):
                    raise EInvoiceError(400, "invalid_boolean", "prices_include_vat: vero o falso.",
                                        field="prices_include_vat")
                if data["prices_include_vat"] != einvoice.prices_include_vat and "lines" not in data:
                    raise EInvoiceError(400, "lines_required", "Cambiando la modalità IVA invia di nuovo le righe.",
                                        field="lines")
                einvoice.prices_include_vat = data["prices_include_vat"]
            if "lines" in data:
                lines = _free_lines(data.get("lines"), einvoice.customer, prices_include_vat=einvoice.prices_include_vat,
                                    day=_day(einvoice))
            elif "customer_id" in data and any(line.delivery_note_id for line in lines):
                if any(line.delivery_note.customer_id != einvoice.customer_id for line in lines if line.delivery_note_id):
                    raise EInvoiceError(400, "invalid_delivery_note", "Un DDT della bozza è di un altro cliente.")
        elif "lines" in data or "customer_id" in data:
            raise EInvoiceError(400, "lines_not_editable",
                                "Le righe e il cliente vengono dall'origine della bozza: aggiornala con «refresh».")
        _apply_descriptions(data, lines)
        if einvoice.document_type != previous_type and "issued_on" not in data and einvoice.issued_on == previous_default:
            # another type, another default date (a TD24 its last operation, a TD01 its
            # effettuazione), only for a date the office left at the previous type's default: one it
            # chose stays, and a type without a default (a free draft's TD01) never clears it
            new_default = default_date(einvoice, lines)
            if new_default is not None:
                einvoice.issued_on = new_default
        if einvoice.self_invoice and einvoice.source != EInvoice.SOURCE_MEMBER_SETTLEMENT:
            # the compensation rates of the self-invoice's date (a new date may fall under a new version);
            # WH-C: the rate of an invoice on a member's behalf is the payment's (the operation's day)
            rates = self_invoice_rates(lines, _day(einvoice))
            for line in lines:
                if line.kind in rates:
                    line.vat_rate = rates[line.kind]
        lines, warnings = apply_amounts(einvoice, lines, policy)
        warnings = _with_date_warning(einvoice, lines, warnings)
        einvoice.save()
        save_lines(einvoice, lines)
        after = _snapshot(einvoice)
        audit("einvoice.draft_updated", {"einvoice_id": einvoice.id, "fields": sorted(key for key in data)},
              actor=actor, target=einvoice, before=before, after=after)
        publish(einvoice, actor)
    return einvoice, warnings


def refresh(einvoice_id, *, actor):
    """Rebuild a draft's lines from its source (the partite's charges changed, a sale, the value of
    the oil): the header stays."""
    policy = AdminPolicy.get_current()
    with transaction.atomic():
        einvoice = locked(einvoice_id)
        if einvoice.status != EInvoice.STATUS_DRAFT:
            raise _immutable(einvoice)
        if einvoice.source not in (EInvoice.SOURCE_PARTITA, EInvoice.SOURCE_BYPRODUCT_SALE, EInvoice.SOURCE_SELF_INVOICE,
                                   EInvoice.SOURCE_BULK_SALE, EInvoice.SOURCE_PURCHASE, EInvoice.SOURCE_RETAIL_SALE,
                                   EInvoice.SOURCE_MEMBER_SETTLEMENT):
            raise EInvoiceError(409, "nothing_to_refresh", "Le righe di questa bozza non vengono da un'origine.")
        before = _snapshot(einvoice)
        if einvoice.source == EInvoice.SOURCE_PARTITA:
            data = {"ticket_ids": sorted({line.ticket_id for line in einvoice.lines.all() if line.ticket_id})}
        elif einvoice.source in (EInvoice.SOURCE_BULK_SALE, EInvoice.SOURCE_PURCHASE, EInvoice.SOURCE_MEMBER_SETTLEMENT):
            data = {}  # the sale's, the purchase's or the member payment's lines name what they bill
        elif einvoice.source == EInvoice.SOURCE_SELF_INVOICE:
            line = einvoice.lines.filter(kind=EInvoiceLine.KIND_MOLENDA_OIL).first()
            data = {"ticket_ids": [line.ticket_id], "unit_price": str(line.unit_price)} if line else {}
        else:
            data = {}
        lines = _build_source(einvoice, data, policy=policy, actor=actor)
        lines, warnings = apply_amounts(einvoice, lines, policy)
        warnings = _with_date_warning(einvoice, lines, warnings)
        einvoice.save()
        save_lines(einvoice, lines)
        audit("einvoice.draft_updated", {"einvoice_id": einvoice.id, "fields": ["lines"], "cause": "refresh"},
              actor=actor, target=einvoice, before=before, after=_snapshot(einvoice))
        publish(einvoice, actor)
    return einvoice, warnings


def delete(einvoice_id, *, actor):
    with transaction.atomic():
        einvoice = locked(einvoice_id)
        if einvoice.status != EInvoice.STATUS_DRAFT:
            raise _immutable(einvoice)
        payload = _snapshot(einvoice)
        einvoice.lines.all().delete()
        einvoice.delete()
        audit("einvoice.draft_deleted", payload, actor=actor)
        staff_alerts.publish("einvoice.updated", actor=actor, id=einvoice_id, status="deleted")


def credit_note(original_id, data, *, actor):
    """The TD04 draft of ``original_id`` (see the module)."""
    data = data if isinstance(data, dict) else {}
    if original_id in (None, ""):
        raise EInvoiceError(400, "credit_note_requires_original", "La nota di credito richiede la fattura di origine.")
    reason = reason_text(data.get("reason"))
    policy = AdminPolicy.get_current()
    with transaction.atomic():
        original = EInvoice.objects.select_for_update(of=("self",)).select_related("customer", "series").filter(
            pk=original_id).first()
        if original is None or original.document_type == EInvoice.TD04:
            raise EInvoiceError(400, "credit_note_requires_original", "Fattura di origine non trovata.",
                                corrects_id=original_id)
        if data.get("customer_id") not in (None, "") and parse_id(data.get("customer_id"), "customer_id") != original.customer_id:
            raise EInvoiceError(400, "credit_note_customer_mismatch", "La fattura di origine è di un altro cliente.",
                                corrects_id=original.id)
        if original.self_invoice:
            raise EInvoiceError(409, "credit_note_self_invoice_not_supported",
                                "La rettifica di un'autofattura non è ancora gestita.", corrects_id=original.id)
        if original.status not in EInvoice.CERTIFYING_STATUSES:
            raise EInvoiceError(409, "original_not_issued", "La fattura di origine non è emessa (consegnata o messa a "
                                "disposizione).", corrects_id=original.id, status=original.status)
        busy = EInvoice.objects.filter(corrects=original, document_type=EInvoice.TD04).exclude(
            status=EInvoice.STATUS_DISCARDED).first()
        if busy is not None:
            raise EInvoiceError(409, "already_credited", "La fattura ha già una nota di credito.", einvoice_id=busy.id,
                                status=busy.status)
        einvoice = EInvoice(source=EInvoice.SOURCE_CREDIT_NOTE, document_type=EInvoice.TD04, customer=original.customer,
                            corrects=original, prices_include_vat=original.prices_include_vat,
                            created_by=user_or_none(actor), notes=latin(reason, 1000))
        _header({key: value for key, value in data.items() if key in ("issued_on", "payment_method", "payment_due_date")},
                einvoice, allow_type=False)
        series_code = original.series.code if EInvoice.TD04 in (original.series.document_types or []) else None
        einvoice.series = series_for(data.get("series") or series_code, EInvoice.TD04, self_invoice=False)
        lines = []
        for line in original.lines.order_by("line_number"):
            if line.kind == EInvoiceLine.KIND_STAMP_DUTY:
                continue
            lines.append(EInvoiceLine(
                kind=EInvoiceLine.KIND_CREDIT, description=latin(f"Storno: {line.description}", 1000),
                quantity=line.quantity, unit_of_measure=line.unit_of_measure, unit_price=line.unit_price,
                total_price=line.total_price, vat_rate=line.vat_rate, vat_nature=line.vat_nature,
                ticket_id=line.ticket_id, amount_gross=line.amount_gross,
            ))
        lines, warnings = apply_amounts(einvoice, lines, policy)
        einvoice.save()
        save_lines(einvoice, lines)
        audit("einvoice.draft_created", _snapshot(einvoice), actor=actor, target=einvoice)
        publish(einvoice, actor)
    return einvoice, warnings
