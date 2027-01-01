"""The migrations of the credits, the stock and the compliance (0059-0067), back to 0058 and forward with
their seeds, and the partita of the fiscal links (0075-0078)."""

import importlib
from datetime import date
from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone

from oilmill.models import (
    MillingBatch,
    NotificationTemplate,
    QueueTicket,
    RegulatoryThreshold,
    StorageTank,
    TankMovement,
)
from oilmill.services import thresholds
from oilmill.tests.migrations.helpers import leaf_migration, migrate

D = Decimal
BEFORE_WAVE_E = "0058_versions_and_idempotency"
WAVE_E_TABLES = {
    "oilmill_adminpolicy", "oilmill_regulatorythreshold", "oilmill_customercampaignprofile", "oilmill_oilcorrection",
    "oilmill_partitacredit", "oilmill_payment", "oilmill_paymentallocation", "oilmill_fiscaldocument",
    "oilmill_fiscaldocumentcredit", "oilmill_reconciliationitem",
}


def _old_partita(apps, customer, campaign, number):
    return apps.get_model("oilmill", "QueueTicket").objects.create(
        customer_id=customer.pk, campaign_id=campaign.pk, queue_number=number, position=number, status="completed",
        olives_kg=D("300.00"),
    )


@pytest.mark.django_db(transaction=True)
def test_the_credits_stock_compliance_migrations_go_back_to_0058_and_forward_with_the_backfill():
    leaf = leaf_migration()
    try:
        apps = migrate(BEFORE_WAVE_E)
        assert not set(connection.introspection.table_names()) & WAVE_E_TABLES
        Customer = apps.get_model("oilmill", "Customer")
        customer = Customer.objects.create(customer_number="M0064", full_name="Cliente storico")
        campaign, _ = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": date(2026, 7, 1), "end_date": date(2027, 6, 30)}
        )
        ticket = _old_partita(apps, customer, campaign, 64)
        batch = apps.get_model("oilmill", "MillingBatch").objects.create(
            ticket_id=ticket.pk, oil_liters=D("10.00"), oil_kg=D("9.20"), oil_density_kg_per_l=D("0.9200"),
            oil_measured_unit="l", completed_at=timezone.now(),
        )
        tank = apps.get_model("oilmill", "StorageTank").objects.create(code="M64", name="Botte", capacity_liters=D("500"))
        Movement = apps.get_model("oilmill", "TankMovement")
        load = Movement.objects.create(storage_tank_id=tank.pk, movement_type="load", liters=D("12.50"))
        adjustment = Movement.objects.create(storage_tank_id=tank.pk, movement_type="adjustment", liters=D("-5.00"))
        positive = Movement.objects.create(storage_tank_id=tank.pk, movement_type="adjustment", liters=D("1.00"))
        unload = Movement.objects.create(storage_tank_id=tank.pk, movement_type="unload", liters=D("2.00"))
        milled = Movement.objects.create(storage_tank_id=tank.pk, movement_type="load", liters=D("10.00"), milling_batch_id=batch.pk)

        apps = migrate("0063_adm2_stock")  # schema only: every movement still in the old form
        stored = apps.get_model("oilmill", "TankMovement").objects.get(pk=adjustment.pk)
        assert (stored.kind, stored.direction, stored.liters, stored.kg) == ("legacy", 1, D("-5.00"), None)
        assert stored.created_at is not None
        assert apps.get_model("oilmill", "Customer").objects.get(pk=customer.pk).cuaa == ""

        apps = migrate("0064_adm2_backfill_movements")
        Movement = apps.get_model("oilmill", "TankMovement")

        def row(movement):
            m = Movement.objects.get(pk=movement.pk)
            return m.direction, m.liters, m.kg, m.density_kg_per_l, m.owner_id, m.ticket_id

        assert row(load) == (1, D("12.50"), D("11.45"), D("0.9160"), None, None)  # ADM2-P18: 12.50 L × 0.916
        assert row(adjustment) == (-1, D("5.00"), D("4.58"), D("0.9160"), None, None)
        assert row(positive) == (1, D("1.00"), D("0.92"), D("0.9160"), None, None)
        assert row(unload) == (-1, D("2.00"), D("1.83"), D("0.9160"), None, None)
        assert row(milled) == (1, D("10.00"), D("9.20"), D("0.9200"), customer.pk, ticket.pk)  # the batch's density and owner

        apps = migrate("0063_adm2_stock")  # the reverse gives the sign back and clears what it filled
        Movement = apps.get_model("oilmill", "TankMovement")
        assert row(adjustment) == (1, D("-5.00"), None, None, None, None)
        assert row(unload) == (1, D("2.00"), None, None, None, None)
        assert row(milled) == (1, D("10.00"), None, None, None, None)

        migrate(leaf)
        assert set(connection.introspection.table_names()) >= WAVE_E_TABLES
        # the tank's volume is the same in both forms: 12.50 − 5.00 + 1.00 − 2.00 + 10.00
        assert StorageTank.objects.get(pk=tank.pk).current_liters == D("16.50")
        migrated = TankMovement.objects.get(pk=milled.pk)
        assert (migrated.owner_id, migrated.ticket_id, migrated.kind) == (customer.pk, ticket.pk, "legacy")
        assert QueueTicket.objects.get(pk=ticket.pk).tank_movements.count() == 1
        restored = MillingBatch.objects.get(pk=batch.pk)
        assert (restored.sian_mode, restored.storage_tank_id) == ("", None)
        assert StorageTank.objects.get(pk=tank.pk).sian_code == ""
    finally:
        migrate(leaf)  # the rest of the suite runs on the latest schema


@pytest.mark.django_db(transaction=True)
def test_the_threshold_seed_goes_back_and_forward():
    leaf = leaf_migration()
    try:
        apps = migrate("0060_e0_policy_thresholds")
        assert not apps.get_model("oilmill", "RegulatoryThreshold").objects.exists()
        apps = migrate("0061_e0_seed_thresholds")
        Threshold = apps.get_model("oilmill", "RegulatoryThreshold")
        assert dict(Threshold.objects.values_list("code", "value")) == {
            "CASH_LIMIT": D("5000"), "FASCICOLO_SELF_USE_MAX": D("350"), "MONTHLY_REG_MAX": D("700"),
            "AGRI_EXEMPT_TURNOVER": D("7000"), "SIAN_REG_DAYS": D("6"), "B2B_TERMS_DAYS": D("30"),
            "B2B_TERMS_AGREEMENT_OVER": D("60"),
        }
        assert not Threshold.objects.filter(code="OIL_DENSITY").exists()
        later = Threshold.objects.create(code="CASH_LIMIT", value=D("3000"), unit="EUR", period="operation",
                                         valid_from=date(2027, 1, 1))  # a version added by the superuser
        apps = migrate("0060_e0_policy_thresholds")
        assert list(apps.get_model("oilmill", "RegulatoryThreshold").objects.values_list("pk", flat=True)) == [later.pk]
    finally:
        migrate(leaf)


@pytest.mark.django_db(transaction=True)
def test_the_reminder_seed_adds_the_staff_types_and_goes_back():
    leaf = leaf_migration()
    try:
        apps = migrate("0066_not_policy")
        User = apps.get_model("auth", "User")
        Profile = apps.get_model("oilmill", "UserProfile")

        def profile(username, role, preferences):
            user = User.objects.create(username=username)
            return Profile.objects.create(user_id=user.pk, role=role, notification_preferences=preferences)

        office = profile("m67.office", "office", ["queue.created", "weighing.updated"])
        admin_off = profile("m67.admin", "admin", [])  # empty: gets the role's defaults at /me/
        tablet = profile("m67.tablet", "tablet", ["weighing.created"])
        assert not apps.get_model("oilmill", "NotificationTemplate").objects.filter(event="payment_reminder").exists()

        apps = migrate("0067_not_seed_reminders")
        Profile = apps.get_model("oilmill", "UserProfile")
        staff_types = [
            "credit.overdue", "payment.recorded", "pickup.open_balance", "oil_correction.requested",
            "oil_correction.decided", "oil_correction.reminder", "compliance.override", "reconciliation.digest", "sian.due",
        ]
        assert Profile.objects.get(pk=office.pk).notification_preferences == ["queue.created", "weighing.updated", *staff_types]
        assert Profile.objects.get(pk=admin_off.pk).notification_preferences == []
        assert Profile.objects.get(pk=tablet.pk).notification_preferences == ["weighing.created"]
        templates = apps.get_model("oilmill", "NotificationTemplate").objects.filter(event="payment_reminder")
        assert set(templates.values_list("channel", "language")) == {("email", "it"), ("email", "en"), ("sms", "it"), ("sms", "en")}
        email_it = templates.get(channel="email", language="it")
        assert email_it.subject == "Riepilogo partita n. {queue_number} – {mill_name}"
        assert templates.get(channel="email", language="en").subject == "Summary of batch no. {queue_number} – {mill_name}"
        for template in templates:
            text = (template.subject + template.body).lower()
            assert "sollecit" not in text and "recupero" not in text and "reminder" not in text
            for placeholder in ("{amount_due}", "{due_date}", "{open_total}", "{partita_count}", "{mill_name}"):
                assert placeholder in template.body, (template.channel, template.language, placeholder)

        apps = migrate("0066_not_policy")
        Profile = apps.get_model("oilmill", "UserProfile")
        assert Profile.objects.get(pk=office.pk).notification_preferences == ["queue.created", "weighing.updated"]
        assert not apps.get_model("oilmill", "NotificationTemplate").objects.filter(event="payment_reminder").exists()
    finally:
        migrate(leaf)


TEMPLATE_TEXTS = importlib.import_module("oilmill.migrations.0078_fiscal_review_reminder_templates")


@pytest.mark.django_db(transaction=True)
def test_c1_the_0076_backfill_names_the_partita_of_every_credit_link():
    """Migration 0076 (data): a link of before 0075 (a credit only) gets its partita; the reverse
    refuses while a link without a credit exists (0075's reverse makes ``credit`` NOT NULL)."""
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    try:
        apps = migrate("0075_fiscal_review_schema")
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0076", full_name="Cliente storico")
        campaign, _ = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": date(2026, 7, 1), "end_date": date(2027, 6, 30)}
        )
        ticket = apps.get_model("oilmill", "QueueTicket").objects.create(
            customer_id=customer.pk, campaign_id=campaign.pk, queue_number=76, position=76, status="collected",
            olives_kg=D("300.00"),
        )
        credit = apps.get_model("oilmill", "PartitaCredit").objects.create(
            ticket_id=ticket.pk, customer_id=customer.pk, campaign_id=campaign.pk, amount_due=D("55.00"),
        )
        document = apps.get_model("oilmill", "FiscalDocument").objects.create(
            kind="commercial", number="0012-0076", issued_on=date(2026, 11, 14), amount=D("55.00"), customer_id=customer.pk,
        )
        link = apps.get_model("oilmill", "FiscalDocumentCredit").objects.create(
            document_id=document.pk, credit_id=credit.pk, amount=D("55.00"))
        assert link.ticket_id is None

        # the models of the schema at 0076: the current ones have columns of later migrations (wave G)
        apps = migrate("0076_fiscal_review_link_tickets")
        links = apps.get_model("oilmill", "FiscalDocumentCredit").objects
        assert links.get(pk=link.pk).ticket_id == ticket.pk

        other = apps.get_model("oilmill", "FiscalDocument").objects.create(
            kind="commercial", number="0012-0077", issued_on=date(2026, 11, 14), amount=D("1.00"), customer_id=customer.pk)
        links.create(document_id=other.pk, ticket_id=ticket.pk, credit=None, amount=D("1.00"))
        with pytest.raises(RuntimeError, match="without a credit"):
            migrate("0075_fiscal_review_schema")
        links.filter(credit__isnull=True).delete()
        apps = migrate("0075_fiscal_review_schema")
        assert not RegulatoryThreshold.objects.filter(code=thresholds.DEFAULT_VAT_RATE).exists()  # 0077 reversed
        # a template still holding the text of 0067 (a transactional test before may have flushed it)
        _channel, _language, old_text, new_text = TEMPLATE_TEXTS.TEXTS[1]
        template, _ = apps.get_model("oilmill", "NotificationTemplate").objects.update_or_create(
            event="payment_reminder", channel="sms", language="it", defaults={"body": old_text})
        edited, _ = apps.get_model("oilmill", "NotificationTemplate").objects.update_or_create(
            event="payment_reminder", channel="email", language="en", defaults={"body": "Testo modificato in contanti"})
    finally:
        migrate(leaf)  # the rest of the suite runs on the latest schema
    assert RegulatoryThreshold.objects.filter(code=thresholds.DEFAULT_VAT_RATE).exists()  # 0077 seeded again
    assert NotificationTemplate.objects.get(pk=template.pk).body == new_text  # 0078: the text of 0067 updated
    assert NotificationTemplate.objects.get(pk=edited.pk).body == "Testo modificato in contanti"  # an edited one left alone
