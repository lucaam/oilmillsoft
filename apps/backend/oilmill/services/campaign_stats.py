"""Campaign statistics (F7, docs/specs/fase-2-funzioni-competitor.md §4): KPIs of the SIAN
campaigns (1 July - 30 June, Europe/Rome) and their comparison, also "at the same date", the
daily series and the tables per customer, zone and cultivar. Read-only.

Counting rules
- **Olives delivered** (kg, deliveries, customers, members' share): validated weighings by
  ``Weighing.occurred_at``, in the datetime range [first day 00:00, last day + 1 00:00) of
  Europe/Rome (never ``__date``: the ``occurred_at`` index stays usable).
- **Milling, oil, yield, molenda**: partite counted in the campaign of their *milling date*,
  ``MillingBatch.completed_at`` in local time (the operation date the operator sends when the
  partita is completed), not ``QueueTicket.campaign``: a ticket takes the current campaign
  when it is created, while the oil belongs to the campaign it was milled in
  (docs/specs/amministrazione-sian.md §6). A partita not completed yet is not milled.
- **Yield %**: Σ oil kg / Σ olive kg of the partite with oil recorded (weighted, 2 decimals).
  Per cultivar and per origin comune only the partite of one cultivar (one comune) count; the
  others are "blend" (cultivar) or left out of the yield (origin).
- **Revenue**: ``analytics.revenue_by_customer`` over the campaign's days, the same figures as
  the revenue page (with the partita lines of F3 when present).
- **"At the same date"** (``as_of`` = month and day): each campaign stops at that day of its
  own year. Without it a campaign runs to its end (the current one has no data after today).
- **Delta %**: (value - previous) / previous x 100, null when the previous value is 0 or none.

Every aggregate is computed in SQL with conditional sums (a few queries per endpoint, never
one per row). Decimals leave as strings; customer rows carry number and name only (STAFF).
"""

import re
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db.models import Count, F, Min, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce, TruncDate
from django.utils import timezone

from ..istat_data import ISTAT_COMMUNES, ITALIAN_PROVINCES
from ..models import AppConfiguration, Campaign, MillingBatch, Weighing, WeighingParcel
from .analytics import revenue_by_customer
from .common import CENT
from .pricing import PriceCatalog

GRAM = Decimal("0.001")
ZERO = Decimal("0")

ZONE_KINDS = ("customer_comune", "customer_province", "origin_comune")
MAX_CAMPAIGNS = 2  # a campaign and the one it is compared with (KPIs: 11 queries, 4 more for the second)
MAX_LIMIT = 500
DEFAULT_LIMIT = 50
CUSTOMER_ORDERS = (
    "weighed_kg", "compare_weighed_kg", "delta_kg", "delta_percent", "weighings",
    "milled_kg", "oil_kg", "yield_percent", "customer_number",
)
_AS_OF = re.compile(r"^(\d{2})-(\d{2})$")


class StatsError(ValueError):
    """A bad query (400): ``code`` is stable for the client."""

    def __init__(self, message, code="invalid", field=None):
        super().__init__(message)
        self.code = code
        self.field = field


def _q(value, quantum) -> str:
    return str((value or ZERO).quantize(quantum, rounding=ROUND_HALF_UP))


def _percent(part, whole):
    """part / whole x 100 (2 decimals) as a string, None when the whole is 0."""
    if not whole:
        return None
    return _q(Decimal(part or 0) / Decimal(whole) * 100, CENT)


def delta_percent(current, previous):
    """Change from ``previous`` to ``current`` in % (2 decimals) as a string; None when the
    previous value is 0 or missing (no meaningful ratio)."""
    if previous is None or current is None:
        return None
    previous, current = Decimal(str(previous)), Decimal(str(current))
    if previous == 0:
        return None
    return _q((current - previous) / previous * 100, CENT)


# --- windows ---------------------------------------------------------------------------------


def parse_as_of(text):
    """"MM-DD" -> (month, day); "" -> today's; None when absent. StatsError when malformed."""
    if text is None:
        return None
    text = text.strip()
    if text == "":
        today = timezone.localdate()
        return today.month, today.day
    match = _AS_OF.match(text)
    if not match:
        raise StatsError("La data di confronto è nel formato MM-GG.", "invalid_as_of", "as_of")
    month, day = int(match.group(1)), int(match.group(2))
    try:
        date(2024, month, day)  # a leap year: 02-29 is a valid day of some years
    except ValueError:
        raise StatsError("La data di confronto non è una data valida.", "invalid_as_of", "as_of") from None
    return month, day


@dataclass(frozen=True)
class Window:
    """The days of a campaign counted by a query: ``date_from`` to ``date_to`` inclusive."""

    campaign: Campaign
    date_from: date
    date_to: date

    @property
    def start(self):
        return timezone.make_aware(datetime.combine(self.date_from, time.min))

    @property
    def end(self):  # exclusive: the next day at 00:00 local time
        return timezone.make_aware(datetime.combine(self.date_to + timedelta(days=1), time.min))

    def weighings(self, prefix=""):
        return Q(**{f"{prefix}occurred_at__gte": self.start, f"{prefix}occurred_at__lt": self.end})

    def millings(self, prefix=""):
        return Q(**{f"{prefix}completed_at__gte": self.start, f"{prefix}completed_at__lt": self.end})

    def as_dict(self):
        campaign = self.campaign
        return {
            "id": campaign.id,
            "label": campaign.label,
            "start_date": campaign.start_date.isoformat(),
            "end_date": campaign.end_date.isoformat(),
            "is_current": campaign.is_current,
            "date_from": self.date_from.isoformat(),
            "date_to": self.date_to.isoformat(),
        }


def window(campaign, as_of=None):
    """The campaign's days, cut at ``as_of`` (month, day) of its own year when given."""
    date_to = campaign.end_date
    if as_of is not None:
        month, day = as_of
        year = campaign.start_date.year if month >= 7 else campaign.start_date.year + 1
        if month == 2 and day == 29 and not _is_leap(year):
            day = 28
        date_to = min(date_to, date(year, month, day))
    return Window(campaign, campaign.start_date, date_to)


def _is_leap(year):
    return year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)


# --- campaigns -------------------------------------------------------------------------------


def ensure_campaigns():
    """The campaigns from the first recorded delivery or milling to today, as rows: imported or
    back-dated data has a campaign to select even when no ticket was ever opened in it."""
    current = Campaign.current()
    first_weighing = Weighing.objects.filter(is_validated=True).aggregate(first=Min("occurred_at"))["first"]
    first_milling = MillingBatch.objects.filter(completed_at__isnull=False).aggregate(first=Min("completed_at"))["first"]
    firsts = [moment for moment in (first_weighing, first_milling) if moment is not None]
    if firsts:
        day = timezone.localtime(min(firsts)).date()
        existing = set(Campaign.objects.values_list("label", flat=True))
        while day < current.start_date:
            label, start, end = Campaign.bounds_for(day)
            if label not in existing:
                Campaign.for_date(day)
            day = end + timedelta(days=1)
    return list(Campaign.objects.order_by("-start_date"))


def campaign_rows(campaigns):
    return [
        {
            "id": campaign.id,
            "label": campaign.label,
            "start_date": campaign.start_date.isoformat(),
            "end_date": campaign.end_date.isoformat(),
            "is_current": campaign.is_current,
        }
        for campaign in campaigns
    ]


# --- KPIs ------------------------------------------------------------------------------------


def _olive_kg():
    return F("ticket__olives_kg")


def _with_oil(prefix=""):
    return Q(**{f"{prefix}oil_kg__gt": 0, f"{prefix}ticket__olives_kg__gt": 0})


def kpis(windows):
    """KPIs of each window (same order), each with the delta % to the window after it."""
    if not windows:
        return []
    weighed = {}
    milled = {}
    for index, item in enumerate(windows):
        in_range = item.weighings()
        weighed[f"kg_{index}"] = Sum("net_kg", filter=in_range)
        weighed[f"n_{index}"] = Count("id", filter=in_range)
        weighed[f"customers_{index}"] = Count("customer_id", filter=in_range, distinct=True)
        weighed[f"member_kg_{index}"] = Sum("net_kg", filter=in_range & Q(customer__is_member=True))
        in_milling = item.millings()
        milled[f"partite_{index}"] = Count("id", filter=in_milling)
        milled[f"olives_{index}"] = Sum(_olive_kg(), filter=in_milling)
        milled[f"oil_kg_{index}"] = Sum("oil_kg", filter=in_milling)
        milled[f"oil_l_{index}"] = Sum("oil_liters", filter=in_milling)
        milled[f"yield_oil_{index}"] = Sum("oil_kg", filter=in_milling & _with_oil())
        milled[f"yield_olives_{index}"] = Sum(_olive_kg(), filter=in_milling & _with_oil())
        milled[f"molenda_{index}"] = Sum("ticket__settlement__molenda_kg", filter=in_milling)

    any_weighing = Q()
    any_milling = Q()
    for item in windows:
        any_weighing |= item.weighings()
        any_milling |= item.millings()
    w = Weighing.objects.filter(any_weighing, is_validated=True).aggregate(**weighed)
    m = MillingBatch.objects.filter(any_milling).aggregate(**milled)
    # the revenue of every window shares the configuration and the price lists: 3 queries
    # once, then 4 per window (analytics.revenue_by_customer; one more when a customer has
    # partita lines only), whatever the data
    config = AppConfiguration.get_current()
    catalog = PriceCatalog()

    rows = []
    for index, item in enumerate(windows):
        weighed_kg = w[f"kg_{index}"] or ZERO
        partite = m[f"partite_{index}"] or 0
        olives = m[f"olives_{index}"] or ZERO
        revenue = sum(
            (Decimal(row["amount_due"]) for row in revenue_by_customer(item.date_from, item.date_to, config=config,
                                                                        catalog=catalog)),
            ZERO,
        )
        rows.append({
            "weighed_kg": _q(weighed_kg, GRAM),
            "weighings": w[f"n_{index}"] or 0,
            "customers": w[f"customers_{index}"] or 0,
            "member_kg": _q(w[f"member_kg_{index}"], GRAM),
            "member_share_percent": _percent(w[f"member_kg_{index}"], weighed_kg),
            "partite": partite,
            "milled_kg": _q(olives, CENT),
            "oil_kg": _q(m[f"oil_kg_{index}"], CENT),
            "oil_liters": _q(m[f"oil_l_{index}"], CENT),
            "yield_percent": _percent(m[f"yield_oil_{index}"], m[f"yield_olives_{index}"]),
            "avg_kg_per_partita": _q(olives / partite, CENT) if partite else None,
            "molenda_kg": _q(m[f"molenda_{index}"], CENT),
            "revenue": _q(revenue, CENT),
        })
    return rows


DELTA_KEYS = (
    "weighed_kg", "weighings", "customers", "member_kg", "member_share_percent", "partite", "milled_kg",
    "oil_kg", "oil_liters", "yield_percent", "avg_kg_per_partita", "molenda_kg", "revenue",
)


def compare(campaigns, as_of=None):
    """``GET /stats/campaigns/``: the campaigns in the order asked, each with its KPIs and the
    delta % to the next one in the list (the first against the second: "this year against
    last year"); the last has ``delta`` null."""
    windows = [window(campaign, as_of) for campaign in campaigns]
    values = kpis(windows)
    result = []
    for index, item in enumerate(windows):
        previous = values[index + 1] if index + 1 < len(values) else None
        result.append({
            **item.as_dict(),
            "kpis": values[index],
            "compare_id": windows[index + 1].campaign.id if previous is not None else None,
            "delta": {key: delta_percent(values[index][key], previous[key]) for key in DELTA_KEYS} if previous else None,
        })
    return {"as_of": _as_of_text(as_of), "campaigns": result}


def _as_of_text(as_of):
    return f"{as_of[0]:02d}-{as_of[1]:02d}" if as_of else None


# --- daily series ----------------------------------------------------------------------------


def daily(campaign, as_of=None):
    """Per local day with activity: kg delivered, kg milled, oil kg, and their running totals.
    ``day_of_campaign`` (days since 1 July, which is 0) lays campaigns over each other."""
    item = window(campaign, as_of)
    weighed = dict(
        Weighing.objects.filter(item.weighings(), is_validated=True)
        .annotate(day=TruncDate("occurred_at"))
        .values("day")
        .annotate(kg=Sum("net_kg"))
        .values_list("day", "kg")
    )
    milled = {
        row["day"]: row
        for row in MillingBatch.objects.filter(item.millings())
        .annotate(day=TruncDate("completed_at"))
        .values("day")
        .annotate(olives=Sum(_olive_kg()), oil=Sum("oil_kg"))
    }
    days = sorted(set(weighed) | set(milled))
    totals = {"weighed": ZERO, "milled": ZERO, "oil": ZERO}
    series = []
    for day in days:
        weighed_kg = weighed.get(day) or ZERO
        milled_kg = (milled.get(day) or {}).get("olives") or ZERO
        oil_kg = (milled.get(day) or {}).get("oil") or ZERO
        totals["weighed"] += weighed_kg
        totals["milled"] += milled_kg
        totals["oil"] += oil_kg
        series.append({
            "date": day.isoformat(),
            "day_of_campaign": (day - campaign.start_date).days,
            "weighed_kg": _q(weighed_kg, GRAM),
            "milled_kg": _q(milled_kg, CENT),
            "oil_kg": _q(oil_kg, CENT),
            "cumulative_weighed_kg": _q(totals["weighed"], GRAM),
            "cumulative_milled_kg": _q(totals["milled"], CENT),
            "cumulative_oil_kg": _q(totals["oil"], CENT),
        })
    return {"campaign": item.as_dict(), "as_of": _as_of_text(as_of), "days": series}


# --- customers -------------------------------------------------------------------------------


def _sort_key(order):
    descending = order.startswith("-")
    field = order.lstrip("-")
    if field not in CUSTOMER_ORDERS:
        raise StatsError(f"L'ordinamento è uno di: {', '.join(CUSTOMER_ORDERS)} (con - per decrescente).", "invalid_order", "order")
    return field, descending


def customers(campaign, compare_campaign=None, *, as_of=None, order="-weighed_kg", limit=DEFAULT_LIMIT, offset=0):
    """Per customer: kg delivered and deliveries, partite milled, oil and yield in the
    campaign, and with ``compare_campaign`` the kg of that campaign and the change. Customers
    of either campaign are listed (one that stopped delivering shows 0 against last year's)."""
    field, descending = _sort_key(order)
    current = window(campaign, as_of)
    previous = window(compare_campaign, as_of) if compare_campaign is not None else None

    in_range = current.weighings()
    aggregates = {"kg": Sum("net_kg", filter=in_range), "n": Count("id", filter=in_range)}
    scope = in_range
    if previous is not None:
        aggregates["compare_kg"] = Sum("net_kg", filter=previous.weighings())
        scope |= previous.weighings()
    weighed = (
        Weighing.objects.filter(scope, is_validated=True, customer__isnull=False)
        .values("customer_id", "customer__customer_number", "customer__full_name", "customer__is_member")
        .annotate(**aggregates)
    )
    milled = {
        row["ticket__customer_id"]: row
        for row in MillingBatch.objects.filter(current.millings())
        .values("ticket__customer_id")
        .annotate(
            partite=Count("id"),
            olives=Sum(_olive_kg()),
            oil=Sum("oil_kg"),
            yield_oil=Sum("oil_kg", filter=_with_oil()),
            yield_olives=Sum(_olive_kg(), filter=_with_oil()),
        )
    }
    rows = {}
    for row in weighed:
        rows[row["customer_id"]] = {
            "customer_id": row["customer_id"],
            "customer_number": row["customer__customer_number"],
            "customer_name": row["customer__full_name"],
            "is_member": row["customer__is_member"],
            "kg": row["kg"] or ZERO,
            "n": row["n"] or 0,
            "compare_kg": row.get("compare_kg") or ZERO,
        }
    missing = [customer_id for customer_id in milled if customer_id not in rows]
    if missing:  # milled this campaign from deliveries of the previous one
        from ..models import Customer

        for customer in Customer.objects.filter(pk__in=missing).only("id", "customer_number", "full_name", "is_member"):
            rows[customer.id] = {
                "customer_id": customer.id, "customer_number": customer.customer_number,
                "customer_name": customer.full_name, "is_member": customer.is_member,
                "kg": ZERO, "n": 0, "compare_kg": ZERO,
            }

    results = []
    for customer_id, row in rows.items():
        mill = milled.get(customer_id) or {}
        olives = mill.get("olives") or ZERO
        results.append({
            "customer_id": customer_id,
            "customer_number": row["customer_number"],
            "customer_name": row["customer_name"],
            "is_member": row["is_member"],
            "weighed_kg": row["kg"],
            "weighings": row["n"],
            "partite": mill.get("partite") or 0,
            "milled_kg": olives,
            "oil_kg": mill.get("oil") or ZERO,
            "yield_percent": _percent(mill.get("yield_oil"), mill.get("yield_olives")),
            "compare_weighed_kg": row["compare_kg"] if previous is not None else None,
            "delta_kg": (row["kg"] - row["compare_kg"]) if previous is not None else None,
            "delta_percent": delta_percent(row["kg"], row["compare_kg"]) if previous is not None else None,
        })

    def key(item):
        value = item[field]
        if field in ("delta_percent", "yield_percent"):
            value = Decimal(value) if value is not None else None
        return value

    present = [item for item in results if key(item) is not None]
    absent = [item for item in results if key(item) is None]
    present.sort(key=lambda item: item["customer_number"] or "")  # stable tie-break
    present.sort(key=key, reverse=descending)
    ordered = present + absent  # no value (no comparison, no yield): always last
    page = ordered[offset:offset + limit]
    for item in page:
        item["weighed_kg"] = _q(item["weighed_kg"], GRAM)
        item["milled_kg"] = _q(item["milled_kg"], CENT)
        item["oil_kg"] = _q(item["oil_kg"], CENT)
        if previous is not None:
            item["compare_weighed_kg"] = _q(item["compare_weighed_kg"], GRAM)
            item["delta_kg"] = _q(item["delta_kg"], GRAM)
    return {
        "campaign": current.as_dict(),
        "compare": previous.as_dict() if previous is not None else None,
        "as_of": _as_of_text(as_of),
        "order": order,
        "count": len(ordered),
        "limit": limit,
        "offset": offset,
        "results": page,
    }


# --- zones and cultivars ---------------------------------------------------------------------


def _first_parcel_comune():
    return Coalesce(
        Subquery(WeighingParcel.objects.filter(weighing=OuterRef("pk")).order_by("id").values("comune_code")[:1]),
        Value(""),
    )


def _zone_name(kind, code):
    if not code:
        return None
    if kind == "customer_province":
        info = ITALIAN_PROVINCES.get(code.upper())
        return info["name"] if info else code
    info = ISTAT_COMMUNES.get(code)
    return info["name"] if info else code


MIXED = object()  # the group of the partite with more than one value


def _mono_groups(rows, key_field):
    """{group: [oil kg, olive kg, partite]} of the partite whose weighings all share one value
    of ``key_field``; the mixed ones under the key ``MIXED``. Rows: one per (partita, value)."""
    by_ticket = {}
    for row in rows:
        entry = by_ticket.setdefault(row["queue_ticket_id"], {"keys": set(), "oil": row["oil"], "olives": row["olives"]})
        entry["keys"].add(row[key_field])
    groups = {}
    for entry in by_ticket.values():
        group = next(iter(entry["keys"])) if len(entry["keys"]) == 1 else MIXED
        totals = groups.setdefault(group, {"oil": ZERO, "olives": ZERO, "yield_oil": ZERO, "yield_olives": ZERO, "partite": 0})
        totals["partite"] += 1
        totals["olives"] += entry["olives"] or ZERO
        totals["oil"] += entry["oil"] or ZERO
        if (entry["oil"] or ZERO) > 0 and (entry["olives"] or ZERO) > 0:
            totals["yield_oil"] += entry["oil"]
            totals["yield_olives"] += entry["olives"]
    return groups



def _partita_rows(item, key_expression):
    """(partita, key) pairs of the weighings of the partite milled in the window."""
    return (
        Weighing.objects.filter(item.millings("queue_ticket__batch__"))
        .annotate(group_key=key_expression, oil=F("queue_ticket__batch__oil_kg"), olives=F("queue_ticket__olives_kg"))
        .values("queue_ticket_id", "group_key", "oil", "olives")
        .distinct()
    )


def _milling_columns(totals):
    totals = totals or {}
    return {
        "partite": totals.get("partite", 0),
        "milled_kg": _q(totals.get("olives"), CENT),
        "oil_kg": _q(totals.get("oil"), CENT),
        "yield_percent": _percent(totals.get("yield_oil"), totals.get("yield_olives")),
    }


def _sorted_by_kg(rows):
    known = sorted((row for row in rows if not row["is_unknown"]), key=lambda row: Decimal(row["weighed_kg"]), reverse=True)
    return known + [row for row in rows if row["is_unknown"]]


def zones(campaign, by="customer_comune", *, as_of=None):
    """Kg delivered per zone, with the milling columns (partite, oil, yield) of the partite of
    that zone. Zones: the customer's comune or province, or the origin comune of the delivery
    (its first parcel). No value: the row with ``code`` null ("not indicated")."""
    if by not in ZONE_KINDS:
        raise StatsError(f"Il raggruppamento è uno di: {', '.join(ZONE_KINDS)}.", "invalid_zone", "by")
    item = window(campaign, as_of)
    if by == "origin_comune":
        key_expression = _first_parcel_comune()
    elif by == "customer_comune":
        key_expression = Coalesce(F("customer__comune_code"), Value(""))
    else:
        key_expression = Coalesce(F("customer__province"), Value(""))

    weighed = (
        Weighing.objects.filter(item.weighings(), is_validated=True)
        .annotate(group_key=key_expression)
        .values("group_key")
        .annotate(kg=Sum("net_kg"), n=Count("id"), customers=Count("customer_id", distinct=True))
    )
    total_kg = ZERO
    by_key = {}
    for row in weighed:
        by_key[row["group_key"] or ""] = {"kg": row["kg"] or ZERO, "n": row["n"], "customers": row["customers"]}
        total_kg += row["kg"] or ZERO
    groups = _mono_groups(_partita_rows(item, key_expression), "group_key")
    rows = []
    for code in set(by_key) | {key for key in groups if key is not MIXED}:
        entry = by_key.get(code) or {"kg": ZERO, "n": 0, "customers": 0}
        rows.append({
            "code": code or None,
            "name": _zone_name(by, code),
            "is_unknown": not code,
            "weighed_kg": _q(entry["kg"], GRAM),
            "weighings": entry["n"],
            "customers": entry["customers"],
            "share_percent": _percent(entry["kg"], total_kg),
            **_milling_columns(groups.get(code)),
        })
    return {"campaign": item.as_dict(), "as_of": _as_of_text(as_of), "by": by, "results": _sorted_by_kg(rows),
            "mixed": _milling_columns(groups.get(MIXED)) if MIXED in groups else None}


def cultivars(campaign, *, as_of=None):
    """Kg delivered per cultivar of the weighing; partite, oil and yield on the partite of
    one cultivar only: the others are the "blend" row (``is_blend``), with no kg delivered
    of its own. Weighings without a cultivar: the row with ``cultivar_id`` null."""
    item = window(campaign, as_of)
    weighed = (
        Weighing.objects.filter(item.weighings(), is_validated=True)
        .values("cultivar_id", "cultivar__name")
        .annotate(kg=Sum("net_kg"), n=Count("id"))
    )
    total_kg = sum((row["kg"] or ZERO for row in weighed), ZERO)
    names = {row["cultivar_id"]: row["cultivar__name"] for row in weighed}
    partite = list(
        Weighing.objects.filter(item.millings("queue_ticket__batch__"))
        .annotate(oil=F("queue_ticket__batch__oil_kg"), olives=F("queue_ticket__olives_kg"))
        .values("queue_ticket_id", "cultivar_id", "cultivar__name", "oil", "olives")
        .distinct()
    )
    names.update({row["cultivar_id"]: row["cultivar__name"] for row in partite})
    groups = _mono_groups(partite, "cultivar_id")
    weighed_by_id = {row["cultivar_id"]: row for row in weighed}
    rows = []
    for cultivar_id in set(weighed_by_id) | {key for key in groups if key is not MIXED}:
        entry = weighed_by_id.get(cultivar_id) or {}
        rows.append({
            "cultivar_id": cultivar_id,
            "name": names.get(cultivar_id) if cultivar_id is not None else None,
            "is_unknown": cultivar_id is None,
            "is_blend": False,
            "weighed_kg": _q(entry.get("kg"), GRAM),
            "weighings": entry.get("n", 0),
            "share_percent": _percent(entry.get("kg"), total_kg),
            **_milling_columns(groups.get(cultivar_id)),
        })
    rows = _sorted_by_kg(rows)
    if MIXED in groups:
        rows.append({
            "cultivar_id": None, "name": None, "is_unknown": False, "is_blend": True,
            "weighed_kg": None, "weighings": None, "share_percent": None,
            **_milling_columns(groups[MIXED]),
        })
    return {"campaign": item.as_dict(), "as_of": _as_of_text(as_of), "results": rows}


__all__ = [
    "StatsError", "compare", "customers", "cultivars", "daily", "delta_percent", "ensure_campaigns",
    "parse_as_of", "window", "zones",
]
