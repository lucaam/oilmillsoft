"""Assertions of dev/simulators/smoke.sh, through the API as the simulators' account.

    python -m oilmill_sim.smoke --forklift-lines N --scale-loads N --customers-created N [--office] [--logs FILE]

Waits (up to --timeout) for the daemon and the socket reader to deliver what the simulators
produced, then checks: every K54 line became one "forklift.log" weighing (only the forklift's
device key may write that source, so they came through the daemon), known and unknown codes
included; every scale load became exactly one "scale_device" weighing; the customers were
created, complete and to correct; with --office, weighings were validated and the queue moved.
The simulators' logs must not contain the customers' names, tax codes or contacts.
"""

from __future__ import annotations

import argparse
import os
import sys
import time
from collections import Counter
from pathlib import Path

from .api import Backend
from .runtime import PermanentError, TransientError

REALTIME_EVENTS = ("customer.created", "weighing.created", "weighing.updated", "queue.created", "queue.updated")
PERSONAL_FIELDS = ("full_name", "tax_code", "vat_number", "mobile", "phone", "email")


def _count(backend: Backend, path: str, **params) -> int:
    return int(backend.get(path, page_size=1, **params).get("count") or 0)


def _all(backend: Backend, path: str, **params) -> list[dict]:
    rows, page = [], 1
    while True:
        data = backend.get(path, page=page, page_size=200, **params)
        rows.extend(data.get("results") or [])
        if not data.get("next"):
            return rows
        page += 1


def gather(backend: Backend, office: bool) -> dict:
    forklift = _all(backend, "/api/v1/weighings/", source="forklift.log")
    state = {
        "forklift": len(forklift),
        "forklift_known": sum(1 for w in forklift if w.get("customer")),
        "forklift_to_assign": sum(1 for w in forklift if (w.get("raw") or {}).get("unmatched_customer_code")),
        "scale": _count(backend, "/api/v1/weighings/", source="scale_device"),
        "customers": _count(backend, "/api/v1/customers/"),
        "customers_to_correct": _count(backend, "/api/v1/customers/", needs_correction="true"),
    }
    if office:
        tickets = _all(backend, "/api/v1/queue-tickets/")
        state["validated"] = _count(backend, "/api/v1/weighings/", is_validated="true")
        state["tickets"] = dict(Counter(t.get("status") for t in tickets))
        state["oil_recorded"] = sum(1 for t in tickets if (t.get("batch") or {}).get("oil_kg"))
    return state


def failures(state: dict, args) -> list[str]:
    problems = []
    if state["forklift"] != args.forklift_lines or not args.forklift_lines:
        problems.append(f"pesate del muletto: {state['forklift']} nel backend, {args.forklift_lines} righe K54 scritte")
    if not state["forklift_known"] or not state["forklift_to_assign"]:
        problems.append(f"pesate del muletto: {state['forklift_known']} con cliente, {state['forklift_to_assign']} da assegnare")
    if state["scale"] != args.scale_loads or not args.scale_loads:
        problems.append(f"pesate della bilancia: {state['scale']} nel backend, {args.scale_loads} carichi (una per carico)")
    if state["customers"] != args.customers_created or not args.customers_created:
        problems.append(f"clienti: {state['customers']} nel backend, {args.customers_created} creati dal simulatore")
    if not 0 < state["customers_to_correct"] < state["customers"]:
        problems.append(f"clienti da correggere: {state['customers_to_correct']} su {state['customers']}")
    if args.office:
        moved = sum(state["tickets"].get(status, 0) for status in ("milling", "completed", "collected"))
        if not state["validated"] or not moved:
            problems.append(f"ufficio: {state['validated']} pesate validate, partite per stato {state['tickets']}")
    return problems


def personal_data_in_logs(backend: Backend, logs: str) -> list[str]:
    leaks = []
    for customer in _all(backend, "/api/v1/customers/"):
        for field in PERSONAL_FIELDS:
            value = str(customer.get(field) or "").strip()
            if len(value) >= 6 and value in logs:
                leaks.append(f"cliente {customer.get('id')}: {field}")
    return leaks


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="python -m oilmill_sim.smoke")
    parser.add_argument("--backend-url", default=os.getenv("SIM_BACKEND_URL", "http://backend:8010"))
    parser.add_argument("--username", default=os.getenv("SIM_USERNAME", "simulatore"))
    parser.add_argument("--password-file", type=Path, default=Path(os.getenv("SIM_PASSWORD_FILE", "/run/oilmill-sim/password")))
    parser.add_argument("--forklift-lines", type=int, required=True)
    parser.add_argument("--scale-loads", type=int, required=True)
    parser.add_argument("--customers-created", type=int, required=True)
    parser.add_argument("--office", action="store_true")
    parser.add_argument("--logs", type=Path)
    parser.add_argument("--timeout", type=float, default=90.0)
    args = parser.parse_args(argv)

    password = os.getenv("SIM_PASSWORD") or args.password_file.read_text().strip()
    backend = Backend(args.backend_url, args.username, password)
    deadline = time.monotonic() + args.timeout
    while True:
        try:
            state = gather(backend, args.office)
            problems = failures(state, args)
        except (TransientError, PermanentError) as exc:
            state, problems = {}, [f"API: {exc}"]
        if not problems or time.monotonic() > deadline:
            break
        time.sleep(5)  # the daemon and the reader's spool may still be delivering

    print("stato nel backend:", state)
    if state:
        audit = {event: len(backend.get("/api/v1/audit-events/", event_type=event, limit=200)) for event in REALTIME_EVENTS}
        print("eventi pubblicati sul websocket (dall'audit, max 200 per tipo):", audit)
    if args.logs:
        leaks = personal_data_in_logs(backend, args.logs.read_text(encoding="utf-8", errors="replace"))
        if leaks:
            problems.append("dati personali nei log dei simulatori: " + "; ".join(leaks[:10]))
        else:
            print("log dei simulatori: nessun nome, codice fiscale, partita IVA, telefono o email dei clienti")
    for problem in problems:
        print("FALLITO:", problem)
    print("smoke: OK" if not problems else "smoke: FALLITO")
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main())
