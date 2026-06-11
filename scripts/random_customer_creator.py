#!/usr/bin/env python3
"""Create random valid customers through the backend customer API.

Example:
  python scripts/random_customer_creator.py --count 10 --min-interval 5 --max-interval 20

The script inserts customers one at a time with a random pause between creations.
"""

import argparse
import json
import random
import string
import sys
import time
from datetime import date, timedelta

try:
    import requests
except ImportError:  # pragma: no cover
    requests = None

DEFAULT_BACKEND_URL = "http://localhost:8010/api/v1"
FIRST_NAMES = [
    "Luca", "Marco", "Giulia", "Francesca", "Antonio", "Sara", "Elena", "Matteo",
    "Alessandro", "Federica", "Davide", "Chiara", "Stefano", "Marta", "Simone",
]
LAST_NAMES = [
    "Rossi", "Bianchi", "Ferrari", "Esposito", "Russo", "Colombo", "Ricci", "Marino",
    "Greco", "Bruno", "Gallo", "Conti", "De Luca", "Mancini", "Costa",
]
CITIES = [
    "Milano", "Roma", "Napoli", "Torino", "Bologna", "Firenze", "Venezia", "Verona",
    "Padova", "Bari", "Palermo", "Catania", "Genova", "Trieste", "Perugia",
]
PROVINCES = [
    "MI", "RM", "NA", "TO", "BO", "FI", "VE", "VR", "PD", "BA", "PA", "CT", "GE", "TS", "PG",
]
STREETS = [
    "Via Roma", "Via Milano", "Via Garibaldi", "Via Dante", "Via Vittorio Emanuele", "Corso Italia",
    "Piazza Repubblica", "Via San Giovanni", "Via dei Mille", "Via della Libertà",
]


def random_tax_code():
    choices = string.ascii_uppercase + string.digits
    return ''.join(random.choice(choices) for _ in range(16))


def random_vat_number():
    return ''.join(random.choice(string.digits) for _ in range(11))


def random_mobile():
    prefix = random.choice(["328", "339", "347", "345", "329", "331"])
    return prefix + ''.join(random.choice(string.digits) for _ in range(7))


def random_phone():
    prefix = random.choice(["02", "06", "081", "041", "055", "073"])
    return prefix + ''.join(random.choice(string.digits) for _ in range(6, 8))


def random_birth_date():
    start = date(1950, 1, 1)
    end = date(2005, 12, 31)
    delta = end - start
    return (start + timedelta(days=random.randint(0, delta.days))).isoformat()


def random_email(full_name, customer_number):
    local = ''.join(ch for ch in full_name.lower() if ch.isalnum())
    return f"{local}.{customer_number.lower()}@example.com"


def get_next_customer_number(backend_url):
    url = f"{backend_url.rstrip('/')}/customers/next-number/"
    response = requests.get(url, timeout=10)
    response.raise_for_status()
    payload = response.json()
    return payload.get("next_customer_number")


def build_customer_payload(customer_number):
    first = random.choice(FIRST_NAMES)
    last = random.choice(LAST_NAMES)
    full_name = f"{first} {last}"
    city = random.choice(CITIES)
    province = random.choice(PROVINCES)
    address = f"{random.randint(1, 120)} {random.choice(STREETS)}"
    return {
        "customer_number": customer_number,
        "full_name": full_name,
        "tax_code": random_tax_code(),
        "vat_number": random_vat_number(),
        "phone": random_phone(),
        "mobile": random_mobile(),
        "residence": city,
        "city": city,
        "province": province,
        "comune_code": f"{random.randint(1, 999):03d}",
        "country_code": "IT",
        "birth_date": random_birth_date(),
        "customer_type": random.randint(1, 5),
        "customer_flag": random.randint(0, 9),
        "is_member": random.choice([True, False]),
        "conferitore": random.choice(["S", "N"]),
        "badge": f"{random.choice(['A', 'B', 'C'])}{random.randint(1, 999):03d}",
        "address": address,
        "email": random_email(full_name, customer_number),
    }


def create_customer(backend_url, payload):
    url = f"{backend_url.rstrip('/')}/customers/"
    response = requests.post(url, json=payload, timeout=10)
    response.raise_for_status()
    return response.json()


def run_creation(backend_url, count, min_interval, max_interval, seed, dry_run, use_next_number):
    random.seed(seed)
    created = []

    for index in range(count):
        if use_next_number:
            try:
                customer_number = get_next_customer_number(backend_url)
            except Exception as exc:
                raise RuntimeError(f"Impossibile ottenere customer_number: {exc}")
        else:
            customer_number = f"C{random.randint(100000, 999999)}"

        payload = build_customer_payload(customer_number)
        if dry_run:
            print(json.dumps(payload, indent=2, sort_keys=True, default=str))
        else:
            created.append(create_customer(backend_url, payload))
            print(f"Created customer {payload['customer_number']} - {payload['full_name']}")

        if index < count - 1 and not dry_run:
            sleep_seconds = random.uniform(min_interval, max_interval)
            print(f"Waiting {sleep_seconds:.1f}s before next customer...")
            time.sleep(sleep_seconds)

    return created


def main():
    parser = argparse.ArgumentParser(description="Create random valid customers in the backend.")
    parser.add_argument("--backend-url", default=DEFAULT_BACKEND_URL,
                        help="Backend base URL, e.g. http://localhost:8000/api/v1")
    parser.add_argument("--count", type=int, default=10,
                        help="Total number of customers to create")
    parser.add_argument("--min-interval", type=float, default=5.0,
                        help="Minimum number of seconds to wait between creations")
    parser.add_argument("--max-interval", type=float, default=20.0,
                        help="Maximum number of seconds to wait between creations")
    parser.add_argument("--seed", type=int, default=None,
                        help="Random seed for reproducible output")
    parser.add_argument("--dry-run", action="store_true",
                        help="Print customer payloads without sending them to the backend")
    parser.add_argument("--no-next-number", action="store_true",
                        help="Do not request the next customer_number from the backend; generate a random one instead")

    args = parser.parse_args()
    if args.min_interval < 0 or args.max_interval < 0 or args.max_interval < args.min_interval:
        parser.error("Intervalli di sleep non validi: assicurati che 0 <= min <= max")

    if requests is None:
        raise RuntimeError("Il pacchetto 'requests' è richiesto. Installa con 'pip install requests'.")

    results = run_creation(
        backend_url=args.backend_url,
        count=args.count,
        min_interval=args.min_interval,
        max_interval=args.max_interval,
        seed=args.seed,
        dry_run=args.dry_run,
        use_next_number=not args.no_next_number,
    )

    print("\nCustomer creation complete.")
    if args.dry_run:
        print("Dry run mode: no customers were created.")
    else:
        print(f"Created {len(results)} customers.")

    return 0


if __name__ == "__main__":
    sys.exit(main())
