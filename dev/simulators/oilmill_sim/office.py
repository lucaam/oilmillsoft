"""Office and tablet at work, one action at a time and through the API (staff account):

- validate the oldest weighing that has a customer; assign a customer to a weighing left
  "da assegnare" for a while;
- enqueue the first suggestion (a partita of the customer's validated deliveries);
- start the next partita when the milling capacity has room;
- complete a milling that has run long enough, with its oil in kilos (set-status, or the
  tablet's advance-queue), or record the oil on the milling batch first;
- mark a completed partita as collected after a while.

Each step reads the state, picks one of the possible actions at random (weighted) and does it.
It acts on every record of the development database, the owner's ones included: that is why
it is off by default. Logged by ids, queue numbers, customer numbers and error codes only (the
advance-queue answer carries customer names: never logged).

The rules of wave E it meets:
- the fascicolo guard (ADM-1) on a start: with the policy "confirm" (409 ``fascicolo_required``,
  ``overridable``) the start is repeated once with a fixed development reason; with "block"
  (not overridable) the partita is left queued and not tried again for a while
  (``REFUSED_FOR``), the next queued one is started instead; ``advance-queue`` leaves such
  partite queued itself and the simulator logs its ``skipped`` (ids and codes);
- the destination of a completion (ADM-2): with the policy's default "in deposit" and no tank
  (400 ``tank_required``) the completion is repeated once as "given back at once" (``t0a``).
The office does not record deliveries (the pickup is the set-status to ``collected``): the
delivery's confirmations do not apply to it.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from random import Random

from .api import ApiError, Backend
from .runtime import PermanentError, Runtime

log = logging.getLogger("sim.office")

WEIGHTS = {"validate": 3, "enqueue": 3, "start": 2, "complete": 2, "advance": 2, "record_oil": 1, "collect": 1, "assign": 1}
YIELD_PERCENT = (11.0, 19.0)  # oil kg per 100 kg of olives
CENT = Decimal("0.01")
# the reason of a start the fascicolo guard asks to confirm (10-200 characters, no personal data)
OVERRIDE_REASON = "Simulatore di sviluppo: avvio di prova senza fascicolo"
REFUSED_FOR = 600.0  # seconds a partita blocked by the guard is not tried again


@dataclass
class Snapshot:
    weighings: list[dict] = field(default_factory=list)  # not validated yet (the latest 100)
    suggestions: list[dict] = field(default_factory=list)
    tickets: list[dict] = field(default_factory=list)  # the active queue
    capacity: int = 1


@dataclass
class Action:
    kind: str
    target: dict
    body: dict = field(default_factory=dict)

    def describe(self) -> str:
        number = self.target.get("queue_number")
        if self.kind == "validate":
            return f"validare la pesata {self.target['id']}"
        if self.kind == "assign":
            return f"assegnare un cliente alla pesata {self.target['id']}"
        if self.kind == "enqueue":
            return f"accodare le pesate del cliente {self.target.get('customer_number')}"
        if self.kind == "start":
            return f"avviare la molitura della partita n. {number}"
        if self.kind in ("complete", "advance"):
            oil = self.body.get("oil_kg")
            via = "avanzamento coda" if self.kind == "advance" else "stato"
            return f"completare la partita n. {number} ({via}, olio {oil + ' kg' if oil else 'già registrato'})"
        if self.kind == "record_oil":
            return f"registrare {self.body['oil_kg']} kg di olio sulla partita n. {number}"
        return f"segnare come ritirata la partita n. {number}"


def parse_time(text) -> datetime | None:
    if not text:
        return None
    try:
        return datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    except ValueError:
        return None


def _age(text, now: datetime) -> float | None:
    moment = parse_time(text)
    return None if moment is None else (now - moment).total_seconds()


def _decimal(value) -> Decimal:
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return Decimal("0")


def oil_for(ticket: dict, rng: Random) -> str | None:
    """Oil of a partita in kilos: its olives times a plausible yield; None without olives."""
    olives = _decimal(ticket.get("olives_kg"))
    if olives <= 0:
        return None
    percent = Decimal(str(round(rng.uniform(*YIELD_PERCENT), 1)))
    return str((olives * percent / 100).quantize(CENT, rounding=ROUND_HALF_UP))


def _batch(ticket: dict) -> dict:
    return ticket.get("batch") or {}


def candidate_actions(snapshot: Snapshot, now: datetime, rng: Random, *, min_milling: float, collect_after: float,
                      assign_after: float, refused: frozenset | set = frozenset()) -> list[Action]:
    """What the office could do now, at most one action of each kind. ``refused``: the ids of
    the queued partite the fascicolo guard blocks (not started for a while)."""
    actions: list[Action] = []

    def oldest(rows, moment):
        return min(rows, key=lambda row: parse_time(moment(row)) or now)

    pending = [w for w in snapshot.weighings if not w.get("is_validated")]
    with_customer = [w for w in pending if w.get("customer")]
    if with_customer:
        actions.append(Action("validate", oldest(with_customer, lambda w: w.get("occurred_at"))))
    waiting = [w for w in pending if not w.get("customer") and (_age(w.get("occurred_at"), now) or 0) >= assign_after]
    if waiting:
        actions.append(Action("assign", oldest(waiting, lambda w: w.get("occurred_at"))))

    if snapshot.suggestions:
        suggestion = snapshot.suggestions[0]  # FIFO: the first validated delivery first
        actions.append(Action("enqueue", suggestion, {"customer_id": suggestion["customer_id"], **(suggestion.get("group") or {})}))

    by_status: dict[str, list[dict]] = {}
    for ticket in snapshot.tickets:
        by_status.setdefault(ticket.get("status"), []).append(ticket)
    queued = sorted(by_status.get("queued", []), key=lambda t: (t.get("position") is None, t.get("position") or 0))
    # longest-running first, as advance-queue picks it
    milling = sorted(by_status.get("milling", []), key=lambda t: parse_time(_batch(t).get("started_at")) or now)

    startable = [t for t in queued if t.get("id") not in refused]
    if startable and len(milling) < snapshot.capacity:
        actions.append(Action("start", startable[0], {"status": "milling"}))

    ripe = [t for t in milling if (_age(_batch(t).get("started_at"), now) or 0) >= min_milling]
    if ripe:
        ticket = ripe[0]
        oil = None if _batch(ticket).get("oil_kg") else oil_for(ticket, rng)
        if ticket is milling[0] and rng.random() < 0.5:  # the tablet's "avanza": completes the longest-running one
            body = {"expected_completed_id": ticket["id"]}
            actions.append(Action("advance", ticket, {**body, "oil_kg": oil} if oil else body))
        else:
            actions.append(Action("complete", ticket, {"status": "completed", **({"oil_kg": oil} if oil else {})}))

    unrecorded = [t for t in milling if _batch(t).get("id") and not _batch(t).get("oil_kg") and _decimal(t.get("olives_kg")) > 0]
    if unrecorded:
        ticket = unrecorded[-1]  # the most recent milling: the oil is weighed while it runs
        actions.append(Action("record_oil", ticket, {"oil_kg": oil_for(ticket, rng)}))

    done = [t for t in by_status.get("completed", []) if (_age(_batch(t).get("completed_at"), now) or 0) >= collect_after]
    if done:
        actions.append(Action("collect", oldest(done, lambda t: _batch(t).get("completed_at")), {"status": "collected"}))
    return actions


def choose(actions: list[Action], rng: Random) -> Action | None:
    if not actions:
        return None
    return rng.choices(actions, weights=[WEIGHTS[action.kind] for action in actions], k=1)[0]


class Office:
    def __init__(self, backend: Backend, runtime: Runtime, rng: Random, *, min_milling: float, collect_after: float,
                 assign_after: float, dry_run: bool):
        self.backend = backend
        self.runtime = runtime
        self.rng = rng
        self.min_milling = min_milling
        self.collect_after = collect_after
        self.assign_after = assign_after
        self.dry_run = dry_run
        self._capacity = (1, 0.0)
        self._refused: dict[int, float] = {}  # partita id -> when the guard blocked it (monotonic)

    def refused(self) -> set[int]:
        """The partite blocked by the fascicolo guard less than REFUSED_FOR seconds ago."""
        now = time.monotonic()
        self._refused = {ticket_id: at for ticket_id, at in self._refused.items() if now - at < REFUSED_FOR}
        return set(self._refused)

    def capacity(self) -> int:
        value, read_at = self._capacity
        if time.monotonic() - read_at > 300:
            try:
                settings = self.backend.get("/api/v1/app-settings/") or {}
                value = max(1, int(settings.get("milling_capacity") or 1))
            except (PermanentError, ValueError, TypeError):
                value = 1
            self._capacity = (value, time.monotonic())
        return value

    def snapshot(self) -> Snapshot:
        return Snapshot(
            weighings=self.backend.results("/api/v1/weighings/", is_validated="false", page_size=100),
            suggestions=self.backend.results("/api/v1/queue-tickets/suggestions/"),
            tickets=self.backend.results("/api/v1/queue-tickets/", scope="active"),
            capacity=self.capacity(),
        )

    def step(self) -> bool:
        actions = candidate_actions(self.snapshot(), self.runtime.now(), self.rng, min_milling=self.min_milling,
                                    collect_after=self.collect_after, assign_after=self.assign_after, refused=self.refused())
        action = choose(actions, self.rng)
        if action is None:
            log.info("niente da fare")
            return False
        if self.dry_run:
            log.info("farei: %s", action.describe())
            return True
        log.info(self.execute(action))
        return True

    def execute(self, action: Action) -> str:
        target, body = action.target, action.body
        number = target.get("queue_number")
        if action.kind == "validate":
            self.backend.post(f"/api/v1/weighings/{target['id']}/validate/")
            return f"pesata {target['id']} validata (cliente {target['customer'].get('customer_number')})"
        if action.kind == "assign":
            customers = self.backend.results("/api/v1/customers/", page_size=50, ordering="-created_at")
            if not customers:
                raise PermanentError("nessun cliente a cui assegnare la pesata")
            customer = self.rng.choice(customers)
            self.backend.post(f"/api/v1/weighings/{target['id']}/assign-customer/", {"customer_id": customer["id"]})
            return f"pesata {target['id']} assegnata al cliente {customer.get('customer_number')}"
        if action.kind == "enqueue":
            ticket = self.backend.post("/api/v1/queue-tickets/enqueue-weighings/", body)
            return (f"partita n. {ticket.get('queue_number')} creata: ticket {ticket.get('id')}, cliente "
                    f"{target.get('customer_number')}, {len(ticket.get('weighing_ids') or [])} pesate, {ticket.get('olives_kg')} kg")
        if action.kind == "advance":
            result, note = self._with_destination(lambda extra: self.backend.post("/api/v1/queue-tickets/advance-queue/",
                                                                                  {**body, **extra}))
            started = ", ".join(f"n. {n}" for n in result.get("started_queue_numbers") or []) or "nessuna"
            skipped = "; ".join(f"ticket {item.get('ticket_id')} ({item.get('code')})" for item in result.get("skipped") or [])
            return (f"avanzamento coda: completata la partita n. {result.get('completed_queue_number')}"
                    f"{', olio ' + body['oil_kg'] + ' kg' if body.get('oil_kg') else ''}{note}; avviate: {started}"
                    f"{'; lasciate in coda: ' + skipped if skipped else ''}")
        if action.kind == "record_oil":
            self.backend.patch(f"/api/v1/milling-batches/{_batch(target)['id']}/", body)
            return f"partita n. {number}: olio registrato, {body['oil_kg']} kg"
        url = f"/api/v1/queue-tickets/{target['id']}/set-status/"
        if action.kind == "start":
            return self._start(target, url, body)
        if action.kind == "complete":
            _result, note = self._with_destination(lambda extra: self.backend.post(url, {**body, **extra}))
            return (f"partita n. {number}: molitura completata"
                    f"{', olio ' + body['oil_kg'] + ' kg' if body.get('oil_kg') else ''}{note}")
        self.backend.post(url, body)
        return f"partita n. {number}: ritirata"

    def _start(self, target: dict, url: str, body: dict) -> str:
        """Start a milling; the fascicolo guard's 409 is confirmed with the development reason when
        the policy allows it, else the partita stays queued and is skipped for a while."""
        number = target.get("queue_number")
        try:
            self.backend.post(url, body)
            return f"partita n. {number}: in molitura"
        except ApiError as refusal:
            if refusal.code != "fascicolo_required":
                raise
            if not refusal.data.get("overridable"):
                self._refused[target["id"]] = time.monotonic()
                return f"partita n. {number}: avvio bloccato ({refusal.code}), resta in coda"
        self.backend.post(url, {**body, "override_reason": OVERRIDE_REASON})
        return f"partita n. {number}: in molitura (fascicolo_required confermato con il motivo di sviluppo)"

    def _with_destination(self, send):
        """``send({})``; a completion the stock policy sends to a tank without one (400
        ``tank_required``) is repeated once as given back at once. Returns (answer, note)."""
        try:
            return send({}) or {}, ""
        except ApiError as refusal:
            if refusal.code != "tank_required":
                raise
        return send({"destination": "t0a"}) or {}, " (tank_required: restituzione immediata, t0a)"


def run(runtime: Runtime, rng: Random, backend: Backend, *, min_milling: float, collect_after: float, assign_after: float,
        min_interval: float, max_interval: float, count: int, dry_run: bool) -> int:
    log.info("ufficio: molitura minima %.0f s, ritiro dopo %.0f s, assegnazione dopo %.0f s%s", min_milling, collect_after,
             assign_after, " (dry run: nessuna modifica)" if dry_run else "")
    office = Office(backend, runtime, rng, min_milling=min_milling, collect_after=collect_after,
                    assign_after=assign_after, dry_run=dry_run)
    return runtime.run_paced(office.step, rng=rng, min_interval=min_interval, max_interval=max_interval, count=count,
                             what="azione dell'ufficio")
