"""The classification of the oil in the register (T10/O0, T11/O1): what follows it outside the register."""

from datetime import timedelta

import pytest
from django.utils import timezone

from oilmill.models import AdminPolicy, AuditEvent, BottlingRun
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
    monkeypatch.setattr(bottling, "reclassify_pending_lots",
                        lambda tank, category, *, actor, classified_at, owner, classification: calls.append(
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


def _pending_mill_lot(storage, fmt=None, *, days_ago):
    from oilmill.tests.label_helpers import mill_lot

    run, _warnings, fmt = mill_lot(storage, kg="6.87", units=10, fmt=fmt, category="pending", acknowledge=["tl_unclassified"],
                                   performed_at=timezone.now() - timedelta(days=days_ago))
    return run, fmt


def test_the_reversal_of_a_classification_puts_its_lots_back_in_attesa():
    from oilmill.tests.label_helpers import mill_oil

    admin = UserFactory(role="admin")
    storage = mill_oil(category="pending", days=30)
    before_load, fmt = _pending_mill_lot(storage, days_ago=3)
    mill_oil("200.00", storage, days=2, category="pending")  # other oil: the classification is of the blend after it
    after_load, _fmt = _pending_mill_lot(storage, fmt, days_ago=1)
    item = classifications.record({"tank_id": storage.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS}, actor=admin)
    assert dict(BottlingRun.objects.values_list("id", "category")) == {before_load.id: "pending", after_load.id: "evo"}
    # the lot bottled before the last load stays "in attesa": the office is told
    assert {"code": "pending_lots_not_reclassified", "severity": "warning", "run_ids": [before_load.id]} in item.quality_warnings
    classifications.reverse(item.id, reason="Classificazione registrata per errore", actor=admin)
    assert dict(BottlingRun.objects.values_list("id", "category")) == {before_load.id: "pending", after_load.id: "pending"}
    back = AuditEvent.objects.filter(event_type="bottling.lot_reclassified").latest("id")
    assert (back.payload["run_id"], back.payload["category_from"], back.payload["category_to"], back.payload["classification_id"]) == (
        after_load.id, "evo", "pending", item.id)


def test_a_classification_without_oil_names_every_lot_left_in_attesa_also_the_one_after_the_last_load():
    from oilmill.services.sian import SianError
    from oilmill.tests.label_helpers import mill_oil

    admin = UserFactory(role="admin")
    storage = mill_oil("6.87", category="pending", days=30)
    before_load, fmt = _pending_mill_lot(storage, days_ago=3)  # takes all the oil
    mill_oil("6.87", storage, days=2, category="pending")
    after_load, _fmt = _pending_mill_lot(storage, fmt, days_ago=1)  # takes all the oil of the last load
    with pytest.raises(SianError) as refused:
        classifications.record({"tank_id": storage.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS}, actor=admin)
    assert (refused.value.status, refused.value.code) == (409, "no_stock")
    # no oil left: the classification reaches no lot, so the office is told of both
    assert refused.value.extra["pending_lots_not_reclassified"] == [before_load.id, after_load.id]
    assert dict(BottlingRun.objects.values_list("id", "category")) == {before_load.id: "pending", after_load.id: "pending"}


def _reclassified_before_the_field():
    """A lot "in attesa" reclassified evo as before 0150 (no link, no classification in its audit), another lot evo
    from its bottling: ``(admin, lot, bottled_evo, classification, event)``."""
    from oilmill.tests.label_helpers import mill_lot, mill_oil

    admin = UserFactory(role="admin")
    storage = mill_oil(category="pending", days=30)
    lot, fmt = _pending_mill_lot(storage, days_ago=1)
    bottled_evo, _warnings, _fmt = mill_lot(mill_oil(category="evo", days=30), kg="6.87", units=10, fmt=fmt)
    item = classifications.record({"tank_id": storage.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS}, actor=admin)
    BottlingRun.objects.update(reclassified_by=None)
    event = AuditEvent.objects.get(event_type="bottling.lot_reclassified", payload__run_id=lot.id)
    event.payload = {key: value for key, value in event.payload.items() if key != "classification_id"}
    event.save(update_fields=["payload"])
    return admin, lot, bottled_evo, item, event


def _migrate_0154():
    import importlib

    from django.apps import apps as django_apps

    importlib.import_module("oilmill.migrations.0154_bottling_run_reclassified_by_data").forward(django_apps, None)


def test_the_migration_gives_the_lots_reclassified_before_the_field_their_classification():
    admin, lot, bottled_evo, item, _event = _reclassified_before_the_field()
    _migrate_0154()
    assert dict(BottlingRun.objects.values_list("id", "reclassified_by_id")) == {lot.id: item.id, bottled_evo.id: None}
    classifications.reverse(item.id, reason="Classificazione registrata per errore", actor=admin)
    assert dict(BottlingRun.objects.values_list("id", "category")) == {lot.id: "pending", bottled_evo.id: "evo"}


@pytest.mark.parametrize("case", ["two_live_twins", "reversed", "recorded_after_the_lot"])
def test_the_migration_leaves_a_lot_unlinked_where_its_classification_is_not_certain(case):
    from oilmill.models import OilClassification

    admin, lot, _bottled_evo, item, event = _reclassified_before_the_field()
    if case == "two_live_twins":
        twin = OilClassification.objects.create(tank=item.tank, owner=item.owner, classified_on=item.classified_on,
                                                category_from="pending", category_to="evo", kg=item.kg, reason=REASON)
        OilClassification.objects.filter(pk=twin.pk).update(created_at=item.created_at)
    elif case == "reversed":
        # reversed before the field: its lot stayed evo
        classifications.reverse(item.id, reason="Classificazione registrata per errore", actor=admin)
        assert BottlingRun.objects.get(pk=lot.pk).category == "evo"
    else:
        OilClassification.objects.filter(pk=item.pk).update(created_at=event.created_at + timedelta(seconds=1))
    _migrate_0154()
    assert BottlingRun.objects.get(pk=lot.pk).reclassified_by_id is None


def test_the_reversal_warns_of_the_lots_it_reclassified_before_the_field_and_leaves_them_as_they_are(client):
    admin, lot, bottled_evo, item, _event = _reclassified_before_the_field()  # 0154 could not link the lot
    client.force_login(admin)

    key = {"HTTP_IDEMPOTENCY_KEY": "5d3c1f0e-7a2b-4c9d-8e6f-1a2b3c4d5e6f"}
    response = client.post(f"/api/v1/sian/classifications/{item.id}/reverse/",
                           {"reason": "Classificazione registrata per errore"}, content_type="application/json", **key)

    assert response.status_code == 200, response.content
    expected = {"code": "lots_not_restored", "severity": "warning", "run_ids": [lot.id],
                "lots": [{"id": lot.id, "lot_code": lot.lot_code}]}
    assert expected in response.json()["warnings"]
    # the reversal's event names them too, for who reviews them later
    from oilmill.models import AuditEvent
    event = AuditEvent.objects.filter(event_type="sian.classification_reversed").latest("id")
    assert event.payload["lots_not_restored"] == [{"id": lot.id, "lot_code": lot.lot_code}]
    # the same key again (the answer was lost): the replay keeps the warning
    replay = client.post(f"/api/v1/sian/classifications/{item.id}/reverse/",
                         {"reason": "Classificazione registrata per errore"}, content_type="application/json", **key)
    assert replay.status_code == 200, replay.content
    assert expected in replay.json()["warnings"]
    # no automatic change: the administrator reviews them
    assert dict(BottlingRun.objects.values_list("id", "category")) == {lot.id: "evo", bottled_evo.id: "evo"}


def test_a_reversal_that_puts_back_every_lot_it_reclassified_has_no_such_warning():
    from oilmill.tests.label_helpers import mill_oil

    admin = UserFactory(role="admin")
    storage = mill_oil(category="pending", days=30)
    lot, _fmt = _pending_mill_lot(storage, days_ago=1)
    item = classifications.record({"tank_id": storage.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS}, actor=admin)

    reversed_item = classifications.reverse(item.id, reason="Classificazione registrata per errore", actor=admin)

    assert BottlingRun.objects.get(pk=lot.pk).category == "pending"
    assert "lots_not_restored" not in {warning["code"] for warning in getattr(reversed_item, "quality_warnings", [])}
