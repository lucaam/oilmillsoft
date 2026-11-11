import pytest

from oilmill import signals
from oilmill.models import AuditEvent
from oilmill.tests.factories import CustomerFactory

pytestmark = pytest.mark.django_db


def test_broadcast_happens_only_after_commit(monkeypatch, django_capture_on_commit_callbacks):
    published = []
    monkeypatch.setattr(signals, "_publish", lambda group, payload: published.append(group))

    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        CustomerFactory()
    assert published == []  # nothing sent while the transaction is open
    for callback in callbacks:
        callback()
    assert set(published) == {"customers", "operations"}


def test_realtime_or_push_outage_never_breaks_the_write(monkeypatch, django_capture_on_commit_callbacks):
    def redis_down(*args, **kwargs):
        raise ConnectionError("redis unreachable")

    monkeypatch.setattr(signals, "_publish", redis_down)
    monkeypatch.setattr(signals, "send_push_event", redis_down)

    with django_capture_on_commit_callbacks(execute=True):
        customer = CustomerFactory()

    assert customer.pk is not None
    assert AuditEvent.objects.filter(event_type="customer.created").exists()
