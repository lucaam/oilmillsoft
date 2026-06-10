from __future__ import annotations

import argparse
import os

from ingestion.daemon import ForkliftTailDaemon
from ingestion.io import serialize_records, write_jsonl
from ingestion.models import CustomerRecord, ImportIssue, WeighingRecord
from ingestion.sources.accdb import load_customers_from_accdb, probe_accdb_support
from ingestion.sources.excel import parse_lavoro_workbook, parse_pesate_csv, probe_excel_support
from ingestion.sources.forklift import parse_extrim_backup, parse_extrim_log, probe_forklift_support


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Oil mill ingestion runner")
    subparsers = parser.add_subparsers(dest="mode")

    daemon = subparsers.add_parser("daemon", help="Continuously tail forklift log and push to backend")
    daemon.add_argument("--forklift-log", default=os.getenv("FORKLIFT_LOG_PATH", "/data/forklift/extrim.log"))
    daemon.add_argument("--backend-url", default=os.getenv("BACKEND_URL", "http://backend:8000"))
    daemon.add_argument("--state-file", default=os.getenv("INGEST_STATE_FILE", "./data/state/forklift_offset.json"))
    daemon.add_argument("--poll-seconds", type=float, default=float(os.getenv("INGEST_POLL_SECONDS", "2")))
    daemon.add_argument("--batch-size", type=int, default=int(os.getenv("INGEST_BATCH_SIZE", "100")))

    one_shot = subparsers.add_parser("once", help="Run batch import once and write JSONL artifacts")
    one_shot.add_argument("--forklift-log", help="Path to Extrim K54 live log file")
    one_shot.add_argument("--forklift-backup", help="Path to Extrim backup TXT/TSV file")
    one_shot.add_argument("--excel", help="Path to legacy workbook with LAVORO sheet")
    one_shot.add_argument("--pesate-csv", help="Path to CSV from py-aggiorna-pesate source")
    one_shot.add_argument("--accdb", help="Path to Access DB (.accdb)")
    one_shot.add_argument("--accdb-table", default="TB1", help="Access table name for customer registry")
    one_shot.add_argument("--out-dir", default="./data/ingestion", help="Output folder for JSONL artifacts")
    return parser


def run_once(args: argparse.Namespace) -> None:
    customers: list[CustomerRecord] = []
    weighings: list[WeighingRecord] = []
    issues: list[ImportIssue] = []

    print("[ingestion-once] booting")
    print(f"[ingestion-once] excel support: {probe_excel_support()}")
    print(f"[ingestion-once] accdb support: {probe_accdb_support()}")
    print(f"[ingestion-once] forklift support: {probe_forklift_support()}")

    if args.forklift_log:
        rows, errs = parse_extrim_log(args.forklift_log)
        weighings.extend(rows)
        issues.extend(errs)
        print(f"[ingestion-once] forklift log: {len(rows)} rows, {len(errs)} issues")

    if args.forklift_backup:
        rows, errs = parse_extrim_backup(args.forklift_backup)
        weighings.extend(rows)
        issues.extend(errs)
        print(f"[ingestion-once] forklift backup: {len(rows)} rows, {len(errs)} issues")

    if args.excel:
        rows, errs = parse_lavoro_workbook(args.excel)
        weighings.extend(rows)
        issues.extend(errs)
        print(f"[ingestion-once] excel lavoro: {len(rows)} rows, {len(errs)} issues")

    if args.pesate_csv:
        rows, errs = parse_pesate_csv(args.pesate_csv)
        weighings.extend(rows)
        issues.extend(errs)
        print(f"[ingestion-once] pesate csv: {len(rows)} rows, {len(errs)} issues")

    if args.accdb:
        rows, errs = load_customers_from_accdb(args.accdb, args.accdb_table)
        customers.extend(rows)
        issues.extend(errs)
        print(f"[ingestion-once] accdb customers: {len(rows)} rows, {len(errs)} issues")

    serialized = serialize_records(customers, weighings, issues)
    write_jsonl(f"{args.out_dir}/customers.jsonl", serialized["customers"])
    write_jsonl(f"{args.out_dir}/weighings.jsonl", serialized["weighings"])
    write_jsonl(f"{args.out_dir}/issues.jsonl", serialized["issues"])

    print(
        f"[ingestion-once] done: customers={len(customers)} weighings={len(weighings)} issues={len(issues)} out_dir={args.out_dir}"
    )


def run_daemon(args: argparse.Namespace) -> None:
    print("[ingestion-daemon] booting")
    print(f"[ingestion-daemon] forklift support: {probe_forklift_support()}")
    daemon = ForkliftTailDaemon(
        log_path=args.forklift_log,
        state_path=args.state_file,
        backend_url=args.backend_url,
        poll_seconds=args.poll_seconds,
        batch_size=args.batch_size,
    )
    daemon.run_forever()

def main() -> None:
    parser = build_parser()
    args = parser.parse_args()
    # Default mode is daemon so compose can start continuous ingestion without extra flags.
    mode = args.mode or "daemon"
    if mode == "daemon":
        run_daemon(args)
    else:
        run_once(args)


if __name__ == "__main__":
    main()
