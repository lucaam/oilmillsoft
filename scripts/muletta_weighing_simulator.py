#!/usr/bin/env python3
"""Simulate muletta scale weighings and send them to the backend ingestion API.

Example:
  python scripts/muletta_weighing_simulator.py --count 20 --customers C001,C002,C003

The script generates random weighings at 1/4/10 minute intervals and posts them to
/api/v1/weighings/ingest/. It is useful for testing queue suggestions, due-date logic,
and ingestion pipelines.
"""

import argparse
import json
import os
import random
import sys
import time
from datetime import datetime, timedelta, timezone

try:
    import requests
except ImportError:  # pragma: no cover
    requests = None

DEFAULT_BACKEND_URL = "http://localhost:8010/api/v1"
DEFAULT_CUSTOMERS = ["C001", "C002", "C003"]
INTERVAL_SECONDS = [60, 120, 600]


def build_record(customer_code, occurred_at):
    gross_kg = round(random.uniform(80.0, 220.0), 2)
    tare_kg = round(random.uniform(3.0, 7.0), 2)
    net_kg = max(round(gross_kg - tare_kg, 2), 0.1)
    source_ref = f"muletta_{customer_code}_{occurred_at.strftime('%Y%m%d%H%M%S')}_{random.randint(1000, 9999)}"

    # Same contract as the Extrim K54 daemon: the ingest API reads "net_kg" as the GROSS
    # weight and subtracts "tare_kg" (sending the net here subtracted the tare twice).
    return {
        "source": "forklift.log",
        "source_ref": source_ref,
        "occurred_at": occurred_at.isoformat(),
        "customer_code": customer_code,
        "net_kg": gross_kg,
        "tare_kg": tare_kg,
        "movement_type": 1,
        "raw": {
            "gross_kg": gross_kg,
            "tare_kg": tare_kg,
            "device": "muletta_sim",
            "expected_net_kg": net_kg,
        },
    }


def post_payload(backend_url, payload):
    if requests is None:
        raise RuntimeError("The 'requests' package is required. Install it with 'pip install requests'.")

    url = f"{backend_url.rstrip('/')}/weighings/ingest/"
    token = os.getenv("INGEST_DEVICE_TOKEN", "").strip()
    headers = {"Authorization": f"Device {token}"} if token else {}
    response = requests.post(url, json=payload, timeout=10, headers=headers)
    response.raise_for_status()
    return response.json()


def run_simulation(backend_url, customer_codes, count, batch_size, real_time, start_offset, seed, dry_run):
    random.seed(seed)
    events = []
    now = datetime.now(timezone.utc) + timedelta(seconds=start_offset)
    for i in range(count):
        customer_code = random.choice(customer_codes)
        events.append(build_record(customer_code, now))
        delay = random.choice(INTERVAL_SECONDS)
        now = now + timedelta(seconds=delay)

    results = []
    for i in range(0, len(events), batch_size):
        batch = events[i : i + batch_size]
        payload = {"records": batch}
        if dry_run:
            print(json.dumps(payload, indent=2, sort_keys=True, default=str))
            results.append({"batch": i // batch_size + 1, "status": "dry_run"})
        else:
            result = post_payload(backend_url, payload)
            results.append({"batch": i // batch_size + 1, "result": result})

        if real_time and i + batch_size < len(events):
            sleep_seconds = random.choice(INTERVAL_SECONDS)
            print(f"Sleeping {sleep_seconds}s before next batch...")
            time.sleep(sleep_seconds)

    return results


def main():
    parser = argparse.ArgumentParser(description="Simulate muletta weighings against the backend ingestion endpoint.")
    parser.add_argument("--backend-url", default=DEFAULT_BACKEND_URL, help="Backend base URL, e.g. http://localhost:8000/api/v1")
    parser.add_argument("--customers", default=','.join(DEFAULT_CUSTOMERS), help="Comma-separated customer codes to simulate")
    parser.add_argument("--count", type=int, default=20, help="Total number of weighings to generate")
    parser.add_argument("--batch-size", type=int, default=1, help="Number of weighings to send per ingestion request")
    parser.add_argument("--real-time", dest="real_time", action="store_true", default=True,
        help="Sleep between ingestion batches to simulate real time (default).")
    parser.add_argument("--no-real-time", dest="real_time", action="store_false",
        help="Send all records immediately without waiting.")
    parser.add_argument("--start-offset", type=int, default=0, help="Seconds to offset the first event timestamp from now")
    parser.add_argument("--seed", type=int, default=None, help="Random seed for reproducible output")
    parser.add_argument("--dry-run", action="store_true", help="Print payloads without sending to the backend")

    args = parser.parse_args()
    customer_codes = [code.strip() for code in args.customers.split(",") if code.strip()]
    if not customer_codes:
        parser.error("--customers requires at least one customer code")

    print(f"Simulating {args.count} weighings for {len(customer_codes)} customers")
    if args.dry_run:
        print("Dry run mode enabled; no data will be sent to the backend.")
    elif args.real_time:
        print("Real-time mode enabled; records will be sent one at a time with pauses between batches.")

    results = run_simulation(
        backend_url=args.backend_url,
        customer_codes=customer_codes,
        count=args.count,
        batch_size=args.batch_size,
        real_time=args.real_time,
        start_offset=args.start_offset,
        seed=args.seed,
        dry_run=args.dry_run,
    )

    print("Simulation complete")
    print(json.dumps(results, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
