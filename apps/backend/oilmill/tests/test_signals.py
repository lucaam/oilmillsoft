from decimal import Decimal

import pytest

from oilmill import realtime, signals
from oilmill.models import AuditEvent
from oilmill.services import customers as customers_service
from oilmill.tests.factories import CustomerFactory, WeighingFactory

pytestmark = pytest.mark.django_db


def test_broadcast_happens_only_after_commit(monkeypatch, django_capture_on_commit_callbacks):
    published = []
    monkeypatch.setattr(signals, "_publish", lambda group, payload: published.append(group))

    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        CustomerFactory()
    assert published == []  # nothing sent while the transaction is open
    for callback in callbacks:
        callback()
    assert published == ["operations"]  # the customers socket is gone


def test_the_broadcast_goes_through_the_short_timeout_layer(monkeypatch, settings, django_capture_on_commit_callbacks):
    asked, sent = [], []

    class Layer:
        async def group_send(self, group, message):
            sent.append((group, message["payload"]["event"]))

    def get_channel_layer(alias="default"):
        asked.append(alias)
        return Layer()

    settings.CHANNEL_LAYERS = {
        "default": {"BACKEND": "channels.layers.InMemoryChannelLayer"},
        realtime.PUBLISH_LAYER: {"BACKEND": "channels.layers.InMemoryChannelLayer"},
    }
    monkeypatch.setattr(realtime, "get_channel_layer", get_channel_layer)
    monkeypatch.setattr(signals, "queue_push_event", lambda payload: None)

    with django_capture_on_commit_callbacks(execute=True):
        CustomerFactory()

    assert asked == [realtime.PUBLISH_LAYER]
    assert sent == [("operations", "customer.created")]


def test_realtime_or_push_outage_never_breaks_the_write(monkeypatch, django_capture_on_commit_callbacks):
    def redis_down(*args, **kwargs):
        raise ConnectionError("redis unreachable")

    monkeypatch.setattr(signals, "_publish", redis_down)
    monkeypatch.setattr(signals, "queue_push_event", redis_down)

    with django_capture_on_commit_callbacks(execute=True):
        customer = customers_service.create(
            {"first_name": "Anna", "last_name": "Verdi", "street_name": "Roma", "street_number": "1"}, actor=None,
        )

    assert customer.pk is not None
    assert AuditEvent.objects.filter(event_type="customer.created", target_id=str(customer.pk)).exists()


def test_the_customer_signal_only_broadcasts(monkeypatch, django_capture_on_commit_callbacks):
    """The audit of a customer is written once, with its actor, by whoever changes it
    (services.customers, the admin): the signal no longer writes a second event."""
    monkeypatch.setattr(signals, "_publish", lambda group, payload: None)
    with django_capture_on_commit_callbacks(execute=True):
        customer = CustomerFactory()
        customer.city = "Gravina"
        customer.save()
    assert not AuditEvent.objects.filter(target_type="customer", target_id=str(customer.pk)).exists()


def test_the_weighing_event_carries_the_kilos_as_a_decimal_string(monkeypatch, django_capture_on_commit_callbacks):
    """Quantities are never floats (CLAUDE.md): the websocket payload, the push and the audit get
    "412.500", quantized like the column, as the API returns it."""
    published = []
    monkeypatch.setattr(signals, "_publish", lambda group, payload: published.append(payload))
    monkeypatch.setattr(signals, "queue_push_event", lambda payload: None)
    with django_capture_on_commit_callbacks(execute=True):
        weighing = WeighingFactory(net_kg=Decimal("412.5"))

    [payload] = [item for item in published if item["event"] == "weighing.created"]
    assert payload["net_kg"] == "412.500"
    audit = AuditEvent.objects.get(event_type="weighing.created", target_id=str(weighing.pk))
    assert audit.payload["net_kg"] == "412.500"


def test_the_signals_send_their_whole_payload_through_the_layer_not_the_slim_event(monkeypatch, django_capture_on_commit_callbacks):
    """The signals' events keep their kilos and times on the socket: they are not restricted to
    realtime.EVENT_KEYS as the services' events are."""
    sent = []

    class Layer:
        async def group_send(self, group, message):
            sent.append((group, message))

    monkeypatch.setattr(realtime, "get_channel_layer", lambda alias="default": Layer())
    monkeypatch.setattr(signals, "queue_push_event", lambda payload: None)
    with django_capture_on_commit_callbacks(execute=True):
        weighing = WeighingFactory(net_kg=Decimal("412.5"))

    [(group, message)] = [item for item in sent if item[1]["payload"]["event"] == "weighing.created"]
    assert (group, message["type"]) == ("operations", "event_message")
    assert message["payload"]["net_kg"] == "412.500"
    assert message["payload"]["occurred_at"] == weighing.occurred_at.isoformat()
    assert message["payload"]["movement_type"] == weighing.movement_type
