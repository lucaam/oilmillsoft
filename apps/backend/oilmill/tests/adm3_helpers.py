"""Shared helpers of the ADM-3 tests (test_bottling, test_delivery_notes, test_ddt_pdf;
docs/specs/amministrazione-sian-pacchetti.md §8.6): the formats of the criteria (a 5 L can and a
1 L bottle, codes of their own), a customer's deposit dated a month back (so a TL dated in the
past finds its oil there), the request and the TL of the criteria, the mill's legal data."""

from datetime import timedelta

from django.utils import timezone

from oilmill.models import AppConfiguration, Counter, TankMovement
from oilmill.services import bottling, delivery_notes, stock
from oilmill.tests.adm2_helpers import ROLES, D, R, login, patch, post, put, t0b, tank  # noqa: F401 (re-exported)
from oilmill.tests.factories import CustomerFactory, PackagingFormatFactory, UserFactory, WeighingFactory

TL_ORDERS = "/api/v1/bottling/orders/"
DDT = "/api/v1/delivery-notes/"
FORMATS = "/api/v1/packaging-formats/"
POLICY = "/api/v1/admin-policy/bottling/"
STAFF = (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE)
ADMINS = (R.ROLE_SUPERUSER, R.ROLE_ADMIN)


def yy(day=None) -> int:
    return (day or timezone.localdate()).year % 100


def can(liters="5.000", code=None, **fields):
    """A packaging format: a 5 L can by default."""
    values = {"capacity_liters": D(liters), **fields}
    if code:
        values["code"] = code
    return PackagingFormatFactory(**values)


def bottle(liters="1.000", **fields):
    return can(liters, kind="bottle", **fields)


def office_user():
    return UserFactory(role=R.ROLE_OFFICE)


def deposit(customer, kg="500.00", storage=None, *, days=30):
    """``storage`` (a new tank by default) holding ``kg`` of ``customer`` since ``days`` ago."""
    storage = storage or tank()
    stock.move(kind=TankMovement.KIND_OPENING_BALANCE, tank=storage, owner=customer, kg=D(kg), actor=None,
               reason="Giacenza di avvio del registro", occurred_at=timezone.now() - timedelta(days=days))
    return storage


def certified_deposit(customer, *, certification="dop", name="Terra di Bari", storage=None):
    """``storage`` (a new tank by default) holding a partita of ``customer``'s DOP/IGP oil
    (37.79 kg, T0B): its lots are DOP/IGP, origin 13 with the denomination."""
    storage = storage or tank()
    t0b(storage, customer=customer,
        weighings=[WeighingFactory(customer=customer, certification=certification, certification_name=name)])
    return storage


def lots_before(number, year=None):
    """The next lot of ``year`` (default this year) is ``number + 1``."""
    year = year or timezone.localdate().year
    Counter.objects.update_or_create(key=bottling.lot_key(year), defaults={"value": number})


def request(customer, lines, actor=None):
    """A request of ``customer``: ``lines`` [(format, quantity)]."""
    order, _warnings = bottling.create_order(customer=customer, lines=[{"format_id": fmt.id, "quantity": quantity} for fmt, quantity in lines],
                                             actor=actor or office_user())
    return order


def bottle_run(order, storage, kg, lines, actor=None, **options):
    """A TL of ``order`` from ``storage``: ``lines`` [(format, units)]; ``(run, warnings)``."""
    return bottling.record_run(order.id, tank_id=storage.id, bulk_kg=kg, lines=[{"format_id": fmt.id, "units": units} for fmt, units in lines],
                               category=options.pop("category", bottling.CATEGORY_EVO), actor=actor or office_user(), **options)


def criteria_lot(customer=None, *, kg="137.40", cans=29, bottles=5, deposit_kg="500.00", **options):
    """The lot of the criteria: a customer with 500.00 kg in a tank, a request of 30 cans of 5 L
    and its TL of ``cans`` cans and ``bottles`` bottles of 1 L (150.00 L by default);
    ``(customer, storage, order, run, can_format, bottle_format)``."""
    customer = customer or CustomerFactory()
    storage = deposit(customer, deposit_kg)
    five, one = can(), bottle()
    order = request(customer, [(five, 30)])
    lines = [(five, cans)] + ([(one, bottles)] if bottles else [])
    run, _warnings = bottle_run(order, storage, kg, lines, **options)
    return customer, storage, order, run, five, one


def mill_data(**fields):
    config = AppConfiguration.get_current()
    values = {"legal_name": "Frantoio Oleario Prova s.r.l.", "registered_office": "Via degli Ulivi 1, 70033 Corato (BA)",
              "plant_address": "Contrada Lama 7, 70033 Corato (BA)", "vat_number": "01234567897", "tax_code": "01234567897", **fields}
    for field, value in values.items():
        setattr(config, field, value)
    config.save()
    return config


def ddt(customer, lines, actor=None, **options):
    """A DDT of ``customer``: ``lines`` [(run, format, units)] or [movement] for the bulk;
    ``(note, warnings, closed)``."""
    body = []
    for line in lines:
        if isinstance(line, TankMovement):
            body.append({"kind": "bulk", "movement_id": line.id})
        else:
            run, fmt, units = line
            body.append({"kind": "packaged", "run_id": run.id, "format_id": fmt.id, "units": units})
    return delivery_notes.issue(customer=customer, lines=body, actor=actor or office_user(), **options)
