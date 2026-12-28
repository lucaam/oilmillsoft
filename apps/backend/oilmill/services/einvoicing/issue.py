"""The issue of an e-invoice and its life at the SdI (WG-F, docs/specs/parere-ondata-g.md §3.4-§3.9).

States: ``draft`` → ``generated`` (number, date, file, FiscalDocument) → ``sent`` (the office
uploaded the file: the manual adapter) → ``delivered`` (RC) | ``issued_not_delivered`` (MC) |
``rejected`` (NS). A rejected invoice keeps its number: it is corrected and sent again with the
same number and date (``regenerate``, a new file; after 5 days the warning
``resend_after_5_days``, circ. 13/E/2018 to be checked), or discarded by an administrator
(``discard``: its FiscalDocument voided, a new invoice with a new number ``replaces`` it). Only
``delivered`` and ``issued_not_delivered`` certify (``FiscalDocument.certifies``).

- ``checks(einvoice, *, today) -> {"errors", "warnings"}``: what the generation would refuse and
  warn now (the refusals of §3.9: ``pa_not_supported``, ``foreign_customer_not_supported``,
  ``customer_data_incomplete {fields}``, ``invalid_recipient_code``, ``mill_fiscal_data_missing
  {fields}``, ``fiscal_regime_invalid``, ``vat_nature_invalid``, ``date_in_future``,
  ``date_before_previous {previous_number, previous_date}`` (the date before the last invoice of
  the series and year, read without a lock: the generation reads it again under the series'
  counter; never for a new sending, which keeps the number and date), ``deferred_outside_month``, ``deferred_requires_ddt {line_number}`` (review F-3: a TD24 of goods,
  a line that is not a partita's, names its DDT: art. 21 c. 4 lett. a), ``credit_note_before_original``,
  ``self_invoice_not_exempt``, ``compensation_rate_missing``, ``amount_not_positive``; the warnings
  ``invoice_late {days, term_days, effettuazione, ticket_id?}`` (review F-1: the term runs from
  the first effettuazione of the partite, ``drafts.effettuazione``, or from the invoice's date
  when earlier), ``date_after_effettuazione {effettuazione, previous_number, previous_date}`` (info,
  the final review of wave G: a TD01 of partite dated after its effettuazione to follow the last
  invoice of its series; the file's Causale states the payments' effettuazione, ``effettuazione_text``,
  art. 21 c. 2 lett. g-bis), ``deferred_late {deadline}``, ``courtesy_copy_required``, ``vat_number_checksum``,
  ``tax_code_checksum``, ``bollo_applied``, ``resend_after_5_days {days, notified_on}``: from the
  date of the NS, ``rejected_at``); ``self_invoice_late {days, term_days, effettuazione}`` (domain fix of
  wave H, M-6: the self-invoice of a purchase from an exempt producer, 12 days from the earliest of the
  deliveries and the payments allocated to them, ``purchase_term_start``; a warning, never a block).
- ``generate(einvoice_id, *, actor, link_payments=True) -> (einvoice, warnings)``: in one
  transaction and in the lock order of §1.4 (review #4): the draft's row, its customer
  (``credits.lock_customer``, FOR NO KEY UPDATE: the final review of wave G), the partite by id
  (still free: ``already_invoiced``, ``already_certified``), the payments ``_link`` may document
  by id, then their credits by id, the by-product sale, and last the counters: the series'
  (``numbering.allocate("einvoice:<series>:<year>")``: concurrent generations get consecutive
  numbers) with the date not before the last invoice of the series and year (409
  ``date_before_previous``), then the file's progressive. The file built by the adapter and
  validated (400 ``schema_invalid {errors}``), stored in the protected archive, the transmission,
  the FiscalDocument (``source sdi``; an invoice, or an ``other`` of subtype ``self_invoice``)
  linked to its partite (``FiscalDocumentCredit``: each partita's gross in the invoice; only
  this function writes the links of an SdI document: credits.link_credit refuses them), the
  payments allocated only to those partite and without a document linked to it
  (``link_payments``), the by-product sale's document. A refusal rolls everything back: the
  number is not consumed.
- ``regenerate``, ``mark_sent``, ``discard``, ``courtesy_copy_done``;
- ``import_receipt(data, *, filename, actor, einvoice_id=None)``: an SdI receipt (services.
  einvoicing.receipts) matched to its file by ``NomeFile`` (404 ``receipt_einvoice_not_found``;
  ``<name>.p7m``, the file the office signed before sending it, is the file ``<name>``), never
  twice (409 ``receipt_duplicate``), its ``Hash`` required (400 ``receipt_hash_missing``, security
  review) and checked against the file (400
  ``receipt_hash_mismatch``; for a signed file the hash is the envelope's, which the software
  never had: the warning ``receipt_hash_signed_file``, review F-7); RC → delivered, MC →
  issued_not_delivered (the copy to give the customer), NS → rejected with its errors and
  ``rejected_at`` the NS's date (its ``DataOraRicezione``, else the import). A receipt of an
  earlier file of the invoice is kept without changing the state (``receipt_for_previous_file``).
  The certification of a credit note voids the FiscalDocument of the invoice it corrects
  (``fiscal_cancellation``, with the TD04's number and date): the invoice is credited, its partite
  and sale can be invoiced again (drafts.live_invoices). The reconciliation of the document, its
  payments, partite and sale follows.
- ``export_zip(ids, *, actor) -> (filename, bytes)``: the current files in a ZIP named as the SdI
  wants (``IT<IdCodice>_<progressive>.zip``) to upload them together.

Audit ``einvoice.generated``, ``einvoice.regenerated``, ``einvoice.sent``, ``einvoice.discarded``,
``einvoice.receipt_imported``, ``einvoice.courtesy_copy_delivered``, ``einvoice.exported``: ids,
numbers, dates, amounts, codes and hashes, never the recipient (``recipient_snapshot``). The event
``einvoice.updated {id, status}`` reaches the office after the commit.
"""

import hashlib
import io
import zipfile
from datetime import date, timedelta

from django.db import IntegrityError, transaction
from django.db.models import Max, Q
from django.utils import timezone

from ...models import (
    AdminPolicy,
    AppConfiguration,
    ByProductSale,
    Customer,
    EInvoice,
    EInvoiceLine,
    EInvoiceReceipt,
    EInvoiceTransmission,
    FiscalDocument,
    FiscalDocumentCredit,
    PartitaCredit,
    Payment,
    PaymentAllocation,
    ProtectedFile,
)
from .. import archive, credits, numbering, reconciliation, thresholds
from ..audit import record as audit
from ..common import quantize, text, user_or_none
from . import amounts, drafts, parties, receipts, starts, tables
from .common import ZERO, EInvoiceError, reason_text
from .fatturapa import file_name as make_file_name
from .fatturapa import progressive_text

RESEND_DAYS = 5
# the lines of goods: a TD24 names their DDT (review F-3; wave H, WH-P: the bulk oil sold)
GOODS_KINDS = (EInvoiceLine.KIND_FREE, EInvoiceLine.KIND_BYPRODUCT, EInvoiceLine.KIND_OIL_SALE)
CAUSALE_LENGTH = 200
# the invoices to foreign customers (N3.x, VIES, INTRASTAT) are a package of their own
FOREIGN_CUSTOMER = ("Le fatture a clienti esteri non sono ancora gestite: emettila con il programma del commercialista o "
                    "dell'intermediario e registrala in Documenti fiscali > Nuovo documento, collegandola alla vendita.")


def _error(status, code, detail, /, **extra):
    return {"status": status, "code": code, "detail": detail, **extra}


def _warning(code, **extra):
    return {"code": code, "severity": "warning", **extra}


def series_key(series, year) -> str:
    return f"einvoice:{series.code}:{year}"


def _ticket_ids(einvoice):
    return sorted({line.ticket_id for line in einvoice.lines.all() if line.ticket_id and line.kind == EInvoiceLine.KIND_CHARGE})


def _parties(einvoice, config):
    """``(seller, buyer, channel, errors, warnings)`` of ``einvoice`` now."""
    errors, warnings = [], []
    customer = einvoice.customer
    mill, mill_missing = parties.mill_party(config)
    if mill_missing:
        errors.append(_error(409, "mill_fiscal_data_missing", "Mancano dati fiscali del frantoio nelle impostazioni.",
                             fields=mill_missing))
    if parties.is_public_administration(customer):
        errors.append(_error(409, "pa_not_supported", "Le fatture alla pubblica amministrazione non sono gestite."))
    if parties.is_foreign(customer):
        errors.append(_error(409, "foreign_customer_not_supported", FOREIGN_CUSTOMER))
    other, missing, checksum = parties.customer_party(customer, seller=einvoice.self_invoice)
    warnings.extend(checksum)
    if missing:
        errors.append(_error(400, "customer_data_incomplete", "Dati del cliente incompleti.", fields=missing,
                             customer_id=customer.id))
    if einvoice.self_invoice:
        channel = parties.channel(config.sdi_recipient_code, config.pec)
        channel["courtesy_copy"] = True  # the copy to the producer (art. 34 c. 6)
        return other, mill, channel, errors, warnings
    code = (customer.sdi_recipient_code or "").strip().upper()
    if code and not parties.SDI_CODE_RE.fullmatch(code) and not parties.is_public_administration(customer):
        errors.append(_error(400, "invalid_recipient_code", "Il codice destinatario ha 7 caratteri, lettere maiuscole e "
                             "cifre.", field="sdi_recipient_code"))
    channel = parties.channel(code, customer.pec)
    return mill, other, channel, errors, warnings


def _regime_errors(seller, day, schema):
    errors = []
    code = seller.get("fiscal_regime")
    if code and tables.regime(code, day, schema) is None:
        errors.append(_error(409, "fiscal_regime_invalid", "Regime fiscale non valido per lo schema in vigore.",
                             fiscal_regime=code, schema_version=schema))
    return errors


def _month_end(day):
    return (day.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)


def deferred_deadline(issued_on):
    """The last day to issue a TD24 dated ``issued_on``: the ``DEFERRED_INVOICE_DAY`` of the next
    month (15)."""
    limit = int(thresholds.value(thresholds.DEFERRED_INVOICE_DAY, on=issued_on))
    first_next = _month_end(issued_on) + timedelta(days=1)
    return first_next.replace(day=min(limit, 28))


def _operations(einvoice):
    """``[(kind, id, day)]`` of what a TD24 bills: its partite and its DDT."""
    found, seen = [], set()
    for line in einvoice.lines.select_related("ticket", "delivery_note").order_by("line_number"):
        if line.ticket_id and ("ticket", line.ticket_id) not in seen:
            seen.add(("ticket", line.ticket_id))
            found.append(("ticket_id", line.ticket_id, drafts.operation_date(line.ticket)))
        if line.delivery_note_id and ("ddt", line.delivery_note_id) not in seen:
            seen.add(("ddt", line.delivery_note_id))
            found.append(("delivery_note_id", line.delivery_note_id, line.delivery_note.issued_on))
    if einvoice.byproduct_sale_id:
        found.append(("sale_id", einvoice.byproduct_sale_id, einvoice.byproduct_sale.sold_on))
    return found


def _term_start(einvoice, issued_on):
    """``(day, ticket_id)`` the 12 days of an immediate invoice run from (review F-1): the first
    effettuazione of its partite (``drafts.effettuazione``: a payment, the molenda's oil at the
    delivery, else the operation), or the invoice's date when that is earlier (an invoice issued
    before the payment effects the operation itself, art. 6 c. 4); ``ticket_id`` None for an
    invoice without partite (its date)."""
    if einvoice.self_invoice:
        return issued_on, None
    lines = list(einvoice.lines.select_related("ticket").filter(kind=EInvoiceLine.KIND_CHARGE, ticket__isnull=False))
    tickets = drafts._line_tickets(lines)
    if not tickets:
        return issued_on, None
    day, ticket_id = min((drafts.effettuazione(ticket)[0], ticket.id) for ticket in tickets)
    if issued_on < day:
        return issued_on, None
    return day, ticket_id


def purchase_term_start(einvoice):
    """The day the 12 days of the self-invoice of a purchase run from (domain fix of wave H, M-6): the
    earliest among the deliveries of its olives (``OliveIntake.received_at``), its bulk oil bought
    (``OilPurchase.purchased_at``) and the supplier payments allocated to them (``paid_on``, not voided: a
    payment before the delivery effects the operation, art. 6 c. 4). None for any other invoice."""
    if not einvoice.self_invoice or einvoice.source != EInvoice.SOURCE_PURCHASE:
        return None
    from ...models import SupplierPaymentAllocation

    lines = list(einvoice.lines.filter(Q(olive_intake__isnull=False) | Q(oil_purchase__isnull=False))
                 .select_related("olive_intake", "oil_purchase"))
    days = [timezone.localtime(line.olive_intake.received_at).date() for line in lines if line.olive_intake_id]
    days += [timezone.localtime(line.oil_purchase.purchased_at).date() for line in lines if line.oil_purchase_id]
    intake_ids = {line.olive_intake_id for line in lines if line.olive_intake_id}
    purchase_ids = {line.oil_purchase_id for line in lines if line.oil_purchase_id}
    if intake_ids or purchase_ids:
        paid = (SupplierPaymentAllocation.objects.filter(payment__voided_at__isnull=True)
                .filter(Q(intake_id__in=intake_ids) | Q(oil_purchase_id__in=purchase_ids)).values_list("payment__paid_on", flat=True))
        days += list(paid)
    return min(days) if days else None


DATE_BEFORE_PREVIOUS = "La data precede quella dell'ultima fattura della serie: le date seguono la numerazione."


def date_before_previous(einvoice, issued_on):
    """``{previous_number, previous_date}`` of the last numbered e-invoice of ``einvoice``'s series in
    the year of ``issued_on`` (by date, then number; never itself) when ``issued_on`` precedes it,
    else None: the dates of a series follow its numbers. ``checks`` reads it without a lock, the
    generation again under the series' counter."""
    previous = drafts.last_of_series(einvoice, issued_on.year)
    if previous is None or issued_on >= previous[1]:
        return None
    return {"previous_number": previous[0], "previous_date": previous[1].isoformat()}


def checks(einvoice, *, today=None, regenerate=False):
    """See the module: ``{"errors": [...], "warnings": [...]}`` (each error with its ``status``)."""
    today = today or timezone.localdate()
    config = AppConfiguration.get_current()
    issued_on = einvoice.issued_on or today
    schema, _spec = tables.schema_for(today)
    seller, buyer, channel, errors, warnings = _parties(einvoice, config)
    errors.extend(_regime_errors(seller, today, schema))
    if not regenerate and issued_on > today:
        errors.append(_error(400, "date_in_future", "La data della fattura non può essere futura.", field="issued_on"))
    if not regenerate:
        previous = date_before_previous(einvoice, issued_on)
        if previous is not None:
            errors.append(_error(409, "date_before_previous", DATE_BEFORE_PREVIOUS, field="issued_on", **previous))
        # the final review of wave G: a TD01 dated after its effettuazione to follow the series
        after = drafts.date_after_effettuazione(einvoice)
        if after is not None:
            warnings.append(after)
    if einvoice.self_invoice and einvoice.source != EInvoice.SOURCE_MEMBER_SETTLEMENT:
        # WH-C: the invoice on a member's behalf is for a member of any VAT regime, its rate the payment's
        if einvoice.customer.vat_regime != Customer.VAT_REGIME_AGRI_EXEMPT:
            errors.append(_error(409, "self_invoice_not_exempt", "L'autofattura vale solo per un produttore esonerato.",
                                 vat_regime=einvoice.customer.vat_regime))
        try:
            # WH-P: the rates of its lines (the olives bought have their own, AGRI_COMPENSATION_OLIVES)
            drafts.self_invoice_rates(list(einvoice.lines.all()), issued_on)
        except EInvoiceError as exc:
            errors.append(_error(exc.status, exc.code, str(exc), **exc.extra))
    lines = list(einvoice.lines.order_by("line_number"))
    if not lines or (einvoice.total_amount or ZERO) <= 0:
        errors.append(_error(400, "amount_not_positive", "Il totale della fattura deve essere maggiore di zero."))
    for line in lines:
        if line.vat_nature and tables.nature(line.vat_nature, today, schema) is None:
            errors.append(_error(400, "vat_nature_invalid", "Natura IVA non valida a questa data.",
                                 line_number=line.line_number, nature=line.vat_nature))
    if einvoice.document_type == EInvoice.TD04 and einvoice.corrects is not None and issued_on < einvoice.corrects.issued_on:
        errors.append(_error(400, "credit_note_before_original", "La nota di credito non può precedere la fattura.",
                             field="issued_on", original_date=einvoice.corrects.issued_on.isoformat()))
    if einvoice.document_type == EInvoice.TD24:
        for key, pk, day in _operations(einvoice):
            if (day.year, day.month) != (issued_on.year, issued_on.month):
                errors.append(_error(400, "deferred_outside_month",
                                     "Una fattura differita riguarda le operazioni del mese della sua data.",
                                     operation_date=day.isoformat(), **{key: pk}))
        for line in lines:
            # goods (a line that is not a partita's service) travel with a DDT (art. 21 c. 4 lett. a;
            # from 2027 TU art. 72 c. 4 lett. a): the services of the partite are documented by them
            if line.kind in GOODS_KINDS and not line.delivery_note_id:
                errors.append(_error(400, "deferred_requires_ddt",
                                     "Una fattura differita di beni indica il DDT di ogni riga: emetti una fattura "
                                     "immediata o collega il DDT.", line_number=line.line_number))
        deadline = deferred_deadline(issued_on)
        if today > deadline:
            warnings.append(_warning("deferred_late", deadline=deadline.isoformat()))
    elif einvoice.document_type in (EInvoice.TD01, EInvoice.TD02) and not regenerate:
        term = int(thresholds.value(thresholds.INVOICE_ISSUE_DAYS, on=issued_on))
        start, ticket_id = _term_start(einvoice, issued_on)
        days = (today - start).days
        if days > term:
            extra = {"ticket_id": ticket_id} if ticket_id else {}
            warnings.append(_warning("invoice_late", days=days, term_days=term, effettuazione=start.isoformat(), **extra))
        purchase_start = purchase_term_start(einvoice)
        if purchase_start is not None and (today - purchase_start).days > term:
            # domain fix of wave H (M-6): the self-invoice of a purchase from an exempt producer (art. 34 c. 6,
            # TU art. 133 c. 5) follows art. 21: 12 days from the effettuazione (art. 6 cc. 1 and 4: the
            # delivery, or a payment before it); a warning, never a block
            warnings.append(_warning("self_invoice_late", days=(today - purchase_start).days, term_days=term,
                                     effettuazione=purchase_start.isoformat()))
    if channel["courtesy_copy"] or einvoice.status == EInvoice.STATUS_ISSUED_NOT_DELIVERED:
        warnings.append(_warning("courtesy_copy_required"))
    if einvoice.stamp_duty_virtual:
        warnings.append({"code": "bollo_applied", "severity": "info", "amount": text(einvoice.stamp_duty_amount)})
    if regenerate and einvoice.rejected_at is not None:
        # the 5 days run from the notification of the rejection (the NS's date, review F-7)
        notified = timezone.localtime(einvoice.rejected_at).date()
        days = (today - notified).days
        if days > RESEND_DAYS:
            warnings.append(_warning("resend_after_5_days", days=days, notified_on=notified.isoformat()))
    return {"errors": errors, "warnings": warnings, "schema_version": schema,
            "context": {"seller": seller, "buyer": buyer, "channel": channel, "config": config}}


def _raise_first(result):
    if result["errors"]:
        first = dict(result["errors"][0])
        status = first.pop("status")
        code = first.pop("code")
        detail = first.pop("detail")
        others = [{key: value for key, value in error.items() if key != "status"} for error in result["errors"]]
        raise EInvoiceError(status, code, detail, **first, errors=others)


def public_checks(result):
    """``checks`` for the API: the errors and warnings without the parties."""
    return {"errors": [{key: value for key, value in error.items()} for error in result["errors"]],
            "warnings": result["warnings"], "schema_version": result["schema_version"]}


# --- the file ----------------------------------------------------------------------------------


def _causale(einvoice, day):
    texts = []
    if einvoice.source == EInvoice.SOURCE_MEMBER_SETTLEMENT:
        # WH-C (§2.2 point 5, C-10): the cooperative invoices on the contributing member's behalf, the
        # operation effected at the payment of the price (art. 34 c. 7 DPR 633/72; from 2027 art. 133 c. 6)
        reference = tables.legal_reference(tables.COOP_INVOICE_ON_BEHALF, day)
        texts.append(f"Fattura emessa dalla cooperativa per conto del socio conferente ({reference}): operazione "
                     "effettuata al versamento del prezzo" if reference else
                     "Fattura emessa dalla cooperativa per conto del socio conferente")
        if einvoice.customer.vat_regime == Customer.VAT_REGIME_AGRI_EXEMPT:
            # WH-C fix round (domain review B-4): the exempt member's invoice cites c. 6 too (from 2027 art. 133 c. 5)
            exemption = tables.legal_reference(tables.AGRI_EXEMPTION, day)
            texts.append(f"Socio produttore agricolo esonerato ({exemption})" if exemption
                         else "Socio produttore agricolo esonerato")
    elif einvoice.self_invoice:
        reference = tables.legal_reference(tables.AGRI_EXEMPTION, day)
        texts.append(f"Autofattura {reference}: acquisto da produttore agricolo esonerato" if reference
                     else "Autofattura: acquisto da produttore agricolo esonerato")
    if einvoice.document_type == EInvoice.TD04 and einvoice.corrects is not None:
        reference = tables.legal_reference(tables.CREDIT_NOTE, day)
        base = f"Nota di credito a storno della fattura n. {drafts.number_text(einvoice.corrects)} del " \
               f"{einvoice.corrects.issued_on.strftime('%d/%m/%Y')}"
        texts.append(f"{base} ({reference})" if reference else base)
    if einvoice.document_type == EInvoice.TD24:
        reference = tables.legal_reference(tables.DEFERRED_INVOICE, day)
        operations = [f"n. {line.ticket.queue_number} del {drafts.operation_date(line.ticket).strftime('%d/%m/%Y')}"
                      for line in einvoice.lines.select_related("ticket").order_by("line_number")
                      if line.ticket_id and line.kind == EInvoiceLine.KIND_CHARGE]
        unique = list(dict.fromkeys(operations))
        base = f"Fattura differita{' ' + reference if reference else ''}"
        texts.append(f"{base}: partite {', '.join(unique)}" if unique else base)
    effected = effettuazione_text(einvoice, day=einvoice.issued_on)
    if effected:
        texts.append(effected)
    if any(line.other_data and any(item.get("type") == "MOLENDA" for item in line.other_data)
           for line in einvoice.lines.all()):
        reference = tables.legal_reference(tables.EXCHANGE, day)
        texts.append("Corrispettivo regolato in parte con olio (molenda), permuta" + (f" {reference}" if reference else ""))
    if einvoice.stamp_duty_virtual:
        reference = tables.legal_reference(tables.STAMP_DUTY_VIRTUAL, day)
        texts.append("Imposta di bollo assolta in modo virtuale" + (f" ({reference})" if reference else ""))
    if einvoice.replaces_id:
        replaced = einvoice.replaces
        texts.append(f"Emessa in sostituzione della fattura n. {drafts.number_text(replaced)} del "
                     f"{replaced.issued_on.strftime('%d/%m/%Y')} scartata dallo SdI")
    if einvoice.notes:
        texts.append(einvoice.notes)
    chunks = []
    for value in texts:
        value = parties.latin(value, 10000)
        while value:
            chunks.append(value[:CAUSALE_LENGTH].strip())
            value = value[CAUSALE_LENGTH:].strip()
    return [chunk for chunk in chunks if chunk]


def effettuazione_days(einvoice, *, day):
    """The days the partite of a TD01 (not a self-invoice) were effected before or on its date
    ``day``, sorted: only their payments (``drafts.payment_days``: the payments allocated to them,
    and the molenda's oil at the delivery, a payment in kind). A service is effected at its payment
    (art. 6 c. 3 DPR 633/72); an invoice issued before any payment effects the operation itself, at
    the invoice's date (art. 6 c. 4): an unpaid partita gives no day (its ``operation_date`` is
    not its effettuazione), nor does a payment after the invoice's date."""
    if einvoice.document_type != EInvoice.TD01 or einvoice.self_invoice or day is None:
        return []
    lines = einvoice.lines.select_related("ticket").filter(kind=EInvoiceLine.KIND_CHARGE, ticket__isnull=False)
    days = set()
    for ticket in drafts._line_tickets(list(lines)):
        days.update(drafts.payment_days(ticket))
    return sorted(value for value in days if value <= day)


def effettuazione_text(einvoice, *, day):
    """Art. 21 c. 2 lett. g-bis DPR 633/72 (the final review of wave G): the date of the
    effettuazione when it differs from the invoice's, in the Causale ("Data di effettuazione
    dell'operazione: dd/mm/yyyy", the days of ``effettuazione_days``); None when every one is the
    invoice's date, or no partita was paid before it (the invoice effects them, at its date)."""
    days = effettuazione_days(einvoice, day=day)
    if not days or days == [day]:
        return None
    texts = ", ".join(value.strftime("%d/%m/%Y") for value in days)
    if len(days) == 1:
        return f"Data di effettuazione dell'operazione: {texts}"
    return f"Date di effettuazione delle operazioni: {texts}"


def _payment(einvoice, config):
    if not einvoice.payment_method:
        return None
    in_oil = sum((quantize(line.amount_gross) for line in einvoice.lines.all()
                  if line.kind == EInvoiceLine.KIND_CHARGE and line.charge_id and line.charge.settled_in_oil), ZERO)
    amount = quantize(einvoice.total_amount) - in_oil
    if amount <= 0:
        return None
    payment = {"terms": "TP02", "method": einvoice.payment_method, "amount": amount, "due_date": einvoice.payment_due_date}
    if einvoice.payment_method == "MP05" and config.iban:
        payment["iban"] = config.iban
    return payment


def document(einvoice, context, *, progressive, day):
    """The dict of fatturapa.build for ``einvoice`` (numbered)."""
    lines = list(einvoice.lines.select_related("charge", "delivery_note").order_by("line_number"))
    schema, _spec = tables.schema_for(day)
    natures = tables.natures(einvoice.issued_on, schema)
    summary = []
    for row in amounts.summary(lines):
        entry = dict(row)
        if row["nature"]:
            reference = None
            if row["nature"] == drafts.STAMP_DUTY_NATURE and any(
                    line.kind == EInvoiceLine.KIND_STAMP_DUTY for line in lines):
                reference = tables.legal_reference(tables.STAMP_DUTY_EXCLUSION, einvoice.issued_on)
            elif row["nature"] in natures:
                reference = natures[row["nature"]].description
            entry["legal_reference"] = parties.latin(reference, 100) if reference else None
        summary.append(entry)
    ddt = {}
    for line in lines:
        if line.delivery_note_id:
            note = line.delivery_note
            ddt.setdefault(note.id, {"number": f"{note.number}/{note.year}", "date": note.issued_on, "lines": []})
            ddt[note.id]["lines"].append(line.line_number)
    linked = []
    if einvoice.corrects is not None:
        linked.append({"number": drafts.number_text(einvoice.corrects), "date": einvoice.corrects.issued_on})
    return {
        "schema_version": schema,
        "transmitter": parties.transmitter(context["config"]),
        "progressive": progressive,
        "recipient_code": context["channel"]["recipient_code"],
        "pec": context["channel"]["pec"],
        "seller": context["seller"],
        "buyer": context["buyer"],
        "issuer": "CC" if einvoice.self_invoice else None,
        "document_type": einvoice.document_type,
        "currency": "EUR",
        "date": einvoice.issued_on,
        "number": drafts.number_text(einvoice),
        "stamp_duty": {"amount": einvoice.stamp_duty_amount} if einvoice.stamp_duty_virtual else None,
        "total": einvoice.total_amount,
        "causale": _causale(einvoice, einvoice.issued_on),
        "linked": linked,
        "ddt": list(ddt.values()),
        "lines": [{"number": line.line_number, "description": parties.latin(line.description, 1000) or "-",
                   "quantity": line.quantity, "unit": parties.basic_latin(line.unit_of_measure, 10),
                   "unit_price": line.unit_price, "total_price": line.total_price, "vat_rate": line.vat_rate,
                   "nature": line.vat_nature,
                   "other_data": [{"type": parties.basic_latin(item.get("type"), 10),
                                   "text": parties.latin(item.get("text"), 60) or None,
                                   "number": item.get("number")} for item in (line.other_data or [])
                                  if isinstance(item, dict) and item.get("type")]}
                  for line in lines],
        "summary": summary,
        "payment": _payment(einvoice, context["config"]),
    }


def _adapter():
    from . import adapter

    found = adapter()
    if found is None:
        raise EInvoiceError(409, "adapter_missing", "Adattatore della fatturazione elettronica non disponibile.",
                            adapter=AdminPolicy.get_current().einvoice_adapter)
    return found


def _make_file(einvoice, context, *, actor, day):
    """Build, validate and store the file of ``einvoice``: the new transmission (not saved on the
    e-invoice)."""
    impl = _adapter()
    number = numbering.allocate(starts.PROGRESSIVE_KEY)
    progressive = progressive_text(number)
    transmitter = parties.transmitter(context["config"])
    name = make_file_name(transmitter["country"], transmitter["code"], progressive)
    content = impl.build(einvoice, document=document(einvoice, context, progressive=progressive, day=day))
    schema, spec = tables.schema_for(day)
    errors = impl.validate(content, schema_version=schema)
    if errors:
        raise EInvoiceError(400, "schema_invalid", "Il file della fattura non supera la validazione.", errors=errors,
                            schema_version=schema)
    stored = archive.store(content, kind=ProtectedFile.KIND_EINVOICE_XML, filename=name, actor=actor,
                           content_type="application/xml")
    try:
        with transaction.atomic():
            transmission = EInvoiceTransmission.objects.create(
                einvoice=einvoice, file=stored, file_name=name, progressive=progressive, schema_version=schema,
                spec_version=spec, sha256=stored.sha256, generated_at=timezone.now(), generated_by=user_or_none(actor),
            )
    except IntegrityError:
        raise EInvoiceError(409, "file_name_taken", "Nome del file già usato: riprova.", file_name=name) from None
    return transmission


def _snapshot(context):
    customer_side = context["buyer"] if "customer_number" in context["buyer"] else context["seller"]
    return {"customer": customer_side, "channel": {key: context["channel"][key] for key in ("recipient_code", "pec")},
            "courtesy_copy": context["channel"]["courtesy_copy"]}


def _gross_by_ticket(einvoice):
    shares = {}
    for line in einvoice.lines.all():
        if line.ticket_id and line.kind == EInvoiceLine.KIND_CHARGE:
            shares[line.ticket_id] = shares.get(line.ticket_id, ZERO) + quantize(line.amount_gross)
    return shares


def _create_fiscal_document(einvoice, *, actor):
    fields = {"kind": FiscalDocument.KIND_OTHER if einvoice.self_invoice else FiscalDocument.KIND_INVOICE,
              "number": drafts.number_text(einvoice), "rt_serial": "", "issued_on": einvoice.issued_on,
              "amount": quantize(einvoice.total_amount),
              "notes": f"Fattura elettronica {einvoice.document_type} {drafts.number_text(einvoice)}",
              "other_kind": FiscalDocument.OTHER_SELF_INVOICE if einvoice.self_invoice else ""}
    try:
        document_row = credits._create_document(fields, customer=einvoice.customer, actor=actor, cause="einvoice")
    except credits.CreditError as exc:
        raise EInvoiceError(exc.status, exc.code, str(exc), **exc.extra) from None
    document_row.source = FiscalDocument.SOURCE_SDI
    document_row.save(update_fields=["source"])
    return document_row


def _lock_links(einvoice, *, link_payments):
    """Lock what ``_link`` writes, in the order of §1.4 (review #4): the payments it may document,
    by id, then the credits of the partite, by id (as credits.void_payment and link_payment_document
    do: never the credits before a payment). ``{"shares", "live", "credits", "payments"}``; the
    partite are locked by the caller (their credits are cancelled only under their lock)."""
    shares = _gross_by_ticket(einvoice)
    plan = {"shares": shares, "live": {}, "credits": {}, "payments": []}
    if not shares:
        return plan
    plan["live"] = live = dict(PartitaCredit.objects.filter(ticket_id__in=list(shares)).exclude(
        status=PartitaCredit.STATUS_CANCELLED).values_list("ticket_id", "id"))
    credit_ids = set(live.values())
    if link_payments and credit_ids:
        candidate_ids = set(Payment.objects.filter(
            voided_at__isnull=True, customer_id=einvoice.customer_id, allocations__credit_id__in=credit_ids,
        ).filter(Q(fiscal_document__isnull=True) | Q(fiscal_document__voided_at__isnull=False))
            .values_list("id", flat=True))
        plan["payments"] = list(Payment.objects.select_for_update(of=("self",)).select_related("fiscal_document").filter(
            pk__in=candidate_ids).order_by("id"))
    plan["credits"] = credits._locked_credits(credit_ids)
    return plan


def _link(einvoice, document_row, plan, *, actor):
    shares, live, locked_credits = plan["shares"], plan["live"], plan["credits"]
    linked_payments = []
    if not shares:
        return linked_payments
    for ticket_id in sorted(shares):
        credit = locked_credits.get(live.get(ticket_id))
        if shares[ticket_id] <= 0:
            continue
        link = FiscalDocumentCredit.objects.create(document=document_row, credit=credit, ticket_id=ticket_id,
                                                   amount=shares[ticket_id], created_by=user_or_none(actor))
        audit("fiscal_document.linked", {"document_id": document_row.id, "link_id": link.id,
                                         "credit_id": credit.id if credit else None, "ticket_id": ticket_id,
                                         "amount": text(shares[ticket_id]), "cause": "einvoice"},
              actor=actor, target=document_row)
    credit_ids = set(locked_credits)
    for payment in plan["payments"]:  # locked by ``_lock_links``: read again under the lock
        if payment.voided_at is not None or (payment.fiscal_document_id is not None
                                             and payment.fiscal_document.voided_at is None):
            continue
        allocated = set(PaymentAllocation.objects.filter(payment=payment).values_list("credit_id", flat=True))
        if not allocated or not allocated <= credit_ids:
            continue
        try:
            credits.link_payment_document(payment.id, {"fiscal_document_id": document_row.id}, actor=actor)
        except credits.CreditError:
            continue
        linked_payments.append(payment.id)
    return linked_payments


def _link_sale(einvoice, document_row, *, actor):
    sale = einvoice.byproduct_sale
    if sale is None or (sale.fiscal_document_id is not None and sale.fiscal_document.voided_at is None):
        return None
    from .. import byproducts

    try:
        byproducts.link_document(sale.id, {"fiscal_document_id": document_row.id}, actor=actor)
    except byproducts.ByProductError as exc:
        raise EInvoiceError(exc.status, exc.code, str(exc), **exc.extra) from None
    return sale.id


def _audit(event, einvoice, *, actor, **extra):
    payload = {"einvoice_id": einvoice.id, "document_type": einvoice.document_type, "series": einvoice.series.code,
               "year": einvoice.year, "number": einvoice.number,
               "issued_on": einvoice.issued_on.isoformat() if einvoice.issued_on else None, "status": einvoice.status,
               "customer_number": einvoice.customer.customer_number, "total_amount": text(einvoice.total_amount),
               "fiscal_document_id": einvoice.fiscal_document_id, **extra}
    audit(event, payload, actor=actor, target=einvoice)


def _apply_transmission(einvoice, transmission, *, status):
    einvoice.xml_file = transmission.file
    einvoice.file_name = transmission.file_name
    einvoice.transmission_progressive = transmission.progressive
    einvoice.schema_version = transmission.schema_version
    einvoice.spec_version = transmission.spec_version
    einvoice.status = status


def generate(einvoice_id, *, actor, link_payments=True):
    today = timezone.localdate()
    with transaction.atomic():
        einvoice = drafts.locked(einvoice_id)
        if einvoice.status != EInvoice.STATUS_DRAFT:
            raise drafts._immutable(einvoice)
        # the customer first (§1.4, the final review of wave G): its FiscalDocument cites it, and a
        # payment of the customer locks it before the credits this generation locks below;
        # credits.lock_customer is FOR NO KEY UPDATE (a pickup holding a partita of the invoice and
        # writing its credit takes the customer FOR KEY SHARE at its commit). Read again under the
        # lock: the file names the customer as it is now
        einvoice.customer = credits.lock_customer(einvoice.customer_id)
        if einvoice.issued_on is None:
            einvoice.issued_on = today
        result = checks(einvoice, today=today)
        _raise_first(result)
        # the lock order of §1.4 (review #4): the partite, the payments, the credits, the sale, and
        # the counters last
        ticket_ids = _ticket_ids(einvoice)
        if ticket_ids:
            drafts._lock_tickets(ticket_ids)
            drafts.check_partite_free(ticket_ids, exclude=einvoice.pk,
                                      override_reason=einvoice.certification_override_reason)
        plan = _lock_links(einvoice, link_payments=link_payments)
        if einvoice.byproduct_sale_id:
            list(ByProductSale.objects.select_for_update(of=("self",)).filter(pk=einvoice.byproduct_sale_id))
        year = einvoice.issued_on.year
        floor = EInvoice.objects.filter(series=einvoice.series, year=year).aggregate(top=Max("number"))["top"] or 0
        number = numbering.allocate(series_key(einvoice.series, year), floor=floor)
        # read again under the counter's lock (``checks`` read it without): the generations of the
        # series follow one another
        previous = date_before_previous(einvoice, einvoice.issued_on)
        if previous is not None:
            raise EInvoiceError(409, "date_before_previous", DATE_BEFORE_PREVIOUS, field="issued_on", **previous)
        einvoice.year, einvoice.number = year, number
        transmission = _make_file(einvoice, result["context"], actor=actor, day=today)
        document_row = _create_fiscal_document(einvoice, actor=actor)
        _apply_transmission(einvoice, transmission, status=EInvoice.STATUS_GENERATED)
        einvoice.fiscal_document = document_row
        einvoice.recipient_snapshot = _snapshot(result["context"])
        einvoice.generated_at, einvoice.generated_by = transmission.generated_at, user_or_none(actor)
        einvoice.save()
        linked_payments = _link(einvoice, document_row, plan, actor=actor)
        sale_id = _link_sale(einvoice, document_row, actor=actor)
        _audit("einvoice.generated", einvoice, actor=actor, file_id=transmission.file_id, sha256=transmission.sha256,
               progressive=transmission.progressive, schema_version=transmission.schema_version,
               ticket_ids=ticket_ids, payment_ids=linked_payments, sale_id=sale_id,
               warnings=[warning["code"] for warning in result["warnings"]])
        reconciliation.refresh(document=document_row, actor=actor)
        drafts.publish(einvoice, actor)
    warnings = list(result["warnings"])
    return einvoice, warnings, linked_payments


def regenerate(einvoice_id, *, actor):
    today = timezone.localdate()
    with transaction.atomic():
        einvoice = drafts.locked(einvoice_id)
        if einvoice.status != EInvoice.STATUS_REJECTED:
            raise EInvoiceError(409, "not_rejected", "Si reinvia solo una fattura scartata dallo SdI.",
                                status=einvoice.status)
        result = checks(einvoice, today=today, regenerate=True)
        _raise_first(result)
        previous_file = einvoice.xml_file_id
        transmission = _make_file(einvoice, result["context"], actor=actor, day=today)
        _apply_transmission(einvoice, transmission, status=EInvoice.STATUS_GENERATED)
        einvoice.recipient_snapshot = _snapshot(result["context"])
        einvoice.sent_at = einvoice.sent_by = None
        einvoice.save()
        _audit("einvoice.regenerated", einvoice, actor=actor, file_id=transmission.file_id, previous_file_id=previous_file,
               sha256=transmission.sha256, progressive=transmission.progressive,
               schema_version=transmission.schema_version, warnings=[warning["code"] for warning in result["warnings"]])
        drafts.publish(einvoice, actor)
    return einvoice, list(result["warnings"])


def _current_transmission(einvoice):
    return EInvoiceTransmission.objects.select_for_update().filter(einvoice=einvoice, file_name=einvoice.file_name).first()


def mark_sent(einvoice_id, data, *, actor):
    data = data if isinstance(data, dict) else {}
    sdi_id = data.get("sdi_id") or ""
    if not isinstance(sdi_id, str) or len(sdi_id.strip()) > 40 or (sdi_id and not sdi_id.strip().isalnum()):
        raise EInvoiceError(400, "invalid_sdi_id", "Identificativo SdI non valido.", field="sdi_id")
    with transaction.atomic():
        einvoice = drafts.locked(einvoice_id)
        if einvoice.status != EInvoice.STATUS_GENERATED:
            raise EInvoiceError(409, "not_generated", "Si segna come inviata una fattura generata e non ancora inviata.",
                                status=einvoice.status)
        now = timezone.now()
        transmission = _current_transmission(einvoice)
        if transmission is not None:
            transmission.sent_at, transmission.sent_by = now, user_or_none(actor)
            if sdi_id:
                transmission.sdi_id = sdi_id.strip()
            transmission.save(update_fields=["sent_at", "sent_by", "sdi_id"])
        einvoice.status, einvoice.sent_at, einvoice.sent_by = EInvoice.STATUS_SENT, now, user_or_none(actor)
        if sdi_id:
            einvoice.sdi_id = sdi_id.strip()
        einvoice.save(update_fields=["status", "sent_at", "sent_by", "sdi_id"])
        _audit("einvoice.sent", einvoice, actor=actor, file_name=einvoice.file_name, sdi_id=einvoice.sdi_id or None,
               adapter=AdminPolicy.get_current().einvoice_adapter)
        drafts.publish(einvoice, actor)
    return einvoice


def discard(einvoice_id, data, *, actor):
    data = data if isinstance(data, dict) else {}
    reason = reason_text(data.get("reason"))
    with transaction.atomic():
        einvoice = drafts.locked(einvoice_id)
        if einvoice.status != EInvoice.STATUS_REJECTED:
            raise EInvoiceError(409, "not_rejected", "Si scarta solo una fattura rifiutata dallo SdI (una bozza si "
                                "elimina, una fattura emessa si annulla con una nota di credito).", status=einvoice.status)
        if einvoice.fiscal_document is not None and einvoice.fiscal_document.voided_at is None:
            credits.void_document(einvoice.fiscal_document_id, {"void_kind": "entry_error", "reason": reason}, actor=actor,
                                  allow_sdi=True)
        einvoice.status = EInvoice.STATUS_DISCARDED
        einvoice.discarded_at, einvoice.discarded_by, einvoice.discard_reason = timezone.now(), user_or_none(actor), reason
        einvoice.save(update_fields=["status", "discarded_at", "discarded_by", "discard_reason"])
        _audit("einvoice.discarded", einvoice, actor=actor, reason=reason)
        drafts.publish(einvoice, actor)
    return einvoice


def courtesy_copy_required(einvoice) -> bool:
    if einvoice.status in (EInvoice.STATUS_DRAFT, EInvoice.STATUS_DISCARDED, EInvoice.STATUS_REJECTED):
        return False
    snapshot = einvoice.recipient_snapshot or {}
    return bool(snapshot.get("courtesy_copy")) or einvoice.self_invoice or \
        einvoice.status == EInvoice.STATUS_ISSUED_NOT_DELIVERED


def courtesy_copy_done(einvoice_id, *, actor):
    with transaction.atomic():
        einvoice = drafts.locked(einvoice_id)
        if not courtesy_copy_required(einvoice):
            raise EInvoiceError(409, "courtesy_copy_not_required", "La fattura non richiede una copia da consegnare.",
                                status=einvoice.status)
        if einvoice.courtesy_copy_done_at is not None:
            raise EInvoiceError(409, "courtesy_copy_done", "La copia è già stata consegnata.")
        einvoice.courtesy_copy_done_at, einvoice.courtesy_copy_done_by = timezone.now(), user_or_none(actor)
        einvoice.save(update_fields=["courtesy_copy_done_at", "courtesy_copy_done_by"])
        _audit("einvoice.courtesy_copy_delivered", einvoice, actor=actor)
        drafts.publish(einvoice, actor)
    return einvoice


# --- receipts -----------------------------------------------------------------------------------

RECEIPT_STATUS = {
    EInvoiceReceipt.KIND_RC: EInvoice.STATUS_DELIVERED,
    EInvoiceReceipt.KIND_MC: EInvoice.STATUS_ISSUED_NOT_DELIVERED,
    EInvoiceReceipt.KIND_NS: EInvoice.STATUS_REJECTED,
}


def _void_corrected(einvoice, *, actor):
    """The credit note ``einvoice`` certifies: the FiscalDocument of the invoice it corrects is
    voided as a fiscal cancellation, with the TD04's number and date."""
    original = einvoice.corrects
    document_row = original.fiscal_document if original is not None else None
    if document_row is None or document_row.voided_at is not None:
        return None
    credits.void_document(document_row.id, {
        "void_kind": "fiscal_cancellation",
        "reason": f"Nota di credito {drafts.number_text(einvoice)} del {einvoice.issued_on.strftime('%d/%m/%Y')}",
        "corrective_number": drafts.number_text(einvoice), "corrective_date": einvoice.issued_on,
    }, actor=actor, allow_sdi=True)
    return document_row.id


def _refresh_after(einvoice, *, actor):
    document_row = einvoice.fiscal_document
    if document_row is None:
        return
    reconciliation.refresh(document=document_row, actor=actor)
    for payment in Payment.objects.filter(fiscal_document=document_row).order_by("id"):
        reconciliation.refresh(payment=payment, actor=actor)


def receipt_file_name(filename, invoice_file_name, kind, *, signed):
    """The name a receipt is archived under: the uploaded one (else ``<invoice>_<kind>.xml``) with
    the extension of its content, ``.xml`` or, for a signed envelope, ``.xml.p7m``: the archive
    refuses bytes that are not what the extension says (an envelope uploaded as ``.xml`` too)."""
    name = str(filename or "").strip() or f"{invoice_file_name.rsplit('.', 1)[0]}_{kind}.xml"
    if name.lower().endswith(".p7m"):
        name = name[:-4]
    if not name.lower().endswith(".xml"):
        name = f"{name}.xml"
    return f"{name}.p7m" if signed else name


def import_receipt(data, *, filename, actor, einvoice_id=None, visible=None):
    """See the module: ``(receipt, einvoice, warnings)``; ``visible``: the e-invoices the caller may see."""
    data = bytes(data or b"")
    if len(data) > archive.max_bytes():
        raise EInvoiceError(400, "file_too_large", "File troppo grande.", max_bytes=archive.max_bytes())
    parsed = _adapter().import_receipt(data)
    digest = hashlib.sha256(data).hexdigest()
    warnings = []
    # a file the office signed before sending it (``<name>.p7m``) is the file ``<name>`` (review F-7)
    file_name, signed_file = receipts.signed_file_name(parsed["file_name"])
    with transaction.atomic():
        transmission = EInvoiceTransmission.objects.filter(file_name=file_name)
        if visible is not None:
            transmission = transmission.filter(einvoice__in=visible)
        transmission = transmission.first()
        if transmission is None:
            raise EInvoiceError(404, "receipt_einvoice_not_found", "Nessuna fattura generata con questo nome di file.",
                                file_name=parsed["file_name"])
        einvoice = drafts.locked(transmission.einvoice_id)
        if einvoice_id is not None and einvoice.id != einvoice_id:
            raise EInvoiceError(400, "receipt_mismatch", "La ricevuta è di un'altra fattura.", einvoice_id=einvoice.id)
        existing = EInvoiceReceipt.objects.filter(sha256=digest).first()
        if existing is not None:
            raise EInvoiceError(409, "receipt_duplicate", "Ricevuta già importata.", receipt_id=existing.id,
                                einvoice_id=existing.einvoice_id)
        if not parsed["hash"]:
            # security review: every RC, MC and NS names the hash of the file it answers; without it a
            # receipt could move an invoice it does not belong to
            raise EInvoiceError(400, "receipt_hash_missing", "La ricevuta non riporta l'impronta (Hash) del file inviato.",
                                einvoice_id=einvoice.id, kind=parsed["kind"])
        if parsed["hash"] != transmission.sha256:
            if not signed_file:
                raise EInvoiceError(400, "receipt_hash_mismatch", "L'impronta della ricevuta non è quella del file inviato.",
                                    einvoice_id=einvoice.id)
            # the SdI hashed the signed envelope, which the software never had: accepted, said
            warnings.append({"code": "receipt_hash_signed_file", "severity": "info", "file_name": parsed["file_name"]})
        before = einvoice.status
        target = RECEIPT_STATUS[parsed["kind"]]
        current = transmission.file_name == einvoice.file_name
        change = False
        if not current:
            warnings.append(_warning("receipt_for_previous_file", file_name=transmission.file_name))
        elif einvoice.status in (EInvoice.STATUS_GENERATED, EInvoice.STATUS_SENT):
            change = True
        elif einvoice.status != target:
            raise EInvoiceError(409, "receipt_state_conflict", "La ricevuta non è compatibile con lo stato della fattura.",
                                status=einvoice.status, kind=parsed["kind"])
        envelope = parsed.get("signed_envelope")
        stored = archive.store(data, kind=ProtectedFile.KIND_SDI_RECEIPT,
                               filename=receipt_file_name(filename, file_name, parsed["kind"], signed=bool(envelope)),
                               actor=actor, content_type="application/pkcs7-mime" if envelope else "application/xml")
        receipt = EInvoiceReceipt.objects.create(
            einvoice=einvoice, transmission=transmission, kind=parsed["kind"], file=stored, sha256=digest,
            sdi_id=parsed["sdi_id"], received_at=parsed["delivered_at"] or parsed["received_at"], errors=parsed["errors"],
            imported_by=user_or_none(actor),
        )
        voided = None
        if parsed["sdi_id"] and not transmission.sdi_id:
            transmission.sdi_id = parsed["sdi_id"]
            transmission.save(update_fields=["sdi_id"])
        if change:
            now = timezone.now()
            einvoice.status = target
            if parsed["sdi_id"]:
                einvoice.sdi_id = parsed["sdi_id"]
            if einvoice.sent_at is None:
                einvoice.sent_at = parsed["received_at"] or now
            if target == EInvoice.STATUS_REJECTED and einvoice.rejected_at is None:
                # the date of the notification (review F-7: the 5 days of the resend run from it), not
                # of the import: the NS's DataOraRicezione, never after now
                notified = parsed["received_at"]
                einvoice.rejected_at = min(notified, now) if notified is not None else now
            einvoice.save(update_fields=["status", "sdi_id", "sent_at", "rejected_at"])
            if einvoice.document_type == EInvoice.TD04 and target in EInvoice.CERTIFYING_STATUSES:
                voided = _void_corrected(einvoice, actor=actor)
            _refresh_after(einvoice, actor=actor)
            if target == EInvoice.STATUS_ISSUED_NOT_DELIVERED:
                warnings.append(_warning("courtesy_copy_required"))
            if target == EInvoice.STATUS_REJECTED:
                warnings.append(_warning("einvoice_rejected", error_codes=[error["code"] for error in parsed["errors"]]))
        _audit("einvoice.receipt_imported", einvoice, actor=actor, receipt_id=receipt.id, kind=receipt.kind,
               sdi_id=receipt.sdi_id or None, file_id=stored.id, sha256=digest, status_before=before,
               error_codes=[error["code"] for error in parsed["errors"]], voided_document_id=voided,
               previous_file=not current)
        drafts.publish(einvoice, actor)
    return receipt, einvoice, warnings


# --- the ZIP of the files -----------------------------------------------------------------------


def export_zip(ids, *, actor, visible=None):
    if not isinstance(ids, list) or not ids:
        raise EInvoiceError(400, "ids_required", "Indica le fatture da scaricare.", field="ids")
    if len(ids) > 500:
        raise EInvoiceError(400, "too_many_ids", "Al massimo 500 fatture per archivio.", field="ids")
    clean = []
    for value in ids:
        if isinstance(value, str) and value.strip().isdigit():
            value = int(value)
        if not isinstance(value, int) or isinstance(value, bool):
            raise EInvoiceError(400, "invalid_id", "Identificativo non valido.", field="ids")
        clean.append(value)
    rows = list((visible if visible is not None else EInvoice.objects).filter(pk__in=clean, xml_file__isnull=False)
                .select_related("xml_file").order_by("id"))
    if len(rows) != len(set(clean)):
        found = {row.id for row in rows}
        raise EInvoiceError(400, "invalid_id", "Fattura non trovata o senza file.",
                            einvoice_id=next(pk for pk in clean if pk not in found))
    config = AppConfiguration.get_current()
    transmitter = parties.transmitter(config)
    with transaction.atomic():
        progressive = progressive_text(numbering.allocate(starts.PROGRESSIVE_KEY))
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
            for row in rows:
                bundle.writestr(row.file_name, bytes(row.xml_file.content))
        content = buffer.getvalue()
        name = make_file_name(transmitter["country"], transmitter["code"] or "XX", progressive, extension="zip")
        audit("einvoice.exported", {"einvoice_ids": [row.id for row in rows], "file_ids": [row.xml_file_id for row in rows],
                                    "sha256": hashlib.sha256(content).hexdigest(), "progressive": progressive,
                                    "size_bytes": len(content)}, actor=actor)
    return name, content


def retention_until(einvoice, policy=None):
    """The day before which the files of ``einvoice`` must be kept (``einvoice_retention_years``
    after its date, art. 39 DPR 633/72 and art. 2220 c.c.): never deleted before."""
    if einvoice.issued_on is None:
        return None
    policy = policy or AdminPolicy.get_current()
    years = int(policy.einvoice_retention_years)
    try:
        return einvoice.issued_on.replace(year=einvoice.issued_on.year + years)
    except ValueError:  # 29 February
        return date(einvoice.issued_on.year + years, 3, 1)


# --- the customer's FatturaPA data ---------------------------------------------------------------


def customer_check(customer):
    """What an e-invoice to ``customer`` would miss now: as the buyer, and as the seller of a
    self-invoice when it is an exempt producer; its channel; when the office last checked them
    (``einvoice_checked_at``). For the STAFF: it names the fields, never their values."""
    _party, missing, warnings = parties.customer_party(customer)
    result = {
        "customer_id": customer.id,
        "customer_number": customer.customer_number,
        "buyer": {"missing": missing, "warnings": warnings},
        "seller": None,
        "channel": parties.channel(customer.sdi_recipient_code, customer.pec),
        "public_administration": parties.is_public_administration(customer),
        "foreign": parties.is_foreign(customer),
        "einvoice_checked_at": customer.einvoice_checked_at,
    }
    if customer.vat_regime == Customer.VAT_REGIME_AGRI_EXEMPT:
        _party, seller_missing, _warnings = parties.customer_party(customer, seller=True)
        result["seller"] = {"missing": seller_missing}
    return result


def mark_customer_checked(customer_id, *, actor):
    """The office checked the customer's FatturaPA data with the customer: ``einvoice_checked_at``
    (audit ``customer.einvoice_checked`` with the missing fields' names)."""
    with transaction.atomic():
        customer = credits.lock_customer(customer_id)
        if customer is None:
            raise EInvoiceError(404, "not_found", "Cliente non trovato.")
        customer.einvoice_checked_at = timezone.now()
        customer.save(update_fields=["einvoice_checked_at"])
        check = customer_check(customer)
        audit("customer.einvoice_checked", {"customer_id": customer.id, "customer_number": customer.customer_number,
                                            "missing": check["buyer"]["missing"]}, actor=actor, target=customer)
    return customer

