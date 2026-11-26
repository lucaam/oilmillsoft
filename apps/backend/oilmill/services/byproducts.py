"""By-products: the olive pit (nocciolino) in bags, its stock and its sales (ADM-6, wave F;
docs/specs/amministrazione-sian-pacchetti.md §10.3, with the domain opinion of wave F §3,
amministrazione-parere-ondata-f.md, which prevails).

Articles (``ByProduct``, ADMINS): code, name, ``kind`` (only solid by-products that are not
waste: the pit, or another one; sansa and vegetation water have their own SIAN codes and rules
and never come here: an ``other`` article whose name declares them is 400
``kind_not_solid_byproduct``), the weight of a unit (a bag: 3 decimals, fixed once the article has
movements) and its ``classification``. Until an administrator classifies it ``by_product``,
with a note that points to the technical sheet or the opinion (D.Lgs. 152/2006 art. 184-bis,
Allegato X), it is ``unverified``: the sale follows the policy ``byproduct_unverified_sale``
(``warn``: an informative warning; ``confirm``, the default: 409 ``confirmation_required``
with ``byproduct_unverified``, then 201 with ``acknowledge``; ``block``: 409
``product_unverified``). ``waste`` never sells (409 ``product_is_waste``).

Stock: Σ units × direction of the article's movements, never below zero, checked under the
article's lock (409 ``stock_negative {product_id, available_units}``). Movements are immutable:
a mistake is reversed (``reversal``, once: 409 ``already_reversed``; a reversal is never
reversed, 409 ``not_reversible``; the movements of a sale are reversed by voiding the sale, 409
``use_source_action``). The production is the STAFF's; adjustments and reversals follow the
policy ``stock_adjustment_roles`` and need a reason (the views' permissions).

Sale (``record_sale``), paid on the spot (never on credit), in one transaction:
1. the lines, each priced from the ``by_product`` item of the article in the price list in force
   on ``sold_on`` (member or non-member price; a passer-by without a customer pays the
   non-member one): 400 ``price_missing`` without one; the item has its own VAT rate (400
   ``vat_rate_required`` otherwise: ``DEFAULT_VAT_RATE`` is the oil's rate, never the pit's).
   The line follows ``AdminPolicy.price_list_vat_mode`` and keeps its rate, whether its prices
   include it and its gross (review of wave E, C2); the sale's amount is the gross total;
2. the cash limit on the gross (``CASH_LIMIT`` in force on ``sold_on``, 400 ``cash_limit`` at or
   above it) and, for a known customer, the split suspect: the customer's cash payments and
   cash sales within ``cash_split_window_days`` reaching the limit ask a confirmation with a
   note (409 ``confirmation_required`` with ``cash_split_suspect``; D.Lgs. 231/2007 art. 49,
   "anche frazionato");
3. the fiscal document as for the payments: a new one, an existing one or the reason it is still
   to be issued (400 ``fiscal_document_required`` under the policy ``require``); an invoice
   needs the customer (400 ``customer_required_for_invoice``);
4. the ``sale`` movements, under the articles' locks;
5. ``reconciliation.refresh(sale=..., document=...)``: a sale without a document that certifies
   is the item ``SALE_WITHOUT_DOCUMENT`` (``detect_items``), resolved when the document is
   linked (``link_document``).
Voiding (ADMINS, with a reason): ``reversal`` movements for its ``sale`` movements and
``voided_at``; its document stays, and without anything else opens ``DOCUMENT_UNMATCHED``.

Lock order (§1.4): the customer (``credits.lock_customer``, FOR NO KEY UPDATE), the articles by
id, the sale, the fiscal document, the reconciliation items. Every write records its audit with
the actor (ids, the customer number, kg, units, amounts, codes and the reasons: never a name)
and publishes ``byproducts.updated`` with ids only to the ``staff`` group after the commit. The
by-products never enter the SIAN register (an open question for the ICQRF: the pit may be a
movement of sansa). ``sales_report`` gives the kg of pit sold per period, for a manual G*
registration should the ICQRF ask for one.
"""

import re
from datetime import datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import Case, Count, DecimalField, F, IntegerField, Q, Sum, Value, When
from django.db.models.functions import Coalesce, TruncDay, TruncMonth
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from ..models import (
    AdminPolicy,
    ByProduct,
    ByProductMovement,
    ByProductSale,
    ByProductSaleLine,
    Campaign,
    FiscalDocument,
    Payment,
    PriceListItem,
)
from . import credits, pricing, staff_alerts, thresholds
from .audit import record as audit

BM = ByProductMovement
CENT = Decimal("0.01")
GRAM = Decimal("0.001")
ZERO = Decimal("0.00")
MAX_UNITS = 100_000
MAX_UNIT_WEIGHT = Decimal("99999.999")  # ByProduct.unit_weight_kg (8, 3)
MAX_AMOUNT = Decimal("99999999.99")  # ByProductSale.amount (10, 2)
MAX_LINES = 20
REASON_MIN = 10
REASON_MAX = 200
VOID_REASON_MIN = 3  # as the voids of payments and documents
NOTE_MIN = 10
NOTE_MAX = 300
CODE_MAX = 32
NAME_MAX = 80
REFERENCE_MAX = 64

SALE_WITHOUT_DOCUMENT = "SALE_WITHOUT_DOCUMENT"  # services.reconciliation.SALE_WITHOUT_DOCUMENT
UNVERIFIED_WARNING = "byproduct_unverified"
CASH_SPLIT_WARNING = "cash_split_suspect"
EVENT = "byproducts.updated"

# the movements recorded by hand and their direction; the adjustments follow stock_adjustment_roles
MANUAL_KINDS = {BM.KIND_PRODUCTION: BM.DIRECTION_IN, BM.KIND_ADJUSTMENT_IN: BM.DIRECTION_IN,
                BM.KIND_ADJUSTMENT_OUT: BM.DIRECTION_OUT}
ADJUSTMENT_KINDS = (BM.KIND_ADJUSTMENT_IN, BM.KIND_ADJUSTMENT_OUT)
REPORT_GROUPS = ("month", "day")
REPORT_KINDS = ("nocciolino", "other", "all")
# what an article of kind "other" never is (_check_scope): sansa ("sanse"), vegetation water
NOT_SOLID_BYPRODUCT = re.compile(r"\bsans[ae]\b|\bacqu[ae]\s+di\s+vegetazione\b", re.IGNORECASE)


class ByProductError(Exception):
    """A refused by-product operation: HTTP ``status``, a stable ``code`` and ``extra`` data (ids,
    units, kg and amounts as strings). The views answer ``{"detail", "code", **extra}``."""

    def __init__(self, status, code, detail=None, **extra):
        super().__init__(detail or "Operazione sui sottoprodotti non consentita.")
        self.status = status
        self.code = code
        self.extra = extra

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


# --- values -------------------------------------------------------------------------------------


def money(value) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def text(value):
    """An amount or kg as the API string (2 decimals), None as None."""
    return None if value is None else str(money(value))


def weight_text(value):
    return None if value is None else str(Decimal(value).quantize(GRAM, rounding=ROUND_HALF_UP))


def kg_of(units, unit_weight) -> Decimal:
    """The kg of ``units`` units of ``unit_weight`` kg, at the cent (HALF_UP)."""
    return money(Decimal(units) * Decimal(unit_weight))


def _user(actor):
    return actor if getattr(actor, "pk", None) else None


def _id(value):
    """A positive integer id (an int or its digits), else None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value.strip())
    return value if isinstance(value, int) and value > 0 else None


def parse_units(value, field="units") -> int:
    """A whole number of units from 1 to ``MAX_UNITS`` (400 ``invalid_units``)."""
    units = _id(value)
    if units is None or units > MAX_UNITS:
        raise ByProductError(400, "invalid_units", f"Indica un numero intero di sacchi da 1 a {MAX_UNITS}.", field=field)
    return units


def parse_weight(value, field="unit_weight_kg") -> Decimal:
    """A positive weight in kg with at most 3 decimals (400 ``invalid_decimal`` / ``invalid_weight``)."""
    if isinstance(value, bool) or value in (None, ""):
        raise ByProductError(400, "invalid_weight", "Indica il peso di un sacco in kg.", field=field)
    try:
        number = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        raise ByProductError(400, "invalid_decimal", "Peso non valido.", field=field) from None
    if not number.is_finite():
        raise ByProductError(400, "invalid_decimal", "Peso non valido.", field=field)
    try:
        rounded = number.quantize(GRAM, rounding=ROUND_HALF_UP)
    except InvalidOperation:
        raise ByProductError(400, "invalid_weight", "Peso troppo grande.", field=field) from None
    if rounded != number:
        raise ByProductError(400, "invalid_decimal", "Al massimo tre decimali.", field=field)
    if rounded <= 0 or rounded > MAX_UNIT_WEIGHT:
        raise ByProductError(400, "invalid_weight", "Il peso deve essere maggiore di zero.", field=field)
    return rounded


def clean_reason(value, *, required=True, minimum=REASON_MIN, maximum=REASON_MAX, code="reason_required", field="reason"):
    """A free reason of ``minimum`` to ``maximum`` characters after the trim (``""`` when optional
    and empty). The UI says to write no personal data."""
    reason = value.strip() if isinstance(value, str) else ""
    if not reason and not required:
        return ""
    if len(reason) < minimum or len(reason) > maximum:
        raise ByProductError(400, code, f"Indica un motivo da {minimum} a {maximum} caratteri.", field=field,
                             min_length=minimum, max_length=maximum)
    return reason


def parse_moment(value, field="occurred_at"):
    """The moment of a movement: absent → now; a day (``YYYY-MM-DD``: now if it is today, else
    noon of that day, Europe/Rome) or a local moment (ISO 8601). Never in the future (400
    ``invalid_date``)."""
    now = timezone.now()
    if value in (None, ""):
        return now
    raw = value.strip() if isinstance(value, str) else ""
    try:
        if len(raw) == 10:
            day = parse_date(raw)
            moment = None if day is None else (
                now if day == timezone.localdate() else timezone.make_aware(datetime.combine(day, time(12, 0)))
            )
        else:
            moment = parse_datetime(raw)
            if moment is not None and timezone.is_naive(moment):
                moment = timezone.make_aware(moment)
    except ValueError:
        moment = None
    if moment is None:
        raise ByProductError(400, "invalid_date", "Data non valida (AAAA-MM-GG, con l'ora facoltativa).", field=field)
    if moment > now + timedelta(minutes=1):
        raise ByProductError(400, "invalid_date", "La data non può essere futura.", field=field)
    return moment


def _parse_day(value, field, *, default=None):
    """An ISO day, not in the future; ``default`` when absent (400 ``invalid_date``)."""
    try:
        return credits.parse_day(value, field, default=default)
    except credits.CreditError as exc:
        raise ByProductError(exc.status, exc.code, str(exc), **exc.extra) from None


def _publish(actor, **ids):
    staff_alerts.publish(EVENT, actor=actor, **ids)


def _refresh(**subjects):
    from . import reconciliation  # at call time: reconciliation imports this module

    reconciliation.refresh(**subjects)


# --- articles -----------------------------------------------------------------------------------


def stock_annotations():
    """The annotations of an article's stock: ``stock_units`` and ``stock_kg`` (one query for a
    list of articles)."""
    signed_units = Case(When(movements__direction=BM.DIRECTION_OUT, then=-F("movements__units")),
                        default=F("movements__units"), output_field=IntegerField())
    signed_kg = Case(When(movements__direction=BM.DIRECTION_OUT, then=-F("movements__kg")),
                     default=F("movements__kg"), output_field=DecimalField(max_digits=14, decimal_places=2))
    return {
        "stock_units": Coalesce(Sum(signed_units), Value(0), output_field=IntegerField()),
        "stock_kg": Coalesce(Sum(signed_kg), Value(ZERO), output_field=DecimalField(max_digits=14, decimal_places=2)),
        "movements_count": Count("movements", distinct=True),
    }


def products_queryset():
    return ByProduct.objects.select_related("classified_by").annotate(**stock_annotations()).order_by("code")


def balance(product_id) -> tuple[int, Decimal]:
    """``(units, kg)`` in stock of an article now."""
    rows = BM.objects.filter(product_id=product_id).aggregate(
        units=Sum(Case(When(direction=BM.DIRECTION_OUT, then=-F("units")), default=F("units"), output_field=IntegerField())),
        kg=Sum(Case(When(direction=BM.DIRECTION_OUT, then=-F("kg")), default=F("kg"),
                    output_field=DecimalField(max_digits=14, decimal_places=2))),
    )
    return int(rows["units"] or 0), money(rows["kg"] or ZERO)


def lock_products(product_ids):
    """The articles ``product_ids`` locked by increasing id (the stock's lock): ``{id: product}``."""
    ids = sorted({pk for pk in product_ids if pk is not None})
    return {product.id: product for product in ByProduct.objects.select_for_update().filter(pk__in=ids).order_by("id")}


def _locked_product(product_id):
    product = lock_products([product_id]).get(product_id)
    if product is None:
        raise ByProductError(404, "not_found", "Articolo non trovato.")
    return product


def _snapshot(product):
    return {
        "code": product.code, "name": product.name, "kind": product.kind, "unit_weight_kg": weight_text(product.unit_weight_kg),
        "is_active": product.is_active, "classification": product.classification,
    }


def _kind_value(data):
    """The ``kind`` of a body (400 ``invalid_kind``; a list or an object too, never a TypeError)."""
    kind = data.get("kind")
    if not credits.is_choice(kind, ByProduct.KIND_CHOICES):
        raise ByProductError(400, "invalid_kind", "Tipo di sottoprodotto non valido.", field="kind")
    return kind


def _check_scope(name, kind):
    """``other`` is only a solid by-product that is not waste (domain opinion of wave F §3,
    decision 4): a name that declares sansa or vegetation water is refused (400
    ``kind_not_solid_byproduct``), because they have their own SIAN codes and rules. The pit may
    say it comes from the sansa."""
    if kind == ByProduct.KIND_OTHER and NOT_SOLID_BYPRODUCT.search(name or ""):
        raise ByProductError(
            400, "kind_not_solid_byproduct",
            "Sansa e acque di vegetazione non sono sottoprodotti solidi di questo registro: hanno i loro codici SIAN "
            "(G*/TG*) e le loro regole, anche per lo spandimento.",
            field="name",
        )


def _product_text(data, field, maximum, *, required):
    value = data.get(field)
    value = value.strip() if isinstance(value, str) else ""
    if (required and not value) or len(value) > maximum:
        raise ByProductError(400, "invalid_product", f"{field}: da 1 a {maximum} caratteri.", field=field)
    return value


def _classification_values(data, current):
    """``(classification, note)`` of a body that classifies, or None when it does not; any change
    of the classification needs a note of 10 to 300 characters (400
    ``classification_note_required``)."""
    if "classification" not in data:
        if "classification_note" in data:
            raise ByProductError(400, "invalid_product", "La nota accompagna la classificazione.", field="classification_note")
        return None
    value = data.get("classification")
    if not credits.is_choice(value, ByProduct.CLASSIFICATION_CHOICES):
        raise ByProductError(400, "invalid_classification", "Classificazione non valida.", field="classification")
    if value == current:
        return None
    note = clean_reason(data.get("classification_note"), minimum=NOTE_MIN, maximum=NOTE_MAX,
                        code="classification_note_required", field="classification_note")
    return value, note


def _classify(product, classification, note, *, actor, before):
    product.classification = classification
    product.classification_note = note
    product.classified_by = _user(actor)
    product.classified_at = timezone.now()
    product.save(update_fields=["classification", "classification_note", "classified_by", "classified_at"])
    audit("byproduct.classified",
          {"product_id": product.id, "code": product.code, "before": before, "after": classification, "note": note},
          actor=actor, target=product)


def create_product(data, *, actor):
    """A new article (ADMINS): ``{code, name, kind?, unit_weight_kg, is_active?, classification?,
    classification_note?}``. 400 ``code_taken``."""
    data = data if isinstance(data, dict) else {}
    code = _product_text(data, "code", CODE_MAX, required=True).upper()
    name = _product_text(data, "name", NAME_MAX, required=True)
    kind = ByProduct.KIND_NOCCIOLINO if data.get("kind") in (None, "") else _kind_value(data)
    _check_scope(name, kind)
    weight = parse_weight(data.get("unit_weight_kg"))
    is_active = data.get("is_active", True)
    if not isinstance(is_active, bool):
        raise ByProductError(400, "invalid_product", "is_active: vero o falso.", field="is_active")
    classification = _classification_values(data, ByProduct.CLASSIFICATION_UNVERIFIED)
    with transaction.atomic():
        if ByProduct.objects.filter(code__iexact=code).exists():
            raise ByProductError(400, "code_taken", "Esiste già un articolo con questo codice.", field="code")
        try:
            with transaction.atomic():
                product = ByProduct.objects.create(code=code, name=name, kind=kind, unit_weight_kg=weight, is_active=is_active)
        except IntegrityError:
            raise ByProductError(400, "code_taken", "Esiste già un articolo con questo codice.", field="code") from None
        audit("byproduct.product_created", {"product_id": product.id, **_snapshot(product)}, actor=actor, target=product,
              before=None, after=_snapshot(product))
        if classification is not None:
            _classify(product, *classification, actor=actor, before=ByProduct.CLASSIFICATION_UNVERIFIED)
        _publish(actor, product_id=product.id)
    return product


def update_product(product_id, data, *, actor):
    """Change an article (ADMINS): name, kind, active flag, and code and unit weight only while it
    has no movement (409 ``product_in_use``); ``classification`` with its note."""
    data = data if isinstance(data, dict) else {}
    allowed = {"code", "name", "kind", "unit_weight_kg", "is_active", "classification", "classification_note"}
    unknown = sorted(set(data) - allowed)
    if unknown:
        raise ByProductError(400, "invalid_product", f"Campi non modificabili: {', '.join(unknown)}.", fields=unknown)
    with transaction.atomic():
        product = _locked_product(product_id)
        before = _snapshot(product)
        fields = []
        if "name" in data:
            product.name = _product_text(data, "name", NAME_MAX, required=True)
            fields.append("name")
        if "kind" in data:
            product.kind = _kind_value(data)
            fields.append("kind")
        if "name" in data or "kind" in data:
            _check_scope(product.name, product.kind)
        if "is_active" in data:
            if not isinstance(data["is_active"], bool):
                raise ByProductError(400, "invalid_product", "is_active: vero o falso.", field="is_active")
            product.is_active = data["is_active"]
            fields.append("is_active")
        in_use = BM.objects.filter(product=product).exists() or ByProductSaleLine.objects.filter(product=product).exists()
        if "code" in data:
            code = _product_text(data, "code", CODE_MAX, required=True).upper()
            if code != product.code:
                if in_use:
                    raise ByProductError(409, "product_in_use", "L'articolo ha movimenti: il codice non cambia.", field="code")
                if ByProduct.objects.filter(code__iexact=code).exclude(pk=product.pk).exists():
                    raise ByProductError(400, "code_taken", "Esiste già un articolo con questo codice.", field="code")
                product.code = code
                fields.append("code")
        if "unit_weight_kg" in data:
            weight = parse_weight(data.get("unit_weight_kg"))
            if weight != product.unit_weight_kg:
                if in_use:
                    raise ByProductError(409, "product_in_use", "L'articolo ha movimenti: il peso del sacco non cambia.",
                                         field="unit_weight_kg")
                product.unit_weight_kg = weight
                fields.append("unit_weight_kg")
        classification = _classification_values(data, product.classification)
        if fields:
            try:
                with transaction.atomic():
                    product.save(update_fields=fields)
            except IntegrityError:
                raise ByProductError(400, "code_taken", "Esiste già un articolo con questo codice.", field="code") from None
            after = _snapshot(product)
            if after != before:
                audit("byproduct.product_updated",
                      {"product_id": product.id, "fields": sorted(key for key in after if after[key] != before[key])},
                      actor=actor, target=product, before=before, after=after)
        if classification is not None:
            _classify(product, *classification, actor=actor, before=before["classification"])
        if fields or classification is not None:
            _publish(actor, product_id=product.id)
    return product


# --- movements ----------------------------------------------------------------------------------


def _movement_audit(movement, product, **extra):
    return {
        "movement_id": movement.id, "product_id": product.id, "code": product.code, "kind": movement.kind,
        "direction": movement.direction, "units": movement.units, "kg": text(movement.kg),
        "occurred_at": timezone.localtime(movement.occurred_at).isoformat(), "reason": movement.reason,
        "sale_id": movement.sale_id, "reverses_id": movement.reverses_id, **extra,
    }


def _check_stock(product, units):
    available, _kg = balance(product.id)
    if units > available:
        raise ByProductError(409, "stock_negative", f"Giacenza insufficiente di {product.code}: {available} sacchi.",
                             product_id=product.id, available_units=available)


def record_movement(product_id, data, *, actor):
    """A production (STAFF) or an adjustment (policy ``stock_adjustment_roles``, with a reason) of
    an article: ``{kind?, units, reason?, occurred_at?}``. 409 ``stock_negative``,
    ``product_inactive`` (an inactive article only goes out)."""
    data = data if isinstance(data, dict) else {}
    kind = data.get("kind")
    if kind in (None, ""):
        kind = BM.KIND_PRODUCTION
    # a list or an object is a 400, never the TypeError of the dict lookup (security review, BASSO 9)
    if not credits.is_choice(kind, MANUAL_KINDS):
        raise ByProductError(400, "invalid_kind", "Movimento: produzione, rettifica in entrata o in uscita.", field="kind")
    units = parse_units(data.get("units"))
    reason = clean_reason(data.get("reason"), required=kind in ADJUSTMENT_KINDS)
    occurred_at = parse_moment(data.get("occurred_at"))
    direction = MANUAL_KINDS[kind]
    with transaction.atomic():
        product = _locked_product(product_id)
        if not product.is_active and direction == BM.DIRECTION_IN:
            raise ByProductError(409, "product_inactive", "L'articolo non è attivo.", product_id=product.id)
        if direction == BM.DIRECTION_OUT:
            _check_stock(product, units)
        movement = BM.objects.create(
            product=product, kind=kind, direction=direction, units=units, kg=kg_of(units, product.unit_weight_kg),
            occurred_at=occurred_at, reason=reason, created_by=_user(actor),
        )
        audit("byproduct.movement_recorded", _movement_audit(movement, product), actor=actor, target=movement)
        _publish(actor, product_id=product.id, movement_id=movement.id)
    return movement


def _reversal_of(movement, *, reason, actor):
    return BM.objects.create(
        product_id=movement.product_id, kind=BM.KIND_REVERSAL, direction=-movement.direction, units=movement.units,
        kg=movement.kg, occurred_at=timezone.now(), reason=reason, sale_id=movement.sale_id, reverses=movement,
        created_by=_user(actor),
    )


def reverse_movement(movement_id, data, *, actor):
    """Reverse a movement recorded by hand (policy ``stock_adjustment_roles``, with a reason).
    409 ``not_reversible`` (a reversal), ``use_source_action`` (a sale's: void the sale),
    ``already_reversed``, ``stock_negative`` (a production whose bags are gone)."""
    data = data if isinstance(data, dict) else {}
    reason = clean_reason(data.get("reason"))
    with transaction.atomic():
        found = BM.objects.filter(pk=movement_id).values_list("product_id", flat=True).first()
        if found is None:
            raise ByProductError(404, "not_found", "Movimento non trovato.")
        product = _locked_product(found)  # the stock's lock first, then the movement
        movement = BM.objects.select_for_update().get(pk=movement_id)
        if movement.kind == BM.KIND_REVERSAL:
            raise ByProductError(409, "not_reversible", "Uno storno non si storna: registra un nuovo movimento.",
                                 movement_id=movement.id)
        if movement.kind == BM.KIND_SALE:
            raise ByProductError(409, "use_source_action", "I movimenti di una vendita si stornano stornando la vendita.",
                                 movement_id=movement.id, action="void_sale", sale_id=movement.sale_id)
        if BM.objects.filter(reverses=movement).exists():
            raise ByProductError(409, "already_reversed", "Il movimento è già stato stornato.", movement_id=movement.id)
        if movement.direction == BM.DIRECTION_IN:
            _check_stock(product, movement.units)
        try:
            with transaction.atomic():
                reversal = _reversal_of(movement, reason=reason, actor=actor)
        except IntegrityError:
            raise ByProductError(409, "already_reversed", "Il movimento è già stato stornato.", movement_id=movement.id) from None
        audit("byproduct.movement_recorded", _movement_audit(reversal, product), actor=actor, target=reversal)
        _publish(actor, product_id=product.id, movement_id=reversal.id)
    return reversal


# --- prices -------------------------------------------------------------------------------------


def _vat_included(policy=None) -> bool:
    policy = policy or AdminPolicy.get_current()
    return policy.price_list_vat_mode != AdminPolicy.VAT_EXCLUDED


def quote(product, customer, day, *, included=None):
    """The price of ``product`` for ``customer`` (None: a passer-by, the non-member price) on
    ``day``: ``{"item", "price_list", "unit_price", "vat_rate", "vat_included", "member"}``.
    400 ``price_missing`` without an active ``by_product`` item of the article in the list in
    force; 400 ``vat_rate_required`` when the item has no rate of its own (never the oil's
    ``DEFAULT_VAT_RATE``)."""
    price_list = pricing.applicable_price_list(day)
    item = None
    if price_list is not None:
        item = (PriceListItem.objects.filter(price_list=price_list, kind=PriceListItem.KIND_BY_PRODUCT, by_product=product,
                                             is_active=True).order_by("position", "id").first())
    if item is None:
        raise ByProductError(400, "price_missing", f"Nessun prezzo di listino per {product.code} al {day.isoformat()}.",
                             product_id=product.id, date=day.isoformat())
    if item.vat_rate is None:
        raise ByProductError(400, "vat_rate_required", f"La voce {item.code} del listino non ha l'aliquota IVA.",
                             product_id=product.id, item_id=item.id)
    return {
        "item": item,
        "price_list": price_list,
        "unit_price": pricing.item_price(item, customer),
        "vat_rate": pricing.rate_value(item.vat_rate),
        "vat_included": _vat_included() if included is None else included,
        "member": bool(customer is not None and customer.is_member),
    }


def line_amounts(price, units):
    """``(amount, gross, vat)`` of ``units`` at a quote: the amount at the cent (HALF_UP), in the
    list's terms; the gross and the VAT from the line's rate (``pricing.vat_of``)."""
    amount = money(Decimal(units) * price["unit_price"])
    gross, vat = pricing.vat_of(amount, price["vat_rate"], price["vat_included"])
    return amount, money(gross), money(vat)


# --- sales --------------------------------------------------------------------------------------


def _parse_lines(raw):
    """``[(product_id, units)]`` of the body's ``lines`` (1 to MAX_LINES, an article once)."""
    if not isinstance(raw, list) or not raw or len(raw) > MAX_LINES:
        raise ByProductError(400, "invalid_lines", f"Indica da 1 a {MAX_LINES} righe (articolo e sacchi).", field="lines")
    lines = []
    for entry in raw:
        if not isinstance(entry, dict):
            raise ByProductError(400, "invalid_lines", "Riga non valida.", field="lines")
        product_id = _id(entry.get("product_id"))
        if product_id is None:
            raise ByProductError(400, "invalid_product", "Riga senza articolo.", field="lines.product_id")
        lines.append((product_id, parse_units(entry.get("units"), "lines.units")))
    if len({product_id for product_id, _ in lines}) != len(lines):
        raise ByProductError(400, "invalid_lines", "Un articolo compare due volte.", field="lines")
    return lines


def _document_choice(data):
    """``("new", fields)``, ``("existing", id)``, ``("pending", reason)`` or ``(None, None)``: the
    rule of the payments (services.credits)."""
    try:
        return credits._document_choice(data)
    except credits.CreditError as exc:
        raise ByProductError(exc.status, exc.code, str(exc), **exc.extra) from None


def _existing_document(document_id, customer):
    """An existing document for a sale of ``customer`` (None: a passer-by), locked: not voided, of
    the same customer or of nobody, never an invoice without a customer."""
    document = FiscalDocument.objects.select_for_update().filter(pk=document_id).first()
    if document is None:
        raise ByProductError(400, "document_not_found", "Documento fiscale non trovato.", document_id=document_id)
    if document.voided_at is not None:
        raise ByProductError(409, "document_voided", "Il documento è stornato.", document_id=document.id)
    if document.customer_id is not None and (customer is None or document.customer_id != customer.id):
        raise ByProductError(400, "document_customer_mismatch", "Il documento è di un altro cliente.", document_id=document.id)
    if document.kind == FiscalDocument.KIND_INVOICE and customer is None:
        raise _customer_required()
    if not credits.linkable(document):
        raise ByProductError(409, "document_not_linkable",
                             "Il documento è una rettifica o un'autofattura: non certifica vendite.", document_id=document.id)
    return document


def _customer_required():
    return ByProductError(400, "customer_required_for_invoice", "Una fattura richiede il cliente: indicalo nella vendita.",
                          field="customer_id")


def _new_document(fields, *, customer, amount, actor, cause):
    if fields["kind"] == FiscalDocument.KIND_INVOICE and customer is None:
        raise _customer_required()
    if fields["amount"] is None:
        fields = {**fields, "amount": amount}
    try:
        return credits._create_document(fields, customer=customer, actor=actor, cause=cause)
    except credits.CreditError as exc:
        raise ByProductError(exc.status, exc.code, str(exc), **exc.extra) from None


def _cash_limit(day) -> Decimal:
    try:
        return money(thresholds.value(thresholds.CASH_LIMIT, on=day))
    except thresholds.ThresholdMissing as exc:
        raise ByProductError(409, "threshold_missing", str(exc), threshold=thresholds.CASH_LIMIT) from None


def _acknowledged(data):
    raw = data.get("acknowledge") or []
    return {code for code in raw if isinstance(code, str)} if isinstance(raw, list) else set()


def _optional_text(data, field, maximum):
    value = data.get(field)
    value = value.strip() if isinstance(value, str) else ""
    if len(value) > maximum:
        raise ByProductError(400, f"invalid_{field}", f"{field}: al massimo {maximum} caratteri.", field=field)
    return value


def record_sale(data, *, actor):
    """A sale paid on the spot (POST /byproducts/sales/): ``{customer_id?, lines: [{product_id,
    units}], method, sold_on?, reference?, notes?, fiscal_document? | fiscal_document_id? |
    document_pending_reason?, acknowledge?}``. Returns ``(sale, warnings)``."""
    data = data if isinstance(data, dict) else {}
    customer_id = None
    if data.get("customer_id") not in (None, ""):
        customer_id = _id(data.get("customer_id"))
        if customer_id is None:
            raise ByProductError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
    method = data.get("method")
    if not credits.is_choice(method, ByProductSale.METHOD_CHOICES):
        raise ByProductError(400, "invalid_method", "Metodo di pagamento non valido.", field="method")
    lines = _parse_lines(data.get("lines"))
    sold_on = _parse_day(data.get("sold_on"), "sold_on", default=timezone.localdate())
    reference = _optional_text(data, "reference", REFERENCE_MAX)
    notes = _optional_text(data, "notes", 2000)
    acknowledge = _acknowledged(data)
    choice, document_value = _document_choice(data)
    if choice == "new" and document_value["kind"] == FiscalDocument.KIND_INVOICE and customer_id is None:
        raise _customer_required()

    with transaction.atomic():
        # lock order §1.4: the customer FOR NO KEY UPDATE (its cash in the window, as the payments;
        # never FOR UPDATE: credits.void_document holds the document this sale waits for and takes
        # the customer FOR KEY SHARE at its commit, for the reconciliation item it opens), the
        # articles by id (their stock), then the document and the reconciliation items
        customer = None
        if customer_id is not None:
            customer = credits.lock_customer(customer_id)
            if customer is None:
                raise ByProductError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
        products = lock_products([product_id for product_id, _ in lines])
        policy = AdminPolicy.get_current()
        included = policy.price_list_vat_mode != AdminPolicy.VAT_EXCLUDED
        to_confirm, informative = [], []
        priced = []
        for product_id, units in lines:
            product = products.get(product_id)
            if product is None:
                raise ByProductError(400, "invalid_product", "Articolo non trovato.", field="lines.product_id",
                                     product_id=product_id)
            if not product.is_active:
                raise ByProductError(409, "product_inactive", f"L'articolo {product.code} non è attivo.", product_id=product.id)
            if product.classification == ByProduct.CLASSIFICATION_WASTE:
                raise ByProductError(409, "product_is_waste", f"{product.code} è classificato come rifiuto: non si vende.",
                                     product_id=product.id)
            if product.classification == ByProduct.CLASSIFICATION_UNVERIFIED:
                if policy.byproduct_unverified_sale == AdminPolicy.BYPRODUCT_SALE_BLOCK:
                    raise ByProductError(409, "product_unverified",
                                         f"{product.code} non è verificato come sottoprodotto (art. 184-bis): vendita bloccata.",
                                         product_id=product.id)
                warning = {"code": UNVERIFIED_WARNING, "severity": "warning", "product_id": product.id}
                if policy.byproduct_unverified_sale == AdminPolicy.BYPRODUCT_SALE_CONFIRM:
                    to_confirm.append(warning)
                else:
                    informative.append(warning)
            price = quote(product, customer, sold_on, included=included)
            amount, gross, _vat = line_amounts(price, units)
            priced.append((product, units, price, amount, gross))
        total = money(sum((gross for *_rest, gross in priced), ZERO))
        if total <= 0 or total > MAX_AMOUNT:
            raise ByProductError(400, "invalid_amount", "L'importo della vendita deve essere maggiore di zero.",
                                 amount=text(total))
        limit = None
        if method == Payment.METHOD_CASH:
            limit = _cash_limit(sold_on)
            if total >= limit:
                raise ByProductError(400, "cash_limit", f"Pagamento in contanti non ammesso da {limit} € in su.",
                                     limit=text(limit), amount=text(total))
        if choice is None and policy.payment_document_policy == AdminPolicy.DOCUMENT_REQUIRE:
            raise ByProductError(400, "fiscal_document_required",
                                 "Indica il documento fiscale della vendita, oppure il motivo per cui è ancora da emettere.")
        document = _existing_document(document_value, customer) if choice == "existing" else None
        for product, units, *_rest in priced:
            _check_stock(product, units)
        if limit is not None and customer is not None:
            window = policy.cash_split_window_days
            # one window with the payments (credits.cash_in_window): a payment counts the sales too
            cumulated = money(credits.cash_in_window(customer, sold_on, window) + total)
            if cumulated >= limit:
                to_confirm.append({"code": CASH_SPLIT_WARNING, "severity": "warning", "total": text(cumulated),
                                   "limit": text(limit), "window_days": window})
        if any(warning["code"] not in acknowledge for warning in to_confirm):
            raise ByProductError(409, "confirmation_required", "La vendita richiede una conferma.", warnings=to_confirm)
        if any(warning["code"] == CASH_SPLIT_WARNING for warning in to_confirm) and not notes:
            raise ByProductError(400, "note_required", "Per confermare scrivi una nota.", field="notes")

        if choice == "new":
            document = _new_document(document_value, customer=customer, amount=total, actor=actor, cause="byproduct_sale")
        sale = ByProductSale.objects.create(
            campaign=Campaign.for_date(sold_on), sold_on=sold_on, customer=customer, method=method, amount=total,
            reference=reference, fiscal_document=document, notes=notes,
            document_pending_reason=document_value if choice == "pending" else "", created_by=_user(actor),
        )
        moment = timezone.now() if sold_on == timezone.localdate() else timezone.make_aware(datetime.combine(sold_on, time(12, 0)))
        audit_lines = []
        for product, units, price, amount, gross in priced:
            line = ByProductSaleLine.objects.create(
                sale=sale, product=product, units=units, unit_price=price["unit_price"], amount=amount,
                vat_rate=price["vat_rate"], vat_included=price["vat_included"], amount_gross=gross,
                price_list_item=price["item"],
            )
            movement = BM.objects.create(
                product=product, kind=BM.KIND_SALE, direction=BM.DIRECTION_OUT, units=units,
                kg=kg_of(units, product.unit_weight_kg), occurred_at=moment, sale=sale, created_by=_user(actor),
            )
            audit_lines.append({
                "line_id": line.id, "product_id": product.id, "code": product.code, "units": units, "kg": text(movement.kg),
                "unit_price": str(line.unit_price), "amount": text(amount), "vat_rate": str(line.vat_rate),
                "vat_included": line.vat_included, "amount_gross": text(gross), "price_list_item_id": price["item"].id,
                "movement_id": movement.id,
            })
        acknowledged = sorted({warning["code"] for warning in to_confirm})
        audit("byproduct.sale_recorded", {
            "sale_id": sale.id, "customer_number": customer.customer_number if customer else None, "amount": text(total),
            "method": method, "sold_on": sold_on.isoformat(), "campaign_id": sale.campaign_id,
            "fiscal_document_id": document.id if document else None, "document_pending": document is None,
            "acknowledged": acknowledged, "lines": audit_lines,
        }, actor=actor, target=sale)
        _refresh(sale=sale, document=document)
        _publish(actor, sale_id=sale.id, product_ids=sorted(products))

    warnings = informative + [{**warning, "severity": "info", "acknowledged": True} for warning in to_confirm]
    if document is None or not document.certifies:
        warnings.append({"code": SALE_WITHOUT_DOCUMENT, "severity": "warning"})
    return sale, warnings


def record_counter_sale(retail_sale, lines, *, document, actor):
    """Wave H (WH-R, docs/specs/parere-ondata-h.md §5.2 point 1): the by-product lines of a counter sale
    confirmed (services.retail, which holds the customer, the counter sale and these articles' locks):
    one ``ByProductSale`` linked to it (``retail_sale``), at the prices frozen in the counter's lines,
    with the counter's commercial document (``document``; None: to be issued, the counter's
    ``RETAIL_WITHOUT_RT_DOCUMENT`` covers it), its ``sale`` movements under the articles' stock (409
    ``stock_negative``). The method is the counter's split: cash or the POS when the sale is paid with
    one of them only, else ``other``. The sale."""
    products = lock_products([line.byproduct_id for line in lines])
    for line in lines:
        _check_stock(products[line.byproduct_id], line.units)
    if retail_sale.amount_electronic == 0 and retail_sale.amount_not_collected == 0:
        method = Payment.METHOD_CASH
    elif retail_sale.amount_cash == 0 and retail_sale.amount_not_collected == 0:
        method = Payment.METHOD_POS
    else:
        method = Payment.METHOD_OTHER
    total = money(sum((line.amount_gross for line in lines), ZERO))
    sold_on = retail_sale.sold_on
    sale = ByProductSale.objects.create(
        campaign=Campaign.for_date(sold_on), sold_on=sold_on, customer=retail_sale.customer, method=method, amount=total,
        fiscal_document=document, retail_sale=retail_sale, created_by=_user(actor),
        document_pending_reason="" if document is not None else f"Documento commerciale della vendita al banco n. {retail_sale.id} da emettere",
    )
    moment = timezone.now() if sold_on == timezone.localdate() else timezone.make_aware(datetime.combine(sold_on, time(12, 0)))
    audit_lines = []
    for line in lines:
        product = products[line.byproduct_id]
        sale_line = ByProductSaleLine.objects.create(
            sale=sale, product=product, units=line.units, unit_price=line.unit_price, amount=line.amount, vat_rate=line.vat_rate,
            vat_included=line.vat_included, amount_gross=line.amount_gross, price_list_item=line.price_list_item,
        )
        movement = BM.objects.create(product=product, kind=BM.KIND_SALE, direction=BM.DIRECTION_OUT, units=line.units,
                                     kg=kg_of(line.units, product.unit_weight_kg), occurred_at=moment, sale=sale, created_by=_user(actor))
        audit_lines.append({"line_id": sale_line.id, "product_id": product.id, "code": product.code, "units": line.units,
                            "kg": text(movement.kg), "amount_gross": text(line.amount_gross), "movement_id": movement.id})
    audit("byproduct.sale_recorded", {
        "sale_id": sale.id, "customer_number": retail_sale.customer.customer_number if retail_sale.customer_id else None,
        "amount": text(total), "method": method, "sold_on": sold_on.isoformat(), "campaign_id": sale.campaign_id,
        "fiscal_document_id": document.id if document else None, "document_pending": document is None,
        "retail_sale_id": retail_sale.id, "lines": audit_lines,
    }, actor=actor, target=sale)
    _publish(actor, sale_id=sale.id, product_ids=sorted(products))
    return sale


def _locked_sale(sale_id):
    sale = ByProductSale.objects.select_for_update(of=("self",)).select_related("customer", "fiscal_document").filter(
        pk=sale_id).first()
    if sale is None:
        raise ByProductError(404, "not_found", "Vendita non trovata.")
    return sale


def link_document(sale_id, data, *, actor):
    """The fiscal document of a sale issued later (``{fiscal_document_id}`` or ``{fiscal_document:
    {...}}``): 409 ``sale_voided``, ``sale_has_document``; the reconciliation item resolves."""
    data = data if isinstance(data, dict) else {}
    choice, value = _document_choice({"fiscal_document": data.get("fiscal_document"),
                                      "fiscal_document_id": data.get("fiscal_document_id")})
    if choice is None:
        raise ByProductError(400, "fiscal_document_required", "Indica il documento fiscale da collegare.")
    with transaction.atomic():
        sale = _locked_sale(sale_id)
        if sale.voided_at is not None:
            raise ByProductError(409, "sale_voided", "La vendita è stornata.", sale_id=sale.id)
        if sale.fiscal_document is not None and sale.fiscal_document.voided_at is None:
            raise ByProductError(409, "sale_has_document", "La vendita ha già un documento fiscale.",
                                 document_id=sale.fiscal_document_id)
        customer = sale.customer
        if choice == "new":
            document = _new_document(value, customer=customer, amount=sale.amount, actor=actor, cause="byproduct_sale_link")
        else:
            document = _existing_document(value, customer)
        previous = sale.fiscal_document_id
        sale.fiscal_document = document
        sale.save(update_fields=["fiscal_document"])
        audit("byproduct.document_linked", {
            "sale_id": sale.id, "document_id": document.id, "previous_document_id": previous, "kind": document.kind,
            "customer_number": customer.customer_number if customer else None,
        }, actor=actor, target=sale)
        _refresh(sale=sale, document=document)
        _publish(actor, sale_id=sale.id)
    return sale


def void_sale(sale_id, data, *, actor):
    """Void a sale (ADMINS, ``{reason}``): its ``sale`` movements are reversed (the bags come back),
    the document stays (``DOCUMENT_UNMATCHED`` if it has nothing else). 409 ``sale_voided``."""
    data = data if isinstance(data, dict) else {}
    reason = clean_reason(data.get("reason"), minimum=VOID_REASON_MIN)
    with transaction.atomic():
        if not ByProductSale.objects.filter(pk=sale_id).exists():
            raise ByProductError(404, "not_found", "Vendita non trovata.")
        products = lock_products(ByProductSaleLine.objects.filter(sale_id=sale_id).values_list("product_id", flat=True))
        sale = _locked_sale(sale_id)
        if sale.voided_at is not None:
            raise ByProductError(409, "sale_voided", "La vendita è già stornata.", sale_id=sale.id)
        movements = list(BM.objects.select_for_update().filter(sale=sale, kind=BM.KIND_SALE).order_by("id"))
        reversed_ids = set(BM.objects.filter(reverses__in=movements).values_list("reverses_id", flat=True))
        reversals = [_reversal_of(movement, reason=reason, actor=actor) for movement in movements
                     if movement.id not in reversed_ids]
        sale.voided_at = timezone.now()
        sale.voided_by = _user(actor)
        sale.void_reason = reason
        sale.save(update_fields=["voided_at", "voided_by", "void_reason"])
        audit("byproduct.sale_voided", {
            "sale_id": sale.id, "customer_number": sale.customer.customer_number if sale.customer else None,
            "amount": text(sale.amount), "method": sale.method, "fiscal_document_id": sale.fiscal_document_id,
            "reversal_ids": [reversal.id for reversal in reversals], "reason": reason,
        }, actor=actor, target=sale)
        _refresh(sale=sale, document=sale.fiscal_document)
        _publish(actor, sale_id=sale.id, product_ids=sorted(products))
    return sale


# --- reconciliation (§1.5) ----------------------------------------------------------------------


def _cause(document_id, voided_at):
    if document_id is None:
        return "no_document"
    return "document_voided" if voided_at is not None else "document_unconfirmed"


def detect_items(sale_ids=None) -> list:
    """The reconciliation provider of the sales (services.reconciliation): ``SALE_WITHOUT_DOCUMENT``
    for every sale not voided without a document that certifies (none, voided, or an ``other``
    one still to be confirmed). ``sale_ids``: only those sales (``refresh(sale=...)``, the sale
    and the other sales of its document); None: all of them (the nightly scan). ``details``: ids,
    the amount, the method and the cause."""
    # wave H (WH-R): a sale of the counter has the counter's item (RETAIL_WITHOUT_RT_DOCUMENT)
    sales = ByProductSale.objects.filter(voided_at__isnull=True, retail_sale__isnull=True)
    if sale_ids is not None:
        sales = sales.filter(pk__in=list(sale_ids))
    rows = sales.filter(
        Q(fiscal_document__isnull=True) | ~FiscalDocument.certifying_q("fiscal_document__")
    ).values_list("id", "customer_id", "campaign_id", "amount", "method", "fiscal_document_id", "fiscal_document__voided_at")
    return [
        {"code": SALE_WITHOUT_DOCUMENT, "subject": ("sale", pk), "customer_id": customer_id, "campaign_id": campaign_id,
         "details": {"sale_id": pk, "amount": text(amount), "method": method, "cause": _cause(document_id, voided_at)}}
        for pk, customer_id, campaign_id, amount, method, document_id, voided_at in rows
    ]


# --- the periodic report ------------------------------------------------------------------------


def report_bounds(date_from=None, date_to=None):
    """The default period of the report: the current campaign up to today."""
    today = timezone.localdate()
    campaign = Campaign.for_date(today)
    start = date_from or campaign.start_date
    end = date_to or min(campaign.end_date, today)
    if end < start:
        raise ByProductError(400, "invalid_period", "La data finale precede quella iniziale.", field="date_to")
    return start, end


def sales_report(date_from, date_to, *, group="month", kind=ByProduct.KIND_NOCCIOLINO):
    """The units and kg sold (sales not voided, by ``sold_on``) per period (``month`` or ``day``)
    and article, with the gross amounts: ``{"rows": [...], "totals": {...}}``."""
    if group not in REPORT_GROUPS:
        raise ByProductError(400, "invalid_parameter", "Raggruppamento: month o day.", field="group")
    if kind not in REPORT_KINDS:
        raise ByProductError(400, "invalid_parameter", "Tipo: nocciolino, other o all.", field="kind")
    trunc = TruncMonth if group == "month" else TruncDay
    movements = BM.objects.filter(kind=BM.KIND_SALE, sale__voided_at__isnull=True, sale__sold_on__gte=date_from,
                                  sale__sold_on__lte=date_to)
    lines = ByProductSaleLine.objects.filter(sale__voided_at__isnull=True, sale__sold_on__gte=date_from,
                                             sale__sold_on__lte=date_to)
    if kind != "all":
        movements = movements.filter(product__kind=kind)
        lines = lines.filter(product__kind=kind)
    kg_rows = movements.annotate(period=trunc("sale__sold_on")).values("period", "product_id").annotate(
        units=Sum("units"), kg=Sum("kg"))
    amount_rows = lines.annotate(period=trunc("sale__sold_on")).values(
        "period", "product_id", "product__code", "product__name").annotate(
        amount_gross=Sum("amount_gross"), sales=Count("sale", distinct=True))
    kg_of_row = {(row["period"], row["product_id"]): row for row in kg_rows}
    rows = []
    for row in sorted(amount_rows, key=lambda item: (item["period"], item["product__code"])):
        moved = kg_of_row.get((row["period"], row["product_id"]), {})
        period = row["period"]
        rows.append({
            "period": period.strftime("%Y-%m" if group == "month" else "%Y-%m-%d"),
            "product_id": row["product_id"], "code": row["product__code"], "name": row["product__name"],
            "sales_count": row["sales"], "units": int(moved.get("units") or 0), "kg": text(moved.get("kg") or ZERO),
            "amount_gross": text(row["amount_gross"]),
        })
    return {
        "date_from": date_from.isoformat(), "date_to": date_to.isoformat(), "group": group, "kind": kind, "rows": rows,
        "totals": {
            "units": sum(row["units"] for row in rows),
            "kg": text(sum((Decimal(row["kg"]) for row in rows), ZERO)),
            "amount_gross": text(sum((Decimal(row["amount_gross"]) for row in rows), ZERO)),
            "sales_count": lines.values("sale").distinct().count(),
        },
    }
