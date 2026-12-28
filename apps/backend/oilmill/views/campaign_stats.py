"""F7, campaign statistics (WP-STAT): /campaigns/, /stats/campaigns/....

Included by config/urls.py under /api/v1/ before the router: paths here are relative to it.
STAFF only (tablet, forklift and viewer get 403). The figures and their counting rules are in
``oilmill.services.campaign_stats``; errors are ``{"detail", "code"}`` (400 for a bad query,
404 for an unknown campaign).
"""

from django.urls import path
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..models import Campaign
from ..permissions import STAFF, roles_required
from ..services import campaign_stats as stats

StaffOnly = roles_required(*STAFF)


def _error(error):
    return Response({"detail": str(error), "code": error.code, **({"field": error.field} if error.field else {})},
                    status=status.HTTP_400_BAD_REQUEST)


def _not_found():
    return Response({"detail": "Campagna non trovata.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)


def _as_of(request):
    return stats.parse_as_of(request.query_params.get("as_of"))


def _campaign(campaign_id):
    return Campaign.objects.filter(pk=campaign_id).first()


def _int(request, name, default, *, minimum=0, maximum=None):
    raw = request.query_params.get(name)
    if raw in (None, ""):
        return default
    try:
        value = int(raw)
    except ValueError:
        raise stats.StatsError("Serve un numero intero.", f"invalid_{name}", name) from None
    if value < minimum or (maximum is not None and value > maximum):
        bound = f"tra {minimum} e {maximum}" if maximum is not None else f"almeno {minimum}"
        raise stats.StatsError(f"Serve un numero {bound}.", f"invalid_{name}", name)
    return value


@api_view(["GET"])
@permission_classes([StaffOnly])
def campaign_list(request):
    """The campaigns, newest first (the ones with data are created on the way)."""
    return Response({"results": stats.campaign_rows(stats.ensure_campaigns())})


@api_view(["GET"])
@permission_classes([StaffOnly])
def campaign_comparison(request):
    """``?ids=3,2&as_of=11-12``: the KPIs of each campaign and the delta to the next one.
    Without ``ids``: the current campaign and the one before it."""
    try:
        as_of = _as_of(request)
        raw = (request.query_params.get("ids") or "").strip()
        if raw:
            try:
                ids = [int(part) for part in raw.split(",") if part.strip()]
            except ValueError:
                raise stats.StatsError("Le campagne sono id separati da virgola.", "invalid_ids", "ids") from None
            if not ids or len(ids) > stats.MAX_CAMPAIGNS:
                raise stats.StatsError(f"Indica da 1 a {stats.MAX_CAMPAIGNS} campagne.", "invalid_ids", "ids")
            found = Campaign.objects.in_bulk(ids)
            if len(found) != len(set(ids)):
                return _not_found()
            campaigns = [found[campaign_id] for campaign_id in ids]
        else:
            current = Campaign.current()
            campaigns = [current, *Campaign.objects.filter(start_date__lt=current.start_date).order_by("-start_date")[:1]]
    except stats.StatsError as error:
        return _error(error)
    return Response(stats.compare(campaigns, as_of))


@api_view(["GET"])
@permission_classes([StaffOnly])
def campaign_daily(request, campaign_id):
    campaign = _campaign(campaign_id)
    if campaign is None:
        return _not_found()
    try:
        return Response(stats.daily(campaign, _as_of(request)))
    except stats.StatsError as error:
        return _error(error)


@api_view(["GET"])
@permission_classes([StaffOnly])
def campaign_customers(request, campaign_id):
    """``?compare={id}&order=-weighed_kg&limit=50&offset=0&as_of=MM-DD`` (limit at most 500)."""
    campaign = _campaign(campaign_id)
    if campaign is None:
        return _not_found()
    try:
        compare_id = _int(request, "compare", None, minimum=1)
        compare = None
        if compare_id is not None:
            compare = _campaign(compare_id)
            if compare is None:
                return _not_found()
        return Response(stats.customers(
            campaign,
            compare,
            as_of=_as_of(request),
            order=(request.query_params.get("order") or "-weighed_kg").strip(),
            limit=_int(request, "limit", stats.DEFAULT_LIMIT, minimum=1, maximum=stats.MAX_LIMIT),
            offset=_int(request, "offset", 0),
        ))
    except stats.StatsError as error:
        return _error(error)


@api_view(["GET"])
@permission_classes([StaffOnly])
def campaign_zones(request, campaign_id):
    """``?by=customer_comune|customer_province|origin_comune``."""
    campaign = _campaign(campaign_id)
    if campaign is None:
        return _not_found()
    try:
        return Response(stats.zones(campaign, request.query_params.get("by") or "customer_comune", as_of=_as_of(request)))
    except stats.StatsError as error:
        return _error(error)


@api_view(["GET"])
@permission_classes([StaffOnly])
def campaign_cultivars(request, campaign_id):
    campaign = _campaign(campaign_id)
    if campaign is None:
        return _not_found()
    try:
        return Response(stats.cultivars(campaign, as_of=_as_of(request)))
    except stats.StatsError as error:
        return _error(error)


urlpatterns = [
    path("campaigns/", campaign_list, name="campaign-list"),
    path("stats/campaigns/", campaign_comparison, name="campaign-stats"),
    path("stats/campaigns/<int:campaign_id>/daily/", campaign_daily, name="campaign-stats-daily"),
    path("stats/campaigns/<int:campaign_id>/customers/", campaign_customers, name="campaign-stats-customers"),
    path("stats/campaigns/<int:campaign_id>/zones/", campaign_zones, name="campaign-stats-zones"),
    path("stats/campaigns/<int:campaign_id>/cultivars/", campaign_cultivars, name="campaign-stats-cultivars"),
]
