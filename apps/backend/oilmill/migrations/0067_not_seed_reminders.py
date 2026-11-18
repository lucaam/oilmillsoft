"""Wave E, WP-NOT (data; docs/specs/amministrazione-sian-pacchetti.md §7.2):

- the four ``payment_reminder`` templates (Italian and English, email and SMS), with a neutral
  subject and the placeholders WP-NOT adds to services.notices ({queue_number}, {mill_name},
  {amount_due}, {due_date}, {open_total}, {partita_count}). The texts never say "sollecito" or
  "recupero crediti" (payments §2.6). A template that already exists is left alone;
- the staff notification types of §7.3, added to the preferences of the existing staff
  profiles (superuser, admin, office). Device users and empty lists are left alone: an empty
  list gets the role's defaults at the next ``/api/v1/me/`` (views.profile_public), which WP-NOT
  extends with these types.

Reverse: the four templates are deleted and the types removed from every profile.
"""

from django.db import migrations

EVENT = "payment_reminder"
TEMPLATES = (
    (
        "email",
        "it",
        "Riepilogo partita n. {queue_number} – {mill_name}",
        "Gentile cliente,\n"
        "le inviamo il riepilogo della partita n. {queue_number}: importo {amount_due} €, con scadenza il {due_date}.\n"
        "In totale risultano da saldare {open_total} € (partite aperte: {partita_count}).\n"
        "Può saldare presso {mill_name} in contanti, con carta (POS) o con bonifico.\n"
        "Se ha già provveduto, non tenga conto di questo messaggio.\n",
    ),
    (
        "sms",
        "it",
        "",
        "{mill_name}: riepilogo partita n. {queue_number}, importo {amount_due} €, scadenza {due_date}. "
        "Totale da saldare {open_total} € (partite aperte: {partita_count}), in contanti, con POS o bonifico.",
    ),
    (
        "email",
        "en",
        "Summary of batch no. {queue_number} – {mill_name}",
        "Dear customer,\n"
        "here is the summary of batch no. {queue_number}: amount {amount_due} EUR, due on {due_date}.\n"
        "The total still to be paid is {open_total} EUR (open batches: {partita_count}).\n"
        "You can pay at {mill_name} in cash, by card or by bank transfer.\n"
        "If you have already paid, please disregard this message.\n",
    ),
    (
        "sms",
        "en",
        "",
        "{mill_name}: summary of batch no. {queue_number}, amount {amount_due} EUR, due {due_date}. "
        "Total to be paid {open_total} EUR (open batches: {partita_count}), in cash, by card or bank transfer.",
    ),
)

STAFF_ROLES = ("superuser", "admin", "office")
# a copy of the staff types of §7.3 at the time of this migration
STAFF_TYPES = (
    "credit.overdue",
    "payment.recorded",
    "pickup.open_balance",
    "oil_correction.requested",
    "oil_correction.decided",
    "oil_correction.reminder",
    "compliance.override",
    "reconciliation.digest",
    "sian.due",
)


def seed(apps, schema_editor):
    NotificationTemplate = apps.get_model("oilmill", "NotificationTemplate")
    for channel, language, subject, body in TEMPLATES:
        NotificationTemplate.objects.get_or_create(
            event=EVENT, channel=channel, language=language, defaults={"subject": subject, "body": body}
        )
    UserProfile = apps.get_model("oilmill", "UserProfile")
    profiles = UserProfile.objects.filter(role__in=STAFF_ROLES, user__device_token__isnull=True).order_by("id")
    for profile in profiles:
        preferences = list(profile.notification_preferences or [])
        if not preferences:
            continue
        missing = [kind for kind in STAFF_TYPES if kind not in preferences]
        if missing:
            profile.notification_preferences = preferences + missing
            profile.save(update_fields=["notification_preferences"])


def unseed(apps, schema_editor):
    NotificationTemplate = apps.get_model("oilmill", "NotificationTemplate")
    for channel, language, _subject, _body in TEMPLATES:
        NotificationTemplate.objects.filter(event=EVENT, channel=channel, language=language).delete()
    UserProfile = apps.get_model("oilmill", "UserProfile")
    for profile in UserProfile.objects.order_by("id"):
        preferences = list(profile.notification_preferences or [])
        kept = [kind for kind in preferences if kind not in STAFF_TYPES]
        if kept != preferences:
            profile.notification_preferences = kept
            profile.save(update_fields=["notification_preferences"])


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0066_not_policy")]

    operations = [migrations.RunPython(seed, unseed)]
