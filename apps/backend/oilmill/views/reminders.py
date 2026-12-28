"""WP-NOT, staff notifications and manual reminders (docs/specs/amministrazione-sian-pacchetti.md §7.4).

Paths: /credits/remind/[preview/], /credits/{id}/reminders/, /staff-alerts/summary/,
/admin-policy/notifications/, /customers/{id}/reminders-opt-out/.

Included by config/urls.py under /api/v1/ before the router (FEATURE_URL_MODULES): paths here
are relative to it and must not overlap those of another module. Permissions are declarative
(oilmill.permissions); the logic stays in services.notices (the reminders, F8's sending path)
and services.staff_alerts (the panel's counts). Errors are ``{detail, code, ...}``.

- ``POST /credits/remind/`` (STAFF) ``{credit_ids, channels}`` -> 202 ``{results, summary}``:
  the outcome per credit and per channel (``services.notices.request_reminders``). When every
  credit is refused for the same reason (``no_open_credit``, ``reminder_too_soon``,
  ``recent_payment``) the answer is 409 with that code and the same body. Idempotent with
  ``Idempotency-Key`` (ids, states and codes only are stored).
- ``POST /credits/remind/preview/`` (STAFF) ``{credit_id, channel}`` -> ``{subject, body,
  last_payment_at, last_payment, warnings, ...}``; 404, 409 ``no_open_credit``,
  ``no_template``, ``template_invalid``.
- ``GET /credits/{id}/reminders/`` (STAFF): the reminders of the credit, without text or contact.
- ``GET /staff-alerts/summary/`` (STAFF): ``{overdue_credits, pending_corrections, open_items,
  sian_due}``.
- ``GET`` (STAFF), ``PATCH`` (ADMINS) ``/admin-policy/notifications/``: the section
  ``notifications`` of the AdminPolicy; 400 ``invalid_policy`` with the errors per field; audit
  ``policy.changed {section, before, after}``.
- ``PUT /customers/{id}/reminders-opt-out/`` (STAFF) ``{reminders_opt_out: bool}`` -> ``{id,
  customer_number, reminders_opt_out, reminders_opt_out_at, version}``: the customer's
  objection to the reminders (review D1), audited ``customer.reminders_opt_out_changed``; a
  customer who objected is refused ``reminders_opt_out``.
"""

from django.db import transaction
from django.urls import path
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import AdminPolicy, Customer, CustomerNotification, PartitaCredit
from ..permissions import ADMINS, OFFICE, STAFF, roles_required
from ..services import notices, staff_alerts
from ..services.audit import record as audit
from .common import error_response

MAX_CREDITS = 200
REFUSALS = (notices.NO_OPEN_CREDIT, notices.REMINDERS_OPT_OUT, notices.REMINDER_TOO_SOON, notices.RECENT_PAYMENT,
            notices.ADVANCES_COVER_THE_DEBT)
REFUSAL_DETAILS = {
    notices.ADVANCES_COVER_THE_DEBT: "Gli acconti del cliente coprono il debito: imputali invece di inviare il riepilogo.",
    notices.NO_OPEN_CREDIT: "Nessun credito aperto da sollecitare.",
    notices.REMINDERS_OPT_OUT: "Il cliente si è opposto all'invio dei riepiloghi di pagamento.",
    notices.REMINDER_TOO_SOON: "Al cliente è già stato inviato un riepilogo di recente.",
    notices.RECENT_PAYMENT: "Il cliente ha un incasso registrato nelle ultime 24 ore: verificare prima di inviare.",
}


def _int(value):
    if isinstance(value, bool):
        return None
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    return number if number > 0 and str(number) == str(value).strip() else None


def _channels(data):
    channels = data.get("channels")
    if not isinstance(channels, list) or not channels or any(channel not in notices.CHANNELS for channel in channels):
        return None
    return list(dict.fromkeys(channels))


def _summary(results) -> dict:
    """How many credits were reminded, how many notices queued and skipped, by reason."""
    summary = {"credits": len(results), "reminded": 0, "refused": 0, "queued": 0, "skipped": 0, "by_reason": {}}
    reasons = summary["by_reason"]
    for result in results:
        if result["code"]:
            summary["refused"] += 1
            reasons[result["code"]] = reasons.get(result["code"], 0) + 1
            continue
        if result["ok"]:
            summary["reminded"] += 1
        for outcome in result["channels"].values():
            if outcome["ok"]:
                summary["queued"] += 1
            else:
                summary["skipped"] += 1
                reasons[outcome["code"]] = reasons.get(outcome["code"], 0) + 1
    return summary


class CreditRemindView(APIView):
    permission_classes = [roles_required(*STAFF)]

    @idempotent()
    def post(self, request):
        if not isinstance(request.data, dict):
            return error_response("Corpo della richiesta non valido.", "invalid")
        raw_ids = request.data.get("credit_ids")
        ids = [_int(value) for value in raw_ids] if isinstance(raw_ids, list) else None
        if not ids or None in ids:
            return error_response("Indicare i crediti da sollecitare (credit_ids).", "invalid_credits")
        ids = list(dict.fromkeys(ids))
        if len(ids) > MAX_CREDITS:
            return error_response(f"Al massimo {MAX_CREDITS} crediti per volta.", "too_many_credits", max=MAX_CREDITS)
        channels = _channels(request.data)
        if channels is None:
            return error_response("Selezionare almeno un canale tra email e sms.", "invalid_channels")
        results = notices.request_reminders(ids, channels, actor=request.user)
        body = {"results": results, "summary": _summary(results)}
        codes = {result["code"] for result in results}
        if len(codes) == 1 and next(iter(codes)) in REFUSALS:
            code = next(iter(codes))
            return Response({"detail": REFUSAL_DETAILS[code], "code": code, **body}, status=status.HTTP_409_CONFLICT)
        return Response(body, status=status.HTTP_202_ACCEPTED)


class CreditRemindPreviewView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def post(self, request):
        if not isinstance(request.data, dict):
            return error_response("Corpo della richiesta non valido.", "invalid")
        credit_id = _int(request.data.get("credit_id"))
        if credit_id is None:
            return error_response("Indicare il credito (credit_id).", "invalid_credits")
        channel = request.data.get("channel")
        if channel not in notices.CHANNELS:
            return error_response("Canale non valido: email o sms.", "invalid_channels")
        return Response(notices.preview_reminder(credit_id, channel))


def _reminder_data(item, now):
    expired = notices.is_expired(item, now)  # lost on the way: shown as failed, never sent late
    return {
        "id": item.id,
        "ticket_id": item.ticket_id,
        "channel": item.channel,
        "language": item.language,
        "status": CustomerNotification.STATUS_FAILED if expired else item.status,
        "error_code": notices.EXPIRED if expired else item.error_code,
        "created_at": item.created_at,
        "sent_at": item.sent_at,
        "requested_by_username": item.requested_by.get_username() if item.requested_by_id else None,
    }


class CreditRemindersView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        credit = PartitaCredit.objects.filter(pk=pk).only("id", "ticket_id").first()
        if credit is None:
            return error_response("Credito non trovato.", "not_found", status.HTTP_404_NOT_FOUND)
        now = timezone.now()
        items = notices.reminder_history(credit)[:100]
        return Response({"credit_id": credit.id, "results": [_reminder_data(item, now) for item in items]})


class StaffAlertsSummaryView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        return Response(staff_alerts.summary())


SECTION = "notifications"
INTERVAL_RANGE = (1, 365)


def _policy_data(policy) -> dict:
    data = {field: getattr(policy, field) for field in AdminPolicy.SECTIONS[SECTION]}
    data["updated_at"] = policy.updated_at
    data["updated_by_username"] = policy.updated_by.get_username() if policy.updated_by_id else None
    return data


def _validate_policy(data) -> tuple:
    """``(changes, errors)`` of a PATCH of the section: its own fields only, with their types."""
    fields = AdminPolicy.SECTIONS[SECTION]
    changes, errors = {}, {}
    for key, value in data.items():
        if key not in fields:
            errors[key] = "Campo non modificabile in questa sezione."
            continue
        if key == "reminder_min_interval_days":
            if isinstance(value, bool) or not isinstance(value, (int, str)) or _int(value) is None:
                errors[key] = f"Un numero intero di giorni tra {INTERVAL_RANGE[0]} e {INTERVAL_RANGE[1]}."
                continue
            number = _int(value)
            if not INTERVAL_RANGE[0] <= number <= INTERVAL_RANGE[1]:
                errors[key] = f"Un numero intero di giorni tra {INTERVAL_RANGE[0]} e {INTERVAL_RANGE[1]}."
                continue
            changes[key] = number
        elif not isinstance(value, bool):
            errors[key] = "Vero o falso."
        else:
            changes[key] = value
    return changes, errors


class NotificationsPolicyView(APIView):
    permission_classes = [roles_required(*ADMINS, read=(OFFICE,))]

    def get(self, request):
        return Response(_policy_data(AdminPolicy.get_current()))

    def patch(self, request):
        if not isinstance(request.data, dict):
            return error_response("Corpo della richiesta non valido.", "invalid_policy")
        changes, errors = _validate_policy(request.data)
        if errors:
            return error_response("Regole delle notifiche non valide.", "invalid_policy", errors=errors)
        with transaction.atomic():
            AdminPolicy.get_current()
            policy = AdminPolicy.objects.select_for_update().get(pk=1)
            before = {field: getattr(policy, field) for field in changes}
            changed = {field: value for field, value in changes.items() if before[field] != value}
            if changed:
                for field, value in changed.items():
                    setattr(policy, field, value)
                policy.updated_by = request.user
                policy.save(update_fields=[*changed, "updated_by", "updated_at"])
                previous = {field: before[field] for field in changed}
                audit(
                    "policy.changed",
                    {"section": SECTION, "before": previous, "after": changed},
                    actor=request.user,
                    target=policy,
                    before=previous,
                    after=changed,
                )
        return Response(_policy_data(policy))


class CustomerRemindersOptOutView(APIView):
    """The customer's objection to the payment reminders (D1)."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=("id", "customer_number", "reminders_opt_out", "version"))
    def put(self, request, pk):
        value = request.data.get("reminders_opt_out") if isinstance(request.data, dict) else None
        if not isinstance(value, bool):
            return error_response("Indicare reminders_opt_out (vero o falso).", "invalid", field="reminders_opt_out")
        if not Customer.objects.filter(pk=pk).exists():
            return error_response("Cliente non trovato.", "not_found", status.HTTP_404_NOT_FOUND)
        customer = notices.set_reminders_opt_out(pk, opt_out=value, actor=request.user)
        if customer is None:
            return error_response("Cliente non trovato.", "not_found", status.HTTP_404_NOT_FOUND)
        return Response({
            "id": customer.id,
            "customer_number": customer.customer_number,
            "reminders_opt_out": customer.reminders_opt_out,
            "reminders_opt_out_at": customer.reminders_opt_out_at,
            "version": customer.version,
        })


urlpatterns = [
    path("credits/remind/", CreditRemindView.as_view(), name="credits-remind"),
    path("credits/remind/preview/", CreditRemindPreviewView.as_view(), name="credits-remind-preview"),
    path("credits/<int:pk>/reminders/", CreditRemindersView.as_view(), name="credit-reminders"),
    path("staff-alerts/summary/", StaffAlertsSummaryView.as_view(), name="staff-alerts-summary"),
    path("admin-policy/notifications/", NotificationsPolicyView.as_view(), name="admin-policy-notifications"),
    path("customers/<int:pk>/reminders-opt-out/", CustomerRemindersOptOutView.as_view(), name="customer-reminders-opt-out"),
]
