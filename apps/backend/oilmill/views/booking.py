"""WH-B, the online booking: calendars per line, slots, bookings with the contact's verification, the
check-in at the arrival (docs/specs/parere-ondata-h.md §3). Logic in services.booking (and
services.booking_notices); the public payloads are allow-listed in public_payloads.

Included by config/urls.py under /api/v1/ before the router: paths here are relative to it. Errors
are ``{detail, code, ...}`` with the stable codes of §3.4 (services.booking.BookingError).

**The office** (``capability("booking.manage")``: the STAFF write, the tablet reads; the check-in
``capability("booking.checkin")``: the STAFF and the tablet, a new customer the STAFF only):

- ``admin-policy/booking/`` GET (STAFF), PATCH (ADMINS, ``booking.policy``): the policy section (H0-7);
- ``booking/overview/`` GET: on or off, the confirmation in force, the channels, the information
  published, the lines with their calendar, the bookings waiting for the office;
- ``booking/calendars/`` GET, POST ``{line_id, is_active, slot_minutes, weekly_hours, min_kg, max_kg,
  valid_from, valid_to}``; ``booking/calendars/<id>/`` GET, PATCH: 400 ``invalid_calendar``, 409
  ``calendar_exists``, ``line_capacity_missing``;
- ``booking/closures/`` GET ``?from=&to=``, POST ``{calendar_id|null, starts_at, ends_at, reason}`` (201
  with ``warnings`` ``closure_has_bookings``); ``booking/closures/<id>/`` DELETE: 400 ``invalid_closure``;
- ``booking/privacy-notices/`` GET, POST ``{title, body_it, body_en}`` (a new version): 400
  ``invalid_privacy_notice``;
- ``booking/slots/`` GET ``?line=&from=&to=`` (at most 31 days): every slot with capacity, kilos
  confirmed and pending, closed or not;
- ``booking/bookings/`` GET ``?status=a,b&line=&date=&from=&to=&source=&search=`` (paginated), POST
  ``{line_id, starts_at, estimated_kg, is_organic, certification, oil_destination, customer_id,
  contact_name, contact_phone, contact_email, language, confirm, overbook_reason}`` (201 with
  ``manage_url`` once and ``warnings``);
- ``booking/bookings/<id>/`` GET (with its notices: event, channel, state, code; never the recipient);
- ``booking/bookings/<id>/confirm/`` POST ``{overbook_reason}``; ``.../cancel/`` POST ``{reason}``;
  ``.../reissue-link/`` POST (a new management link, once);
- ``booking/bookings/<id>/check-in/`` POST ``{customer_id | new_customer, consent: {consent_sms,
  consent_email}}``: the booking, its partita (``queue_ticket``) when there is one, ``warnings``;
- ``booking/stats/`` GET ``?from=&to=``: counts and kg per state (anonymised bookings included).

The contact's phone and e-mail are in the STAFF's payloads only (the tablet sees the name, to
recognise who arrives).

**The public** (anonymous on purpose: no authentication class runs, the audit actor is anonymous;
``Cache-Control: no-store``): ``permissions.BookingEnabled`` (404 ``booking_disabled`` while off) and
``permissions.BookingTokenRequired`` (a booking's own pages, by its management token), throttled per
client IP (``public_booking``: requests and resends; ``public_booking_read``: reads; the code with
``public_unlock``):

- ``public/booking/`` GET ``?lang=``: branding, lines, terms, the information to read; POST the request
  (201 ``{code, token, manage_url, status, contact_masked, awaiting, verification, notices}``);
- ``public/booking/availability/`` GET ``?line=&from=&to=``: ``available``, ``limited`` or ``full``
  per bookable slot, nothing else;
- ``public/booking/<token>/`` GET: the booking's own page (state, slot, line, kg, masked name and
  contact; the partita once converted); works while the booking exists, also when the booking is
  switched off;
- ``public/booking/<token>/verify/`` POST ``{code}``; ``.../resend/`` POST; ``.../cancel/`` POST.
"""

from decimal import Decimal

from django.core.exceptions import ObjectDoesNotExist
from django.db.models import Q
from django.urls import path
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework.exceptions import APIException, Throttled
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import (
    AdminPolicy,
    AppConfiguration,
    Booking,
    BookingCalendar,
    BookingClosure,
    PrivacyNotice,
    ProcessingLine,
)
from ..pagination import StandardPagination
from ..permissions import STAFF, BookingEnabled, BookingTokenRequired, capability, fields_require, user_role
from ..public_payloads import (
    booking_availability,
    booking_created,
    booking_info,
    booking_public,
    public_absolute_url,
)
from ..services import booking as service
from ..throttling import PublicBookingRateThrottle, PublicBookingReadRateThrottle, PublicUnlockRateThrottle
from .policy_sections import section_view

MANAGE = capability("booking.manage")
CHECKIN = capability("booking.checkin")


def _iso(moment):
    return timezone.localtime(moment).isoformat() if moment else None


def _kg(value):
    return service.kg_text(value)


def _ticket_of(booking):
    try:
        return booking.queue_ticket
    except ObjectDoesNotExist:
        return None


def _int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _date_param(value):
    """A query's date (AAAA-MM-GG), None when absent; 400 ``invalid_range`` when malformed or impossible."""
    if not value:
        return None
    try:
        day = parse_date(value)
    except ValueError:
        day = None
    if day is None:
        raise service.BookingError(400, "invalid_range", "Data non valida (AAAA-MM-GG).")
    return day


def manage_url(request, token) -> str:
    return public_absolute_url(request, f"/public/booking/manage?t={token}")


# --- payloads of the office -------------------------------------------------------------------


def calendar_data(calendar, policy=None) -> dict:
    line = calendar.line
    capacity = service.slot_capacity(line, calendar.slot_minutes, policy)
    return {
        "id": calendar.id,
        "line_id": line.id,
        "line_code": line.code,
        "line_name": line.name,
        "line_capacity_t_per_8h": str(line.capacity_t_per_8h) if line.capacity_t_per_8h is not None else None,
        "is_active": calendar.is_active,
        "slot_minutes": calendar.slot_minutes,
        "weekly_hours": calendar.weekly_hours or {},
        "min_kg": _kg(calendar.min_kg),
        "max_kg": _kg(calendar.max_kg),
        "valid_from": calendar.valid_from.isoformat() if calendar.valid_from else None,
        "valid_to": calendar.valid_to.isoformat() if calendar.valid_to else None,
        "slot_capacity_kg": _kg(capacity),
        "updated_at": _iso(calendar.updated_at),
    }


def closure_data(closure) -> dict:
    return {"id": closure.id, "calendar_id": closure.calendar_id, "starts_at": _iso(closure.starts_at),
            "ends_at": _iso(closure.ends_at), "reason": closure.reason, "created_at": _iso(closure.created_at)}


def notice_data(notice) -> dict:
    return {"id": notice.id, "purpose": notice.purpose, "version": notice.version, "title": notice.title,
            "body_it": notice.body_it, "body_en": notice.body_en, "published_at": _iso(notice.published_at),
            "published_by_username": notice.published_by.get_username() if notice.published_by_id else None}


def booking_data(booking, *, staff, history=None) -> dict:
    """A booking for the office: the STAFF see the contact's phone and e-mail, the tablet the name only."""
    slot = booking.slot
    ticket = _ticket_of(booking)
    customer = booking.customer if booking.customer_id else None
    actions = service.allowed_actions(booking)
    data = {
        "id": booking.id,
        "code": booking.code,
        "status": booking.status,
        "source": booking.source,
        "confirmation_mode": booking.confirmation_mode,
        "slot": {"id": slot.id, "line_id": slot.line_id, "line_code": slot.line.code, "line_name": slot.line.name,
                 "starts_at": _iso(slot.starts_at), "ends_at": _iso(slot.ends_at)},
        "estimated_kg": _kg(booking.estimated_kg),
        "is_organic": booking.is_organic,
        "certification": booking.certification,
        "oil_destination": booking.oil_destination,
        "language": booking.language,
        "contact_name": booking.contact_name,
        "customer": {"id": customer.id, "customer_number": customer.customer_number, "full_name": customer.full_name}
        if customer is not None else None,
        "queue_ticket": {"id": ticket.id, "queue_number": ticket.queue_number, "status": ticket.status} if ticket else None,
        "privacy_notice_version": booking.privacy_notice.version if booking.privacy_notice_id else None,
        "confirmed_at": _iso(booking.confirmed_at),
        "overbooked_reason": booking.overbooked_reason,
        "cancelled_at": _iso(booking.cancelled_at),
        "cancel_reason": booking.cancel_reason,
        "checked_in_at": _iso(booking.checked_in_at),
        "converted_at": _iso(booking.converted_at),
        "no_show_at": _iso(booking.no_show_at),
        "anonymized_at": _iso(booking.anonymized_at),
        "created_at": _iso(booking.created_at),
        "warnings": service.booking_warnings(booking, history=history),
        "allowed_actions": actions if staff else [action for action in actions if action == "check_in"],
    }
    if staff:
        data["contact_phone"] = booking.contact_phone
        data["contact_email"] = booking.contact_email
    return data


def _is_staff(request) -> bool:
    return user_role(request.user) in STAFF


def _bookings():
    return Booking.objects.select_related("slot__line", "customer", "privacy_notice", "queue_ticket")


class BookingApiView(APIView):
    """The office's views: a BookingError is its ``{detail, code, ...}`` with its status."""

    def handle_exception(self, exc):
        if isinstance(exc, service.BookingError):
            return Response(exc.as_dict(), status=exc.status)
        return super().handle_exception(exc)


class OverviewView(BookingApiView):
    permission_classes = [MANAGE]

    def get(self, request):
        policy = AdminPolicy.get_current()
        config = AppConfiguration.get_current()
        notice = service.current_notice()
        calendars = {calendar.line_id: calendar for calendar in BookingCalendar.objects.all()}
        channels = service.channel_status(config)
        effective = policy.booking_confirmation
        if effective == service.MODE_VERIFY and not any(channels.values()):
            effective = service.MODE_MANUAL
        return Response({
            "enabled": policy.booking_enabled,
            "confirmation": policy.booking_confirmation,
            "effective_confirmation": effective,
            "queue_priority": policy.booking_queue_priority,
            "channels": channels,
            "privacy_notice": {"id": notice.id, "version": notice.version, "title": notice.title,
                               "published_at": _iso(notice.published_at)} if notice else None,
            "lines": [
                {"id": line.id, "code": line.code, "name": line.name,
                 "capacity_t_per_8h": str(line.capacity_t_per_8h) if line.capacity_t_per_8h is not None else None,
                 "calendar_id": calendars[line.id].id if line.id in calendars else None,
                 "calendar_active": calendars[line.id].is_active if line.id in calendars else False}
                for line in ProcessingLine.objects.filter(is_active=True).order_by("code")
            ],
            "pending_count": Booking.objects.filter(status=Booking.STATUS_PENDING, slot__ends_at__gt=timezone.now()).count(),
        })


class CalendarListView(BookingApiView):
    permission_classes = [MANAGE]

    def get(self, request):
        policy = AdminPolicy.get_current()
        return Response([calendar_data(item, policy) for item in BookingCalendar.objects.select_related("line")])

    def post(self, request):
        calendar = service.create_calendar(request.data, actor=request.user)
        return Response(calendar_data(calendar), status=201)


class CalendarDetailView(BookingApiView):
    permission_classes = [MANAGE]

    def get(self, request, pk):
        calendar = BookingCalendar.objects.select_related("line").filter(pk=pk).first()
        if calendar is None:
            raise service.BookingError(404, "not_found", "Calendario non trovato.")
        return Response(calendar_data(calendar))

    def patch(self, request, pk):
        calendar = service.update_calendar(pk, request.data, actor=request.user)
        return Response(calendar_data(calendar))


class ClosureListView(BookingApiView):
    permission_classes = [MANAGE]

    def get(self, request):
        rows = BookingClosure.objects.all()
        start = _date_param(request.query_params.get("from"))
        end = _date_param(request.query_params.get("to"))
        if start:
            rows = rows.filter(ends_at__date__gte=start)
        if end:
            rows = rows.filter(starts_at__date__lte=end)
        return Response([closure_data(item) for item in rows[:500]])

    def post(self, request):
        closure, warnings = service.create_closure(request.data, actor=request.user)
        return Response({**closure_data(closure), "warnings": warnings}, status=201)


class ClosureDetailView(BookingApiView):
    permission_classes = [MANAGE]

    def delete(self, request, pk):
        service.delete_closure(pk, actor=request.user)
        return Response(status=204)


class PrivacyNoticeListView(BookingApiView):
    permission_classes = [MANAGE]

    def get(self, request):
        return Response([notice_data(item) for item in PrivacyNotice.objects.select_related("published_by")])

    def post(self, request):
        notice = service.publish_notice(request.data, actor=request.user)
        return Response(notice_data(notice), status=201)


class SlotListView(BookingApiView):
    permission_classes = [MANAGE]

    def get(self, request):
        policy = AdminPolicy.get_current()
        start, end = service.parse_range(request.query_params.get("from"), request.query_params.get("to"))
        calendars = BookingCalendar.objects.select_related("line").filter(is_active=True)
        line = request.query_params.get("line")
        if line:
            calendars = calendars.filter(line_id=_int(line))
        now = timezone.now()
        results = []
        for calendar in calendars:
            for row in service.slot_rows(calendar, start, end, policy=policy, now=now):
                limit = service.kg(Decimal(row["capacity_kg"]) * Decimal(policy.booking_overbooking_ratio))
                results.append({
                    "line_id": calendar.line_id,
                    "calendar_id": calendar.id,
                    "slot_id": row["slot"].id if row["slot"] else None,
                    "starts_at": _iso(row["starts_at"]),
                    "ends_at": _iso(row["ends_at"]),
                    "capacity_kg": _kg(row["capacity_kg"]),
                    "limit_kg": _kg(limit),
                    "confirmed_kg": _kg(row["confirmed_kg"]),
                    "pending_kg": _kg(row["pending_kg"]),
                    "remaining_kg": _kg(limit - row["confirmed_kg"]),
                    "bookings_count": row["bookings_count"],
                    "closed": row["closed"],
                    "past": row["ends_at"] <= now,
                    "availability": service.availability_of(row["capacity_kg"], row["confirmed_kg"], policy=policy,
                                                            min_kg=calendar.min_kg),
                })
        results.sort(key=lambda item: (item["starts_at"], item["line_id"]))
        return Response({"from": start.isoformat(), "to": end.isoformat(), "results": results})


def _filtered(request):
    rows = _bookings()
    params = request.query_params
    statuses = [item for item in (params.get("status") or "").split(",") if item]
    if statuses:
        rows = rows.filter(status__in=statuses)
    if params.get("line"):
        rows = rows.filter(slot__line_id=_int(params.get("line")))
    if params.get("source"):
        rows = rows.filter(source=params.get("source"))
    if params.get("date"):
        rows = rows.filter(slot__starts_at__date=_date_param(params.get("date")))
    elif params.get("from") or params.get("to"):
        start, end = service.parse_range(params.get("from"), params.get("to"), max_days=400)
        rows = rows.filter(slot__starts_at__date__gte=start, slot__starts_at__date__lte=end)
    search = (params.get("search") or "").strip()
    if search:
        rows = rows.filter(Q(code__icontains=search) | Q(contact_name__icontains=search)
                           | Q(customer__customer_number__icontains=search) | Q(customer__full_name__icontains=search))
    return rows.order_by("slot__starts_at", "id")


class BookingListView(BookingApiView):
    permission_classes = [MANAGE]

    def get(self, request):
        paginator = StandardPagination()
        page = paginator.paginate_queryset(_filtered(request), request, view=self)
        staff = _is_staff(request)
        history = service.history_counts(page)
        return paginator.get_paginated_response([booking_data(item, staff=staff, history=history.get(item.id, 0)) for item in page])

    def post(self, request):
        booking, token, warnings = service.create_by_office(request.data, actor=request.user)
        booking = _bookings().get(pk=booking.pk)
        return Response({**booking_data(booking, staff=True), "warnings": warnings, "manage_url": manage_url(request, token)},
                        status=201)


def _detail(request, booking, **extra):
    booking = _bookings().get(pk=booking.pk)
    data = booking_data(booking, staff=_is_staff(request))
    if extra.get("warnings") is not None:
        data["warnings"] = extra.pop("warnings")
    data.update(extra)
    return data


class BookingDetailView(BookingApiView):
    permission_classes = [MANAGE]

    def get(self, request, pk):
        booking = _bookings().filter(pk=pk).first()
        if booking is None:
            raise service.BookingError(404, "not_found", "Prenotazione non trovata.")
        data = booking_data(booking, staff=_is_staff(request))
        data["notifications"] = [
            {"id": item.id, "event": item.event, "channel": item.channel, "status": item.status, "error_code": item.error_code,
             "created_at": _iso(item.created_at), "sent_at": _iso(item.sent_at)}
            for item in booking.notifications.order_by("-created_at", "-id")[:50]
        ]
        data["no_show_count"] = service.no_show_count(booking)
        return Response(data)


class BookingConfirmView(BookingApiView):
    permission_classes = [MANAGE]

    def post(self, request, pk):
        body = request.data if isinstance(request.data, dict) else {}
        booking, warnings = service.confirm(pk, actor=request.user, overbook_reason=body.get("overbook_reason") or "")
        return Response(_detail(request, booking, warnings=warnings))


class BookingCancelView(BookingApiView):
    permission_classes = [MANAGE]

    def post(self, request, pk):
        body = request.data if isinstance(request.data, dict) else {}
        booking = service.cancel_by_mill(pk, body.get("reason"), actor=request.user)
        return Response(_detail(request, booking))


class BookingReissueLinkView(BookingApiView):
    permission_classes = [MANAGE]

    def post(self, request, pk):
        booking, token = service.reissue_link(pk, actor=request.user)
        return Response({"id": booking.id, "code": booking.code, "manage_url": manage_url(request, token)})


class BookingCheckInView(BookingApiView):
    # a new customer and the customer's consent are the office's (the tablet only looks customers up,
    # as on the customers' API; the consent is customers.manage)
    permission_classes = [CHECKIN, fields_require(STAFF, "new_customer", "consent")]

    def post(self, request, pk):
        body = request.data if isinstance(request.data, dict) else {}
        booking, ticket, warnings = service.check_in(
            pk, actor=request.user, customer_id=body.get("customer_id"), new_customer=body.get("new_customer"),
            consent=body.get("consent"), context={"request": request},
        )
        return Response(_detail(request, booking, warnings=warnings))


class BookingStatsView(BookingApiView):
    permission_classes = [MANAGE]

    def get(self, request):
        return Response(service.stats(request.query_params.get("from"), request.query_params.get("to")))


# --- public -----------------------------------------------------------------------------------


class PublicBookingApiView(APIView):
    """The public pages: anonymous (no authentication class), ``Cache-Control: no-store``, every refusal
    with its stable ``code`` (``throttled``, ``booking_disabled``, ``not_found`` included)."""

    authentication_classes = []

    def initial(self, request, *args, **kwargs):
        """DRF's ``initial`` with the throttles before the permissions: ``BookingTokenRequired`` looks the
        token up in the database (and answers 404), so an unknown token is throttled as a known one."""
        self.format_kwarg = self.get_format_suffix(**kwargs)
        neg = self.perform_content_negotiation(request)
        request.accepted_renderer, request.accepted_media_type = neg
        version, scheme = self.determine_version(request, *args, **kwargs)
        request.version, request.versioning_scheme = version, scheme
        self.perform_authentication(request)
        self.check_throttles(request)
        self.check_permissions(request)

    def handle_exception(self, exc):
        if isinstance(exc, service.ContactThrottled):
            # the contact's limit answered exactly as the throttle per IP (detail, Retry-After, code)
            exc = Throttled(wait=PublicBookingRateThrottle().duration)
        elif isinstance(exc, service.BookingError):
            return Response(exc.as_dict(), status=exc.status)
        response = super().handle_exception(exc)
        if isinstance(exc, APIException) and isinstance(response.data, dict):
            response.data.setdefault("code", exc.default_code)
        return response

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


def _public_booking(booking):
    booking = Booking.objects.select_related("slot__line", "customer", "queue_ticket").get(pk=booking.pk)
    limit = service.cancel_until(booking)
    cancellable = booking.status in service.ACTIVE and timezone.now() <= limit
    return booking_public(booking, cancel_until=limit if booking.status in service.ACTIVE else None, cancellable=cancellable,
                          ticket=_ticket_of(booking))


class PublicBookingView(PublicBookingApiView):
    permission_classes = [BookingEnabled]

    def get_throttles(self):
        return [PublicBookingRateThrottle()] if self.request.method == "POST" else [PublicBookingReadRateThrottle()]

    def get(self, request):
        language = "en" if request.query_params.get("lang") == "en" else "it"
        calendars = [calendar for calendar in BookingCalendar.objects.select_related("line").filter(is_active=True, line__is_active=True)
                     if calendar.line.capacity_t_per_8h is not None]
        config = AppConfiguration.get_current()
        channels = [channel for channel, enabled in service.channel_status(config).items() if enabled]
        return Response(booking_info(request, config, AdminPolicy.get_current(), calendars, service.current_notice(), language,
                                     channels))

    def post(self, request):
        booking, token = service.request_public(request.data, actor=request.user)
        return Response(booking_created(booking, token, manage_url(request, token)), status=201)


class PublicAvailabilityView(PublicBookingApiView):
    permission_classes = [BookingEnabled]
    throttle_classes = [PublicBookingReadRateThrottle]

    def get(self, request):
        line_id = _int(request.query_params.get("line"))
        if line_id is None:
            raise service.BookingError(400, "invalid_slot", "Indica la linea.")
        calendar, slots = service.public_availability(line_id, request.query_params.get("from"), request.query_params.get("to"))
        return Response(booking_availability(calendar.line_id, slots))


class PublicBookingDetailView(PublicBookingApiView):
    permission_classes = [BookingTokenRequired]
    throttle_classes = [PublicBookingReadRateThrottle]

    def get(self, request, token):
        return Response(_public_booking(request.booking))


class PublicBookingVerifyView(PublicBookingApiView):
    permission_classes = [BookingEnabled, BookingTokenRequired]
    throttle_classes = [PublicUnlockRateThrottle]

    def post(self, request, token):
        body = request.data if isinstance(request.data, dict) else {}
        booking = service.verify(request.booking.pk, body.get("code"), actor=request.user)
        return Response(_public_booking(booking))


class PublicBookingResendView(PublicBookingApiView):
    permission_classes = [BookingEnabled, BookingTokenRequired]
    throttle_classes = [PublicBookingRateThrottle]

    def post(self, request, token):
        booking = service.resend_code(request.booking.pk, actor=request.user)
        return Response(_public_booking(booking))


class PublicBookingCancelView(PublicBookingApiView):
    permission_classes = [BookingTokenRequired]
    throttle_classes = [PublicUnlockRateThrottle]

    def post(self, request, token):
        booking = service.cancel_by_customer(request.booking.pk, actor=request.user)
        return Response(_public_booking(booking))


urlpatterns = [
    path("admin-policy/booking/", section_view("booking").as_view(), name="admin-policy-booking"),
    path("booking/overview/", OverviewView.as_view(), name="booking-overview"),
    path("booking/calendars/", CalendarListView.as_view(), name="booking-calendars"),
    path("booking/calendars/<int:pk>/", CalendarDetailView.as_view(), name="booking-calendar"),
    path("booking/closures/", ClosureListView.as_view(), name="booking-closures"),
    path("booking/closures/<int:pk>/", ClosureDetailView.as_view(), name="booking-closure"),
    path("booking/privacy-notices/", PrivacyNoticeListView.as_view(), name="booking-privacy-notices"),
    path("booking/slots/", SlotListView.as_view(), name="booking-slots"),
    path("booking/bookings/", BookingListView.as_view(), name="booking-bookings"),
    path("booking/bookings/<int:pk>/", BookingDetailView.as_view(), name="booking-booking"),
    path("booking/bookings/<int:pk>/confirm/", BookingConfirmView.as_view(), name="booking-confirm"),
    path("booking/bookings/<int:pk>/cancel/", BookingCancelView.as_view(), name="booking-cancel"),
    path("booking/bookings/<int:pk>/reissue-link/", BookingReissueLinkView.as_view(), name="booking-reissue-link"),
    path("booking/bookings/<int:pk>/check-in/", BookingCheckInView.as_view(), name="booking-check-in"),
    path("booking/stats/", BookingStatsView.as_view(), name="booking-stats"),
    path("public/booking/", PublicBookingView.as_view(), name="public-booking"),
    path("public/booking/availability/", PublicAvailabilityView.as_view(), name="public-booking-availability"),
    path("public/booking/<str:token>/", PublicBookingDetailView.as_view(), name="public-booking-detail"),
    path("public/booking/<str:token>/verify/", PublicBookingVerifyView.as_view(), name="public-booking-verify"),
    path("public/booking/<str:token>/resend/", PublicBookingResendView.as_view(), name="public-booking-resend"),
    path("public/booking/<str:token>/cancel/", PublicBookingCancelView.as_view(), name="public-booking-cancel"),
]
