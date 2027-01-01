"""Migrations: moved from test_schema_pricing_portal_notices.py."""

from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import Cultivar, Customer, MillingBatch, NotificationTemplate, PublicLink, QueueTicket, Weighing
from oilmill.services.partita import create_partita
from oilmill.tests.factories import (
    CustomerFactory,
    DeliveryReceiptFactory,
    MillingBatchFactory,
    NotificationTemplateFactory,
    PartitaChargeFactory,
    WeighingFactory,
    WeighingParcelFactory,
)
from oilmill.tests.test_schema_pricing_portal_notices import SEEDED_CULTIVARS

pytestmark = pytest.mark.django_db

PHASE_1_LEAF = "0047_default_notification_preferences"


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


PHASE_2_TABLES = (
    "oilmill_cultivar", "oilmill_weighingparcel", "oilmill_pricelist", "oilmill_pricelistitem", "oilmill_partitacharge",
    "oilmill_deliveryreceipt", "oilmill_oilsettlement", "oilmill_notificationtemplate", "oilmill_customernotification",
)


@pytest.mark.django_db(transaction=True)
def test_the_phase_2_migrations_go_back_to_phase_1_and_forward_again():
    from oilmill.services import pins

    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    try:
        # Phase 2 data at the leaf (an earlier transactional test may have flushed the seeds)
        customer = CustomerFactory(consent_sms=True, preferred_language="en")
        coratina, _ = Cultivar.objects.get_or_create(name="Coratina")
        Cultivar.objects.create(name="Nostrale")  # added by an administrator
        weighing = WeighingFactory(customer=customer, cultivar=coratina, applied_price_per_kg=Decimal("0.1350"), is_organic=True)
        WeighingParcelFactory(weighing=weighing)
        ticket = create_partita(customer, [weighing], status=QueueTicket.STATUS_COMPLETED)
        batch = MillingBatchFactory(ticket=ticket, oil_liters=Decimal("52.40"), oil_kg=Decimal("48.00"), oil_measured_unit="kg")
        PartitaChargeFactory(ticket=ticket)
        DeliveryReceiptFactory(weighing=weighing)
        link = PublicLink.for_weighing(weighing)
        pins.issue_pin(link)
        NotificationTemplateFactory(event="payment_reminder")  # added later by the payments package

        # the reverse of the cultivar seed keeps the cultivars in use and those added by hand
        apps = _migrate("0050_provenance")
        assert set(apps.get_model("oilmill", "Cultivar").objects.values_list("name", flat=True)) == {"Coratina", "Nostrale"}

        apps = _migrate(PHASE_1_LEAF)
        tables = set(connection.introspection.table_names())
        assert not tables & set(PHASE_2_TABLES)
        old_weighing = apps.get_model("oilmill", "Weighing").objects.get(pk=weighing.pk)
        assert old_weighing.applied_price_per_kg == Decimal("0.14")  # rounded back to 2 decimals (numeric(8,2))
        old_batch = apps.get_model("oilmill", "MillingBatch").objects.get(pk=batch.pk)
        assert old_batch.oil_liters == Decimal("52.40")
        assert "oil_kg" not in {field.name for field in old_batch._meta.get_fields()}
        assert apps.get_model("oilmill", "QueueTicket").objects.get(pk=ticket.pk).status == QueueTicket.STATUS_COMPLETED
        # a Phase 1 row written before the columns come back
        old_customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="R47", full_name="Rosa Bianchi")

        _migrate(leaf)
        assert set(connection.introspection.table_names()) >= set(PHASE_2_TABLES)
        assert Cultivar.objects.count() == SEEDED_CULTIVARS  # seeded again ("Nostrale" went with the table)
        assert NotificationTemplate.objects.filter(event="oil_ready").count() == 4  # payment_reminder: 0067
        weighing = Weighing.objects.get(pk=weighing.pk)
        assert (str(weighing.applied_price_per_kg), weighing.cultivar_id, weighing.is_organic) == ("0.1400", None, False)
        assert (weighing.certification, weighing.certification_name, weighing.harvest_method) == ("", "", "")
        batch = MillingBatch.objects.get(pk=batch.pk)
        assert (batch.oil_kg, batch.oil_measured_unit, batch.oil_density_kg_per_l) == (Decimal("48.00"), "l", Decimal("0.9160"))  # 0049 again
        restored = Customer.objects.get(pk=old_customer.pk)
        assert (restored.consent_email, restored.consent_sms, restored.consent_updated_at, restored.preferred_language) == (False, False, None, "it")
        assert Customer.objects.get(pk=customer.pk).consent_sms is False  # consent starts off (decision C-4)
        link = PublicLink.objects.get(pk=link.pk)
        assert (link.pin_hash, link.pin_issued_at) == ("", None)
        assert QueueTicket.objects.get(pk=ticket.pk).charges_closed_at is None
        from oilmill.models import AppConfiguration

        assert AppConfiguration.get_current().oil_density_kg_per_l == Decimal("0.9160")
    finally:
        _migrate(leaf)


PHASE_2_CHAIN = (
    "0048_oil_kg_density",
    "0049_backfill_oil_kg",
    "0050_provenance",
    "0051_seed_cultivars",
    "0052_price_list_charges",
    "0053_delivery_receipt_pin",
    "0054_oil_settlement",
    "0055_notifications_consent",
    "0056_seed_notification_templates",
)


def test_the_phase_2_migrations_are_one_chain_after_phase_1():
    # the next packages (UX WP1 versions_and_idempotency, then the payments) continue it
    graph = MigrationExecutor(connection).loader.graph
    assert len(graph.leaf_nodes("oilmill")) == 1
    previous = PHASE_1_LEAF
    for name in PHASE_2_CHAIN:
        assert ("oilmill", previous) in graph.node_map[("oilmill", name)].parents
        previous = name
    # data migrations are separate from the schema ones (CLAUDE.md)
    for name in ("0049_backfill_oil_kg", "0051_seed_cultivars", "0056_seed_notification_templates"):
        operations = graph.nodes[("oilmill", name)].operations
        assert [type(operation).__name__ for operation in operations] == ["RunPython"]
        assert operations[0].reversible
