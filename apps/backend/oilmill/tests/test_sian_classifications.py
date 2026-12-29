"""The classification of the oil in the register (T10/O0, T11/O1): what follows it outside the register."""

import pytest

from oilmill.models import AdminPolicy
from oilmill.services import bottling
from oilmill.services.sian import classifications
from oilmill.tests.factories import UserFactory
from oilmill.tests.sian_helpers import TODAY, deposit, producer, setup_time, tank

pytestmark = pytest.mark.django_db
REASON = "Analisi chimico-fisica e panel test"
NO_ANALYSIS = {"acknowledge": ["analysis_missing"], "override_reason": "Analisi registrata fuori dal gestionale"}


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    setup_time(monkeypatch)
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm")


def test_a_classification_hands_the_new_category_to_the_lots_bottled_in_attesa_from_the_tank(monkeypatch):
    calls = []
    monkeypatch.setattr(bottling, "reclassify_pending_lots", lambda tank, category, *, actor, classified_at, owner: calls.append(
        (tank.id, category, actor.id, classified_at, owner.id)))
    admin = UserFactory(role="admin")
    storage, customer = tank(), producer()
    deposit(storage, customer=customer, actor=admin)
    body = {"tank_id": storage.id, "customer_id": customer.id, "reason": REASON, **NO_ANALYSIS}
    classifications.record({**body, "category_to": "evo"}, actor=admin)
    assert calls == [(storage.id, "evo", admin.id, TODAY, customer.id)]
    # a declassification (T11) of oil already classified: no lot of that oil is "in attesa"
    classifications.record({**body, "category_to": "virgin", "reason": "Perdita dei requisiti dell'extra vergine"}, actor=admin)
    assert len(calls) == 1
