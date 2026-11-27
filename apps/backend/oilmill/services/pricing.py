"""Prices of the mill's services and the charges of a partita (F3,
docs/specs/fase-2-funzioni-competitor.md; owner decision C-1: the price list is the source of
the milling price). VAT (review of wave E, C2, amministrazione-revisione-ondata-e.md): whether
the prices include it is the policy ``AdminPolicy.price_list_vat_mode`` (default ``included``:
the amounts of before), the rate of a line is its item's ``vat_rate`` or the threshold
``DEFAULT_VAT_RATE`` in force on the partita's day.

Shared contracts (§5.5), used by the molenda (F6) and the portal (F5):

- ``applicable_price_list(day)``: the list with the latest ``valid_from`` not after ``day``;
- ``default_milling_price(customer, day)``: the active milling item of that list (a price per
  quintal divided by 100, 4 decimals), member or non-member; AppConfiguration without a list
  (or without an active milling item);
- ``summary(ticket) -> {price_list, lines, total, closed, closed_at, closed_by, ...}``;
- ``close(ticket, actor)`` (idempotent) and ``reopen(ticket, actor)``: both take a QueueTicket
  or its id, lock it and return the new ``summary``; they raise ``ChargesError``;
- ``PriceCatalog()``: every list with its items in two queries, for the computations over many
  partite (``revenue_partita_lines``, the statistics): never a query per partita or weighing.

Lines of a partita while its charges are open: the automatic ones are computed on the fly
(the milling line, i.e. the sum of the weighing lines; the minimum top-up; the ``auto_apply``
items on the olives' kilos), the manual ones are stored. Closing stores the automatic ones
with a snapshot of prices and descriptions; reopening deletes them and keeps the manual ones.

Quantities 3 decimals, unit prices 4, amounts at the cent (HALF_UP) per line; totals are the
sum of the lines. API values are decimal strings.

Every line of ``summary`` also says its VAT: ``vat_included`` (the prices include it),
``vat_rate`` (percent, None when unknown), ``amount_gross`` (the amount with VAT, None when the
prices exclude it and the rate is unknown) and ``vat_amount`` (the VAT in it). The summary adds
``prices_include_vat``, ``total_gross``, ``vat_total`` and the gross split of a delivery
(``total_cash_gross``, ``total_oil_gross``: the lines paid in cash and with the molenda). The
VAT of a line is frozen with the line when the charges close (``PartitaCharge.vat_rate`` and
``vat_included``), so a later policy, item or threshold never changes a closed partita. What a
customer owes, pays and is certified is always gross (services.credits).

Wave H (H0-1): an own partita (conto proprio) has no charges, the mill does not charge itself: the
mutations (``add_line``, ``remove_line``, ``close``, ``reopen``) and the view's reading answer 409
``own_partita_not_supported``; ``revenue_partita_lines`` leaves the own partite out.
"""

from bisect import bisect_right
from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import Min, Prefetch, Q
from django.utils import timezone

from ..models import (
    AdminPolicy,
    AppConfiguration,
    EInvoiceLine,
    OilSettlement,
    PartitaCharge,
    PriceList,
    PriceListItem,
    QueueTicket,
    RegulatoryThreshold,
    Weighing,
)
from . import thresholds
from .audit import record as audit
from .partita import require_third_party

PRICE_STEP = Decimal("0.0001")  # €/unit: Weighing.applied_price_per_kg and PriceListItem prices
CENT = Decimal("0.01")
GRAM = Decimal("0.001")
KG_PER_QUINTAL = Decimal("100")
HUNDRED = Decimal("100")
MAX_QUANTITY = Decimal("9999999.999")  # PartitaCharge.quantity (10,3)

MINIMUM_DESCRIPTION = "Integrazione al minimo"
MILLING_DESCRIPTION = "Molitura"

# a charge line is added only from the milling on (the oil, the containers, the storage)
CHARGEABLE_STATUSES = (QueueTicket.STATUS_MILLING, QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED)
# units an automatic item is computed on: the partita's kilos, or once
AUTO_UNITS = (PriceListItem.UNIT_KG, PriceListItem.UNIT_QUINTAL, PriceListItem.UNIT_FLAT)
MILLING_UNITS = (PriceListItem.UNIT_KG, PriceListItem.UNIT_QUINTAL)

KIND_MILLING_LINE = "milling"
KIND_MINIMUM_LINE = "minimum"
KIND_AUTO_LINE = "auto"
KIND_MANUAL_LINE = "manual"


class ChargesError(Exception):
    """A refused price list or charges operation: HTTP ``status`` and a stable ``code``
    (``{detail, code}``): not_found, charges_closed, charges_open, charges_not_allowed,
    invalid_item, invalid_quantity, automatic_line, has_delivery, price_list_in_use."""

    def __init__(self, message, status=409, code="conflict", **extra):
        super().__init__(message)
        self.status = status
        self.code = code
        self.extra = extra

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


def money(value) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def _text(value) -> str | None:
    return None if value is None else str(value)


# --- VAT (review C2) ----------------------------------------------------------------------------


def rate_value(value):
    """A VAT rate (percent) at the cent, None as None."""
    return None if value is None else Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def _rate_text(value):
    rate = rate_value(value)
    return None if rate is None else str(rate)


def vat_of(amount, rate, included):
    """``(gross, vat)`` of a line's ``amount`` at ``rate`` (percent): with prices that include
    VAT the gross is the amount and the VAT the part of it, ``amount × rate / (100 + rate)``;
    otherwise the VAT is ``amount × rate / 100`` on top. At the cent, HALF_UP. Unknown rate:
    ``(amount, None)`` with VAT included, ``(None, None)`` without."""
    amount = money(amount)
    if rate is None:
        return (amount, None) if included else (None, None)
    rate = Decimal(rate)
    if included:
        return amount, money(amount * rate / (HUNDRED + rate))
    vat = money(amount * rate / HUNDRED)
    return amount + vat, vat


class VatContext:
    """The policy's VAT mode and the versions of ``DEFAULT_VAT_RATE``, read once (two queries),
    for one partita or many (the reconciliation, the portal). The policy is only read, never
    created (the portal is anonymous): without its row the mode is the default ``included``.
    ``eager``: the rates are read at once, so that a page costs the same queries whatever its
    partite need."""

    def __init__(self, policy=None, *, eager=False):
        if policy is None:
            mode = AdminPolicy.objects.filter(pk=1).values_list("price_list_vat_mode", flat=True).first()
        else:
            mode = policy.price_list_vat_mode
        self.included = mode != AdminPolicy.VAT_EXCLUDED
        self._rows = None
        if eager:
            self.default_rate(timezone.localdate())

    def default_rate(self, day):
        """The default rate in force on ``day`` (as ``thresholds.value``), None without one."""
        if self._rows is None:
            self._rows = list(
                RegulatoryThreshold.objects.filter(code=thresholds.DEFAULT_VAT_RATE)
                .order_by("valid_from")
                .values_list("valid_from", "valid_to", "value")
            )
        found = None
        for valid_from, valid_to, value in self._rows:
            if valid_from <= day and (valid_to is None or valid_to >= day):
                found = value
        return rate_value(found)


def apply_vat(lines, *, included, default_rate):
    """Add the VAT keys to ``lines`` (in place). A line with its VAT frozen at the closing
    (``vat_included`` not None) keeps it; the others follow ``included`` and their item's rate,
    else ``default_rate()`` (a callable: the threshold is read only when a line needs it)."""
    default = None
    for line in lines:
        frozen = line.get("vat_included") is not None
        rate = rate_value(line.get("vat_rate"))
        line_included = line["vat_included"] if frozen else included
        if not frozen and rate is None:
            if default is None:
                default = (default_rate(),)
            rate = default[0]
        gross, vat = vat_of(Decimal(line["amount"]), rate, line_included)
        line.update({
            "vat_included": line_included,
            "vat_rate": _rate_text(rate),
            "amount_gross": _text(gross),
            "vat_amount": _text(vat),
        })
    return lines


def _sum_or_none(values):
    values = list(values)
    if any(value is None for value in values):
        return None
    return sum((Decimal(value) for value in values), Decimal("0.00"))


def vat_totals(lines, *, included):
    """The gross totals of lines with their VAT keys (``apply_vat``): None where a line's gross
    or VAT is unknown."""
    return {
        "prices_include_vat": all(line["vat_included"] for line in lines) if lines else included,
        "total_gross": _text(_sum_or_none(line["amount_gross"] for line in lines)),
        "vat_total": _text(_sum_or_none(line["vat_amount"] for line in lines)),
        "total_cash_gross": _text(_sum_or_none(line["amount_gross"] for line in lines if not line["settled_in_oil"])),
        "total_oil_gross": _text(_sum_or_none(line["amount_gross"] for line in lines if line["settled_in_oil"])),
    }


def delivery_amounts(settlement, partita_summary):
    """``{"total", "oil", "cash"}``: the gross amounts of a delivery (Decimal, None when the
    gross is unknown): the delivery's own amounts when its lines' prices include VAT (the
    numbers of before review C2), else the gross of its lines, split on ``settled_in_oil``."""
    lines = partita_summary["lines"]
    if not lines or all(line["vat_included"] for line in lines):
        return {
            "total": money(settlement.amount_total),
            "oil": money(settlement.amount_settled_in_oil or 0),
            "cash": money(settlement.amount_due_cash),
        }
    value = lambda key: None if partita_summary[key] is None else money(partita_summary[key])  # noqa: E731
    return {"total": value("total_gross"), "oil": value("total_oil_gross"), "cash": value("total_cash_gross")}


# --- price list ----------------------------------------------------------------------------


def applicable_price_list(day=None):
    """The price list in force on ``day`` (local date, default today), or None."""
    day = day or timezone.localdate()
    return PriceList.objects.filter(valid_from__lte=day).order_by("-valid_from").first()


def milling_item(price_list):
    if price_list is None:
        return None
    return price_list.items.filter(kind=PriceListItem.KIND_MILLING, is_active=True).first()


def item_price(item, customer) -> Decimal:
    """The item's price per its unit for ``customer`` (member or non-member)."""
    price = item.price_member if customer is not None and customer.is_member else item.price_non_member
    return Decimal(price).quantize(PRICE_STEP)


def price_per_kg(item, customer) -> Decimal:
    """A milling item's price per kg: a price per quintal is divided by 100 (13.50 €/q.le is
    0.1350 €/kg), at 4 decimals."""
    price = item_price(item, customer)
    if item.unit == PriceListItem.UNIT_QUINTAL:
        price = price / KG_PER_QUINTAL
    return price.quantize(PRICE_STEP, rounding=ROUND_HALF_UP)


def _config_price(customer, config=None) -> Decimal:
    config = config or AppConfiguration.get_current()
    price = config.member_price_per_kg if customer is not None and customer.is_member else config.non_member_price_per_kg
    return Decimal(price or 0).quantize(PRICE_STEP)


def default_milling_price(customer, day=None, *, config=None) -> Decimal:
    """Milling price per kg for ``customer``'s delivery of ``day`` (its local date), applied at
    validation and on manual weighings: the active milling item of the list in force, else
    AppConfiguration's member or non-member price."""
    item = milling_item(applicable_price_list(day))
    if item is not None:
        return price_per_kg(item, customer)
    return _config_price(customer, config)


def check_by_product_item(attrs, *, price_list, instance=None):
    """Wave F (ADM-6, domain opinion of wave F §3): the rules of a ``by_product`` item, on the
    validated fields of a POST or PATCH of an item (``attrs``, over ``instance``). It names its
    article (400 ``by_product_required``), has its own VAT rate (400 ``vat_rate_required``: the
    rate of a by-product is never ``DEFAULT_VAT_RATE``, the oil's), is priced per piece (a bag,
    400 ``by_product_unit``), is never an automatic line of a partita (400
    ``by_product_not_automatic``) and is the only active one of its article in the list (400
    ``by_product_item_exists``). Another kind never names an article (400
    ``by_product_not_allowed``). The caller holds the list's lock."""
    value = lambda key: attrs[key] if key in attrs else getattr(instance, key, None)  # noqa: E731
    product = value("by_product")
    if value("kind") != PriceListItem.KIND_BY_PRODUCT:
        if product is not None:
            raise ChargesError("Solo una voce di tipo sottoprodotto indica un articolo.", 400, code="by_product_not_allowed",
                               field="by_product")
        return
    if product is None:
        raise ChargesError("Indica l'articolo del sottoprodotto.", 400, code="by_product_required", field="by_product")
    if value("vat_rate") is None:
        raise ChargesError("Una voce di sottoprodotto ha la sua aliquota IVA: quella di default è dell'olio.", 400,
                           code="vat_rate_required", field="vat_rate")
    if value("unit") != PriceListItem.UNIT_PIECE:
        raise ChargesError("Un sottoprodotto si prezza a pezzo (sacco).", 400, code="by_product_unit", field="unit")
    if value("auto_apply"):
        raise ChargesError("Un sottoprodotto non è una voce automatica della partita.", 400,
                           code="by_product_not_automatic", field="auto_apply")
    active = value("is_active")
    if active is None or active:
        others = PriceListItem.objects.filter(price_list=price_list, kind=PriceListItem.KIND_BY_PRODUCT, by_product=product,
                                              is_active=True)
        if instance is not None:
            others = others.exclude(pk=instance.pk)
        if others.exists():
            raise ChargesError("Il listino ha già una voce attiva per questo articolo.", 400, code="by_product_item_exists",
                               field="by_product")


def check_product_article_item(attrs, *, price_list, instance=None):
    """Wave H (H0-10; docs/specs/parere-ondata-h.md §5.2 point 2): the rules of a ``finished_product``
    item, as ``check_by_product_item``'s: it names its article (400 ``product_article_required``), has
    its own VAT rate (400 ``vat_rate_required``: no fallback on ``DEFAULT_VAT_RATE``), is priced per
    piece (400 ``product_article_unit``), is never an automatic line of a partita (400
    ``product_article_not_automatic``) and is the only active one of its article in the list (400
    ``product_article_item_exists``). Another kind never names an article (400
    ``product_article_not_allowed``). The caller holds the list's lock. WH-R sells at its price."""
    value = lambda key: attrs[key] if key in attrs else getattr(instance, key, None)  # noqa: E731
    article = value("product_article")
    if value("kind") != PriceListItem.KIND_FINISHED_PRODUCT:
        if article is not None:
            raise ChargesError("Solo una voce di tipo prodotto finito indica un articolo.", 400,
                               code="product_article_not_allowed", field="product_article")
        return
    if article is None:
        raise ChargesError("Indica l'articolo del prodotto finito.", 400, code="product_article_required",
                           field="product_article")
    if value("vat_rate") is None:
        raise ChargesError("Una voce di prodotto finito ha la sua aliquota IVA: nessun ripiego su quella di default.", 400,
                           code="vat_rate_required", field="vat_rate")
    if value("unit") != PriceListItem.UNIT_PIECE:
        raise ChargesError("Un prodotto finito si prezza a pezzo (confezione).", 400, code="product_article_unit", field="unit")
    if value("auto_apply"):
        raise ChargesError("Un prodotto finito non è una voce automatica della partita.", 400,
                           code="product_article_not_automatic", field="auto_apply")
    active = value("is_active")
    if active is None or active:
        others = PriceListItem.objects.filter(price_list=price_list, kind=PriceListItem.KIND_FINISHED_PRODUCT,
                                              product_article=article, is_active=True)
        if instance is not None:
            others = others.exclude(pk=instance.pk)
        if others.exists():
            raise ChargesError("Il listino ha già una voce attiva per questo articolo.", 400,
                               code="product_article_item_exists", field="product_article")


def price_list_in_use(price_list) -> bool:
    """A list is in use once closed charges price with its items: its items no longer change
    (duplicate it with a new date to change prices)."""
    return PartitaCharge.objects.filter(item__price_list=price_list, ticket__charges_closed_at__isnull=False).exists()


# the kinds that are never a charge of a partita (a by-product is sold with its own sale, a finished
# product at the counter or wholesale: each sale keeps its own price), so a closed charge never prices
# with them and they may be added or changed on a list in use (wave H integration)
OUTSIDE_CHARGES_KINDS = frozenset({PriceListItem.KIND_BY_PRODUCT, PriceListItem.KIND_FINISHED_PRODUCT})


def frozen_for(price_list, *kinds) -> bool:
    """Whether a change of items of ``kinds`` is refused on ``price_list``: in use, and a kind a closed
    charge may price with."""
    return any(kind not in OUTSIDE_CHARGES_KINDS for kind in kinds) and price_list_in_use(price_list)


def price_list_referenced(price_list) -> bool:
    """Any charge line (open or closed) priced with the list's items: it cannot be deleted."""
    return PartitaCharge.objects.filter(item__price_list=price_list).exists()


# --- lines of a partita --------------------------------------------------------------------


def partita_day(ticket):
    """The date that picks a partita's list: the local date of its first weighing, or of its
    creation for a manual partita (kilos without weighings). ``first_weighing_at``: annotated
    by the caller (revenue), None for a manual partita, without a query."""
    if hasattr(ticket, "first_weighing_at"):
        first = ticket.first_weighing_at
    else:
        first = ticket.weighings.aggregate(first=Min("occurred_at"))["first"]
    return timezone.localtime(first or ticket.created_at).date()


def _line(*, kind, item=None, description, unit, quantity, unit_price, amount, line_id=None, is_automatic=True,
          minimum_applied=False, settled_in_oil=False, vat_rate=None, vat_included=None):
    if vat_included is None and vat_rate is None and item is not None:
        vat_rate = item.vat_rate  # live: the item's own rate (apply_vat falls back on the default)
    return {
        "id": line_id,
        "kind": kind,
        "item_id": item.id if item is not None else None,
        "code": item.code if item is not None else None,
        "description": description,
        "unit": unit,
        "quantity": str(Decimal(quantity).quantize(GRAM, rounding=ROUND_HALF_UP)),
        "unit_price": str(Decimal(unit_price).quantize(PRICE_STEP, rounding=ROUND_HALF_UP)),
        "amount": str(money(amount)),
        "is_automatic": is_automatic,
        "minimum_applied": minimum_applied,
        "settled_in_oil": settled_in_oil,
        "vat_rate": _rate_text(vat_rate),
        "vat_included": vat_included,
    }


def _stored_kind(charge):
    if not charge.is_automatic:
        return KIND_MANUAL_LINE
    if charge.minimum_applied:
        return KIND_MINIMUM_LINE
    if charge.item is None or charge.item.kind == PriceListItem.KIND_MILLING:
        return KIND_MILLING_LINE
    return KIND_AUTO_LINE


def _stored_line(charge):
    frozen = charge.vat_included is not None  # the VAT frozen when the charges closed
    return _line(
        kind=_stored_kind(charge), item=charge.item, description=charge.description, unit=charge.unit,
        quantity=charge.quantity, unit_price=charge.unit_price, amount=charge.amount, line_id=charge.id,
        is_automatic=charge.is_automatic, minimum_applied=charge.minimum_applied, settled_in_oil=charge.settled_in_oil,
        vat_rate=charge.vat_rate if frozen else None, vat_included=charge.vat_included,
    )


class PriceCatalog:
    """Every price list with its items, read once in two queries whatever the data: the list in
    force on a day, its items and its milling item without a query per partita or weighing
    (the revenue lines of many partite, the statistics of a campaign)."""

    def __init__(self):
        self.lists = list(PriceList.objects.order_by("valid_from"))
        self._days = [price_list.valid_from for price_list in self.lists]
        items = defaultdict(list)
        for item in PriceListItem.objects.order_by("position", "id"):  # PriceListItem.Meta order, per list
            items[item.price_list_id].append(item)
        self._items = dict(items)

    def on(self, day):
        """The list in force on ``day``, as ``applicable_price_list`` (or None)."""
        index = bisect_right(self._days, day) - 1
        return self.lists[index] if index >= 0 else None

    def items(self, price_list):
        return self._items.get(price_list.id, []) if price_list is not None else []


def _active_milling(items):
    return next((item for item in items if item.kind == PriceListItem.KIND_MILLING and item.is_active), None)


def _weighing_price(weighing, customer, *, config, catalog):
    """The price per kg of a weighing line: the applied one, else the default of its day (from
    ``catalog`` when given, without queries)."""
    from .weighings import price_day

    if weighing.applied_price_per_kg is not None:
        return Decimal(weighing.applied_price_per_kg).quantize(PRICE_STEP)
    if catalog is None:
        return default_milling_price(customer, price_day(weighing), config=config)
    mill = _active_milling(catalog.items(catalog.on(price_day(weighing))))
    return price_per_kg(mill, customer) if mill is not None else _config_price(customer, config)


def _automatic_lines(ticket, price_list, *, items=None, config=None, catalog=None):
    """The automatic lines of an open partita, computed now: milling (one line per applied
    price, the sum of the weighing lines as on the revenue page; ``olives_kg`` × price for a
    manual partita), the minimum top-up, the ``auto_apply`` items. ``items`` (the list's
    items), ``config`` and ``catalog``: what the caller already read (revenue), so that many
    partite cost no query each."""
    customer = ticket.customer
    if items is None:
        items = catalog.items(price_list) if catalog is not None else (list(price_list.items.all()) if price_list is not None else [])
    mill = _active_milling(items)
    description = mill.name if mill is not None else MILLING_DESCRIPTION
    if config is None and mill is None:
        config = AppConfiguration.get_current()
    kg = Decimal(ticket.olives_kg or 0)

    lines = []
    weighings = sorted(ticket.weighings.all(), key=lambda w: (w.occurred_at, w.id))
    if weighings:
        groups = {}
        for weighing in weighings:
            price = _weighing_price(weighing, customer, config=config, catalog=catalog)
            quantity, amount = groups.get(price, (Decimal("0"), Decimal("0")))
            groups[price] = (quantity + weighing.net_kg, amount + money(weighing.net_kg * price))
        for price, (quantity, amount) in groups.items():
            lines.append(_line(kind=KIND_MILLING_LINE, item=mill, description=description, unit=PriceListItem.UNIT_KG,
                               quantity=quantity, unit_price=price, amount=amount))
    else:
        price = price_per_kg(mill, customer) if mill is not None else _config_price(customer, config)
        lines.append(_line(kind=KIND_MILLING_LINE, item=mill, description=description, unit=PriceListItem.UNIT_KG,
                           quantity=kg, unit_price=price, amount=money(kg * price)))
    milling_amount = sum((Decimal(line["amount"]) for line in lines), Decimal("0"))

    if mill is not None and (mill.minimum_quantity or mill.minimum_amount):
        per_kg = price_per_kg(mill, customer)
        by_quantity = by_amount = Decimal("0")
        if mill.minimum_quantity:
            minimum_kg = mill.minimum_quantity * (KG_PER_QUINTAL if mill.unit == PriceListItem.UNIT_QUINTAL else 1)
            if kg < minimum_kg:
                by_quantity = money((minimum_kg - kg) * per_kg)
        if mill.minimum_amount and milling_amount < mill.minimum_amount:
            by_amount = money(mill.minimum_amount - milling_amount)
        if by_quantity > 0 and by_quantity >= by_amount:
            lines.append(_line(kind=KIND_MINIMUM_LINE, item=mill, description=MINIMUM_DESCRIPTION,
                               unit=PriceListItem.UNIT_KG, quantity=minimum_kg - kg, unit_price=per_kg,
                               amount=by_quantity, minimum_applied=True))
        elif by_amount > 0:
            lines.append(_line(kind=KIND_MINIMUM_LINE, item=mill, description=MINIMUM_DESCRIPTION,
                               unit=PriceListItem.UNIT_FLAT, quantity=1, unit_price=by_amount, amount=by_amount,
                               minimum_applied=True))

    for item in items:
        if not (item.auto_apply and item.is_active) or item.kind == PriceListItem.KIND_MILLING or item.unit not in AUTO_UNITS:
            continue
        price = item_price(item, customer)
        if item.unit == PriceListItem.UNIT_KG:
            quantity, amount = kg, kg * price
        elif item.unit == PriceListItem.UNIT_QUINTAL:
            quantity, amount = kg / KG_PER_QUINTAL, kg * price / KG_PER_QUINTAL
        else:
            quantity, amount = Decimal("1"), price
        lines.append(_line(kind=KIND_AUTO_LINE, item=item, description=item.name, unit=item.unit,
                           quantity=quantity, unit_price=price, amount=amount))
    return lines


def _lines(ticket, price_list, *, items=None, config=None, catalog=None):
    stored = sorted(ticket.charges.all(), key=lambda charge: charge.id)
    if ticket.charges_closed_at is not None:
        # the automatic lines first, as while open (they are stored at the closing, after the manual ones)
        return [_stored_line(charge) for charge in sorted(stored, key=lambda charge: not charge.is_automatic)]
    automatic = _automatic_lines(ticket, price_list, items=items, config=config, catalog=catalog)
    return automatic + [_stored_line(charge) for charge in stored if not charge.is_automatic]


def _price_list_ref(price_list):
    if price_list is None:
        return None
    return {"id": price_list.id, "name": price_list.name, "valid_from": price_list.valid_from.isoformat()}


def _ticket_price_list(ticket):
    """A closed partita keeps the list its lines were priced with: the one of its automatic
    lines (stored at the closing from the list then in force), else of a manual one; an open
    partita uses the list in force on its date."""
    if ticket.charges_closed_at is not None:
        charge = (
            ticket.charges.select_related("item__price_list").filter(item__isnull=False)
            .order_by("-is_automatic", "id").first()
        )
        if charge is not None:
            return charge.item.price_list
    return applicable_price_list(partita_day(ticket))


def summary(ticket, *, vat=None):
    """``{ticket_id, status, price_list, lines, total, closed, closed_at, closed_by}`` of a
    partita (decimal strings), with the VAT of the lines and the gross totals (module doc).
    ``lines`` are the open partita's computed automatic lines plus its manual ones, or the
    stored lines once closed. ``vat``: a ``VatContext`` the caller already has."""
    price_list = _ticket_price_list(ticket)
    lines = _lines(ticket, price_list)
    vat = vat or VatContext()
    apply_vat(lines, included=vat.included, default_rate=lambda: vat.default_rate(partita_day(ticket)))
    closer = ticket.charges_closed_by
    return {
        "ticket_id": ticket.id,
        "status": ticket.status,
        "price_list": _price_list_ref(price_list),
        "lines": lines,
        "total": str(sum((Decimal(line["amount"]) for line in lines), Decimal("0.00"))),
        **vat_totals(lines, included=vat.included),
        "closed": ticket.charges_closed_at is not None,
        "closed_at": timezone.localtime(ticket.charges_closed_at).isoformat() if ticket.charges_closed_at else None,
        "closed_by": closer.username if closer is not None else None,
    }


def gross_total(ticket, *, vat, catalog, config):
    """The gross total of a partita's lines (``summary``'s ``total_gross``: Decimal at the cent, None
    while a line's gross is unknown) for the pages of many partite (the reconciliation, the
    e-invoices' candidates): without a query when the caller selected its customer, prefetched its
    weighings and its charges with their items, annotated ``first_weighing_at`` and gives an eager
    ``VatContext``, a ``PriceCatalog`` and the ``AppConfiguration``. A closed partita sums its stored
    lines, an open one its lines computed now (the list in force on its day)."""
    day = partita_day(ticket)
    lines = _lines(ticket, catalog.on(day), config=config, catalog=catalog)
    apply_vat(lines, included=vat.included, default_rate=lambda: vat.default_rate(day))
    total = vat_totals(lines, included=vat.included)["total_gross"]
    return None if total is None else money(total)


def taxable_total(ticket, *, vat, catalog, config):
    """``gross_total``'s taxable: the gross of the lines less their VAT (Decimal at the cent, None while a
    line's gross or VAT is unknown), with the same preconditions. WH-C fix round (domain review B-5): a
    ristorno of the services is split on the taxable of the members' partite."""
    day = partita_day(ticket)
    lines = _lines(ticket, catalog.on(day), config=config, catalog=catalog)
    apply_vat(lines, included=vat.included, default_rate=lambda: vat.default_rate(day))
    totals = vat_totals(lines, included=vat.included)
    if totals["total_gross"] is None or totals["vat_total"] is None:
        return None
    return money(Decimal(totals["total_gross"]) - Decimal(totals["vat_total"]))


def available_items(ticket):
    """Active items a line can be added with (the partita's list, milling excluded), with the
    customer's price."""
    price_list = applicable_price_list(partita_day(ticket))
    if price_list is None:
        return []
    # a by-product is sold with its own sale and stock (ADM-6), and a finished product at the counter
    # or wholesale (wave H, H0-10): never as a charge of a partita
    items = price_list.items.filter(is_active=True).exclude(
        kind__in=[PriceListItem.KIND_MILLING, PriceListItem.KIND_BY_PRODUCT, PriceListItem.KIND_FINISHED_PRODUCT])
    return [
        {"id": item.id, "code": item.code, "name": item.name, "kind": item.kind, "unit": item.unit,
         "unit_price": str(item_price(item, ticket.customer))}
        for item in items
    ]


# --- mutations -----------------------------------------------------------------------------


def _lock_ticket(ticket):
    """Lock order (§3.3): the weighings (their prices make the milling line), then the ticket."""
    ticket_id = ticket.pk if isinstance(ticket, QueueTicket) else ticket
    list(Weighing.objects.select_for_update(of=("self",)).filter(queue_ticket_id=ticket_id).order_by("id"))
    locked = QueueTicket.objects.select_for_update(of=("self",)).select_related("customer").filter(pk=ticket_id).first()
    if locked is None:
        raise ChargesError("Partita non trovata.", 404, code="not_found")
    return require_third_party(locked)


def _audit_line(line):
    """A line in the audit: codes, quantities and amounts (the free note stays out)."""
    return {key: line[key] for key in ("id", "kind", "code", "unit", "quantity", "unit_price", "amount")}


def _audit_lines(lines):
    return [_audit_line(line) for line in lines]


def _publish(ticket, actor):
    from .queue import publish_ticket_updated

    publish_ticket_updated(ticket, actor=actor)


def parse_quantity(value) -> Decimal:
    """A positive quantity in the item's unit (3 decimals, HALF_UP), else ChargesError 400."""
    if isinstance(value, bool) or value is None or value == "":
        raise ChargesError("Quantità non valida.", 400, code="invalid_quantity")
    try:
        quantity = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, TypeError, ValueError):
        raise ChargesError("Quantità non valida.", 400, code="invalid_quantity") from None
    if not quantity.is_finite():
        raise ChargesError("Quantità non valida.", 400, code="invalid_quantity")
    quantity = quantity.quantize(GRAM, rounding=ROUND_HALF_UP)
    if quantity <= 0 or quantity > MAX_QUANTITY:
        raise ChargesError("La quantità deve essere maggiore di zero.", 400, code="invalid_quantity")
    return quantity


def add_line(ticket, item_id, quantity, *, actor, note=""):
    """A manual line: an item of the partita's list and a quantity in the item's unit. Only on a
    partita in milling, completed or collected, with the charges open.

    Lock order as ``close``: the weighings, the ticket, then the price list, which every edit
    or deletion of the list and its items locks first: the item cannot disappear between the
    check and the insert (a list deleted meanwhile leaves no item: 400 ``invalid_item``). Any
    integrity error left (the line's item gone at the commit) is a 409 ``price_list_changed``,
    never a 500."""
    quantity = parse_quantity(quantity)
    note = (note or "").strip() if isinstance(note, str) else ""
    try:
        return _add_line(ticket, item_id, quantity, actor=actor, note=note)
    except IntegrityError:
        raise ChargesError("Il listino è cambiato nel frattempo: ricarica gli addebiti e riprova.",
                           code="price_list_changed") from None


def _add_line(ticket, item_id, quantity, *, actor, note):
    with transaction.atomic():
        ticket = _lock_ticket(ticket)
        if ticket.charges_closed_at is not None:
            raise ChargesError("Gli addebiti della partita sono chiusi.", code="charges_closed")
        if ticket.status not in CHARGEABLE_STATUSES:
            raise ChargesError("Si aggiungono addebiti solo da molitura in poi.", code="charges_not_allowed",
                               current_status=ticket.status)
        price_list = applicable_price_list(partita_day(ticket))
        if price_list is not None:
            price_list = PriceList.objects.select_for_update().filter(pk=price_list.pk).first()
        item = None
        if isinstance(item_id, str) and item_id.strip().isdigit():
            item_id = int(item_id)
        if price_list is not None and isinstance(item_id, int) and not isinstance(item_id, bool):
            item = price_list.items.filter(pk=item_id, is_active=True).exclude(
                kind__in=[PriceListItem.KIND_MILLING, PriceListItem.KIND_BY_PRODUCT, PriceListItem.KIND_FINISHED_PRODUCT]).first()
        if item is None:
            raise ChargesError("Voce non valida per il listino della partita.", 400, code="invalid_item")
        unit_price = item_price(item, ticket.customer)
        description = f"{item.name} ({note})" if note else item.name
        charge = PartitaCharge.objects.create(
            ticket=ticket, item=item, description=description[:120], unit=item.unit, quantity=quantity,
            unit_price=unit_price, amount=money(quantity * unit_price), created_by=actor if getattr(actor, "pk", None) else None,
        )
        line = _stored_line(charge)
        audit("charges.line_added", {"ticket_id": ticket.id, "queue_number": ticket.queue_number, "line": _audit_line(line)},
              actor=actor, target=ticket, before=None, after=_audit_line(line))
        _amount_changed(ticket, actor)  # a line added after the pickup: the provisional credit follows
        _publish(ticket, actor)
        result = summary(ticket)
    result["line"] = line
    return result


def remove_line(ticket, line_id, *, actor):
    """Delete a manual line while the charges are open (also when the partita went back to the
    queue: a partita with lines is never removed from it)."""
    with transaction.atomic():
        ticket = _lock_ticket(ticket)
        charge = PartitaCharge.objects.select_for_update(of=("self",)).select_related("item").filter(ticket=ticket, pk=line_id).first()
        if charge is None:
            raise ChargesError("Riga non trovata.", 404, code="not_found")
        if ticket.charges_closed_at is not None:
            raise ChargesError("Gli addebiti della partita sono chiusi.", code="charges_closed")
        if charge.is_automatic:
            raise ChargesError("Le righe automatiche non si eliminano.", code="automatic_line")
        line = _stored_line(charge)
        charge.delete()
        audit("charges.line_removed", {"ticket_id": ticket.id, "queue_number": ticket.queue_number, "line": _audit_line(line)},
              actor=actor, target=ticket, before=_audit_line(line), after=None)
        _amount_changed(ticket, actor)
        _publish(ticket, actor)
        return summary(ticket)


def _amount_changed(ticket, actor):
    """Wave E seam (§1.5): the credit of the partita follows its charges, in this transaction
    and under the ticket lock (credits.on_amount_changed, a no-op until WP-PAG+ADM-5)."""
    from . import credits  # at call time: the credits service reads the charges from here

    credits.on_amount_changed(ticket, actor=actor)


def close(ticket, actor):
    """Close the charges (STAFF): store the automatic lines with their prices and descriptions,
    then no line changes. Idempotent: closed charges are returned as they are (with
    ``already_applied``)."""
    with transaction.atomic():
        ticket = _lock_ticket(ticket)
        list(PartitaCharge.objects.select_for_update().filter(ticket=ticket))
        if ticket.charges_closed_at is not None:
            result = summary(ticket)
            result["already_applied"] = True
            return result
        if ticket.status not in CHARGEABLE_STATUSES:
            raise ChargesError("Gli addebiti si chiudono solo da molitura in poi.", code="charges_not_allowed",
                               current_status=ticket.status)
        price_list = applicable_price_list(partita_day(ticket))
        if price_list is not None:
            # the item edits check "in use" under this lock: none slips between the snapshot
            # and the closing
            price_list = PriceList.objects.select_for_update().get(pk=price_list.pk)
        before = summary(ticket)
        by_id = {item.id: item for item in price_list.items.all()} if price_list is not None else {}
        user = actor if getattr(actor, "pk", None) else None
        # the VAT of every line is frozen with it (review C2): a later policy, item or threshold
        # never changes what a closed partita owes
        PartitaCharge.objects.bulk_create([
            PartitaCharge(
                ticket=ticket, item=by_id.get(line["item_id"]), description=line["description"][:120], unit=line["unit"],
                quantity=Decimal(line["quantity"]), unit_price=Decimal(line["unit_price"]), amount=Decimal(line["amount"]),
                is_automatic=True, minimum_applied=line["minimum_applied"], created_by=user,
                vat_rate=rate_value(line["vat_rate"]), vat_included=line["vat_included"],
            )
            for line in before["lines"] if line["is_automatic"]
        ])
        for line in before["lines"]:
            if not line["is_automatic"] and line["id"] is not None:
                PartitaCharge.objects.filter(pk=line["id"]).update(
                    vat_rate=rate_value(line["vat_rate"]), vat_included=line["vat_included"]
                )
        ticket.charges_closed_at = timezone.now()
        ticket.charges_closed_by = user
        ticket.save(update_fields=["charges_closed_at", "charges_closed_by", "updated_at"])
        _amount_changed(ticket, actor)
        after = summary(ticket)
        audit(
            "charges.closed",
            {"ticket_id": ticket.id, "queue_number": ticket.queue_number, "total": after["total"],
             "total_gross": after["total_gross"], "prices_include_vat": after["prices_include_vat"]},
            actor=actor, target=ticket,
            before={"closed": False, "total": before["total"], "lines": _audit_lines(before["lines"])},
            after={"closed": True, "total": after["total"], "lines": _audit_lines(after["lines"])},
        )
        _publish(ticket, actor)
        return after


def reopen(ticket, actor):
    """Reopen closed charges (ADMINS): the automatic lines are deleted (computed again from the
    list), the manual ones stay. Refused once the oil was delivered (F6), and while an e-invoice
    bills them (wave G, review #2: 409 ``charges_invoiced {einvoice_id, einvoice_status}``, a draft too:
    delete it, or reverse the invoice with a credit note). The lines of an invoice discarded or
    reversed by a certifying credit note keep their text and amounts but no longer name the
    charges deleted here (``charge`` cleared, ids in the audit)."""
    from .einvoicing import drafts as einvoice_drafts  # at call time: the e-invoicing reads the charges from here

    with transaction.atomic():
        ticket = _lock_ticket(ticket)
        list(PartitaCharge.objects.select_for_update().filter(ticket=ticket))
        if ticket.charges_closed_at is None:
            raise ChargesError("Gli addebiti della partita sono già aperti.", code="charges_open")
        # under the ticket's lock: the drafts and generations of its invoices take it too
        invoiced = einvoice_drafts.invoiced_line(ticket.id)
        if invoiced is not None:
            raise ChargesError("Gli addebiti sono in una fattura elettronica: elimina la bozza, o storna la fattura con una "
                               "nota di credito, prima di riaprirli.", code="charges_invoiced",
                               einvoice_id=invoiced.einvoice_id, einvoice_status=invoiced.einvoice.status)
        if OilSettlement.objects.filter(ticket=ticket).exists():
            raise ChargesError("La partita ha una consegna registrata: annulla la consegna prima.", code="has_delivery")
        before = summary(ticket)
        automatic = ticket.charges.filter(is_automatic=True)
        detached = sorted(EInvoiceLine.objects.filter(charge__in=automatic).values_list("id", flat=True))
        if detached:
            EInvoiceLine.objects.filter(pk__in=detached).update(charge=None)
        automatic.delete()
        # the manual lines follow the policy and the items again until the next closing
        ticket.charges.filter(is_automatic=False).update(vat_rate=None, vat_included=None)
        ticket.charges_closed_at = None
        ticket.charges_closed_by = None
        ticket.save(update_fields=["charges_closed_at", "charges_closed_by", "updated_at"])
        _amount_changed(ticket, actor)
        after = summary(ticket)
        payload = {"ticket_id": ticket.id, "queue_number": ticket.queue_number}
        if detached:
            payload["detached_einvoice_line_ids"] = detached
        audit(
            "charges.reopened",
            payload,
            actor=actor, target=ticket,
            before={"closed": True, "total": before["total"], "lines": _audit_lines(before["lines"])},
            after={"closed": False, "total": after["total"], "lines": _audit_lines(after["lines"])},
        )
        _publish(ticket, actor)
        return after


# --- revenue -------------------------------------------------------------------------------


def _computes_lines(items) -> bool:
    """A list whose open partite have lines beyond milling: a milling minimum, or an automatic
    item computed on the kilos."""
    return any(
        item.is_active and (
            (item.kind == PriceListItem.KIND_MILLING and (item.minimum_quantity or item.minimum_amount))
            or (item.auto_apply and item.kind != PriceListItem.KIND_MILLING and item.unit in AUTO_UNITS)
        )
        for item in items
    )


def revenue_partita_lines(date_from, date_to, *, config=None, catalog=None):
    """{customer_id: [line, ...]}: the charge lines of the partite dated in the range (local
    days) other than the base milling line, which the weighings already represent: minimum
    top-ups, automatic items and manual lines. A manual partita (kilos typed by hand, no
    weighing) keeps its milling line too: no weighing represents it. Each line also names its
    partita.

    A fixed number of queries whatever the partite, weighings and lines: the configuration and
    the ``PriceCatalog`` (both reusable by the caller: ``config``, ``catalog``), then the
    partite with their weighings and their lines (each with its item). The list of a partita,
    the default price of a weighing and the lines are computed in memory."""
    config = config or AppConfiguration.get_current()
    catalog = catalog or PriceCatalog()
    computes = {price_list.id for price_list in catalog.lists if _computes_lines(catalog.items(price_list))}
    tickets = (
        QueueTicket.objects.filter(account=QueueTicket.ACCOUNT_THIRD_PARTY)  # H0-1: the mill charges no own partita
        .annotate(first_weighing_at=Min("weighings__occurred_at"))
        .filter(
            Q(first_weighing_at__date__gte=date_from, first_weighing_at__date__lte=date_to)
            | Q(first_weighing_at__isnull=True, created_at__date__gte=date_from, created_at__date__lte=date_to)
        )
        .select_related("customer")
        .prefetch_related("weighings", Prefetch("charges", queryset=PartitaCharge.objects.select_related("item")))
        .order_by("first_weighing_at", "created_at", "id")
    )
    by_customer = {}
    for ticket in tickets:
        charges = list(ticket.charges.all())
        price_list = catalog.on(partita_day(ticket))
        weighed = ticket.first_weighing_at is not None
        if weighed and not charges and (price_list is None or price_list.id not in computes):
            continue  # only the milling line: already in the weighings
        lines = _lines(ticket, price_list, config=config, catalog=catalog)
        for line in lines:
            if line["kind"] == KIND_MILLING_LINE and (weighed or Decimal(line["amount"]) == 0):
                continue  # in the weighings, or a manual partita without kilos yet
            by_customer.setdefault(ticket.customer_id, []).append({
                **line,
                "ticket_id": ticket.id,
                "queue_number": ticket.queue_number,
                "closed": ticket.charges_closed_at is not None,
            })
    return by_customer
