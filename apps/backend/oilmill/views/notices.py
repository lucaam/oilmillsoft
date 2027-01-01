"""Customer notices ("olio pronto"): templates, sends, the bulk notice of the ready partite and the
customers' consents. An own partita (conto proprio) has no customer to write to: its notices answer
409 ``own_partita_not_supported`` and the bulk notice leaves it out.
"""

from django.db import IntegrityError, transaction
from django.urls import path
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import CUSTOMER_PROJECTION, idempotent
from ..models import Customer, CustomerNotification, NotificationTemplate, QueueTicket
from ..permissions import ADMINS, STAFF, roles_required
from ..services import notice_email, notices
from ..services.audit import record as audit
from ..services.partita import require_third_party
from .common import error_response

TEMPLATE_TEXT_FIELDS = ("subject", "body", "is_active")


def _placeholder_detail(errors) -> str:
    names = ", ".join(sorted({f"{{{item['placeholder']}}}" if item.get("placeholder") else item["code"] for item in errors}))
    return f"Segnaposto non ammessi: {names}. Ammessi: " + ", ".join(f"{{{name}}}" for name in notices.PLACEHOLDERS) + "."


def _int_or_none(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


# --- templates --------------------------------------------------------------------------------


class NotificationTemplateSerializer(serializers.ModelSerializer):
    updated_by_username = serializers.SerializerMethodField()

    class Meta:
        model = NotificationTemplate
        fields = ["id", "event", "channel", "language", "subject", "body", "is_active", "updated_at", "updated_by_username"]
        read_only_fields = ["id", "updated_at", "updated_by_username"]

    def get_updated_by_username(self, obj):
        return obj.updated_by.get_username() if obj.updated_by_id else None

    def validate_event(self, value):
        if value not in notices.EVENTS:
            raise serializers.ValidationError("Evento non previsto.")
        return value

    def validate(self, attrs):
        if self.instance is not None:
            # the key of a template does not change: another one is created instead
            for field in ("event", "channel", "language"):
                if field in attrs and attrs[field] != getattr(self.instance, field):
                    raise serializers.ValidationError({field: "Non modificabile."})
        for field in ("subject", "body"):
            if field in attrs:
                found = notices.text_errors(attrs[field])
                if found:
                    raise notices.TemplateTextError(found)
        return attrs


def _template_exists():
    return error_response("Esiste già un template per evento, canale e lingua.", "template_exists", status.HTTP_409_CONFLICT)


def _template_response(template, http_status=status.HTTP_200_OK):
    data = NotificationTemplateSerializer(template).data
    data["warnings"] = notices.warnings_for(template.channel, template.body)
    return Response(data, status=http_status)


def _validated(serializer):
    """``(validated_data, None)`` or ``(None, error response)`` with the stable codes."""
    try:
        serializer.is_valid(raise_exception=False)
    except notices.TemplateTextError as exc:
        return None, error_response(_placeholder_detail(exc.errors), "invalid_placeholder", errors=exc.errors)
    if serializer.errors:
        errors = serializer.errors
        return None, Response({"detail": "Dati del template non validi.", "code": "invalid", **errors}, status=status.HTTP_400_BAD_REQUEST)
    return serializer.validated_data, None


class NotificationTemplateListView(APIView):
    permission_classes = [roles_required(*ADMINS)]

    def get(self, request):
        return Response(NotificationTemplateSerializer(NotificationTemplate.objects.all(), many=True).data)

    def post(self, request):
        key = {field: request.data.get(field) for field in ("event", "channel", "language")}
        if all(isinstance(value, str) for value in key.values()) and NotificationTemplate.objects.filter(**key).exists():
            return _template_exists()
        serializer = NotificationTemplateSerializer(data=request.data)
        data, refused = _validated(serializer)
        if refused:
            return refused
        with transaction.atomic():
            try:
                # two creations of one key can both pass the check above: the unique index decides
                with transaction.atomic():
                    template = serializer.save(updated_by=request.user)
            except IntegrityError as exc:
                if "uq_notification_template" not in str(exc):
                    raise
                return _template_exists()
            audit(
                "notification_template.created",
                {"template_id": template.id, "event": template.event, "channel": template.channel, "language": template.language},
                actor=request.user,
                target=template,
                after={field: getattr(template, field) for field in TEMPLATE_TEXT_FIELDS},
            )
        return _template_response(template, status.HTTP_201_CREATED)


class NotificationTemplateDetailView(APIView):
    permission_classes = [roles_required(*ADMINS)]

    def get(self, request, pk):
        template = NotificationTemplate.objects.filter(pk=pk).first()
        if template is None:
            return error_response("Template non trovato.", "not_found", status.HTTP_404_NOT_FOUND)
        return _template_response(template)

    def patch(self, request, pk):
        with transaction.atomic():
            template = NotificationTemplate.objects.select_for_update().filter(pk=pk).first()
            if template is None:
                return error_response("Template non trovato.", "not_found", status.HTTP_404_NOT_FOUND)
            before = {field: getattr(template, field) for field in TEMPLATE_TEXT_FIELDS}
            serializer = NotificationTemplateSerializer(template, data=request.data, partial=True)
            _data, refused = _validated(serializer)
            if refused:
                return refused
            template = serializer.save(updated_by=request.user)
            after = {field: getattr(template, field) for field in TEMPLATE_TEXT_FIELDS}
            if after != before:
                audit(
                    "notification_template.updated",
                    {"template_id": template.id, "event": template.event, "channel": template.channel, "language": template.language},
                    actor=request.user,
                    target=template,
                    before=before,
                    after=after,
                )
        return _template_response(template)


class NotificationTemplatePreviewView(APIView):
    """``{ticket_id?, subject?, body?}`` -> ``{subject, body, warnings, html}``: the stored template, or
    the draft texts of the editor, with the values of a real partita or sample values; ``html`` is
    the email as it leaves (the logo as a data: URI), null for an SMS."""

    permission_classes = [roles_required(*ADMINS)]

    def post(self, request, pk):
        template = NotificationTemplate.objects.filter(pk=pk).first()
        if template is None:
            return error_response("Template non trovato.", "not_found", status.HTTP_404_NOT_FOUND)
        if not isinstance(request.data, dict):
            return error_response("Corpo della richiesta non valido.", "invalid")
        subject = request.data.get("subject", template.subject)
        body = request.data.get("body", template.body)
        if not isinstance(subject, str) or not isinstance(body, str):
            return error_response("Oggetto e testo devono essere testo.", "invalid")
        found = notices.text_errors(subject) + notices.text_errors(body)
        if found:
            return error_response(_placeholder_detail(found), "invalid_placeholder", errors=found)
        # the base the worker uses (it has no request): the preview shows the link that leaves
        base_url = notices.public_base_url()
        ticket_id = request.data.get("ticket_id")
        if template.event in notices.BOOKING_EVENTS:
            # a booking's message has no partita to preview it on: the sample values
            ticket_id = None
        sample = ticket_id in (None, "")
        if not sample:
            ticket = (
                QueueTicket.objects.select_related("customer", "batch", "campaign")
                .prefetch_related("weighings")
                .filter(pk=_int_or_none(ticket_id))
                .first()
            )
            if ticket is None:
                return error_response("Partita non trovata.", "not_found", status.HTTP_404_NOT_FOUND)
            values = notices.values_for(ticket, template.language, base_url=base_url, create_link=False)
        else:
            values = notices.sample_values(template.language, base_url=base_url)
        rendered = notices.render_text(body, values)
        rendered_subject = notices.render_text(subject, values)
        html = None
        if template.channel == notices.EMAIL:
            html = notice_email.preview(rendered_subject, rendered, language=template.language, portal_url=values["portal_url"],
                                        sample=sample)
        return Response({
            "subject": rendered_subject,
            "body": rendered,
            # the length of the SMS that would leave; the placeholders on the text before its rendering
            "warnings": notices.warnings_for(template.channel, body, rendered=rendered),
            "html": html,
        })


# --- sending ----------------------------------------------------------------------------------

DETAILS = {
    notices.NO_TEMPLATE: "Nessun template attivo per questo canale.",
    notices.NO_CONSENT: "Il cliente non ha dato il consenso per questo canale.",
    notices.NO_CONTACT: "Manca il recapito del cliente per questo canale.",
    notices.CHANNEL_DISABLED: "Canale non abilitato in Configurazione.",
}


def parse_channels(data):
    channels = data.get("channels")
    if not isinstance(channels, list) or not channels or any(channel not in notices.CHANNELS for channel in channels):
        return None
    return list(dict.fromkeys(channels))


class CustomerNotificationSendView(APIView):
    """``{ticket_id, channels}`` -> 202 ``{ticket_id, results: {channel: {ok, status,
    notification_id, code, detail}}}``; ``ok`` means accepted (queued), the outcome comes
    later (``customer_notification.updated``, ``GET /customer-notifications/``).

    Idempotent with ``Idempotency-Key``: a retry gets the stored 202 and its body, and sends
    nothing (``idempotency.STORED`` includes 202)."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent()
    def post(self, request):
        if not isinstance(request.data, dict):
            return error_response("Corpo della richiesta non valido.", "invalid")
        if "subject" in request.data or "message" in request.data:
            return error_response("Oggetto e testo vengono dal template: non si inviano più con la richiesta.", "text_from_template")
        channels = parse_channels(request.data)
        if channels is None:
            return error_response("Selezionare almeno un canale tra email e sms.", "invalid_channels")
        ticket_id = _int_or_none(request.data.get("ticket_id"))
        ticket = QueueTicket.objects.filter(pk=ticket_id).only("id", "status", "account").first() if ticket_id else None
        if ticket is None:
            return error_response("Partita non trovata.", "not_found", status.HTTP_404_NOT_FOUND)
        require_third_party(ticket)  # 409 own_partita_not_supported, whatever its state
        created = notices.request_notifications(ticket.id, channels, actor=request.user) if ticket.status in notices.READY_STATUSES else None
        if created is None:
            return error_response("L'avviso è disponibile solo per moliture completate.", "ticket_not_ready")
        results = {
            channel: {
                "ok": item.status == CustomerNotification.STATUS_QUEUED,
                "status": item.status,
                "notification_id": item.id,
                "code": item.error_code,
                "detail": DETAILS.get(item.error_code, ""),
            }
            for channel, item in created.items()
        }
        return Response({"ticket_id": ticket.id, "results": results}, status=status.HTTP_202_ACCEPTED)


class OilReadyBulkView(APIView):
    """``{channels}`` -> ``{tickets, queued, skipped, by_reason}``."""

    permission_classes = [roles_required(*STAFF)]

    def post(self, request):
        channels = parse_channels(request.data) if isinstance(request.data, dict) else None
        if channels is None:
            return error_response("Selezionare almeno un canale tra email e sms.", "invalid_channels")
        summary = notices.notify_ready(channels, actor=request.user)
        return Response(summary, status=status.HTTP_202_ACCEPTED)


class OilReadyBulkPreviewView(APIView):
    """How many completed partite "notify every ready" would consider (no write)."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        return Response({"tickets": notices.bulk_candidates().count()})


def _notification_data(item, now):
    expired = notices.is_expired(item, now)  # lost on the way: shown as failed, never sent late
    return {
        "id": item.id,
        "ticket_id": item.ticket_id,
        "event": item.event,
        "channel": item.channel,
        "language": item.language,
        "status": CustomerNotification.STATUS_FAILED if expired else item.status,
        "error_code": notices.EXPIRED if expired else item.error_code,
        "created_at": item.created_at,
        "sent_at": item.sent_at,
        "requested_by_username": item.requested_by.get_username() if item.requested_by_id else None,
    }


class CustomerNotificationListView(APIView):
    """``?ticket_id=`` -> ``{results, availability}``: the notices of a partita (newest first)
    and, per channel, whether a new one would be accepted, or the reason why not."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        ticket_id = _int_or_none(request.query_params.get("ticket_id"))
        if ticket_id is None:
            return error_response("Indicare ticket_id.", "ticket_id_required")
        ticket = QueueTicket.objects.select_related("customer").filter(pk=ticket_id).first()
        if ticket is None:
            return error_response("Partita non trovata.", "not_found", status.HTTP_404_NOT_FOUND)
        items = CustomerNotification.objects.filter(ticket=ticket).select_related("requested_by")[:50]
        now = timezone.now()
        return Response({
            "ticket_id": ticket.id,
            "results": [_notification_data(item, now) for item in items],
            "availability": notices.availability(ticket),
        })


# --- consent ----------------------------------------------------------------------------------


class ConsentSerializer(serializers.Serializer):
    consent_email = serializers.BooleanField()
    consent_sms = serializers.BooleanField()
    preferred_language = serializers.ChoiceField(choices=notices.LANGUAGES)


def _consent_data(customer):
    return {
        "id": customer.id,
        "customer_number": customer.customer_number,
        "consent_email": customer.consent_email,
        "consent_sms": customer.consent_sms,
        "consent_updated_at": customer.consent_updated_at,
        "preferred_language": customer.preferred_language,
        "version": customer.version,
    }


class CustomerConsentView(APIView):
    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=CUSTOMER_PROJECTION)
    def put(self, request, pk):
        serializer = ConsentSerializer(data=request.data)
        if not serializer.is_valid():
            return Response({"detail": "Consenso non valido.", "code": "invalid", **serializer.errors}, status=status.HTTP_400_BAD_REQUEST)
        if not Customer.objects.filter(pk=pk).exists():
            return error_response("Cliente non trovato.", "not_found", status.HTTP_404_NOT_FOUND)
        customer = notices.set_consent(pk, actor=request.user, **serializer.validated_data)
        if customer is None:
            return error_response("Cliente non trovato.", "not_found", status.HTTP_404_NOT_FOUND)
        return Response(_consent_data(customer))


urlpatterns = [
    path("notification-templates/", NotificationTemplateListView.as_view(), name="notification-templates"),
    path("notification-templates/<int:pk>/", NotificationTemplateDetailView.as_view(), name="notification-template-detail"),
    path("notification-templates/<int:pk>/preview/", NotificationTemplatePreviewView.as_view(), name="notification-template-preview"),
    path("notifications/oil-ready/bulk/", OilReadyBulkView.as_view(), name="notifications-oil-ready-bulk"),
    path("notifications/oil-ready/candidates/", OilReadyBulkPreviewView.as_view(), name="notifications-oil-ready-candidates"),
    path("customer-notifications/", CustomerNotificationListView.as_view(), name="customer-notifications"),
    path("customers/<int:pk>/notification-consent/", CustomerConsentView.as_view(), name="customer-notification-consent"),
]
