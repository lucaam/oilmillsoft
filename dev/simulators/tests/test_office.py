"""The office's choices follow the queue's rules (capacity, milling time, collection delay)."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from random import Random

from oilmill_sim import office
from oilmill_sim.office import Action, Snapshot, candidate_actions

NOW = datetime(2026, 11, 12, 10, 0, tzinfo=timezone.utc)


def ago(seconds):
    return (NOW - timedelta(seconds=seconds)).isoformat()


def _kinds(snapshot, **options):
    settings = {"min_milling": 300, "collect_after": 600, "assign_after": 900, **options}
    return {action.kind: action for action in candidate_actions(snapshot, NOW, Random(1), **settings)}


def test_validates_the_oldest_weighing_with_a_customer_and_leaves_fresh_unassigned_ones():
    snapshot = Snapshot(weighings=[
        {"id": 3, "customer": {"id": 9, "customer_number": "12"}, "is_validated": False, "occurred_at": ago(60)},
        {"id": 2, "customer": {"id": 9, "customer_number": "12"}, "is_validated": False, "occurred_at": ago(120)},
        {"id": 1, "customer": None, "is_validated": False, "occurred_at": ago(60)},
    ])
    actions = _kinds(snapshot)
    assert actions["validate"].target["id"] == 2
    assert "assign" not in actions  # "da assegnare" stays visible for a while
    assert _kinds(snapshot, assign_after=30)["assign"].target["id"] == 1


def test_enqueues_the_first_suggestion_with_its_provenance_group():
    group = {"is_organic": True, "certification": "", "certification_name": ""}
    snapshot = Snapshot(suggestions=[{"customer_id": 4, "customer_number": "7", "group": group}, {"customer_id": 5, "group": {}}])
    assert _kinds(snapshot)["enqueue"].body == {"customer_id": 4, **group}


def test_starts_the_first_partita_only_while_the_capacity_has_room():
    tickets = [
        {"id": 11, "status": "queued", "position": 8, "queue_number": 3},
        {"id": 10, "status": "queued", "position": 5, "queue_number": 2},
    ]
    start = _kinds(Snapshot(tickets=tickets, capacity=1))["start"]
    assert (start.target["id"], start.body) == (10, {"status": "milling"})
    busy = tickets + [{"id": 9, "status": "milling", "queue_number": 1, "olives_kg": "300.000",
                       "batch": {"id": 1, "started_at": ago(30), "oil_kg": None}}]
    assert "start" not in _kinds(Snapshot(tickets=busy, capacity=1))
    assert "start" in _kinds(Snapshot(tickets=busy, capacity=2))


def test_completes_a_milling_only_after_the_minimum_time_with_plausible_oil():
    ticket = {"id": 9, "status": "milling", "queue_number": 1, "olives_kg": "1000.000",
              "batch": {"id": 1, "started_at": ago(100), "oil_kg": None}}
    assert not {"complete", "advance"} & set(_kinds(Snapshot(tickets=[ticket])))
    action = next(a for kind, a in _kinds(Snapshot(tickets=[ticket]), min_milling=60).items() if kind in ("complete", "advance"))
    oil = Decimal(action.body["oil_kg"])
    assert Decimal("110") <= oil <= Decimal("190") and oil == oil.quantize(Decimal("0.01"))  # 11-19 % of the olives
    if action.kind == "advance":
        assert action.body["expected_completed_id"] == 9  # never completes another partita


def test_oil_already_recorded_is_not_sent_again():
    ticket = {"id": 9, "status": "milling", "queue_number": 1, "olives_kg": "500.000",
              "batch": {"id": 1, "started_at": ago(1000), "oil_kg": "80.00"}}
    actions = _kinds(Snapshot(tickets=[ticket]))
    completion = actions.get("complete") or actions.get("advance")
    assert "oil_kg" not in completion.body
    assert "record_oil" not in actions


def test_collects_a_completed_partita_after_a_while():
    ticket = {"id": 9, "status": "completed", "queue_number": 1, "batch": {"id": 1, "completed_at": ago(120)}}
    assert "collect" not in _kinds(Snapshot(tickets=[ticket]))
    assert _kinds(Snapshot(tickets=[ticket]), collect_after=60)["collect"].body == {"status": "collected"}


def test_nothing_to_do_is_no_action():
    assert office.choose(candidate_actions(Snapshot(), NOW, Random(1), min_milling=0, collect_after=0, assign_after=0),
                         Random(1)) is None


class RecordingBackend:
    def __init__(self, answers=None):
        self.calls = []
        self.answers = answers or {}

    def post(self, path, body=None):
        self.calls.append(("POST", path, body))
        return self.answers.get(path, {})

    def patch(self, path, body):
        self.calls.append(("PATCH", path, body))
        return {}

    def results(self, path, **params):
        self.calls.append(("GET", path, params))
        return [{"id": 77, "customer_number": "31", "full_name": "Persona Da Non Loggare"}]


def test_actions_use_the_queue_api_and_log_no_names():
    backend = RecordingBackend({"/api/v1/queue-tickets/advance-queue/": {
        "completed_queue_number": 4, "completed_customer": "Persona Da Non Loggare",
        "started_queue_numbers": [5], "started_customers": ["Altra Persona"]}})
    desk = office.Office(backend, runtime=None, rng=Random(1), min_milling=0, collect_after=0, assign_after=0, dry_run=False)

    advance = desk.execute(Action("advance", {"id": 9, "queue_number": 4}, {"expected_completed_id": 9, "oil_kg": "61.20"}))
    assigned = desk.execute(Action("assign", {"id": 5, "customer": None}))
    collected = desk.execute(Action("collect", {"id": 9, "queue_number": 4}, {"status": "collected"}))

    assert "Persona" not in advance + assigned and "n. 4" in advance and "n. 5" in advance
    assert ("POST", "/api/v1/weighings/5/assign-customer/", {"customer_id": 77}) in backend.calls
    assert ("POST", "/api/v1/queue-tickets/9/set-status/", {"status": "collected"}) in backend.calls
    assert collected == "partita n. 4: ritirata"
