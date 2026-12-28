"""The counter: sales of the mill's finished product with the cash register (RT), returns, voids, the
daily close and the S0 of the SIAN (wave H, WH-R; docs/specs/parere-ondata-h.md §5, with the
orchestrator's defaults: the existing ``manual`` RT adapter, a weekly S0 per lot). **Owner: WH-R.**

What the counter sells (§5.2 point 1): the packages of the mill's own lots (``FinishedGoodsMovement``,
WH-E) by article (``ProductArticle``, the format and the category of the package) and lot, and the
by-products (their lines write a ``ByProductSale`` linked to the counter sale, the only model that
unloads the pit). Bulk oil is never sold to a consumer: Reg. (UE) 2022/2104 art. 4 par. 1 wants the
oil for the final consumer in packages of at most 5 litres with a closure lost at the first opening
(the domain review of wave H): a line with a tank is 409 ``bulk_to_consumer_forbidden``, for good (the
policy ``retail_bulk_sale`` is not in the section any more; its column stays, unused).

The sale in two phases (§5.2 point 2):

1. ``create_sale(data, *, actor) -> (sale, warnings)``, a ``draft``: ``{lines: [{article_id, run_id,
   units} | {byproduct_id, units}], customer_id?, invoice_requested?, amount_cash?, amount_electronic?,
   amount_not_collected?, notes?, acknowledge?}``. Under the locks (the customer FOR NO KEY UPDATE,
   the by-products, the lots by id) it checks each line and books its units until ``expires_at``
   (``DRAFT_MINUTES``): ``finished_goods.available`` leaves the drafts' units out of every other exit.
   The price is the price list's item of the article (``finished_product``) or of the by-product, in
   force today, member or non-member as the customer is (an anonymous sale: non-member), with the
   item's own VAT rate (400 ``price_missing``, ``vat_rate_required``: never a fallback). The split
   (default: all in cash) adds up to the total (400 ``payment_split_mismatch``); cash at or above
   ``CASH_LIMIT`` is 409 ``cash_limit``; a known customer's cash in the window reaching it asks a
   confirmation with a note (``cash_split_suspect``, as the payments). Refusals: ``lot_stock_negative
   {run_id, format_id, available_units}``, ``stock_negative`` (a by-product), ``lot_reversed``,
   ``lot_not_of_mill``, ``lot_unlabelled``, ``article_format_mismatch`` (the article's format is not a
   format of the lot), ``article_category_mismatch``, ``sale_category_not_retail`` (a lampante lot,
   or one still "in attesa di classificazione": domain fix of wave H, M-5, guida v6 §7.7 p. 56, the
   pending oil is not put on sale, never with a confirmation); an
   unverified by-product ``byproduct_unverified`` (its policy); 409 ``confirmation_required
   {warnings}`` until acknowledged. An invoice needs the customer (400
   ``customer_required_for_invoice``).
2. ``confirm(sale_id, data, *, actor)``: the operator issued the document on the till and copies its
   serial, its number ``zzzz-nnnn``, its date and its amount (and its split, default the sale's):
   ``rt.record`` with ``retail_sale_id`` creates the commercial ``FiscalDocument`` and, in its
   transaction, calls ``attach_document`` (``rt.retail_branch``): an amount other than the sale's is
   409 ``rt_amount_mismatch``; the ``retail_sale`` movements, the by-product sale, the S0 period of
   the lines, the SIAN drafts and, for an invoice asked within the sale, the TD01 draft that refers
   to the commercial document (§5.2 point 5). ``{rt_document_pending: true}`` confirms without the
   document ("emesso dopo", §5.2 point 4): ``RETAIL_WITHOUT_RT_DOCUMENT``, high under the policy
   ``retail_require_rt_document=require``, which resolves when ``record_document`` records it.
   ``cancel(sale_id)`` drops a draft and its booking.

The electronic part of the document is compared with the electronic part collected by the sale
(``RT_POS_MISMATCH``, services.reconciliation: the POS is linked to the RT since 2026).

Void and return (§5.2 point 6, the roles of the policy ``retail_void_roles``, the views'):

- ``void(sale_id, data)``: ``{reason, rt_serial, number, issued_on?}`` (the RT's void document of
  the same amount, ``void_amount_mismatch``; none for a sale without its document): the sale's
  movements and its by-product sale are reversed, its S0 drafts follow (a draft goes down, a line
  sent gets its ``update``). 409 ``sale_has_returns`` once returned (a return of the rest instead),
  ``sale_invoiced`` while a live e-invoice bills it (its draft deleted, or its credit note, first);
- ``return_sale(sale_id, data)``: ``{lines: [{line_id, units}], reason, rt_serial, number,
  issued_on?, amount?, amount_cash?, …}``: the RT's return document (``return_exceeds_original``,
  ``date_before_original``, ``rt_customer_mismatch``), the ``return`` movements (C8 with the lot,
  "vedi note") in quarantine, or put back on sale at once under ``retail_return_restock``
  (otherwise the warning ``return_in_quarantine``); the refund of a line is its gross × units / units
  sold, the last units the rest. A by-product line is not returned here (409
  ``byproduct_return_not_supported``: the void of the sale reverses it);
- ``restock(data)``: units of a lot out of the quarantine and back on sale (two ``restock``
  movements; Q-H-ICQRF-7 is still open: the policy decides).

The daily close (§5.2 point 8): ``record_close(data)`` the "Z" totals entered by hand
(``RtDailyClose``), compared with the RT documents of that register and day
(``rt_day_totals``: sales less voids and returns): a difference opens ``RT_DAILY_TOTAL_MISMATCH``
(a warning); ``void_close`` with a reason. ``day_summary`` gives the day of the counter.

The S0 (§5.2 point 7, ``retail_s0_period``): each confirmed product line takes the period of its day
(``s0_period``): ``weekly`` the ISO week ``aaaa-Wss`` (the default), ``daily`` ``aaaammgg``,
``per_sale`` ``sale-<sale id>``; the SIAN key ``retail:<run id>:<period>`` sums the litres of the
lines of its lot and period not voided (services/sian/sources.py ``retail_spec``: dated the Sunday of
the week, the day, or the sale's day; due the term after, ``SIAN_REG_DAYS``).

Lock order (§1.4): the customer (``credits.lock_customer``, FOR NO KEY UPDATE), the counter sale, the
by-products by id, the fiscal documents (``rt.record``), the reconciliation items, the lots by id
(``finished_goods.lock_runs``), the SIAN lines, the counters. Audit ``retail.*`` with ids, the
customer's number, units, litres, amounts, codes and the reasons: never a name; ``retail.updated
{id, status}`` to the ``staff`` group after the commit.
"""

import logging
import re
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import F, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone
from django.utils.dateparse import parse_date

from .. import oil_categories as oc
from ..errors import DomainError
from ..models import (
    AdminPolicy,
    BottlingRun,
    ByProduct,
    ByProductSale,
    Campaign,
    FinishedGoodsMovement,
    FiscalDocument,
    PackagingFormat,
    PriceListItem,
    ProductArticle,
    RetailReturn,
    RetailReturnLine,
    RetailSale,
    RetailSaleLine,
    RtDailyClose,
    SianOperation,
)
from . import byproducts, credits, finished_goods, pricing, sian_hooks, staff_alerts, stock
from .audit import record as audit
from .common import CENT, as_id, quantize, text, user_or_none

logger = logging.getLogger(__name__)

FGM = FinishedGoodsMovement
ZERO = Decimal("0.00")
HUNDRED = Decimal("100")
MAX_AMOUNT = Decimal("99999999.99")
MAX_LINES = 30
MAX_UNITS = 100_000
NOTES_MAX = 300
# how long a draft books its units: a draft older than this books nothing (its confirmation checks
# the stock again under the lock)
DRAFT_MINUTES = 120
EVENT = "retail.updated"
SERIAL_RE = re.compile(r"^[A-Z0-9]{1,20}$")
Z_RE = re.compile(r"^[0-9]{4}$")
PERIOD_SALE_PREFIX = "sale-"

# the codes of §5.4
RETAIL_WITHOUT_RT_DOCUMENT = "RETAIL_WITHOUT_RT_DOCUMENT"
RT_DAILY_TOTAL_MISMATCH = "RT_DAILY_TOTAL_MISMATCH"
RETAIL_NOT_COLLECTED = "RETAIL_NOT_COLLECTED"
CATEGORY_PENDING = "sale_category_pending"
CASH_SPLIT = "cash_split_suspect"
INVOICE_AFTER_SALE = "invoice_requested_after_sale"
RETURN_IN_QUARANTINE = "return_in_quarantine"
# the invoice of a counter sale next to its commercial document: how not to count the fees twice is
# to be verified (§5.2 point 5): a warning on every such draft
INVOICE_DOUBLE_COUNT = "invoice_double_count_unverified"


class RetailError(DomainError):
    """A refused operation of the counter: HTTP ``status``, a stable ``code`` and ``extra`` (ids, units,
    amounts as strings). The views answer ``{"detail", "code", **extra}``."""

    default_detail = "Operazione del banco non consentita."


def _from(exc):
    """A RetailError from another service's error (same status, code and extra)."""
    return RetailError(exc.status, exc.code, str(exc), **getattr(exc, "extra", {}))


def _units(value, field="units"):
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value.strip())
    if isinstance(value, bool) or not isinstance(value, int) or not 0 < value <= MAX_UNITS:
        raise RetailError(400, "invalid_quantity", "Confezioni: un intero maggiore di zero.", field=field)
    return value


def _amount(value, field, *, required=False, allow_zero=True):
    """An amount at the cent (≥ 0, or > 0 without ``allow_zero``); None when absent and not required."""
    if value is None or value == "":
        if required:
            raise RetailError(400, "invalid_amount", f"Importo mancante ({field}).", field=field)
        return None
    if isinstance(value, bool):
        raise RetailError(400, "invalid_decimal", f"Importo non valido ({field}).", field=field)
    try:
        number = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        raise RetailError(400, "invalid_decimal", f"Importo non valido ({field}).", field=field) from None
    if not number.is_finite():
        raise RetailError(400, "invalid_decimal", f"Importo non valido ({field}).", field=field)
    try:
        rounded = number.quantize(CENT, rounding=ROUND_HALF_UP)
    except InvalidOperation:
        raise RetailError(400, "invalid_amount", f"Importo troppo grande ({field}).", field=field) from None
    if rounded != number:
        raise RetailError(400, "invalid_decimal", f"Al massimo due decimali ({field}).", field=field)
    if rounded < 0 or (rounded == 0 and not allow_zero) or rounded > MAX_AMOUNT:
        raise RetailError(400, "invalid_amount", f"Importo non valido ({field}).", field=field)
    return rounded


def _bool(value, field):
    if value in (None, ""):
        return False
    if not isinstance(value, bool):
        raise RetailError(400, "invalid_boolean", f"{field}: vero o falso.", field=field)
    return value


def _optional_text(value, field, maximum=NOTES_MAX):
    value = value.strip() if isinstance(value, str) else ""
    if len(value) > maximum:
        raise RetailError(400, f"invalid_{field}", f"{field}: al massimo {maximum} caratteri.", field=field)
    return value


def _reason(value):
    try:
        return stock.clean_reason(value, required=True)
    except stock.StockError as exc:
        raise RetailError(exc.status, exc.code, str(exc), field="reason", **exc.extra) from None


def _day(value, field, *, default=None):
    if value in (None, ""):
        if default is not None:
            return default
        raise RetailError(400, "invalid_date", f"Data mancante ({field}).", field=field)
    day = value if isinstance(value, date) else None
    if day is None:
        try:
            day = parse_date(str(value).strip())
        except ValueError:
            day = None
    if day is None:
        raise RetailError(400, "invalid_date", f"Data non valida, AAAA-MM-GG ({field}).", field=field)
    if day > timezone.localdate():
        raise RetailError(400, "date_in_future", f"La data non può essere futura ({field}).", field=field)
    return day


def _acknowledged(data):
    raw = data.get("acknowledge") or []
    return {code for code in raw if isinstance(code, str)} if isinstance(raw, list) else set()


def _publish(actor, sale=None, **ids):
    if sale is not None:
        ids.setdefault("id", sale.id)
        ids.setdefault("status", sale.status)
    staff_alerts.publish(EVENT, actor=actor, **ids)


def _refresh(**subjects):
    from . import reconciliation  # at call time: reconciliation imports this module

    reconciliation.refresh(**subjects)


def _cash_limit(day) -> Decimal:
    try:
        return credits._cash_limit(day)
    except credits.CreditError as exc:
        raise _from(exc) from None


def check_cash(amount_cash, day):
    """409 ``cash_limit {limit, amount_cash}`` for cash at or above ``CASH_LIMIT`` in force on ``day``."""
    if amount_cash is None or amount_cash <= 0:
        return None
    limit = _cash_limit(day)
    if amount_cash >= limit:
        raise RetailError(409, "cash_limit", f"Pagamento in contanti non ammesso da {limit} € in su.",
                          limit=text(limit), amount_cash=text(amount_cash))
    return limit


# --- reservations ---------------------------------------------------------------------------------


def _booking(queryset, now=None):
    now = now or timezone.now()
    return queryset.filter(sale__status=RetailSale.STATUS_DRAFT, sale__expires_at__gt=now)


def reserved_units(run_id, format_id, *, now=None) -> int:
    """The units of (lot, format) booked by the drafts of the counter not expired
    (``finished_goods.available`` leaves them out)."""
    total = _booking(RetailSaleLine.objects.filter(run_id=run_id, format_id=format_id), now).aggregate(
        total=Sum("units"))["total"]
    return int(total or 0)


def reserved_map(run_ids, *, now=None) -> dict:
    """``{(run_id, format_id): units}`` booked by the drafts, for many lots in one query."""
    rows = (_booking(RetailSaleLine.objects.filter(run_id__in=list(run_ids)), now).order_by()
            .values("run_id", "format_id").annotate(total=Sum("units")))
    return {(row["run_id"], row["format_id"]): int(row["total"] or 0) for row in rows}


def reserved_byproduct(product_id, *, now=None) -> int:
    total = _booking(RetailSaleLine.objects.filter(byproduct_id=product_id), now).aggregate(total=Sum("units"))["total"]
    return int(total or 0)


def _byproduct_available(product_id) -> int:
    units, _kg = byproducts.balance(product_id)
    return max(units - reserved_byproduct(product_id), 0)


# --- prices ---------------------------------------------------------------------------------------


def _included(policy) -> bool:
    return policy.price_list_vat_mode != AdminPolicy.VAT_EXCLUDED


def article_quote(article, customer, day, *, included):
    """The price of ``article`` for ``customer`` (None: the non-member price) on ``day``: the active
    ``finished_product`` item of the article in the price list in force; 400 ``price_missing``
    without one, ``vat_rate_required`` when it has no rate of its own (never ``DEFAULT_VAT_RATE``)."""
    price_list = pricing.applicable_price_list(day)
    item = None
    if price_list is not None:
        item = (PriceListItem.objects.filter(price_list=price_list, kind=PriceListItem.KIND_FINISHED_PRODUCT,
                                             product_article=article, is_active=True).order_by("position", "id").first())
    if item is None:
        raise RetailError(400, "price_missing", f"Nessun prezzo di listino per {article.code} al {day.isoformat()}.",
                          article_id=article.id, date=day.isoformat())
    if item.vat_rate is None:
        raise RetailError(400, "vat_rate_required", f"La voce {item.code} del listino non ha l'aliquota IVA.",
                          article_id=article.id, item_id=item.id)
    return {"item": item, "unit_price": pricing.item_price(item, customer), "vat_rate": pricing.rate_value(item.vat_rate),
            "vat_included": included}


def _byproduct_quote(product, customer, day, *, included):
    try:
        return byproducts.quote(product, customer, day, included=included)
    except byproducts.ByProductError as exc:
        raise _from(exc) from None


def unit_gross(price) -> Decimal:
    """What one unit costs the customer at ``price`` (VAT included)."""
    _amount_value, gross, _vat = byproducts.line_amounts(price, 1)
    return gross


# --- validation of the lines ----------------------------------------------------------------------


def _parse_lines(raw):
    """``[(kind, ref_id, run_id, units)]`` of the body's ``lines``."""
    if not isinstance(raw, list) or not raw or len(raw) > MAX_LINES:
        raise RetailError(400, "invalid_lines", f"Indica da 1 a {MAX_LINES} righe.", field="lines")
    parsed = []
    for index, entry in enumerate(raw):
        if not isinstance(entry, dict):
            raise RetailError(400, "invalid_lines", "Riga non valida.", field="lines", index=index)
        if entry.get("tank_id") not in (None, ""):
            # never bulk oil to the final consumer: packages of at most 5 L with a closure lost at the
            # opening (Reg. UE 2022/2104 art. 4 par. 1; the domain review of wave H reversed §5.2 point 9)
            raise RetailError(409, "bulk_to_consumer_forbidden",
                              "Lo sfuso non si vende al consumatore finale (Reg. UE 2022/2104 art. 4).",
                              field="lines.tank_id", index=index)
        units = _units(entry.get("units"), "lines.units")
        if entry.get("byproduct_id") not in (None, ""):
            product_id = as_id(entry.get("byproduct_id"))
            if product_id is None:
                raise RetailError(400, "invalid_byproduct", "Sottoprodotto non trovato.", field="lines.byproduct_id", index=index)
            parsed.append((RetailSaleLine.KIND_BYPRODUCT, product_id, None, units))
            continue
        article_id = as_id(entry.get("article_id"))
        if article_id is None:
            raise RetailError(400, "invalid_article", "Riga senza articolo.", field="lines.article_id", index=index)
        run_id = as_id(entry.get("run_id"))
        if run_id is None:
            raise RetailError(400, "invalid_run", "Riga senza lotto.", field="lines.run_id", index=index)
        parsed.append((RetailSaleLine.KIND_FINISHED_PRODUCT, article_id, run_id, units))
    return parsed


def _split(data, total):
    """``(cash, electronic, not_collected)`` of the body, all in cash by default; 400
    ``payment_split_mismatch {total}`` when they do not add up to the total."""
    fields = ("amount_cash", "amount_electronic", "amount_not_collected")
    if all(data.get(field) in (None, "") for field in fields):
        return total, ZERO, ZERO
    values = [_amount(data.get(field), field) or ZERO for field in fields]
    if quantize(sum(values, ZERO)) != total:
        raise RetailError(400, "payment_split_mismatch", "Contanti, elettronico e non riscosso devono fare il totale.",
                          total=text(total), split_total=text(sum(values, ZERO)))
    return tuple(values)


def _lot_category(run):
    category = oc.normalize(run.category)
    return category or oc.PENDING  # a lot recorded without one: as "in attesa"


def _check_lot(run, article, fmt, to_confirm):
    try:
        finished_goods.require_mill_lot(run)
    except finished_goods.FinishedGoodsError as exc:
        raise _from(exc) from None
    if not any(line.format_id == fmt.id for line in run.lines.all()):
        raise RetailError(409, "article_format_mismatch", f"Il lotto {run.lot_code} non ha confezioni del formato dell'articolo {article.code}.",
                          article_id=article.id, run_id=run.id, format_id=fmt.id)
    if not run.labelled and run.labelled_at is None:
        raise RetailError(409, "lot_unlabelled", f"Le confezioni del lotto {run.lot_code} non sono etichettate.",
                          run_id=run.id, lot_code=run.lot_code)
    category = _lot_category(run)
    if category == oc.PENDING:
        # M-5 (guida v6 §7.7 p. 56): the oil "in attesa di classificazione" is the oil not yet put on sale
        raise RetailError(409, "sale_category_not_retail",
                          f"Il lotto {run.lot_code} è in attesa di classificazione: non si vende (guida SIAN v6 p. 56).",
                          run_id=run.id, category=category, problem=CATEGORY_PENDING)
    if category not in oc.PACKAGEABLE:
        raise RetailError(409, "sale_category_not_retail", f"Il lotto {run.lot_code} ({oc.label(category)}) non si vende al consumatore.",
                          run_id=run.id, category=category)
    elif category != article.category:
        raise RetailError(409, "article_category_mismatch", f"Il lotto {run.lot_code} non è della categoria dell'articolo {article.code}.",
                          article_id=article.id, run_id=run.id, category=category)


def _check_byproduct(product, policy, to_confirm, informative):
    if not product.is_active:
        raise RetailError(409, "product_inactive", f"L'articolo {product.code} non è attivo.", byproduct_id=product.id)
    if product.classification == ByProduct.CLASSIFICATION_WASTE:
        raise RetailError(409, "product_is_waste", f"{product.code} è classificato come rifiuto: non si vende.", byproduct_id=product.id)
    if product.classification == ByProduct.CLASSIFICATION_UNVERIFIED:
        if policy.byproduct_unverified_sale == AdminPolicy.BYPRODUCT_SALE_BLOCK:
            raise RetailError(409, "product_unverified", f"{product.code} non è verificato come sottoprodotto (art. 184-bis).",
                              byproduct_id=product.id)
        warning = {"code": byproducts.UNVERIFIED_WARNING, "severity": "warning", "byproduct_id": product.id}
        (to_confirm if policy.byproduct_unverified_sale == AdminPolicy.BYPRODUCT_SALE_CONFIRM else informative).append(warning)


# --- the draft ------------------------------------------------------------------------------------


def create_sale(data, *, actor):
    """A draft of the counter (POST /retail/sales/): see the module. ``(sale, warnings)``."""
    data = data if isinstance(data, dict) else {}
    lines = _parse_lines(data.get("lines"))
    customer_id = None
    if data.get("customer_id") not in (None, ""):
        customer_id = as_id(data.get("customer_id"))
        if customer_id is None:
            raise RetailError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
    invoice = _bool(data.get("invoice_requested"), "invoice_requested")
    if invoice and customer_id is None:
        raise RetailError(400, "customer_required_for_invoice", "Una fattura richiede il cliente: indicalo nella vendita.",
                          field="customer_id")
    notes = _optional_text(data.get("notes"), "notes")
    acknowledge = _acknowledged(data)
    today = timezone.localdate()
    with transaction.atomic():
        customer = None
        if customer_id is not None:
            customer = credits.lock_customer(customer_id)
            if customer is None:
                raise RetailError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
        products = byproducts.lock_products([ref for kind, ref, _run, _units in lines if kind == RetailSaleLine.KIND_BYPRODUCT])
        runs = finished_goods.lock_runs(*[run for kind, _ref, run, _units in lines if kind == RetailSaleLine.KIND_FINISHED_PRODUCT])
        run_rows = {run.id: run for run in BottlingRun.objects.filter(pk__in=list(runs)).prefetch_related("lines")}
        articles = {article.id: article for article in ProductArticle.objects.filter(
            pk__in=[ref for kind, ref, _run, _units in lines if kind == RetailSaleLine.KIND_FINISHED_PRODUCT]).select_related("format")}
        policy = AdminPolicy.get_current()
        included = _included(policy)
        to_confirm, informative, priced, seen = [], [], [], set()
        for index, (kind, ref, run_id, units) in enumerate(lines):
            if kind == RetailSaleLine.KIND_FINISHED_PRODUCT:
                article = articles.get(ref)
                if article is None:
                    raise RetailError(400, "invalid_article", "Articolo non trovato.", field="lines.article_id", index=index)
                if not article.is_active:
                    raise RetailError(409, "article_inactive", f"L'articolo {article.code} non è attivo.", article_id=article.id)
                run = run_rows.get(run_id)
                if run is None:
                    raise RetailError(400, "invalid_run", "Lotto non trovato.", field="lines.run_id", index=index)
                fmt = article.format
                key = ("lot", run.id, fmt.id)
                if key in seen:
                    raise RetailError(400, "duplicate_line", "Lo stesso lotto e formato compare due volte.", index=index)
                seen.add(key)
                _check_lot(run, article, fmt, to_confirm)
                free = finished_goods.available(run.id, fmt.id)
                if units > free:
                    raise RetailError(409, "lot_stock_negative", f"Il lotto {run.lot_code} ha {free} confezioni {fmt.code} disponibili.",
                                      run_id=run.id, format_id=fmt.id, available_units=free)
                price = article_quote(article, customer, today, included=included)
                amount, gross, _vat = byproducts.line_amounts(price, units)
                priced.append({"kind": kind, "article": article, "run": run, "format": fmt, "units": units, "price": price,
                               "amount": amount, "gross": gross, "liters": finished_goods.liters_of(units, fmt.capacity_liters)})
            else:
                product = products.get(ref)
                if product is None:
                    raise RetailError(400, "invalid_byproduct", "Sottoprodotto non trovato.", field="lines.byproduct_id", index=index)
                key = ("byproduct", product.id)
                if key in seen:
                    raise RetailError(400, "duplicate_line", "Lo stesso sottoprodotto compare due volte.", index=index)
                seen.add(key)
                _check_byproduct(product, policy, to_confirm, informative)
                free = _byproduct_available(product.id)
                if units > free:
                    raise RetailError(409, "stock_negative", f"Giacenza insufficiente di {product.code}: {free} unità.",
                                      byproduct_id=product.id, available_units=free)
                price = _byproduct_quote(product, customer, today, included=included)
                amount, gross, _vat = byproducts.line_amounts(price, units)
                priced.append({"kind": kind, "byproduct": product, "units": units, "price": price, "amount": amount,
                               "gross": gross, "liters": None})
        total = quantize(sum((line["gross"] for line in priced), ZERO))
        if total <= 0 or total > MAX_AMOUNT:
            raise RetailError(400, "invalid_amount", "L'importo della vendita deve essere maggiore di zero.", amount=text(total))
        cash, electronic, not_collected = _split(data, total)
        limit = check_cash(cash, today)
        if limit is not None and customer is not None:
            window = policy.cash_split_window_days
            cumulated = quantize(credits.cash_in_window(customer, today, window) + cash)
            if cumulated >= limit:
                to_confirm.append({"code": CASH_SPLIT, "severity": "warning", "total": text(cumulated), "limit": text(limit),
                                   "window_days": window})
        if any(warning["code"] not in acknowledge for warning in to_confirm):
            raise RetailError(409, "confirmation_required", "La vendita richiede una conferma.", warnings=to_confirm)
        if any(warning["code"] == CASH_SPLIT for warning in to_confirm) and not notes:
            raise RetailError(400, "note_required", "Per confermare scrivi una nota.", field="notes")
        sale = RetailSale.objects.create(
            status=RetailSale.STATUS_DRAFT, customer=customer, invoice_requested=invoice, total_amount=total,
            amount_cash=cash, amount_electronic=electronic, amount_not_collected=not_collected,
            acknowledged=sorted({warning["code"] for warning in to_confirm}),
            expires_at=timezone.now() + timedelta(minutes=DRAFT_MINUTES), notes=notes, created_by=user_or_none(actor),
        )
        for line in priced:
            price = line["price"]
            RetailSaleLine.objects.create(
                sale=sale, kind=line["kind"], article=line.get("article"), run=line.get("run"), format=line.get("format"),
                byproduct=line.get("byproduct"), units=line["units"], liters=line["liters"], unit_price=price["unit_price"],
                vat_rate=price["vat_rate"], vat_included=price["vat_included"], amount=line["amount"], amount_gross=line["gross"],
                price_list_item=price["item"],
            )
        audit("retail.sale_drafted", _audit_payload(sale), actor=actor, target=sale)
        _publish(actor, sale)
    warnings = informative + [{**warning, "severity": "info", "acknowledged": True} for warning in to_confirm]
    return sale, warnings


def _audit_payload(sale, **extra):
    """Ids, the customer's number, units, litres and amounts of a sale: never a name."""
    lines = [{
        "line_id": line.id, "kind": line.kind, "article_id": line.article_id, "run_id": line.run_id, "format_id": line.format_id,
        "byproduct_id": line.byproduct_id, "units": line.units, "liters": text(line.liters) if line.liters is not None else None,
        "unit_price": str(line.unit_price), "vat_rate": str(line.vat_rate), "amount_gross": text(line.amount_gross),
        "s0_period": line.s0_period,
    } for line in sale.lines.all().order_by("id")]
    return {
        "retail_sale_id": sale.id, "status": sale.status, "sold_on": sale.sold_on.isoformat() if sale.sold_on else None,
        "customer_number": sale.customer.customer_number if sale.customer_id else None,
        "invoice_requested": sale.invoice_requested, "total_amount": text(sale.total_amount), "amount_cash": text(sale.amount_cash),
        "amount_electronic": text(sale.amount_electronic), "amount_not_collected": text(sale.amount_not_collected),
        "fiscal_document_id": sale.fiscal_document_id, "rt_document_pending": sale.rt_document_pending,
        "acknowledged": list(sale.acknowledged or []), "lines": lines, **extra,
    }


def _locked_sale(sale_id):
    sale = RetailSale.objects.select_for_update(of=("self",)).select_related("customer", "fiscal_document").filter(pk=sale_id).first()
    if sale is None:
        raise RetailError(404, "not_found", "Vendita non trovata.")
    return sale


def _customer_of(sale_id):
    row = RetailSale.objects.filter(pk=sale_id).values("customer_id").first()
    if row is None:
        raise RetailError(404, "not_found", "Vendita non trovata.")
    return row["customer_id"]


def cancel(sale_id, *, actor):
    """A draft dropped (its booking with it): 409 ``sale_not_draft``."""
    with transaction.atomic():
        credits.lock_customer(_customer_of(sale_id))
        sale = _locked_sale(sale_id)
        if sale.status != RetailSale.STATUS_DRAFT:
            raise RetailError(409, "sale_not_draft", "Si annulla solo una vendita in bozza.", current_status=sale.status)
        sale.status = RetailSale.STATUS_CANCELLED
        sale.cancelled_at = timezone.now()
        sale.expires_at = None
        sale.save(update_fields=["status", "cancelled_at", "expires_at"])
        audit("retail.sale_cancelled", {"retail_sale_id": sale.id, "total_amount": text(sale.total_amount)}, actor=actor, target=sale)
        _publish(actor, sale)
    return sale


# --- the confirmation -----------------------------------------------------------------------------


def s0_period(policy, day, sale):
    """The S0 period of a line of ``sale`` sold on ``day`` under ``retail_s0_period``."""
    mode = policy.retail_s0_period
    if mode == AdminPolicy.S0_DAILY:
        return f"{day:%Y%m%d}"
    if mode == AdminPolicy.S0_PER_SALE:
        return f"{PERIOD_SALE_PREFIX}{sale.id}"
    year, week, _weekday = day.isocalendar()
    return f"{year}-W{week:02d}"


def period_day(period):
    """The operation date of an S0 period: the Sunday of an ISO week, the day itself, or the day of the
    sale (``sale-<id>``); None for a period that is none of these."""
    if not period:
        return None
    if period.startswith(PERIOD_SALE_PREFIX):
        sale_id = as_id(period[len(PERIOD_SALE_PREFIX):])
        return RetailSale.objects.filter(pk=sale_id).values_list("sold_on", flat=True).first() if sale_id else None
    match = re.fullmatch(r"(\d{4})-W(\d{2})", period)
    if match:
        try:
            return date.fromisocalendar(int(match.group(1)), int(match.group(2)), 7)
        except ValueError:
            return None
    try:
        return datetime.strptime(period, "%Y%m%d").date()
    except ValueError:
        return None


def s0_keys(sale):
    """The SIAN keys of the S0 the product lines of ``sale`` count in."""
    from .sian import sources

    rows = sale.lines.filter(kind=RetailSaleLine.KIND_FINISHED_PRODUCT).exclude(s0_period="").values_list("run_id", "s0_period")
    return sorted({sources.retail_key(run_id, period) for run_id, period in rows})


def _moment(day):
    """The moment of the movements of a sale of ``day``: now for today, else the end of that day
    (finished_goods reads a date so)."""
    return None if day == timezone.localdate() else day


def vat_breakdown(sale):
    """``[{vat_rate, nature, taxable, vat}]`` of the sale's lines per rate (the gross split as VAT
    included), None when a line has a zero rate (its nature is not known here)."""
    rates = {}
    for line in sale.lines.all():
        if Decimal(line.vat_rate) == 0:
            return None
        rates[Decimal(line.vat_rate)] = rates.get(Decimal(line.vat_rate), ZERO) + line.amount_gross
    rows = []
    for rate in sorted(rates):
        gross = quantize(rates[rate])
        vat = quantize(gross * rate / (HUNDRED + rate))
        rows.append({"vat_rate": str(rate), "nature": "", "taxable": str(gross - vat), "vat": str(vat)})
    return rows


def _rt_split(data, sale_split):
    """The split printed by the till: the body's, else the sale's."""
    fields = ("amount_cash", "amount_electronic", "amount_not_collected")
    if all(data.get(field) in (None, "") for field in fields):
        return dict(zip(fields, sale_split, strict=True))
    return {field: _amount(data.get(field), field) or ZERO for field in fields}


def _document_body(sale, data, *, kind=FiscalDocument.RT_SALE, original=None, amount=None, split=None):
    """The body of ``rt.record`` for a document of the counter: serial, number, date as given; the
    amount the sale's (``amount`` for a return), its split the body's or the default; 409
    ``rt_amount_mismatch`` when the amount printed (``amount``, or the split's sum) is another."""
    expected = quantize(amount if amount is not None else sale.total_amount)
    if split is None:
        split = _rt_split(data, (sale.amount_cash, sale.amount_electronic, sale.amount_not_collected))
    printed = _amount(data.get("amount"), "amount")
    split_total = quantize(sum(split.values(), ZERO))
    for value in (printed, split_total):
        if value is not None and value != expected:
            raise RetailError(409, "rt_amount_mismatch", "L'importo del documento del registratore non è quello della vendita.",
                              sale_amount=text(expected), rt_amount=text(value))
    # a void or a return is the original's customer's (an anonymous sale invoiced later keeps its
    # anonymous document)
    customer_id = sale.customer_id if kind == FiscalDocument.RT_SALE else original.customer_id
    body = {
        "rt_document_kind": kind, "rt_serial": data.get("rt_serial"), "number": data.get("number"),
        "issued_on": data.get("issued_on"), "customer_id": customer_id, "notes": _optional_text(data.get("notes"), "notes", 500),
        **{field: str(value) for field, value in split.items()},
    }
    if kind == FiscalDocument.RT_SALE:
        body["retail_sale_id"] = sale.id
        body["vat_breakdown"] = vat_breakdown(sale)
    else:
        body["rt_original_id"] = original.id
    return body


def _record(body, *, actor, sale=None):
    from .einvoicing import rt
    from .einvoicing.common import EInvoiceError

    try:
        return rt.record(body, actor=actor, retail_sale=sale)
    except EInvoiceError as exc:
        raise _from(exc) from None


def confirm(sale_id, data, *, actor):
    """The confirmation of a draft (POST /retail/sales/{id}/confirm/): see the module. ``(sale,
    warnings)``."""
    data = data if isinstance(data, dict) else {}
    if _bool(data.get("rt_document_pending"), "rt_document_pending"):
        return confirm_without_document(sale_id, data, actor=actor)
    with transaction.atomic():
        credits.lock_customer(_customer_of(sale_id))  # 1, then the sale (rt.record locks it again: the same row)
        sale = _locked_sale(sale_id)
        if sale.status != RetailSale.STATUS_DRAFT:
            raise RetailError(409, "sale_not_draft", "La vendita non è in bozza.", current_status=sale.status)
        _document, warnings = _record(_document_body(sale, data), actor=actor)
    sale.refresh_from_db()
    return sale, warnings


def confirm_without_document(sale_id, data, *, actor):
    """A draft confirmed before its document ("emesso dopo"): ``RETAIL_WITHOUT_RT_DOCUMENT``."""
    with transaction.atomic():
        credits.lock_customer(_customer_of(sale_id))
        sale = _locked_sale(sale_id)
        if sale.status != RetailSale.STATUS_DRAFT:
            raise RetailError(409, "sale_not_draft", "La vendita non è in bozza.", current_status=sale.status)
        check_cash(sale.amount_cash, timezone.localdate())
        warnings = _confirm(sale, document=None, day=timezone.localdate(), actor=actor)
        _refresh(retail_sale=sale)
    policy = AdminPolicy.get_current()
    severity = "high" if policy.retail_require_rt_document == AdminPolicy.DOCUMENT_REQUIRE else "warning"
    return sale, [{"code": RETAIL_WITHOUT_RT_DOCUMENT, "severity": severity, "retail_sale_id": sale.id}, *warnings]


def record_document(sale_id, data, *, actor):
    """The document of a sale confirmed without it (POST /retail/sales/{id}/document/): its
    ``RETAIL_WITHOUT_RT_DOCUMENT`` resolves. 409 ``sale_has_document``, ``sale_not_confirmed``."""
    data = data if isinstance(data, dict) else {}
    with transaction.atomic():
        credits.lock_customer(_customer_of(sale_id))
        sale = _locked_sale(sale_id)
        if sale.status != RetailSale.STATUS_CONFIRMED:
            raise RetailError(409, "sale_not_confirmed", "La vendita non è confermata.", current_status=sale.status)
        if sale.fiscal_document_id is not None and sale.fiscal_document.voided_at is None:
            raise RetailError(409, "sale_has_document", "La vendita ha già il suo documento commerciale.",
                              document_id=sale.fiscal_document_id)
        _document, warnings = _record(_document_body(sale, data), actor=actor)
    sale.refresh_from_db()
    return sale, warnings


def attach_document(document, sale_id, *, actor):
    """``rt.retail_branch``: the commercial document ``document`` (just created by ``rt.record``, in its
    transaction) certifies the counter sale ``sale_id``: a draft is confirmed with it, a sale confirmed
    without its document gets it. Returns the warnings."""
    sale_id = as_id(sale_id)
    sale = (RetailSale.objects.select_for_update(of=("self",)).select_related("customer", "fiscal_document").filter(pk=sale_id).first()
            if sale_id else None)
    if sale is None:
        raise RetailError(400, "invalid_retail_sale", "Vendita al banco non trovata.", field="retail_sale_id")
    if sale.status == RetailSale.STATUS_DRAFT:
        confirming = True
    elif sale.status == RetailSale.STATUS_CONFIRMED and (sale.fiscal_document_id is None or sale.fiscal_document.voided_at is not None):
        confirming = False
    elif sale.status == RetailSale.STATUS_CONFIRMED:
        raise RetailError(409, "sale_has_document", "La vendita ha già il suo documento commerciale.", document_id=sale.fiscal_document_id)
    else:
        raise RetailError(409, "sale_not_draft", "La vendita non è in bozza.", current_status=sale.status)
    if quantize(document.amount) != quantize(sale.total_amount):
        raise RetailError(409, "rt_amount_mismatch", "L'importo del documento del registratore non è quello della vendita.",
                          sale_amount=text(sale.total_amount), rt_amount=text(document.amount))
    if document.customer_id != sale.customer_id:
        raise RetailError(400, "rt_customer_mismatch", "Il documento è di un altro cliente.", field="customer_id")
    check_cash(document.amount_cash, document.issued_on)
    created_on = timezone.localtime(sale.created_at).date()
    earliest = sale.sold_on if not confirming else created_on
    if document.issued_on < earliest:
        raise RetailError(400, "date_before_sale", "Il documento non può precedere la vendita.", field="issued_on",
                          sale_date=earliest.isoformat())
    if confirming:
        return _confirm(sale, document=document, day=document.issued_on, actor=actor)
    previous = sale.fiscal_document_id
    sale.fiscal_document = document
    sale.rt_document_pending = False
    sale.save(update_fields=["fiscal_document", "rt_document_pending"])
    ByProductSale.objects.filter(retail_sale=sale, voided_at__isnull=True).update(fiscal_document=document, document_pending_reason="")
    audit("retail.document_recorded", {"retail_sale_id": sale.id, "document_id": document.id, "previous_document_id": previous,
                                       "amount": text(document.amount)}, actor=actor, target=sale)
    _refresh(retail_sale=sale)
    _publish(actor, sale)
    return []


def _confirm(sale, *, document, day, actor):
    """The writes of a confirmation (the caller holds the customer and the sale): the sale dated and
    confirmed first (its booking ends: ``available`` counts it no more), the by-products, the lots'
    ``retail_sale`` movements, the S0 drafts, the invoice asked within the sale."""
    policy = AdminPolicy.get_current()
    lines = list(sale.lines.select_related("run", "format", "article", "byproduct").order_by("id"))
    product_lines = [line for line in lines if line.kind == RetailSaleLine.KIND_FINISHED_PRODUCT]
    byproduct_lines = [line for line in lines if line.kind == RetailSaleLine.KIND_BYPRODUCT]
    byproducts.lock_products([line.byproduct_id for line in byproduct_lines])
    sale.status = RetailSale.STATUS_CONFIRMED
    sale.sold_on = day
    sale.confirmed_at = timezone.now()
    sale.confirmed_by = user_or_none(actor)
    sale.fiscal_document = document
    sale.rt_document_pending = document is None
    sale.expires_at = None
    sale.save(update_fields=["status", "sold_on", "confirmed_at", "confirmed_by", "fiscal_document", "rt_document_pending",
                             "expires_at"])
    for line in product_lines:
        line.s0_period = s0_period(policy, day, sale)
        line.save(update_fields=["s0_period"])
    if byproduct_lines:
        try:
            byproducts.record_counter_sale(sale, byproduct_lines, document=document, actor=actor)
        except byproducts.ByProductError as exc:
            raise _from(exc) from None
    finished_goods.lock_runs(*[line.run_id for line in product_lines])
    movement_ids = []
    for line in product_lines:
        try:
            movement, _warnings = finished_goods.record_movement(
                line.run, line.format, kind=FGM.KIND_RETAIL_SALE, units=line.units, occurred_at=_moment(day), actor=actor,
                retail_sale=sale,
            )
        except finished_goods.FinishedGoodsError as exc:
            raise _from(exc) from None
        movement_ids.append(movement.id)
    sian_hooks.on_retail_sale(sale, actor=actor)
    warnings = []
    invoice = None
    if sale.invoice_requested:
        invoice, warnings = _invoice_draft(sale, actor=actor, after_sale=False)
    audit("retail.sale_confirmed", _audit_payload(sale, movement_ids=movement_ids, einvoice_id=invoice.id if invoice else None),
          actor=actor, target=sale)
    _publish(actor, sale)
    return warnings


# --- the invoice on request -----------------------------------------------------------------------


def _invoice_draft(sale, *, actor, after_sale):
    from .einvoicing import drafts
    from .einvoicing.common import EInvoiceError

    try:
        einvoice, warnings = drafts.create({"source": "retail_sale", "sale_id": sale.id}, actor=actor)
    except EInvoiceError as exc:
        raise _from(exc) from None
    warnings = list(warnings) + [{"code": INVOICE_DOUBLE_COUNT, "severity": "warning", "einvoice_id": einvoice.id}]
    if after_sale:
        warnings.append({"code": INVOICE_AFTER_SALE, "severity": "warning", "einvoice_id": einvoice.id})
    return einvoice, warnings


def request_invoice(sale_id, data, *, actor):
    """The invoice a customer asks for after the sale (POST /retail/sales/{id}/invoice/ ``{customer_id}``):
    the TD01 draft with the warning ``invoice_requested_after_sale`` (DPR 633/72 art. 22: the invoice
    is due only when asked by the time of the operation). 409 ``sale_not_confirmed``, ``sale_voided``,
    ``already_invoiced``; 400 ``customer_required_for_invoice``, ``rt_customer_mismatch``."""
    data = data if isinstance(data, dict) else {}
    customer_id = as_id(data.get("customer_id")) if data.get("customer_id") not in (None, "") else None
    current = _customer_of(sale_id)
    target = current if current is not None else customer_id
    if target is None:
        raise RetailError(400, "customer_required_for_invoice", "Una fattura richiede il cliente.", field="customer_id")
    if current is not None and customer_id is not None and customer_id != current:
        raise RetailError(400, "rt_customer_mismatch", "La vendita è di un altro cliente.", field="customer_id")
    with transaction.atomic():
        customer = credits.lock_customer(target)
        if customer is None:
            raise RetailError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
        sale = _locked_sale(sale_id)
        if sale.status == RetailSale.STATUS_VOIDED:
            raise RetailError(409, "sale_voided", "La vendita è annullata.", retail_sale_id=sale.id)
        if sale.status != RetailSale.STATUS_CONFIRMED:
            raise RetailError(409, "sale_not_confirmed", "La vendita non è confermata.", current_status=sale.status)
        if sale.customer_id is None:
            # the document of an anonymous sale names no customer: the invoice is the customer's
            sale.customer = customer
            sale.invoice_requested = True
            sale.save(update_fields=["customer", "invoice_requested"])
        elif not sale.invoice_requested:
            sale.invoice_requested = True
            sale.save(update_fields=["invoice_requested"])
        einvoice, warnings = _invoice_draft(sale, actor=actor, after_sale=True)
        audit("retail.invoice_requested", {"retail_sale_id": sale.id, "einvoice_id": einvoice.id,
                                           "customer_number": customer.customer_number, "after_sale": True}, actor=actor, target=sale)
        _publish(actor, sale)
    return einvoice, warnings


def invoice_lines(sale):
    """The lines of the TD01 of a counter sale (services.einvoicing.drafts): an article with its lot, a
    by-product, each with its frozen rate and gross; the description says the commercial document."""
    from .einvoicing.parties import latin

    lines = []
    for line in sale.lines.select_related("article", "run", "byproduct").order_by("id"):
        if Decimal(line.vat_rate) == 0:
            raise RetailError(400, "vat_nature_required", "Una riga ad aliquota zero richiede la natura IVA.", sale_line_id=line.id)
        if line.kind == RetailSaleLine.KIND_FINISHED_PRODUCT:
            description = f"{line.article.name} - lotto {line.run.lot_code}"
        else:
            description = line.byproduct.name
        lines.append({"description": latin(description, 1000), "quantity": Decimal(line.units), "unit": "pz",
                      "vat_rate": Decimal(line.vat_rate), "amount_gross": quantize(line.amount_gross)})
    return lines


def invoice_note(sale) -> str:
    """The Causale of the TD01: the commercial document it refers to (§5.2 point 5)."""
    document = sale.fiscal_document
    if document is None:
        return f"Fattura su richiesta del cliente per la vendita al banco n. {sale.id} (documento commerciale da emettere)."
    return (f"Fattura su richiesta del cliente: rif. documento commerciale n. {document.number} del "
            f"{document.issued_on.strftime('%d/%m/%Y')}, matricola RT {document.rt_serial}.")


# --- void and return ------------------------------------------------------------------------------


def void(sale_id, data, *, actor):
    """The void of a confirmed sale (POST /retail/sales/{id}/void/, ``retail_void_roles``): see the
    module. 409 ``sale_not_confirmed``, ``sale_voided``, ``sale_has_returns``."""
    data = data if isinstance(data, dict) else {}
    reason = _reason(data.get("reason"))
    with transaction.atomic():
        credits.lock_customer(_customer_of(sale_id))
        sale = _locked_sale(sale_id)
        if sale.status == RetailSale.STATUS_VOIDED:
            raise RetailError(409, "sale_voided", "La vendita è già annullata.", retail_sale_id=sale.id)
        if sale.status != RetailSale.STATUS_CONFIRMED:
            raise RetailError(409, "sale_not_confirmed", "Si annulla una vendita confermata (una bozza si scarta).", current_status=sale.status)
        if sale.returns.exists():
            raise RetailError(409, "sale_has_returns", "La vendita ha un reso: registra il reso del resto.", retail_sale_id=sale.id)
        from .einvoicing.drafts import live_invoices

        invoice = live_invoices().filter(retail_sale=sale).first()
        if invoice is not None:
            # its invoice first: a draft deleted, an issued one reversed by its credit note (TD04)
            raise RetailError(409, "sale_invoiced", "La vendita ha una fattura elettronica: eliminala (bozza) o stornala con una nota "
                              "di credito prima.", einvoice_id=invoice.id, status=invoice.status)
        bp_sales = list(ByProductSale.objects.filter(retail_sale=sale, voided_at__isnull=True).order_by("id").values_list("id", flat=True))
        byproducts.lock_products(sale.lines.filter(kind=RetailSaleLine.KIND_BYPRODUCT).values_list("byproduct_id", flat=True))
        void_document = None
        original = sale.fiscal_document
        if original is not None and original.voided_at is None:
            given = _amount(data.get("amount"), "amount")
            if given is not None and given != quantize(original.amount):
                raise RetailError(400, "void_amount_mismatch", "L'annullo ha l'importo del documento originale.",
                                  original_amount=text(original.amount))
            split = {"amount_cash": original.amount_cash or ZERO, "amount_electronic": original.amount_electronic or ZERO,
                     "amount_not_collected": original.amount_not_collected or ZERO}
            if not any(split.values()):
                split["amount_cash"] = original.amount
            body = _document_body(sale, {**data, "amount": None}, kind=FiscalDocument.RT_VOID, original=original,
                                  amount=original.amount, split=split)
            void_document, _warnings = _record(body, actor=actor, sale=sale)
        finished_goods.lock_runs(*sale.lines.filter(kind=RetailSaleLine.KIND_FINISHED_PRODUCT).values_list("run_id", flat=True))
        reversal_ids = []
        for movement_id in (FGM.objects.filter(retail_sale=sale, kind=FGM.KIND_RETAIL_SALE, reversed_by__isnull=True)
                            .order_by("id").values_list("id", flat=True)):
            try:
                reversal_ids.append(finished_goods.reverse_for_source(movement_id, reason=reason, actor=actor).id)
            except finished_goods.FinishedGoodsError as exc:
                raise _from(exc) from None
        for bp_sale_id in bp_sales:
            try:
                byproducts.void_sale(bp_sale_id, {"reason": reason}, actor=actor)
            except byproducts.ByProductError as exc:
                raise _from(exc) from None
        sale.status = RetailSale.STATUS_VOIDED
        sale.voided_at = timezone.now()
        sale.voided_by = user_or_none(actor)
        sale.void_reason = reason
        sale.void_document = void_document
        sale.rt_document_pending = False
        sale.save(update_fields=["status", "voided_at", "voided_by", "void_reason", "void_document", "rt_document_pending"])
        sian_hooks.on_retail_sale(sale, actor=actor)
        audit("retail.sale_voided", {"retail_sale_id": sale.id, "total_amount": text(sale.total_amount),
                                     "fiscal_document_id": sale.fiscal_document_id,
                                     "void_document_id": void_document.id if void_document else None,
                                     "reversal_ids": reversal_ids, "byproduct_sale_ids": bp_sales, "reason": reason},
              actor=actor, target=sale)
        _refresh(retail_sale=sale)
        _publish(actor, sale)
    return sale


def returned_units(line) -> int:
    total = RetailReturnLine.objects.filter(sale_line=line).aggregate(total=Sum("units"))["total"]
    return int(total or 0)


def _refund_of(line, units):
    """The refund of ``units`` of ``line``: its gross pro rata, the rest of it for its last units."""
    rows = RetailReturnLine.objects.filter(sale_line=line).aggregate(units=Sum("units"), amount=Sum("amount_gross"))
    done_units, done_amount = int(rows["units"] or 0), rows["amount"] or ZERO
    if done_units + units == line.units:
        return quantize(line.amount_gross - done_amount)
    return quantize(line.amount_gross * units / line.units)


def _parse_return_lines(raw):
    if not isinstance(raw, list) or not raw or len(raw) > MAX_LINES:
        raise RetailError(400, "invalid_lines", "Indica le righe del reso.", field="lines")
    parsed, seen = [], set()
    for index, entry in enumerate(raw):
        if not isinstance(entry, dict):
            raise RetailError(400, "invalid_lines", "Riga non valida.", field="lines", index=index)
        line_id = as_id(entry.get("line_id"))
        if line_id is None:
            raise RetailError(400, "invalid_line", "Riga della vendita non trovata.", field="lines.line_id", index=index)
        if line_id in seen:
            raise RetailError(400, "duplicate_line", "La stessa riga compare due volte.", index=index)
        seen.add(line_id)
        parsed.append((line_id, _units(entry.get("units"), "lines.units")))
    return parsed


def _default_refund_split(original, amount):
    if (original.amount_cash or ZERO) > 0:
        return {"amount_cash": amount, "amount_electronic": ZERO, "amount_not_collected": ZERO}
    if (original.amount_electronic or ZERO) > 0:
        return {"amount_cash": ZERO, "amount_electronic": amount, "amount_not_collected": ZERO}
    return {"amount_cash": ZERO, "amount_electronic": ZERO, "amount_not_collected": amount}


def return_sale(sale_id, data, *, actor):
    """A return by the consumer (POST /retail/sales/{id}/return/, ``retail_void_roles``): see the
    module. ``(retail_return, warnings)``."""
    data = data if isinstance(data, dict) else {}
    reason = _reason(data.get("reason"))
    requested = _parse_return_lines(data.get("lines"))
    with transaction.atomic():
        credits.lock_customer(_customer_of(sale_id))
        sale = _locked_sale(sale_id)
        if sale.status == RetailSale.STATUS_VOIDED:
            raise RetailError(409, "sale_voided", "La vendita è annullata.", retail_sale_id=sale.id)
        if sale.status != RetailSale.STATUS_CONFIRMED:
            raise RetailError(409, "sale_not_confirmed", "Si rende una vendita confermata.", current_status=sale.status)
        original = sale.fiscal_document
        if original is None:
            raise RetailError(409, "rt_document_missing", "Il reso richiede il documento commerciale della vendita: registralo prima.",
                              retail_sale_id=sale.id)
        if original.voided_at is not None:
            raise RetailError(409, "document_voided", "Il documento commerciale della vendita è annullato.", document_id=original.id)
        lines = {line.id: line for line in sale.lines.select_related("run", "format").all()}
        planned = []
        for line_id, units in requested:
            line = lines.get(line_id)
            if line is None:
                raise RetailError(400, "invalid_line", "Riga della vendita non trovata.", field="lines.line_id", line_id=line_id)
            if line.kind != RetailSaleLine.KIND_FINISHED_PRODUCT:
                raise RetailError(409, "byproduct_return_not_supported", "Un sottoprodotto non si rende: annulla la vendita.",
                                  line_id=line.id)
            left = line.units - returned_units(line)
            if units > left:
                raise RetailError(400, "return_exceeds_original", "Il reso supera quanto resta della vendita.", line_id=line.id,
                                  available_units=max(left, 0))
            planned.append((line, units, _refund_of(line, units)))
        amount = quantize(sum((refund for _line, _units, refund in planned), ZERO))
        split = None
        if any(data.get(field) not in (None, "") for field in ("amount_cash", "amount_electronic", "amount_not_collected")):
            split = _rt_split(data, (ZERO, ZERO, ZERO))
        else:
            split = _default_refund_split(original, amount)
        body = _document_body(sale, data, kind=FiscalDocument.RT_RETURN, original=original, amount=amount, split=split)
        document, rt_warnings = _record(body, actor=actor, sale=sale)
        policy = AdminPolicy.get_current()
        restock = bool(policy.retail_return_restock)
        retail_return = RetailReturn.objects.create(sale=sale, fiscal_document=document, returned_on=document.issued_on, amount=amount,
                                                    restocked=restock, reason=reason, created_by=user_or_none(actor))
        finished_goods.lock_runs(*[line.run_id for line, _units, _refund in planned])
        movement_ids, restock_ids = [], []
        for line, units, refund in planned:
            try:
                movement, _warnings = finished_goods.record_movement(
                    line.run, line.format, kind=FGM.KIND_RETURN, units=units, occurred_at=_moment(document.issued_on), actor=actor,
                    reason=f"Reso al banco: {reason}"[:200], retail_sale=sale,
                )
            except finished_goods.FinishedGoodsError as exc:
                raise _from(exc) from None
            RetailReturnLine.objects.create(retail_return=retail_return, sale_line=line, units=units, amount_gross=refund,
                                            movement=movement)
            # domain fix of wave H (M-2): the C8 names the return's commercial document, linked now
            sian_hooks.on_finished_goods_movement(movement, actor=actor)
            movement_ids.append(movement.id)
            if restock:
                restock_ids.extend(movement.id for movement in _restock_pair(line.run, line.format, units, reason=reason,
                                                                              actor=actor, retail_sale=sale))
        warnings = list(rt_warnings)
        if not restock:
            warnings.append({"code": RETURN_IN_QUARANTINE, "severity": "warning", "movement_ids": movement_ids})
        audit("retail.sale_returned", {
            "retail_sale_id": sale.id, "return_id": retail_return.id, "document_id": document.id, "amount": text(amount),
            "lines": [{"line_id": line.id, "units": units, "amount_gross": text(refund)} for line, units, refund in planned],
            "movement_ids": movement_ids, "restock_movement_ids": restock_ids, "restocked": restock, "reason": reason,
        }, actor=actor, target=sale)
        _refresh(retail_sale=sale)
        _publish(actor, sale)
    return retail_return, warnings


# --- the quarantine -------------------------------------------------------------------------------


def _restock_pair(run, fmt, units, *, reason, actor, retail_sale=None):
    """The two ``restock`` movements of ``units`` (the caller holds the lot's lock and checked the
    quarantine): out of the quarantine, into the stock."""
    liters = finished_goods.liters_of(units, fmt.capacity_liters)
    now = timezone.now()
    out = FGM.objects.create(run=run, format=fmt, units=units, liters=liters, kind=FGM.KIND_RESTOCK, direction=FGM.DIRECTION_OUT,
                             quarantine=True, occurred_at=now, reason=reason[:200], created_by=user_or_none(actor), retail_sale=retail_sale)
    into = FGM.objects.create(run=run, format=fmt, units=units, liters=liters, kind=FGM.KIND_RESTOCK, direction=FGM.DIRECTION_IN,
                              quarantine=False, occurred_at=now, reason=reason[:200], created_by=user_or_none(actor), retail_sale=retail_sale)
    audit("retail.restocked", {"run_id": run.id, "lot_code": run.lot_code, "format_id": fmt.id, "units": units, "liters": text(liters),
                               "movement_ids": [out.id, into.id], "retail_sale_id": retail_sale.id if retail_sale else None,
                               "reason": reason}, actor=actor, target=into)
    staff_alerts.publish(finished_goods.EVENT, actor=actor, run_id=run.id, movement_id=into.id)
    return [out, into]


def restock(data, *, actor):
    """Units of a lot out of the quarantine and back on sale (POST /retail/restock/ ``{run_id,
    format_id, units, reason}``, ``retail_void_roles``): 409 ``quarantine_insufficient
    {available_units}``. The two movements."""
    data = data if isinstance(data, dict) else {}
    run_id = as_id(data.get("run_id"))
    if run_id is None:
        raise RetailError(400, "invalid_run", "Lotto non trovato.", field="run_id")
    fmt = PackagingFormat.objects.filter(pk=as_id(data.get("format_id")) or 0).first()
    if fmt is None:
        raise RetailError(400, "invalid_format", "Formato non trovato.", field="format_id")
    units = _units(data.get("units"))
    reason = _reason(data.get("reason"))
    with transaction.atomic():
        locked = finished_goods.lock_runs(run_id)
        run = locked.get(run_id)
        if run is None:
            raise RetailError(400, "invalid_run", "Lotto non trovato.", field="run_id")
        try:
            finished_goods.require_mill_lot(run)
        except finished_goods.FinishedGoodsError as exc:
            raise _from(exc) from None
        left = finished_goods.quarantine_by_format(run.id).get(fmt.id, 0)
        if units > left:
            raise RetailError(409, "quarantine_insufficient", f"In quarantena ci sono {max(left, 0)} confezioni {fmt.code} del lotto {run.lot_code}.",
                              run_id=run.id, format_id=fmt.id, available_units=max(left, 0))
        return _restock_pair(run, fmt, units, reason=reason, actor=actor)


def quarantine():
    """The lots of the mill with returns in quarantine: ``[{run, format, units}]``."""
    rows = (FGM.objects.filter(quarantine=True, run__owner__isnull=True).order_by().values("run_id", "format_id")
            .annotate(units=Sum(F("units") * F("direction"))))
    rows = [row for row in rows if (row["units"] or 0) > 0]
    runs = {run.id: run for run in BottlingRun.objects.filter(pk__in=[row["run_id"] for row in rows])}
    formats = {fmt.id: fmt for fmt in PackagingFormat.objects.filter(pk__in=[row["format_id"] for row in rows])}
    return [{"run": runs[row["run_id"]], "format": formats[row["format_id"]], "units": int(row["units"])} for row in rows]


# --- the daily close ------------------------------------------------------------------------------


def rt_day_totals(rt_serial, day) -> dict:
    """The net of the RT documents of a register on a day: the sales (also those voided by a later
    void or return: their correction counts on its own day) less the voids and returns not voided,
    in total and per payment, as Decimals; ``documents`` how many."""
    documents = FiscalDocument.objects.filter(kind=FiscalDocument.KIND_COMMERCIAL, rt_serial=rt_serial, issued_on=day)
    sales = documents.filter(rt_document_kind__in=["", FiscalDocument.RT_SALE]).filter(
        Q(voided_at__isnull=True) | Q(void_kind="fiscal_cancellation"))
    corrections = documents.filter(rt_document_kind__in=[FiscalDocument.RT_VOID, FiscalDocument.RT_RETURN], voided_at__isnull=True)

    unsplit = Q(amount_cash__isnull=True, amount_electronic__isnull=True, amount_not_collected__isnull=True)

    def sums(queryset):
        rows = queryset.aggregate(
            total=Coalesce(Sum("amount"), ZERO), cash=Coalesce(Sum("amount_cash"), ZERO),
            electronic=Coalesce(Sum("amount_electronic"), ZERO), not_collected=Coalesce(Sum("amount_not_collected"), ZERO),
            unsplit=Coalesce(Sum("amount", filter=unsplit), ZERO))
        return {key: quantize(value) for key, value in rows.items()}

    plus, minus = sums(sales), sums(corrections)
    totals = {key: quantize(plus[key] - minus[key]) for key in plus}
    totals["documents"] = sales.count() + corrections.count()
    return totals


def _payments_match(differences, unsplit) -> bool:
    """The payments of a close differ from the documents' by the documents without a split, each on one side."""
    if unsplit == 0:
        return all(difference == 0 for difference in differences)
    sign = 1 if unsplit > 0 else -1
    return sum(differences, ZERO) == unsplit and all(difference * sign >= 0 for difference in differences)


def close_difference(close) -> dict:
    """The close against its day's RT documents: ``{expected_*, difference_*, matches}`` (strings)."""
    expected = rt_day_totals(close.rt_serial, close.closed_on)
    entered = {"total": close.total_amount, "cash": close.amount_cash, "electronic": close.amount_electronic,
               "not_collected": close.amount_not_collected}
    result = {"documents": expected["documents"], "expected_unsplit": text(expected["unsplit"])}
    differences = {}
    for key, value in entered.items():
        differences[key] = quantize(value - expected[key])
        result[f"expected_{key}"] = text(expected[key])
        result[f"difference_{key}"] = text(differences[key])
    payments = [differences["cash"], differences["electronic"], differences["not_collected"]]
    result["matches"] = differences["total"] == 0 and _payments_match(payments, expected["unsplit"])
    return result


def record_close(data, *, actor):
    """The daily close of a register (POST /retail/closes/): ``{closed_on?, rt_serial, z_number,
    total_amount, amount_cash, amount_electronic, amount_not_collected?, notes?}``; 409
    ``daily_close_exists``. ``(close, warnings)``: ``RT_DAILY_TOTAL_MISMATCH`` when its day differs."""
    data = data if isinstance(data, dict) else {}
    closed_on = _day(data.get("closed_on"), "closed_on", default=timezone.localdate())
    serial = data.get("rt_serial").strip().upper() if isinstance(data.get("rt_serial"), str) else ""
    if not SERIAL_RE.fullmatch(serial):
        raise RetailError(400, "rt_serial_required", "Matricola del registratore: 1-20 lettere e cifre.", field="rt_serial")
    z_number = data.get("z_number").strip() if isinstance(data.get("z_number"), str) else str(data.get("z_number") or "")
    if not Z_RE.fullmatch(z_number):
        raise RetailError(400, "invalid_z_number", "Numero della chiusura: quattro cifre.", field="z_number")
    total = _amount(data.get("total_amount"), "total_amount", required=True)
    cash = _amount(data.get("amount_cash"), "amount_cash", required=True)
    electronic = _amount(data.get("amount_electronic"), "amount_electronic", required=True)
    not_collected = _amount(data.get("amount_not_collected"), "amount_not_collected") or ZERO
    if quantize(cash + electronic + not_collected) != total:
        raise RetailError(400, "payment_split_mismatch", "Contanti, elettronico e non riscosso devono fare il totale della chiusura.",
                          total=text(total))
    notes = _optional_text(data.get("notes"), "notes")
    with transaction.atomic():
        existing = RtDailyClose.objects.select_for_update().filter(rt_serial=serial, closed_on=closed_on, voided_at__isnull=True).first()
        if existing is not None:
            raise RetailError(409, "daily_close_exists", "La chiusura di questo registratore e giorno è già registrata.",
                              close_id=existing.id)
        try:
            with transaction.atomic():
                close = RtDailyClose.objects.create(closed_on=closed_on, rt_serial=serial, z_number=z_number, total_amount=total,
                                                    amount_cash=cash, amount_electronic=electronic,
                                                    amount_not_collected=not_collected, notes=notes, created_by=user_or_none(actor))
        except IntegrityError:
            raise RetailError(409, "daily_close_exists", "La chiusura di questo registratore e giorno è già registrata.") from None
        difference = close_difference(close)
        audit("retail.daily_close_recorded", {"close_id": close.id, "rt_serial": serial, "z_number": z_number,
                                              "closed_on": closed_on.isoformat(), "total_amount": text(total), "amount_cash": text(cash),
                                              "amount_electronic": text(electronic), "amount_not_collected": text(not_collected),
                                              **difference}, actor=actor, target=close)
        _refresh(rt_daily_close=close)
        staff_alerts.publish(EVENT, actor=actor, close_id=close.id)
    warnings = [] if difference["matches"] else [{"code": RT_DAILY_TOTAL_MISMATCH, "severity": "warning", "close_id": close.id,
                                                  "difference": difference["difference_total"]}]
    return close, warnings


def void_close(close_id, data, *, actor):
    """A daily close entered by mistake voided with a reason (``retail_void_roles``): it can be entered
    again. 409 ``close_voided``."""
    data = data if isinstance(data, dict) else {}
    reason = _reason(data.get("reason"))
    with transaction.atomic():
        close = RtDailyClose.objects.select_for_update().filter(pk=close_id).first()
        if close is None:
            raise RetailError(404, "not_found", "Chiusura non trovata.")
        if close.voided_at is not None:
            raise RetailError(409, "close_voided", "La chiusura è già annullata.", close_id=close.id)
        close.voided_at = timezone.now()
        close.voided_by = user_or_none(actor)
        close.void_reason = reason
        close.save(update_fields=["voided_at", "voided_by", "void_reason"])
        audit("retail.daily_close_voided", {"close_id": close.id, "rt_serial": close.rt_serial, "closed_on": close.closed_on.isoformat(),
                                            "reason": reason}, actor=actor, target=close)
        _refresh(rt_daily_close=close)
        staff_alerts.publish(EVENT, actor=actor, close_id=close.id)
    return close


def day_summary(day):
    """The counter's day: its sales by state with their totals per payment, the RT documents of each
    register (the net of the day), the closes of the day and the sales still without their document."""
    confirmed = RetailSale.objects.filter(status=RetailSale.STATUS_CONFIRMED, sold_on=day)
    rows = confirmed.aggregate(total=Coalesce(Sum("total_amount"), ZERO), cash=Coalesce(Sum("amount_cash"), ZERO),
                               electronic=Coalesce(Sum("amount_electronic"), ZERO),
                               not_collected=Coalesce(Sum("amount_not_collected"), ZERO))
    serials = sorted(set(FiscalDocument.objects.filter(kind=FiscalDocument.KIND_COMMERCIAL, issued_on=day).exclude(rt_serial="")
                         .values_list("rt_serial", flat=True)) | set(RtDailyClose.objects.filter(closed_on=day, voided_at__isnull=True)
                                                                    .values_list("rt_serial", flat=True)))
    registers = []
    for serial in serials:
        totals = rt_day_totals(serial, day)
        close = RtDailyClose.objects.filter(rt_serial=serial, closed_on=day, voided_at__isnull=True).first()
        registers.append({"rt_serial": serial, "documents": totals["documents"],
                          **{key: text(value) for key, value in totals.items() if key != "documents"},
                          "close": close, "difference": close_difference(close) if close else None})
    return {
        "date": day,
        "sales": {
            "confirmed": confirmed.count(),
            "voided": RetailSale.objects.filter(status=RetailSale.STATUS_VOIDED, sold_on=day).count(),
            "drafts": RetailSale.objects.filter(status=RetailSale.STATUS_DRAFT, created_at__date=day).count(),
            "without_document": confirmed.filter(fiscal_document__isnull=True).count(),
            "total": text(rows["total"]), "cash": text(rows["cash"]), "electronic": text(rows["electronic"]),
            "not_collected": text(rows["not_collected"]),
        },
        "registers": registers,
    }


def s0_lines(*, date_from=None, date_to=None):
    """The SIAN lines of the counter's S0 (``retail:`` keys), newest first."""
    queryset = SianOperation.objects.filter(source_key__startswith="retail:").select_related("bottling_run").order_by(
        "-operation_date", "-id")
    if date_from is not None:
        queryset = queryset.filter(operation_date__gte=date_from)
    if date_to is not None:
        queryset = queryset.filter(operation_date__lte=date_to)
    return queryset


# --- reconciliation (services.reconciliation) -----------------------------------------------------


def detect_sale_items(sale_ids=None) -> list:
    """``RETAIL_WITHOUT_RT_DOCUMENT``: a confirmed sale without its commercial document (to be issued),
    or whose document was voided while the sale stands (not by its returns); ``RETAIL_NOT_COLLECTED``: a
    confirmed sale with an amount not collected, open until it is collected and the item closed."""
    confirmed = RetailSale.objects.filter(status=RetailSale.STATUS_CONFIRMED)
    if sale_ids is not None:
        confirmed = confirmed.filter(pk__in=list(sale_ids))
    without = confirmed.filter(Q(fiscal_document__isnull=True) | Q(fiscal_document__voided_at__isnull=False,
                                                                   returns__isnull=True)).distinct()
    findings = []
    campaigns = {}

    def finding(code, pk, customer_id, sold_on, **details):
        if sold_on not in campaigns:
            campaigns[sold_on] = Campaign.for_date(sold_on).id
        return {"code": code, "subject": ("retail_sale", pk), "customer_id": customer_id, "campaign_id": campaigns[sold_on],
                "details": {"retail_sale_id": pk, **details, "sold_on": sold_on.isoformat()}}

    for pk, customer_id, sold_on, amount, document_id in without.values_list("id", "customer_id", "sold_on", "total_amount",
                                                                            "fiscal_document_id"):
        findings.append(finding(RETAIL_WITHOUT_RT_DOCUMENT, pk, customer_id, sold_on, amount=text(amount),
                                cause="no_document" if document_id is None else "document_voided"))
    for pk, customer_id, sold_on, amount in (confirmed.filter(amount_not_collected__gt=0)
                                             .values_list("id", "customer_id", "sold_on", "amount_not_collected")):
        findings.append(finding(RETAIL_NOT_COLLECTED, pk, customer_id, sold_on, amount=text(amount)))
    return findings


def detect_close_items(close_ids=None) -> list:
    """``RT_DAILY_TOTAL_MISMATCH``: a daily close not voided whose totals are not its day's documents."""
    closes = RtDailyClose.objects.filter(voided_at__isnull=True)
    if close_ids is not None:
        closes = closes.filter(pk__in=list(close_ids))
    findings = []
    for close in closes:
        difference = close_difference(close)
        if difference["matches"]:
            continue
        findings.append({"code": RT_DAILY_TOTAL_MISMATCH, "subject": ("rt_daily_close", close.id), "customer_id": None,
                         "campaign_id": Campaign.for_date(close.closed_on).id,
                         "details": {"close_id": close.id, "rt_serial": close.rt_serial, "closed_on": close.closed_on.isoformat(),
                                     "total_amount": text(close.total_amount), **difference}})
    return findings


def recent_sale_ids(since) -> set:
    """The sales of the scan (confirmed since ``since``) for services.reconciliation."""
    return set(RetailSale.objects.filter(status=RetailSale.STATUS_CONFIRMED, sold_on__gte=since).values_list("id", flat=True))


def close_ids_since(since) -> set:
    return set(RtDailyClose.objects.filter(closed_on__gte=since).values_list("id", flat=True))


def closes_of_documents(document_ids) -> list:
    """The daily closes the RT documents ``document_ids`` fall in (their register and day): a document
    recorded or voided after the close changes its comparison."""
    rows = set(FiscalDocument.objects.filter(pk__in=list(document_ids)).exclude(rt_serial="").values_list("rt_serial", "issued_on"))
    if not rows:
        return []
    query = Q()
    for serial, day in rows:
        query |= Q(rt_serial=serial, closed_on=day)
    return list(RtDailyClose.objects.filter(query, voided_at__isnull=True))
