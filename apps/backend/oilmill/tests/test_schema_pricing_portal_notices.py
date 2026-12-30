"""Phase 2 foundations (WP0-BE, docs/specs/fase-2-funzioni-competitor.md §5.2): the schema of
F1-F8 (constraints, relations, defaults), the read-only serializer fields, the seams the
feature packages build on, the wipe order, and the migrations back to Phase 1 and forward."""

import importlib
import json
from datetime import date, datetime
from decimal import Decimal

import pytest
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.db.models import ProtectedError
from django.test.utils import CaptureQueriesContext
from django.urls import URLResolver
from django.utils import timezone

from oilmill.models import (
    AuditEvent,
    Campaign,
    Cultivar,
    Customer,
    CustomerNotification,
    DeliveryReceipt,
    MillingBatch,
    NotificationTemplate,
    OilSettlement,
    PartitaCharge,
    PriceList,
    PriceListItem,
    PublicLink,
    QueueTicket,
    StorageTank,
    UserProfile,
    Weighing,
    WeighingConfiguration,
    WeighingParcel,
)
from oilmill.permissions import QUEUE_OPERATORS
from oilmill.services import queue as queue_service
from oilmill.services import weighings as lifecycle
from oilmill.services.partita import PartitaError, attach_weighings, create_partita, partita_group_key
from oilmill.tests.factories import (
    CultivarFactory,
    CustomerFactory,
    CustomerNotificationFactory,
    DeliveryReceiptFactory,
    MillingBatchFactory,
    NotificationTemplateFactory,
    OilSettlementFactory,
    PartitaChargeFactory,
    PriceListFactory,
    PriceListItemFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
    WeighingParcelFactory,
)

pytestmark = pytest.mark.django_db

SEEDED_CULTIVARS = 22
PHASE_1_LEAF = "0047_default_notification_preferences"


def _as(client, role):
    user = UserFactory(role=role)
    client.force_login(user)
    return user


def _post(client, url, payload=None):
    return client.post(url, json.dumps(payload or {}), content_type="application/json")


def _refused(model_create):
    """The INSERT breaks a constraint (inside a savepoint: the test's transaction goes on)."""
    with pytest.raises(IntegrityError), transaction.atomic():
        model_create()


# --- constraints and relations ----------------------------------------------------------------


def test_the_reference_data_is_seeded_and_unique():
    assert Cultivar.objects.count() == SEEDED_CULTIVARS
    assert Cultivar.objects.filter(name="Coratina", is_active=True).exists()
    # the F8 templates (0056); wave E seeds the payment_reminder ones too (0067, test_schema_credits_stock_compliance)
    oil_ready = NotificationTemplate.objects.filter(event="oil_ready")
    templates = set(oil_ready.values_list("event", "channel", "language"))
    assert templates == {("oil_ready", channel, language) for channel in ("email", "sms") for language in ("it", "en")}
    assert all("{portal_url}" in body for body in oil_ready.values_list("body", flat=True))
    _refused(lambda: Cultivar.objects.create(name="Coratina"))
    _refused(lambda: NotificationTemplate.objects.create(event="oil_ready", channel="sms", language="it", body="x"))
    NotificationTemplate.objects.create(event="another_event", channel="sms", language="it", body="x")  # no choices


def test_price_lists_have_one_date_unique_codes_and_one_active_milling_item():
    price_list = PriceListFactory()
    _refused(lambda: PriceList.objects.create(name="Doppio", valid_from=price_list.valid_from))
    PriceListItemFactory(price_list=price_list, code="MOL")
    _refused(lambda: PriceListItemFactory(price_list=price_list, code="MOL", kind=PriceListItem.KIND_WASHING))
    _refused(lambda: PriceListItemFactory(price_list=price_list, code="MOL2"))  # a second active milling item
    PriceListItemFactory(price_list=price_list, code="MOL-OLD", is_active=False)  # an inactive one is fine
    PriceListItemFactory(price_list=PriceListFactory(), code="MOL")  # another list, same code
    assert price_list.items.count() == 2


def test_receipts_are_numbered_per_campaign_once_per_weighing():
    receipt = DeliveryReceiptFactory(number=12)
    other_campaign = Campaign.for_date(date(2020, 11, 1))
    _refused(lambda: DeliveryReceipt.objects.create(weighing=WeighingFactory(), campaign=receipt.campaign, number=12))
    DeliveryReceipt.objects.create(weighing=WeighingFactory(), campaign=other_campaign, number=12)
    _refused(lambda: DeliveryReceipt.objects.create(weighing=receipt.weighing, campaign=other_campaign, number=13))
    assert DeliveryReceipt.objects.get(pk=receipt.pk).print_count == 1
    with pytest.raises(ProtectedError):
        other_campaign.delete()


def test_a_partita_has_one_delivery_which_protects_it():
    settlement = OilSettlementFactory()
    _refused(lambda: OilSettlementFactory(ticket=settlement.ticket))
    with pytest.raises(ProtectedError):
        settlement.ticket.delete()
    stored = OilSettlement.objects.get(pk=settlement.pk)
    assert (stored.molenda_kg, stored.molenda_kg_computed, stored.amount_settled_in_oil) == (Decimal("0.00"),) * 3
    assert (stored.molenda_mode, stored.override_reason, stored.tank_movement) == ("", "", None)


def test_parcels_cultivars_and_charges_keep_their_relations():
    weighing = WeighingFactory(cultivar=CultivarFactory(name="Coratina"))
    parcel = WeighingParcelFactory(weighing=weighing, particella="345")
    _refused(lambda: WeighingParcel.objects.create(weighing=weighing, comune_code=parcel.comune_code, foglio=parcel.foglio, particella="345"))
    WeighingParcel.objects.create(weighing=weighing, comune_code=parcel.comune_code, sezione="A", foglio=parcel.foglio, particella="345")
    with pytest.raises(ProtectedError):
        weighing.cultivar.delete()  # a cultivar in use is deactivated, never deleted

    charge = PartitaChargeFactory()
    with pytest.raises(ProtectedError):
        charge.item.delete()  # the price list items of a charge stay
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    PartitaChargeFactory(ticket=ticket, item=None, description="Riga a mano", unit_price=Decimal("1.0000"))
    CustomerNotificationFactory(ticket=ticket)
    ticket.delete()  # at the model level its lines go with it (services.queue.remove refuses a partita with lines)
    assert not PartitaCharge.objects.filter(ticket_id=ticket.pk).exists()
    assert not CustomerNotification.objects.filter(ticket_id=ticket.pk).exists()
    weighing.delete()
    assert not WeighingParcel.objects.filter(weighing_id=weighing.pk).exists()


# --- serializer fields --------------------------------------------------------------------------


def test_a_partita_shows_its_provenance_charges_closing_and_delivery(client):
    _as(client, UserProfile.ROLE_TABLET)
    customer = CustomerFactory()
    coratina, ogliarola = CultivarFactory(name="Coratina"), CultivarFactory(name="Ogliarola barese")
    organic_dop = {"is_organic": True, "certification": "dop", "certification_name": "Terra di Bari"}
    deliveries = [WeighingFactory(customer=customer, cultivar=cultivar, **organic_dop) for cultivar in (ogliarola, coratina)]
    ticket = create_partita(customer, deliveries, status=QueueTicket.STATUS_QUEUED)

    item = client.get(f"/api/v1/queue-tickets/{ticket.id}/").json()
    assert item["provenance"] == {**organic_dop, "cultivars": ["Coratina", "Ogliarola barese"]}
    assert (item["charges_closed_at"], item["settlement"]) == (None, None)

    manual, _event = queue_service.enqueue_manual(CustomerFactory(), Decimal("200.00"), actor=None)
    item = client.get(f"/api/v1/queue-tickets/{manual.id}/").json()
    assert item["provenance"] == {"is_organic": False, "certification": "", "certification_name": "", "cultivars": []}

    collected = QueueTicketFactory(status=QueueTicket.STATUS_COLLECTED)
    OilSettlementFactory(
        ticket=collected, payment_mode=OilSettlement.PAYMENT_OIL, molenda_kg=Decimal("3.78"), oil_returned_kg=Decimal("34.01"),
        amount_due_cash=Decimal("12.00"), delivered_at=timezone.make_aware(datetime(2026, 11, 12, 10, 30)),
    )
    QueueTicket.objects.filter(pk=collected.pk).update(charges_closed_at=timezone.now())
    item = client.get(f"/api/v1/queue-tickets/{collected.id}/").json()
    # F6 and fase-2-pagamenti-e-limiti.md §2.9: the tablet has no access to the delivery nor
    # to what is due, in the list too; the moves still leave out "back to ready"
    assert (item["settlement"], item["allowed_transitions"]) == (None, [])
    listed = client.get("/api/v1/queue-tickets/", {"page_size": 200}).json()["results"]
    assert next(row for row in listed if row["id"] == collected.id)["settlement"] is None
    assert "amount_due_cash" not in json.dumps(listed)

    _as(client, UserProfile.ROLE_OFFICE)
    listed = client.get("/api/v1/queue-tickets/", {"page_size": 200}).json()["results"]
    assert next(row for row in listed if row["id"] == collected.id)["settlement"]["amount_due_cash"] == "12.00"
    item = client.get(f"/api/v1/queue-tickets/{collected.id}/").json()
    assert item["settlement"] == {
        "payment_mode": "oil", "molenda_kg": "3.78", "oil_returned_kg": "34.01", "amount_due_cash": "12.00",
        "delivered_at": "2026-11-12T10:30:00+01:00", "charges_closed_by_delivery": False, "status_after_undo": "completed",
    }
    assert item["charges_closed_at"] is not None
    # read-only: a PATCH does not close the charges nor change the provenance
    client.patch(f"/api/v1/queue-tickets/{ticket.id}/", json.dumps({"charges_closed_at": "2026-01-01T00:00:00Z", "provenance": {}}), content_type="application/json")
    assert QueueTicket.objects.get(pk=ticket.pk).charges_closed_at is None


def _query_count(client, url):
    with CaptureQueriesContext(connection) as queries:
        assert client.get(url).status_code == 200
    return len(queries)


def test_the_new_partita_fields_cost_no_query_per_row(client):
    _as(client, UserProfile.ROLE_OFFICE)

    def partita():
        customer = CustomerFactory()
        ticket = create_partita(customer, [WeighingFactory(customer=customer, cultivar=CultivarFactory(name="Coratina"))], status=QueueTicket.STATUS_QUEUED)
        OilSettlementFactory(ticket=QueueTicketFactory(status=QueueTicket.STATUS_COLLECTED, customer=customer))
        return ticket

    partita()
    few = _query_count(client, "/api/v1/queue-tickets/")
    for _ in range(4):
        partita()
    assert _query_count(client, "/api/v1/queue-tickets/") == few


def test_a_weighing_shows_its_provenance_receipt_and_public_token_to_staff_only(client):
    _as(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory(
        cultivar=CultivarFactory(name="Coratina"), is_organic=True, harvest_date=date(2026, 11, 2), harvest_method="hand",
        certification="igp", certification_name="Olio di Puglia",
    )
    WeighingParcelFactory(weighing=weighing, foglio="12", particella="345")
    WeighingParcelFactory(weighing=weighing, foglio="12", particella="346")

    body = client.get(f"/api/v1/weighings/{weighing.id}/").json()
    assert body["provenance"] == {
        "cultivar": "Coratina", "cultivar_id": weighing.cultivar_id, "harvest_date": "2026-11-02", "harvest_method": "hand",
        "is_organic": True, "certification": "igp", "certification_name": "Olio di Puglia", "parcels_count": 2,
    }
    assert (body["receipt_number"], body["public_token"]) == (None, None)  # GET creates no link

    DeliveryReceiptFactory(weighing=weighing, number=7)
    link = PublicLink.for_weighing(weighing)
    body = client.get(f"/api/v1/weighings/{weighing.id}/").json()
    assert (body["receipt_number"], body["public_token"]) == (7, link.token)

    # never on the public page of the link: neither the token field nor the parcels
    public = client.__class__().get(f"/api/v1/public/links/{link.token}/")
    assert public.status_code == 200
    text = public.content.decode()
    assert "public_token" not in text and "345" not in text and "parcels" not in text and "Coratina" not in text

    link.revoked_at = timezone.now()
    link.save()
    assert client.get(f"/api/v1/weighings/{weighing.id}/").json()["public_token"] is None


def test_the_new_weighing_fields_cost_no_query_per_row(client):
    _as(client, UserProfile.ROLE_OFFICE)

    def weighing():
        created = WeighingFactory(cultivar=CultivarFactory(name="Leccino"))
        WeighingParcelFactory(weighing=created)
        DeliveryReceiptFactory(weighing=created)
        PublicLink.for_weighing(created)

    weighing()
    few = _query_count(client, "/api/v1/weighings/")
    for _ in range(4):
        weighing()
    assert _query_count(client, "/api/v1/weighings/") == few


def test_the_customer_consent_is_shown_but_written_only_by_its_endpoint(client):
    _as(client, UserProfile.ROLE_OFFICE)
    customer = CustomerFactory()
    response = client.patch(
        f"/api/v1/customers/{customer.id}/",
        json.dumps({"consent_sms": True, "consent_email": True, "preferred_language": "en", "consent_updated_at": "2026-01-01T00:00:00Z", "first_name": "Maria"}),
        content_type="application/json",
    )
    assert response.status_code == 200, response.content
    body = response.json()
    assert (body["consent_email"], body["consent_sms"], body["consent_updated_at"], body["preferred_language"]) == (False, False, None, "it")
    customer.refresh_from_db()
    assert (customer.first_name, customer.consent_sms, customer.preferred_language) == ("Maria", False, "it")


def test_the_revenue_rows_carry_their_partita_lines(client):
    _as(client, UserProfile.ROLE_OFFICE)
    WeighingFactory()
    (row,) = client.get("/api/v1/revenue/customers/").json()["customers"]
    assert row["partita_lines"] == []


# --- seams: queue and partita ---------------------------------------------------------------


def test_a_delivered_partita_never_goes_back_to_ready_by_a_transition_or_the_undo(client):
    _as(client, UserProfile.ROLE_TABLET)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED)
    picked = _post(client, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "collected"})
    assert picked.status_code == 200
    OilSettlementFactory(ticket=ticket)  # F6 records the delivery after the pickup

    assert _post(client, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "completed"}).status_code == 409
    assert _post(client, "/api/v1/queue-tickets/undo/", {"event_id": picked.json()["event_id"]}).status_code == 409
    ticket.refresh_from_db()
    assert ticket.status == QueueTicket.STATUS_COLLECTED

    undelivered = QueueTicketFactory(status=QueueTicket.STATUS_COLLECTED)
    assert _post(client, f"/api/v1/queue-tickets/{undelivered.id}/set-status/", {"status": "completed"}).status_code == 200


def test_the_group_key_is_organic_farming_and_certification():
    assert partita_group_key(Weighing()) == (False, "", "")
    assert partita_group_key(Weighing(certification_name="Terra di Bari")) == (False, "", "")  # no certification: no name
    assert partita_group_key(Weighing(is_organic=True, certification="DOP", certification_name=" Terra di Bari ")) == (True, "dop", "Terra di Bari")


def test_a_partita_never_mixes_organic_and_conventional_or_different_certifications():
    customer = CustomerFactory()
    organic, conventional = WeighingFactory(customer=customer, is_organic=True), WeighingFactory(customer=customer)
    with pytest.raises(PartitaError):
        create_partita(customer, [organic, conventional])
    ticket = create_partita(customer, [conventional], status=QueueTicket.STATUS_QUEUED)
    with pytest.raises(PartitaError):
        attach_weighings(ticket, [organic])
    assert list(ticket.weighings.all()) == [conventional]

    bari = WeighingFactory(customer=customer, certification="dop", certification_name="Terra di Bari")
    with pytest.raises(PartitaError):
        create_partita(customer, [bari, WeighingFactory(customer=customer, certification="dop", certification_name="Dauno")])
    with pytest.raises(PartitaError):
        create_partita(customer, [bari, WeighingFactory(customer=customer, certification="igp", certification_name="Terra di Bari")])
    same = WeighingFactory(customer=customer, certification="dop", certification_name="Terra di Bari ")
    assert create_partita(customer, [bari, same]).weighings.count() == 2


def test_one_suggestion_per_group_and_accoda_enqueues_only_that_group(client):
    _as(client, UserProfile.ROLE_TABLET)
    customer = CustomerFactory()
    organic = WeighingFactory(customer=customer, net_kg=Decimal("100.000"), is_organic=True)
    conventional = [WeighingFactory(customer=customer, net_kg=Decimal(kg)) for kg in ("50.000", "25.500")]

    rows = [row for row in client.get("/api/v1/queue-tickets/suggestions/").json() if row["customer_id"] == customer.id]
    assert sorted((row["group"]["is_organic"], row["total_kg"], row["weighings_count"]) for row in rows) == [
        (False, "75.500", 2), (True, "100.000", 1),
    ]
    organic_row = next(row for row in rows if row["group"]["is_organic"])
    assert organic_row["group"] == {"is_organic": True, "certification": "", "certification_name": ""}

    url = "/api/v1/queue-tickets/enqueue-weighings/"
    mixed = _post(client, url, {"customer_id": customer.id})
    assert mixed.status_code == 400  # without a group the deliveries would mix
    assert len(mixed.json()["groups"]) == 2
    assert _post(client, url, {"customer_id": customer.id, "is_organic": "maybe"}).status_code == 400
    assert _post(client, url, {"customer_id": customer.id, "certification": "xyz"}).status_code == 400

    # the suggestion's group at the top level; unknown keys are ignored
    first = _post(client, url, {**organic_row["group"], "customer_id": customer.id, "colour": "green"})
    assert first.status_code == 201, first.content
    assert first.json()["weighing_ids"] == [organic.id]
    second = _post(client, url, {"customer_id": customer.id, "is_organic": False})
    assert second.status_code == 201
    assert sorted(second.json()["weighing_ids"]) == sorted(w.id for w in conventional)
    assert first.json()["id"] != second.json()["id"]
    assert queue_service.free_weighings(customer) == []


def test_free_weighings_filter_by_group():
    customer = CustomerFactory()
    organic = WeighingFactory(customer=customer, is_organic=True)
    dop = WeighingFactory(customer=customer, certification="dop", certification_name="Terra di Bari")
    plain = WeighingFactory(customer=customer)
    assert queue_service.free_weighings(customer, {"is_organic": True}) == [organic]
    assert queue_service.free_weighings(customer, {"is_organic": False, "certification": ""}) == [plain]
    assert queue_service.free_weighings(customer, {"certification": "DOP", "certification_name": "Terra di Bari"}) == [dop]
    assert queue_service.free_weighings(customer) == [organic, dop, plain]


# --- seams: weighings, pricing, notices, realtime ----------------------------------------------


def test_the_deletion_audit_keeps_the_provenance_and_the_receipt_number():
    admin = UserFactory(role=UserProfile.ROLE_ADMIN)
    weighing = WeighingFactory(cultivar=CultivarFactory(name="Coratina"), is_organic=True)
    WeighingParcelFactory(weighing=weighing, comune_code="072006", sezione="A", foglio="12", particella="345")
    receipt = DeliveryReceiptFactory(weighing=weighing, number=7)

    lifecycle.delete(weighing.pk, actor=admin)

    event = AuditEvent.objects.get(event_type="weighing.deleted")
    assert event.payload["provenance"]["cultivar"] == "Coratina" and event.payload["provenance"]["is_organic"] is True
    assert event.payload["provenance"]["parcels"] == [{"comune_code": "072006", "sezione": "A", "foglio": "12", "particella": "345"}]
    assert (event.payload["receipt_number"], event.payload["receipt_campaign"]) == (7, receipt.campaign.label)
    assert not DeliveryReceipt.objects.filter(pk=receipt.pk).exists()


def test_the_validation_price_comes_from_the_pricing_service_for_the_local_day(monkeypatch):
    calls = []

    def fake_price(customer, day=None, **_kwargs):
        calls.append((customer.pk, day))
        return Decimal("0.1350")

    monkeypatch.setattr("oilmill.services.pricing.default_milling_price", fake_price)
    weighed = timezone.make_aware(datetime(2026, 11, 30, 23, 30))  # 22:30 UTC: still 30/11 in Rome
    weighing = WeighingFactory(is_validated=False, applied_price_per_kg=None, occurred_at=weighed)

    lifecycle.validate(weighing.pk, actor=UserFactory(role=UserProfile.ROLE_OFFICE))

    weighing.refresh_from_db()
    assert weighing.applied_price_per_kg == Decimal("0.1350")
    assert calls == [(weighing.customer_id, date(2026, 11, 30))]


def test_device_weighings_are_priced_by_the_same_seam_for_their_local_day(client, monkeypatch):
    # an ingested weighing has its price from the start (validation keeps it): without the
    # seam the price list (C-1) would never reach the scale and forklift weighings
    calls = []

    def fake_price(customer, day=None, **_kwargs):
        calls.append((customer.customer_number if customer else None, day))
        return Decimal("0.1350")

    monkeypatch.setattr("oilmill.services.pricing.default_milling_price", fake_price)
    CustomerFactory(customer_number="ING01")
    _as(client, UserProfile.ROLE_OFFICE)
    record = {"source": "office_script", "source_ref": "ing-1", "occurred_at": "2026-11-30T22:30:00Z", "customer_code": "ING01", "gross_kg": "100.000", "tare_kg": "0"}
    response = _post(client, "/api/v1/weighings/ingest/", {"records": [record, {**record, "source_ref": "ing-2", "customer_code": ""}]})

    assert response.status_code == 201, response.content
    assert calls == [("ING01", date(2026, 11, 30)), (None, date(2026, 11, 30))]  # 23:30 in Rome
    assert set(Weighing.objects.filter(source="office_script").values_list("applied_price_per_kg", flat=True)) == {Decimal("0.1350")}


def test_the_pdf_engine_and_its_unicode_font_are_installed():
    # reportlab (pyproject + uv.lock) and fonts-dejavu-core (Dockerfile) for the receipts (F4)
    from io import BytesIO

    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen import canvas

    pdfmetrics.registerFont(TTFont("DejaVuSans", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"))
    pdfmetrics.registerFont(TTFont("DejaVuSans-Bold", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"))
    output = BytesIO()
    pdf = canvas.Canvas(output, pagesize=(226.77, 300), pageCompression=0)  # 80 mm wide
    pdf.setFont("DejaVuSans-Bold", 10)
    pdf.drawString(10, 280, "Ricevuta di conferimento n. 12 – campagna 2026/27")
    pdf.setFont("DejaVuSans", 8)
    pdf.drawString(10, 260, "Zoë Ünal · Società Agricola · 37,79 kg")
    pdf.save()
    document = output.getvalue()
    assert document.startswith(b"%PDF")
    assert b"DejaVuSans" in document and b"/MediaBox [ 0 0 226.77 300 ]" in document


def test_the_pricing_seam_keeps_todays_prices():
    from oilmill.models import AppConfiguration
    from oilmill.services.pricing import default_milling_price

    config = AppConfiguration.get_current()
    config.member_price_per_kg, config.non_member_price_per_kg = Decimal("0.15"), Decimal("0.20")
    config.save()
    assert str(default_milling_price(CustomerFactory(is_member=True), date(2026, 11, 1))) == "0.1500"
    assert str(default_milling_price(CustomerFactory(is_member=False), date(2026, 11, 1))) == "0.2000"
    assert str(default_milling_price(None)) == "0.2000"


def test_the_notice_task_is_registered_for_the_worker():
    # what it sends is F8's (test_notices.py); the foundation only guarantees the worker finds it
    from config.celery import app
    from oilmill import tasks
    from oilmill.services.notices import send_notification_task

    assert tasks.send_notification_task is send_notification_task
    assert send_notification_task.name in app.tasks


class _Layer:
    def __init__(self, sent, fail=False):
        self.sent, self.fail = sent, fail

    async def group_send(self, group, message):
        if self.fail:
            raise ConnectionError("redis down")
        self.sent.append((group, message))


def test_publish_after_commit_sends_ids_and_states_only_once_committed(monkeypatch, django_capture_on_commit_callbacks):
    from oilmill import realtime

    sent, pushed = [], []
    monkeypatch.setattr(realtime, "get_channel_layer", lambda: _Layer(sent))
    monkeypatch.setattr("oilmill.push_notifications.send_push_event", pushed.append)
    payload = {"event": "customer_notification.updated", "id": 5, "status": "sent", "ticket_id": 9,
               "full_name": "Mario Rossi", "mobile": "+39333", "detail": {"nested": 1}, "weighing_ids": [1, 2]}

    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        realtime.publish_after_commit(("operations", "staff"), payload)
        assert sent == []  # nothing before the commit
    for callback in callbacks:
        callback()

    slim = {"event": "customer_notification.updated", "id": 5, "status": "sent", "ticket_id": 9, "weighing_ids": [1, 2]}
    assert sent == [(group, {"type": "event_message", "payload": slim}) for group in ("operations", "staff")]

    # the socket only, even for an event that is pushed: the pushes leave from the signals and staff_alerts
    with django_capture_on_commit_callbacks(execute=True):
        realtime.publish_after_commit("operations", {"event": "weighing.created", "id": 1})
    assert sent[-1] == ("operations", {"type": "event_message", "payload": {"event": "weighing.created", "id": 1}})
    assert pushed == []


def test_publish_after_commit_never_raises_when_redis_is_down(monkeypatch, django_capture_on_commit_callbacks):
    from oilmill import realtime

    monkeypatch.setattr(realtime, "get_channel_layer", lambda: _Layer([], fail=True))
    with django_capture_on_commit_callbacks(execute=True) as callbacks:
        realtime.publish_after_commit(("operations", "staff"), {"event": "weighing.created", "id": 1})
    assert len(callbacks) == 1  # it ran, and swallowed the failure of both groups


# --- wiring, permissions, wipe ---------------------------------------------------------------


def test_the_feature_url_modules_are_included_before_the_router():
    from config import urls

    resolvers = [pattern for pattern in urls.urlpatterns if isinstance(pattern, URLResolver)]
    names = [getattr(resolver.urlconf_name, "__name__", None) for resolver in resolvers]  # include() imports them
    router = next(i for i, r in enumerate(resolvers) if str(r.pattern) == "api/v1/" and isinstance(r.urlconf_name, list))
    for module in urls.FEATURE_URL_MODULES:
        position = names.index(f"oilmill.views.{module}")
        assert position < router
        assert str(resolvers[position].pattern) == "api/v1/"
        # the owner packages fill them (wave D onwards): a list of routes relative to /api/v1/
        assert isinstance(importlib.import_module(f"oilmill.views.{module}").urlpatterns, list)
    # the modules of Phase 2 waves A-D; wave E adds its own (test_hooks_credits_stock_compliance)
    assert set(urls.FEATURE_URL_MODULES) >= {"provenance", "pricing", "receipts", "portal", "molenda", "campaign_stats", "notices"}


def test_the_batch_api_declares_its_roles():
    from oilmill.views.queue import MillingBatchViewSet

    (permission,) = MillingBatchViewSet.permission_classes
    assert permission.roles == QUEUE_OPERATORS and permission.read_roles == ()


@pytest.mark.parametrize(
    "role,read,write",
    [
        (UserProfile.ROLE_SUPERUSER, 200, 200),
        (UserProfile.ROLE_ADMIN, 200, 200),
        (UserProfile.ROLE_OFFICE, 200, 403),  # settings.operational is ADMINS in the UI too
        (UserProfile.ROLE_FORKLIFT, 200, 403),  # the crate tare for the manual weighing
        (UserProfile.ROLE_TABLET, 403, 403),
        (UserProfile.ROLE_VIEWER, 403, 403),
        (None, 403, 403),
    ],
)
def test_the_weighing_settings_are_saved_by_administrators_only(client, role, read, write):
    if role:
        _as(client, role)
    url = "/api/v1/weighing-settings/"
    assert client.get(url).status_code == read
    response = client.patch(url, json.dumps({"box_tare_kg": "6.000"}), content_type="application/json")
    assert response.status_code == write
    expected = Decimal("6.000") if write == 200 else Decimal("5.500")
    config = WeighingConfiguration.get_current()  # created with the defaults when nobody read it
    config.refresh_from_db()
    assert config.box_tare_kg == expected


def test_the_wipe_removes_the_phase_2_data_children_first(client, settings):
    settings.ENABLE_DEBUG_ENDPOINTS = True
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer, cultivar=CultivarFactory(name="Coratina"))
    WeighingParcelFactory(weighing=weighing)
    DeliveryReceiptFactory(weighing=weighing)
    ticket = create_partita(customer, [weighing], status=QueueTicket.STATUS_COLLECTED)
    MillingBatchFactory(ticket=ticket, oil_liters=Decimal("41.25"))
    tank = StorageTank.objects.create(code="T9", name="Botte 9", capacity_liters=Decimal("500"))
    movement = tank.movements.create(movement_type="load", liters=Decimal("4.13"), milling_batch=ticket.batch)
    OilSettlementFactory(ticket=ticket, tank_movement=movement)
    PartitaChargeFactory(ticket=ticket)
    CustomerNotificationFactory(ticket=ticket)
    PublicLink.for_weighing(weighing)
    NotificationTemplateFactory(event="payment_reminder")
    templates = NotificationTemplate.objects.count()  # the seeded ones (0056, 0067) and this one

    _as(client, UserProfile.ROLE_SUPERUSER)
    assert client.post("/api/v1/debug/reset-production-clean/").status_code == 200

    for model in (OilSettlement, PartitaCharge, CustomerNotification, DeliveryReceipt, WeighingParcel, PriceListItem,
                  PriceList, MillingBatch, QueueTicket, Weighing, Customer, PublicLink, Campaign):
        assert not model.objects.exists(), model.__name__
    # reference data and configuration stay
    assert Cultivar.objects.count() == SEEDED_CULTIVARS
    assert NotificationTemplate.objects.count() == templates


# --- migrations: back to Phase 1 and forward --------------------------------------------------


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
