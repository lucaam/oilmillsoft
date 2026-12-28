"""Revenue and volumes from validated weighings: one source for the revenue page, the
dashboard and the statistics (they used to compute the same numbers in different ways).

- Days are local days (Europe/Rome): ``occurred_at__date`` uses the current time zone.
- Decimal end to end; the API returns decimal strings (``src/lib/format.js`` formats them).
- Amounts are rounded per weighing line, as on an invoice; totals are the sum of the lines.
"""

from collections import defaultdict
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum

from ..models import AppConfiguration, Customer, PriceListItem, QueueTicket, Weighing
from .audit import record as audit
from .common import quantize

GRAM = Decimal("0.001")


def validated_weighings(date_from, date_to):
    return Weighing.objects.filter(is_validated=True, occurred_at__date__gte=date_from, occurred_at__date__lte=date_to)


def default_price(customer, config=None):
    config = config or AppConfiguration.get_current()
    return config.member_price_per_kg if customer is not None and customer.is_member else config.non_member_price_per_kg


def revenue_by_customer(date_from, date_to, *, config=None, catalog=None):
    """Rows per customer with their weighing lines, highest amount first. A row's
    ``price_per_kg`` is the price applied to all its lines, or None with ``mixed_prices``.
    ``partita_lines`` (F3): the charge lines of the customer's partite dated in the range other
    than the base milling line (minimum top-up, automatic and manual services), included in
    ``amount_due``; a customer with partita lines and no weighing in the range has a row too.

    The queries are a fixed set, never one per customer, weighing or partita: the
    configuration, the weighings, the price lists (``pricing.PriceCatalog``) and the partite
    with their weighings and lines, plus the customers with partita lines only. ``config`` and
    ``catalog``: already read by a caller that computes several ranges (statistics)."""
    from .pricing import PriceCatalog, revenue_partita_lines

    config = config or AppConfiguration.get_current()
    catalog = catalog or PriceCatalog()
    lines_by_customer = defaultdict(list)
    # wave H (H0-2): the olives the mill buys are no milling revenue
    for weighing in (validated_weighings(date_from, date_to).filter(account=Weighing.ACCOUNT_THIRD_PARTY)
                     .select_related("customer").order_by("occurred_at", "id")):
        lines_by_customer[weighing.customer_id].append(weighing)
    partita_lines = revenue_partita_lines(date_from, date_to, config=config, catalog=catalog)
    customers = {customer_id: weighings[0].customer for customer_id, weighings in lines_by_customer.items()}
    missing = [customer_id for customer_id in partita_lines if customer_id not in customers]
    customers.update(Customer.objects.in_bulk(missing))

    rows = []
    for customer_id in list(lines_by_customer) + missing:
        weighings = lines_by_customer.get(customer_id, [])
        customer = customers.get(customer_id)
        fallback = default_price(customer, config)
        lines = []
        prices = []
        for weighing in weighings:
            price = weighing.applied_price_per_kg
            if price is None:  # as the charges value it: the list of its day, else the configuration
                price = _listed_price(weighing, customer, catalog) or fallback
            prices.append(price)
            amount = quantize(weighing.net_kg * price)
            lines.append({
                "id": weighing.id,
                "occurred_at": weighing.occurred_at.isoformat(),
                "net_kg": str(weighing.net_kg),
                "price_per_kg": str(price),
                "amount": str(amount),
                "estimated_price": str(amount),  # former name, kept for older clients
            })
        extra = partita_lines.get(customer_id, [])
        amount_due = sum((Decimal(line["amount"]) for line in lines + extra), Decimal("0"))
        rows.append({
            "customer_id": customer_id,
            "customer_number": customer.customer_number if customer else None,
            "customer_name": customer.full_name if customer else None,
            "total_kg": str(sum((w.net_kg for w in weighings), Decimal("0")).quantize(GRAM)),
            # the price applied to every weighing of the period; null with mixed_prices when
            # they differ (it used to be the customer's default price, not the billed one)
            "price_per_kg": str(prices[0]) if len(set(prices)) == 1 else None,
            "mixed_prices": len(set(prices)) > 1,
            "amount_due": str(amount_due),
            "weighings": lines,
            "partita_lines": extra,
        })
    rows.sort(key=lambda row: Decimal(row["amount_due"]), reverse=True)
    return rows


def _listed_price(weighing, customer, catalog):
    """The milling price per kg of the list in force on the day of ``weighing`` (None without one)."""
    from .pricing import price_per_kg
    from .weighings import price_day

    price_list = catalog.on(price_day(weighing))
    item = next((item for item in catalog.items(price_list) if item.kind == PriceListItem.KIND_MILLING and item.is_active), None)
    return price_per_kg(item, customer) if item is not None else None


def totals(rows):
    return {
        "customers": len(rows),
        "total_kg": str(sum((Decimal(row["total_kg"]) for row in rows), Decimal("0"))),
        "amount_due": str(sum((Decimal(row["amount_due"]) for row in rows), Decimal("0"))),
    }


def kg_by_day(date_from, date_to):
    """{date: Decimal kg} of validated weighings per local day (dashboard and statistics)."""
    from django.db.models.functions import TruncDate

    rows = (
        validated_weighings(date_from, date_to)
        .annotate(day=TruncDate("occurred_at"))
        .values("day")
        .annotate(kg=Sum("net_kg"))
    )
    return {row["day"]: row["kg"] or Decimal("0") for row in rows}


def reprice(customer_id, price, date_from, date_to, *, actor):
    """Apply ``price`` (€/kg) to the customer's validated weighings in the range. Validated
    weighings are billed: services.weighings.edit lets administrators only, and audits each
    line before/after; one summary event records the repricing.

    All or nothing: a weighing of a partita with closed charges (F3, a snapshot of its prices)
    is never repriced, so the whole repricing is refused with 409 ``charges_closed`` and the
    ``weighing_ids`` and ``queue_ticket_ids`` concerned; an administrator reopens the charges
    first. The weighings are locked first, then each edit locks its partita (the lock order
    of pricing.close): a closing that slips in between still refuses the edit, and the
    transaction rolls back."""
    from .weighings import LifecycleError, edit

    customer = Customer.objects.get(pk=customer_id)
    with transaction.atomic():
        locked = list(
            validated_weighings(date_from, date_to).filter(customer=customer)
            .select_for_update(of=("self",)).order_by("id").values_list("id", "queue_ticket_id")
        )
        ids = [weighing_id for weighing_id, _ticket_id in locked]
        tickets = {ticket_id for _weighing_id, ticket_id in locked if ticket_id is not None}
        closed = set(QueueTicket.objects.filter(pk__in=tickets, charges_closed_at__isnull=False).values_list("id", flat=True))
        if closed:
            raise LifecycleError(
                "Alcune pesate sono in partite con addebiti chiusi: un amministratore deve riaprirli prima di cambiare il prezzo.",
                409, code="charges_closed",
                weighing_ids=[weighing_id for weighing_id, ticket_id in locked if ticket_id in closed],
                queue_ticket_ids=sorted(closed),
            )
        for weighing_id in ids:
            edit(weighing_id, {"applied_price_per_kg": price}, actor=actor)
        audit(
            "revenue.repriced",
            {"customer_number": customer.customer_number, "price_per_kg": str(price),
             "date_from": date_from.isoformat(), "date_to": date_to.isoformat(), "weighing_ids": ids},
            actor=actor,
            target=customer,
        )
    return ids
