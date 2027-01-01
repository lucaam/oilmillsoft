"""Migrations: moved from test_fiscal_certification.py."""

import importlib
from datetime import date

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import NotificationTemplate, RegulatoryThreshold
from oilmill.services import thresholds
from oilmill.tests.credit_helpers import D

pytestmark = pytest.mark.django_db

TEMPLATE_TEXTS = importlib.import_module("oilmill.migrations.0078_fiscal_review_reminder_templates")


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


@pytest.mark.django_db(transaction=True)
def test_c1_the_0076_backfill_names_the_partita_of_every_credit_link():
    """Migration 0076 (data): a link of before 0075 (a credit only) gets its partita; the reverse
    refuses while a link without a credit exists (0075's reverse makes ``credit`` NOT NULL)."""
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    try:
        apps = _migrate("0075_fiscal_review_schema")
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
        apps = _migrate("0076_fiscal_review_link_tickets")
        links = apps.get_model("oilmill", "FiscalDocumentCredit").objects
        assert links.get(pk=link.pk).ticket_id == ticket.pk

        other = apps.get_model("oilmill", "FiscalDocument").objects.create(
            kind="commercial", number="0012-0077", issued_on=date(2026, 11, 14), amount=D("1.00"), customer_id=customer.pk)
        links.create(document_id=other.pk, ticket_id=ticket.pk, credit=None, amount=D("1.00"))
        with pytest.raises(RuntimeError, match="without a credit"):
            _migrate("0075_fiscal_review_schema")
        links.filter(credit__isnull=True).delete()
        apps = _migrate("0075_fiscal_review_schema")
        assert not RegulatoryThreshold.objects.filter(code=thresholds.DEFAULT_VAT_RATE).exists()  # 0077 reversed
        # a template still holding the text of 0067 (a transactional test before may have flushed it)
        _channel, _language, old_text, new_text = TEMPLATE_TEXTS.TEXTS[1]
        template, _ = apps.get_model("oilmill", "NotificationTemplate").objects.update_or_create(
            event="payment_reminder", channel="sms", language="it", defaults={"body": old_text})
        edited, _ = apps.get_model("oilmill", "NotificationTemplate").objects.update_or_create(
            event="payment_reminder", channel="email", language="en", defaults={"body": "Testo modificato in contanti"})
    finally:
        _migrate(leaf)  # the rest of the suite runs on the latest schema
    assert RegulatoryThreshold.objects.filter(code=thresholds.DEFAULT_VAT_RATE).exists()  # 0077 seeded again
    assert NotificationTemplate.objects.get(pk=template.pk).body == new_text  # 0078: the text of 0067 updated
    assert NotificationTemplate.objects.get(pk=edited.pk).body == "Testo modificato in contanti"  # an edited one left alone
