"""Shared helpers of the WH-R tests (test_retail; docs/specs/parere-ondata-h.md §5): a lot of the mill of
0.75 L bottles with an article of its format priced in the price list in force (12.00 € each, VAT 4 %
included), the bodies of a draft and of the till's document, the seeds a transactional test needs."""

import importlib
import json
from datetime import date, datetime, timedelta
from decimal import Decimal
from itertools import count
from zoneinfo import ZoneInfo

from django.apps import apps as django_apps
from django.utils import timezone

from oilmill.models import PriceList, PriceListItem
from oilmill.services import retail
from oilmill.tests.factories import ByProductFactory, ByProductMovementFactory, PriceListItemFactory
from oilmill.tests.label_helpers import R, article, mill_lot, mill_oil, office_user  # noqa: F401 (re-exported)

D = Decimal
ROME = ZoneInfo("Europe/Rome")
SALES = "/api/v1/retail/sales/"
CATALOGUE = "/api/v1/retail/catalogue/"
CLOSES = "/api/v1/retail/closes/"
RESTOCK = "/api/v1/retail/restock/"
QUARANTINE = "/api/v1/retail/quarantine/"
DAY = "/api/v1/retail/day/"
S0 = "/api/v1/retail/s0/"
RT_STATUS = "/api/v1/retail/rt-status/"
POLICY = "/api/v1/admin-policy/retail/"
SERIAL = "99MEY000001"
THRESHOLDS = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")
NO_BROADBAND = importlib.import_module("oilmill.migrations.0072_seed_sian_reg_days_no_broadband")
CODES = importlib.import_module("oilmill.migrations.0082_adm4_seed_operation_codes")
OWN_CODES = importlib.import_module("oilmill.migrations.0111_h0_seed_own_account_codes")
_numbers = count(1)


def reseed():
    """The seeds of the migrations a transactional test needs after a flush: the thresholds (the cash
    limit, the SIAN term), the SIAN codes (S0, C8)."""
    THRESHOLDS.seed_thresholds(django_apps, None)
    NO_BROADBAND.seed(django_apps, None)
    CODES.seed_codes(django_apps, None)
    OWN_CODES.seed_codes(django_apps, None)


def at(year, month, day, hour=10, minute=0):
    return datetime(year, month, day, hour, minute, tzinfo=ROME)


def price_list(valid_from=None):
    """The price list in force (from a month ago, or ``valid_from``)."""
    valid_from = valid_from or timezone.localdate() - timedelta(days=30)
    current = PriceList.objects.filter(valid_from__lte=timezone.localdate()).order_by("-valid_from").first()
    if current is not None:
        return current
    return PriceList.objects.create(name="Listino del banco", valid_from=valid_from)


def price(item_article, *, non_member="12.0000", member=None, vat="4.00", listing=None):
    """The ``finished_product`` item of ``item_article`` (per piece) in the list in force."""
    return PriceListItemFactory(
        price_list=listing or price_list(), kind=PriceListItem.KIND_FINISHED_PRODUCT, product_article=item_article,
        code=f"PF{next(_numbers):04d}", name=item_article.name, unit=PriceListItem.UNIT_PIECE, price_non_member=D(non_member),
        price_member=D(member or non_member), vat_rate=D(vat) if vat is not None else None,
    )


def counter(*, units=20, kg="13.74", non_member="12.0000", vat="4.00", performed_at=None, storage=None, fmt=None, **lot):
    """A lot of the mill of ``units`` bottles of 0.75 L, an article of the bottle priced at
    ``non_member`` (VAT ``vat`` % included): ``(run, fmt, item_article, item)``."""
    if performed_at is not None:
        lot["performed_at"] = performed_at
        lot.setdefault("reason", "Confezionamento registrato dopo il termine per il collaudo")
    if storage is None and performed_at is not None:
        storage = mill_oil(days=(timezone.now() - performed_at).days + 30)
    run, _warnings, fmt = mill_lot(storage, kg=kg, units=units, fmt=fmt, **lot)
    item_article = article(fmt)
    return run, fmt, item_article, price(item_article, non_member=non_member, vat=vat)


def pit(units=50, *, price_gross="4.0000", vat="22.00", classification="by_product"):
    """A bag of pit with ``units`` in stock and its by-product item in the list in force."""
    product = ByProductFactory(classification=classification)
    ByProductMovementFactory(product=product, units=units)
    PriceListItemFactory(price_list=price_list(), kind=PriceListItem.KIND_BY_PRODUCT, by_product=product, code=f"BP{next(_numbers):04d}",
                         name=product.name, unit=PriceListItem.UNIT_PIECE, price_member=D(price_gross), price_non_member=D(price_gross),
                         vat_rate=D(vat))
    return product


def line(run, item_article, units):
    return {"article_id": item_article.id, "run_id": run.id, "units": units}


def draft(lines, *, actor=None, **body):
    """A draft through the service: ``(sale, warnings)``."""
    return retail.create_sale({"lines": lines, **body}, actor=actor or office_user())


def document(number=None, **extra):
    """The till's document copied by the operator: serial, number (a new one every call), today."""
    return {"rt_serial": SERIAL, "number": number or f"0001-{next(_numbers):04d}", **extra}


def sold(run, item_article, units=1, *, actor=None, issued_on=None, **body):
    """A sale confirmed with its document (of ``issued_on``: its draft made that day): the sale."""
    from oilmill.models import RetailSale

    sale, _warnings = draft([line(run, item_article, units)], actor=actor, **body)
    extra = {}
    if isinstance(issued_on, date):
        RetailSale.objects.filter(pk=sale.pk).update(created_at=datetime(issued_on.year, issued_on.month, issued_on.day, 9, tzinfo=ROME))
        extra["issued_on"] = issued_on.isoformat()
    sale, _warnings = retail.confirm(sale.id, document(**extra), actor=actor or office_user())
    return sale


def post(client, url, body=None, **headers):
    return client.post(url, json.dumps(body if body is not None else {}), content_type="application/json", **headers)
