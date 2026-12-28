"""The commercial documents of the cash register (RT, WG-F; docs/specs/parere-ondata-g.md §3.6): only the
abstraction in this wave. The RT stores, issues the commercial document, closes the day and sends the
fees and the POS data to the AdE: the software never sends anything. Model and protocol of the RT in
use are a question for the owner, so its drivers are a later package.

``RtAdapter`` is the interface, ``RT_ADAPTERS`` its registry, ``AdminPolicy.rt_adapter`` the choice
(``manual``: the operator copies what the till printed). ``record(data, *, actor) -> (document,
warnings)`` registers the ``FiscalDocument(kind=commercial)`` of a document issued by the till:

- ``rt_document_kind``: ``sale`` (default), ``void`` (annullo) or ``return`` (reso), the last two
  naming their original ``rt_original_id`` (a commercial document not voided);
- ``rt_serial`` (the RT's serial, 1-20 letters and digits), ``number`` (``zzzz-nnnn``: the day's
  closing and the document's number), ``issued_on`` (never in the future);
- the gross amounts by payment: ``amount_cash``, ``amount_electronic`` (the POS), ``amount_not_collected``
  (each ≥ 0, at the cent; their sum is the document's amount, > 0);
- ``vat_breakdown`` (optional): ``[{vat_rate, nature?, taxable, vat}]`` adding up to the amount;
- ``customer_id`` (optional), ``credits`` (a sale only: ``[{ticket_id | credit_id, amount}]``, the
  partite it certifies, as ``POST /fiscal-documents/{id}/credits/``) and ``payment_ids`` (a sale
  only: the payments it documents);
- wave H (WH-R): ``retail_sale_id`` (a sale only): the counter sale it certifies, a draft it confirms
  or a sale confirmed without its document (``retail_branch``, services.retail.attach_document; the
  document is the sale's customer's, its amount the sale's: 409 ``rt_amount_mismatch``).

A void has the original's amount (400 ``void_amount_mismatch``) and voids it as a fiscal
cancellation with its own number and date; a return up to what is left of the original (400
``return_exceeds_original``) voids it when it reaches its amount, else it is the warning
``partial_return`` (the original keeps certifying: the office reconciles it). Both are dated not
before the original (400 ``date_before_original {original_date}``) and are the original's
customer's (400 ``rt_customer_mismatch`` for another ``customer_id``; without one, the
original's). Lock order (§1.4): the customer first (the one given, else the original's, else the
customers of the partite a sale links; ``credits.lock_customer``, FOR NO KEY UPDATE: the final
review of wave G, a payment of the customer locks it before its credits), then, review #9, the
original after its payments and credits (as credits.void_document takes them). The reconciliation
compares the electronic part with the POS payments of the document (``RT_POS_MISMATCH``). Audit
``rt_document.recorded`` with ids, codes, the serial, the number and the amounts.
"""

import re
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from ...models import AdminPolicy, FiscalDocument, FiscalDocumentCredit, PartitaCredit, Payment, QueueTicket
from .. import credits, reconciliation
from ..audit import record as audit
from ..common import quantize, text
from .common import ZERO, EInvoiceError, optional_text, parse_day, parse_decimal, parse_id

NUMBER_RE = re.compile(r"^[0-9]{4}-[0-9]{4}$")
SERIAL_RE = re.compile(r"^[A-Z0-9]{1,20}$")
KINDS = (FiscalDocument.RT_SALE, FiscalDocument.RT_VOID, FiscalDocument.RT_RETURN)
MAX = Decimal("99999999.99")


class RtAdapter:
    """The interface of a cash register adapter: ``record`` registers a document the till issued;
    a driver may also ``issue`` it (a later package).

    Wave H (WH-R, docs/specs/parere-ondata-h.md §5.2 point 3; **owner: WH-R**): a driver that talks to
    the till (``issues = True``) implements, with its I/O always **outside** the database transaction
    and an idempotency key per sale (``RetailSale.idempotency_key``; before issuing again it asks
    ``last_document``): ``issue(sale, *, idempotency_key) -> {serial, number, issued_on, amounts}``,
    ``void(original)``, ``refund(original, lines)``, ``last_document()`` and ``status()``. The
    ``manual`` adapter issues nothing (``issue``, ``void`` and ``refund`` stay NotImplemented): the
    operator copies the till's document and the counter sale confirms it with ``record``; its
    ``last_document`` is the last commercial document recorded (the counter suggests the next number),
    its ``status`` says it issues nothing."""

    name = ""
    issues = False

    def record(self, data, *, actor, retail_sale=None):
        raise NotImplementedError

    def issue(self, sale, *, idempotency_key):
        raise NotImplementedError

    def void(self, original):
        raise NotImplementedError

    def refund(self, original, lines):
        raise NotImplementedError

    def last_document(self):
        raise NotImplementedError

    def status(self):
        raise NotImplementedError


# the field of a ``record`` body naming the counter sale the document certifies (wave H, WH-R)
RETAIL_SALE_FIELD = "retail_sale_id"


def retail_branch(document, data, *, actor):
    """The counter sale of a commercial document of the till (wave H, §5.2 point 2; **owner: WH-R**):
    with ``retail_sale_id`` the confirmation of a ``RetailSale`` in ``draft``, or the document of a sale
    confirmed without it (services.retail.attach_document: the amount equal to the document's, 409
    ``rt_amount_mismatch``; its ``retail_sale`` movements of the finished product, its by-products, its
    S0; the sale closed), called by ``record`` in its transaction after the document is created.
    Without ``retail_sale_id`` nothing (None); else the warnings of the counter."""
    if data.get(RETAIL_SALE_FIELD) in (None, ""):
        return None
    from .. import retail  # at call time: services.retail calls this module

    try:
        return retail.attach_document(document, data.get(RETAIL_SALE_FIELD), actor=actor)
    except retail.RetailError as exc:
        raise EInvoiceError(exc.status, exc.code, str(exc), **exc.extra) from None


def _refuse_counter_document(original, kind, retail_sale):
    """A void or a return of a counter sale's document goes through the counter, which also takes its
    goods, its by-products and its S0 back (``retail_sale``: the sale the counter corrects)."""
    from ...models import RetailSale

    sale_id = RetailSale.objects.filter(fiscal_document=original).values_list("id", flat=True).first()
    if sale_id is not None and getattr(retail_sale, "pk", None) != sale_id:
        raise EInvoiceError(409, "use_source_action", "Il documento è di una vendita al banco: annullo e reso si registrano "
                            "dal banco.", document_id=original.id, retail_sale_id=sale_id,
                            action="void_retail_sale" if kind == FiscalDocument.RT_VOID else "retail_return")


def _retail_customer_id(data):
    """The customer of the counter sale a sale's body names (``retail_sale_id``), None without one: the
    document is that customer's, and the customer is locked first (§1.4)."""
    from ...models import RetailSale

    sale_id = data.get(RETAIL_SALE_FIELD)
    if isinstance(sale_id, str) and sale_id.strip().isdigit():
        sale_id = int(sale_id)
    if not isinstance(sale_id, int) or isinstance(sale_id, bool):
        return None
    return RetailSale.objects.filter(pk=sale_id).values_list("customer_id", flat=True).first()


def _credit_error(exc):
    return EInvoiceError(exc.status, exc.code, str(exc), **exc.extra)


def _locked_original(document_id):
    """The original of a void or a return, locked in the order of §1.4 (review #9): its payments,
    then the credits it links, by id, then the document, as credits.void_document takes them."""
    list(Payment.objects.select_for_update(of=("self",)).filter(fiscal_document_id=document_id).order_by("id"))
    credits._locked_credits(FiscalDocumentCredit.objects.filter(document_id=document_id, credit__isnull=False)
                            .values_list("credit_id", flat=True))
    return FiscalDocument.objects.select_for_update(of=("self",)).select_related("customer").filter(pk=document_id).first()


def _customer_ids(customer_id, original_id, links):
    """The customers a document will cite, read without a lock to lock them first: the one given,
    else the original's (a void or a return), else those of the partite and credits a sale links
    (``link_credit`` gives the document its partita's customer). Ids only; a link the caller
    refuses later (400) is just not found here."""
    if customer_id is not None:
        return {customer_id}
    if original_id is not None:
        return set(FiscalDocument.objects.filter(pk=original_id, customer__isnull=False).values_list("customer_id", flat=True))
    ticket_ids, credit_ids = set(), set()
    for entry in links if isinstance(links, list) else []:
        if not isinstance(entry, dict):
            continue
        for field, ids in (("ticket_id", ticket_ids), ("credit_id", credit_ids)):
            value = entry.get(field)
            if isinstance(value, str) and value.strip().isdigit():
                value = int(value)
            if isinstance(value, int) and not isinstance(value, bool):
                ids.add(value)
    found = set(QueueTicket.objects.filter(pk__in=ticket_ids).values_list("customer_id", flat=True)) if ticket_ids else set()
    if credit_ids:
        found |= set(PartitaCredit.objects.filter(pk__in=credit_ids).values_list("customer_id", flat=True))
    # an own partita has no customer (wave H): its link is refused later (own_partita_not_supported)
    return {customer_id for customer_id in found if customer_id is not None}


def _lock_customers(customer_ids):
    """``{id: customer}`` of ``customer_ids`` locked by increasing id (credits.lock_customer: FOR NO
    KEY UPDATE)."""
    locked = {}
    for pk in sorted(customer_ids):
        customer = credits.lock_customer(pk)
        if customer is not None:
            locked[pk] = customer
    return locked


def _split(data):
    values = {}
    for field in ("amount_cash", "amount_electronic", "amount_not_collected"):
        values[field] = parse_decimal(data.get(field), field, places=2, minimum=ZERO, maximum=MAX, required=False,
                                      code="invalid_amount")
    total = sum((value for value in values.values() if value is not None), ZERO)
    if total <= 0:
        raise EInvoiceError(400, "amount_required", "Indica gli importi del documento (contanti, elettronico, non riscosso).")
    return {key: value if value is not None else ZERO for key, value in values.items()}, quantize(total)


def _breakdown(raw, amount):
    if raw in (None, ""):
        return None
    if not isinstance(raw, list) or not raw:
        raise EInvoiceError(400, "invalid_vat_breakdown", "Ripartizione IVA: un elenco di aliquote.", field="vat_breakdown")
    rows, total = [], ZERO
    for index, row in enumerate(raw):
        if not isinstance(row, dict):
            raise EInvoiceError(400, "invalid_vat_breakdown", "Riga della ripartizione non valida.", index=index)
        rate = parse_decimal(row.get("vat_rate"), f"vat_breakdown[{index}].vat_rate", places=2, minimum=ZERO,
                             maximum=Decimal("100"))
        taxable = parse_decimal(row.get("taxable"), f"vat_breakdown[{index}].taxable", places=2, minimum=ZERO, maximum=MAX)
        vat = parse_decimal(row.get("vat"), f"vat_breakdown[{index}].vat", places=2, minimum=ZERO, maximum=MAX)
        nature = row.get("nature").strip().upper() if isinstance(row.get("nature"), str) else ""
        if (rate == 0) != bool(nature) or (rate == 0 and vat != 0):
            raise EInvoiceError(400, "invalid_vat_breakdown", "Aliquota zero con la natura e senza imposta; altrimenti "
                                "senza natura.", index=index)
        rows.append({"vat_rate": str(rate), "nature": nature, "taxable": str(taxable), "vat": str(vat)})
        total += taxable + vat
    if quantize(total) != amount:
        raise EInvoiceError(400, "vat_breakdown_mismatch", "La ripartizione IVA non somma all'importo del documento.",
                            amount=text(amount), breakdown_total=text(total))
    return rows


class ManualRtAdapter(RtAdapter):
    """``manual``: the operator copies serial, number, date and amounts from the till's document."""

    name = "manual"

    def status(self):
        """Nothing to ask a till: the adapter issues nothing (wave H, WH-R)."""
        return {"adapter": self.name, "issues": self.issues, "connected": None}

    def last_document(self, rt_serial=None):
        """The last commercial document of the till recorded (of ``rt_serial`` when given), None
        without one: ``{rt_serial, number, issued_on}`` (wave H, WH-R: the counter suggests the next
        number)."""
        queryset = FiscalDocument.objects.filter(kind=FiscalDocument.KIND_COMMERCIAL).exclude(rt_serial="").exclude(
            rt_document_kind="")
        if rt_serial:
            queryset = queryset.filter(rt_serial=rt_serial)
        row = queryset.order_by("-issued_on", "-number", "-id").values("rt_serial", "number", "issued_on").first()
        if row is None:
            return None
        return {"rt_serial": row["rt_serial"], "number": row["number"], "issued_on": row["issued_on"].isoformat()}

    def record(self, data, *, actor, retail_sale=None):
        data = data if isinstance(data, dict) else {}
        kind = data.get("rt_document_kind") or FiscalDocument.RT_SALE
        if kind not in KINDS:
            raise EInvoiceError(400, "invalid_rt_document_kind", "Tipo: sale, void o return.", field="rt_document_kind")
        serial = data.get("rt_serial").strip().upper() if isinstance(data.get("rt_serial"), str) else ""
        if not SERIAL_RE.fullmatch(serial):
            raise EInvoiceError(400, "rt_serial_required", "Matricola del registratore: 1-20 lettere e cifre.",
                                field="rt_serial")
        number = data.get("number").strip() if isinstance(data.get("number"), str) else ""
        if not NUMBER_RE.fullmatch(number):
            raise EInvoiceError(400, "invalid_rt_number", "Numero del documento commerciale: zzzz-nnnn.", field="number")
        issued_on = parse_day(data.get("issued_on"), "issued_on", default=timezone.localdate())
        split, amount = _split(data)
        breakdown = _breakdown(data.get("vat_breakdown"), amount)
        notes = optional_text(data.get("notes"), "notes", 500)
        links = data.get("credits") or []
        payment_ids = data.get("payment_ids") or []
        if not isinstance(links, list) or not isinstance(payment_ids, list):
            raise EInvoiceError(400, "invalid_links", "credits e payment_ids sono elenchi.")
        payment_ids = [parse_id(value, "payment_ids") for value in payment_ids]
        customer_id = parse_id(data.get("customer_id"), "customer_id") if data.get("customer_id") not in (None, "") else None
        if customer_id is None and kind == FiscalDocument.RT_SALE:
            customer_id = _retail_customer_id(data)  # wave H (WH-R): the counter sale's customer
        original_id = None
        if kind != FiscalDocument.RT_SALE:
            if data.get("rt_original_id") in (None, ""):
                raise EInvoiceError(400, "rt_original_required", "Annullo e reso indicano il documento originale.",
                                    field="rt_original_id")
            original_id = parse_id(data.get("rt_original_id"), "rt_original_id")
        warnings = []
        with transaction.atomic():
            # the customers first (§1.4, the final review of wave G): the document cites its customer,
            # and a payment of the customer locks it before the credits locked below
            locked = _lock_customers(_customer_ids(customer_id, original_id, links))
            customer = None
            if customer_id is not None:
                customer = locked.get(customer_id)
                if customer is None:
                    raise EInvoiceError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
            original = None
            if original_id is not None:
                original = _locked_original(original_id)
                if original is None or original.kind != FiscalDocument.KIND_COMMERCIAL or original.rt_document_kind not in (
                        "", FiscalDocument.RT_SALE):
                    raise EInvoiceError(400, "rt_original_invalid", "Il documento originale è un documento commerciale di "
                                        "vendita.", field="rt_original_id")
                if original.voided_at is not None:
                    raise EInvoiceError(409, "document_voided", "Il documento originale è già annullato.",
                                        document_id=original.id)
                _refuse_counter_document(original, kind, retail_sale)
                if issued_on < original.issued_on:
                    raise EInvoiceError(400, "date_before_original", "Annullo e reso non possono precedere il documento "
                                        "originale.", field="issued_on", original_date=original.issued_on.isoformat())
                if customer is not None and customer.id != original.customer_id:
                    raise EInvoiceError(400, "rt_customer_mismatch", "Il documento originale è di un altro cliente.",
                                        field="customer_id", rt_original_id=original.id)
                if customer is None:
                    customer = original.customer
                if links or payment_ids:
                    raise EInvoiceError(400, "links_not_allowed", "Annullo e reso non certificano partite né incassi.")
                returned = FiscalDocument.objects.filter(rt_original=original, rt_document_kind=FiscalDocument.RT_RETURN,
                                                         voided_at__isnull=True).aggregate(total=Sum("amount"))["total"]
                available = quantize(original.amount - (returned or ZERO))
                if kind == FiscalDocument.RT_VOID and amount != quantize(original.amount):
                    raise EInvoiceError(400, "void_amount_mismatch", "L'annullo ha l'importo del documento originale.",
                                        original_amount=text(original.amount))
                if kind == FiscalDocument.RT_RETURN and amount > available:
                    raise EInvoiceError(400, "return_exceeds_original", "Il reso supera quanto resta del documento.",
                                        available=text(available))
            try:
                document = credits._create_document(
                    {"kind": FiscalDocument.KIND_COMMERCIAL, "number": number, "rt_serial": serial, "issued_on": issued_on,
                     "amount": amount, "notes": notes, "other_kind": ""}, customer=customer, actor=actor, cause="rt")
            except credits.CreditError as exc:
                raise _credit_error(exc) from None
            document.rt_document_kind = kind
            document.rt_original = original
            document.amount_cash, document.amount_electronic = split["amount_cash"], split["amount_electronic"]
            document.amount_not_collected = split["amount_not_collected"]
            document.vat_breakdown = breakdown
            document.save(update_fields=["rt_document_kind", "rt_original", "amount_cash", "amount_electronic",
                                         "amount_not_collected", "vat_breakdown"])
            voided = None
            if original is not None:
                if kind == FiscalDocument.RT_VOID or amount == available:
                    try:
                        credits.void_document(original.id, {
                            "void_kind": "fiscal_cancellation",
                            "reason": f"{'Annullo' if kind == FiscalDocument.RT_VOID else 'Reso'} RT {number} del "
                                      f"{issued_on.strftime('%d/%m/%Y')}",
                            "corrective_number": number, "corrective_date": issued_on,
                        }, actor=actor)
                    except credits.CreditError as exc:
                        raise _credit_error(exc) from None
                    voided = original.id
                else:
                    warnings.append({"code": "partial_return", "severity": "warning", "original_id": original.id,
                                     "available": text(available - amount)})
            linked = []
            try:
                for entry in links:
                    linked.append(credits.link_credit(document.id, entry, actor=actor).id)
                for payment_id in payment_ids:
                    credits.link_payment_document(payment_id, {"fiscal_document_id": document.id}, actor=actor)
            except credits.CreditError as exc:
                raise _credit_error(exc) from None
            if kind == FiscalDocument.RT_SALE:
                warnings.extend(retail_branch(document, data, actor=actor) or [])  # wave H (WH-R): the counter sale it certifies
            audit("rt_document.recorded", {
                "document_id": document.id, "rt_document_kind": kind, "rt_serial": serial, "number": number,
                "issued_on": issued_on.isoformat(), "amount": text(amount), "amount_cash": text(split["amount_cash"]),
                "amount_electronic": text(split["amount_electronic"]),
                "amount_not_collected": text(split["amount_not_collected"]), "rt_original_id": original.id if original else None,
                "voided_document_id": voided, "link_ids": linked,
                "payment_ids": payment_ids,
                "customer_number": customer.customer_number if customer else None, "adapter": self.name,
            }, actor=actor, target=document)
            reconciliation.refresh(document=document, actor=actor)
        return document, warnings


RT_ADAPTERS = {ManualRtAdapter.name: ManualRtAdapter}


def rt_adapter(name=None):
    if name is None:
        name = AdminPolicy.get_current().rt_adapter
    adapter_class = RT_ADAPTERS.get(name)
    return adapter_class() if adapter_class is not None else None


def record(data, *, actor, retail_sale=None):
    adapter = rt_adapter()
    if adapter is None:
        raise EInvoiceError(409, "adapter_missing", "Adattatore del registratore telematico non disponibile.",
                            adapter=AdminPolicy.get_current().rt_adapter)
    return adapter.record(data, actor=actor, retail_sale=retail_sale)
