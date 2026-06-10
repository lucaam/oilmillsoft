from __future__ import annotations

import argparse

from ingestion.io import serialize_records, write_jsonl
from ingestion.models import CustomerRecord, ImportIssue, WeighingRecord
from ingestion.sources.accdb import load_customers_from_accdb, probe_accdb_support
from ingestion.sources.excel import parse_lavoro_workbook, parse_pesate_csv, probe_excel_support
from ingestion.sources.forklift import parse_extrim_backup, parse_extrim_log, probe_forklift_support


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Oil mill ingestion runner")
    parser.add_argument("--forklift-log", help="Path to Extrim K54 live log file")
    parser.add_argument("--forklift-backup", help="Path to Extrim backup TXT/TSV file")
    parser.add_argument("--excel", help="Path to legacy workbook with LAVORO sheet")
    parser.add_argument("--pesate-csv", help="Path to CSV from py-aggiorna-pesate source")
    parser.add_argument("--accdb", help="Path to Access DB (.accdb)")
    parser.add_argument("--accdb-table", default="TB1", help="Access table name for customer registry")
    parser.add_argument("--out-dir", default="./data/ingestion", help="Output folder for JSONL artifacts")
    return parser


def main() -> None:
    args = build_parser().parse_args()

    customers: list[CustomerRecord] = []
    weighings: list[WeighingRecord] = []
    issues: list[ImportIssue] = []

    print("[ingestion] booting")
    print(f"[ingestion] excel support: {probe_excel_support()}")
    print(f"[ingestion] accdb support: {probe_accdb_support()}")
    print(f"[ingestion] forklift support: {probe_forklift_support()}")

    if args.forklift_log:
        rows, errs = parse_extrim_log(args.forklift_log)
        weighings.extend(rows)
        issues.extend(errs)
        print(f"[ingestion] forklift log: {len(rows)} rows, {len(errs)} issues")

    if args.forklift_backup:
        rows, errs = parse_extrim_backup(args.forklift_backup)
        weighings.extend(rows)
        issues.extend(errs)
        print(f"[ingestion] forklift backup: {len(rows)} rows, {len(errs)} issues")

    if args.excel:
        rows, errs = parse_lavoro_workbook(args.excel)
        weighings.extend(rows)
        issues.extend(errs)
        print(f"[ingestion] excel lavoro: {len(rows)} rows, {len(errs)} issues")

    if args.pesate_csv:
        rows, errs = parse_pesate_csv(args.pesate_csv)
        weighings.extend(rows)
        issues.extend(errs)
        print(f"[ingestion] pesate csv: {len(rows)} rows, {len(errs)} issues")

    if args.accdb:
        rows, errs = load_customers_from_accdb(args.accdb, args.accdb_table)
        customers.extend(rows)
        issues.extend(errs)
        print(f"[ingestion] accdb customers: {len(rows)} rows, {len(errs)} issues")

    serialized = serialize_records(customers, weighings, issues)
    write_jsonl(f"{args.out_dir}/customers.jsonl", serialized["customers"])
    write_jsonl(f"{args.out_dir}/weighings.jsonl", serialized["weighings"])
    write_jsonl(f"{args.out_dir}/issues.jsonl", serialized["issues"])

    print(
        f"[ingestion] done: customers={len(customers)} weighings={len(weighings)} issues={len(issues)} out_dir={args.out_dir}"
    )


if __name__ == "__main__":
    main()
