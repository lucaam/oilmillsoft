"""Prices of the mill's services and the charges of a partita (F3,
docs/specs/fase-2-funzioni-competitor.md).

WP0-BE seam: ``default_milling_price`` keeps today's behaviour (the member / non-member
price per kg of AppConfiguration). WP-LIST completes this module (owner decision C-1: the
price list becomes the source of the milling price):

- ``applicable_price_list(day)``: the list with the latest ``valid_from`` not after ``day``;
- ``default_milling_price(customer, day)``: the active milling item of that list (a price per
  quintal divided by 100, 4 decimals), member or non-member; AppConfiguration without a list;
- ``summary(ticket) -> {lines, total, closed}``, ``close(ticket, actor)`` (idempotent) and
  ``reopen(ticket, actor)``.

The signatures are shared contracts (§5.5): changing them needs a foundation request.
"""

from decimal import Decimal

from ..models import AppConfiguration

PRICE_STEP = Decimal("0.0001")  # €/unit: Weighing.applied_price_per_kg and PriceListItem prices


def default_milling_price(customer, day=None, *, config=None) -> Decimal:
    """Milling price per kg for ``customer``'s delivery of ``day`` (its local date), applied at
    validation and on manual weighings. Today: AppConfiguration's member or non-member price."""
    config = config or AppConfiguration.get_current()
    price = config.member_price_per_kg if customer is not None and customer.is_member else config.non_member_price_per_kg
    return Decimal(price or 0).quantize(PRICE_STEP)
