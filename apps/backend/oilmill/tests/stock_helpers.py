"""Shared helpers of the F6+ADM-2 tests (test_stock, test_molenda, test_tanks_api,
test_destination): clients per role, the partita of the acceptance criteria (275.00 kg of a
non-member, 41.25 L = 37.79 kg at 0.9160) and the price list with its molenda (10 %, 9.00 €/kg;
milling 0.20 €/kg for non-members, i.e. 55.00 €)."""

import json
from decimal import Decimal

from django.utils import timezone

from oilmill.models import Campaign, MillingBatch, PriceList, PriceListItem, QueueTicket, UserProfile
from oilmill.services import oil as oil_service
from oilmill.services import stock
from oilmill.tests.factories import (
    CustomerFactory,
    PriceListItemFactory,
    QueueTicketFactory,
    StorageTankFactory,
    UserFactory,
)

D = Decimal
Q = QueueTicket
R = UserProfile
ROLES = (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER)


def login(client, role):
    """``client`` logged in as a new user of ``role`` (None: anonymous); ``client.user``."""
    if role is None:
        client.user = None
        return client
    user = UserFactory(role=role)
    client.force_login(user)
    client.user = user
    return client


def post(client, url, body=None, **headers):
    return client.post(url, json.dumps(body if body is not None else {}), content_type="application/json", **headers)


def put(client, url, body=None):
    return client.put(url, json.dumps(body if body is not None else {}), content_type="application/json")


def patch(client, url, body=None):
    return client.patch(url, json.dumps(body if body is not None else {}), content_type="application/json")


def tank(**fields):
    return StorageTankFactory(**{"capacity_liters": D("1000.00"), **fields})


def milled(*, customer=None, olives="275.00", liters="41.25", kg=None, status=Q.STATUS_COMPLETED, weighings=None):
    """A partita with its completed milling (oil in litres, or in kg with ``kg``), without a
    destination: (ticket, batch)."""
    ticket = QueueTicketFactory(customer=customer or CustomerFactory(), status=status, olives_kg=D(olives), weighings=weighings)
    batch = MillingBatch(ticket=ticket, started_at=timezone.now(), completed_at=timezone.now())
    if kg is not None:
        oil_service.record(batch, olives_kg=ticket.olives_kg, oil_kg=D(kg), density=oil_service.DEFAULT_DENSITY)
    elif liters is not None:
        oil_service.record(batch, olives_kg=ticket.olives_kg, oil_liters=D(liters), density=oil_service.DEFAULT_DENSITY)
    batch.save()
    return ticket, batch


def t0b(storage_tank, *, customer=None, actor=None, **options):
    """A completed partita whose oil is in ``storage_tank`` (T0B, the customer's)."""
    ticket, batch = milled(customer=customer, **options)
    stock.on_milling_completed(batch, destination=stock.T0B, tank_id=storage_tank.id, actor=actor)
    batch.refresh_from_db()
    return ticket, batch


def price_list(*, mode=PriceList.MOLENDA_PERCENT, percent="10.00", value="9.00"):
    """The list in force since the campaign start, with the milling item (0.20 €/kg for
    non-members) and a 5 L tin (4.00 €)."""
    _label, start, _end = Campaign.bounds_for(timezone.localdate())
    listed = PriceList.objects.create(name="Listino ADM2", valid_from=start, molenda_mode=mode,
                                      molenda_percent=D(percent) if percent else None, oil_value_per_kg=D(value) if value else None)
    PriceListItemFactory(price_list=listed, code="MOL", name="Molitura")
    PriceListItemFactory(price_list=listed, code="LAT5", kind=PriceListItem.KIND_CONTAINER, name="Latta da 5 L",
                         unit=PriceListItem.UNIT_PIECE, price_member=D("4.0000"), price_non_member=D("4.0000"))
    return listed


def balance(storage_tank, owner=stock.ANY_OWNER):
    return str(stock.balance(storage_tank, owner=owner))
