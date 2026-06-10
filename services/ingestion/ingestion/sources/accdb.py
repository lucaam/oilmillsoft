from __future__ import annotations

import csv
import io
import shutil
import subprocess

from ingestion.models import CustomerRecord, ImportIssue


def _load_with_mdb_export(db_path: str, table_name: str) -> tuple[list[CustomerRecord], list[ImportIssue]]:
    records: list[CustomerRecord] = []
    issues: list[ImportIssue] = []

    process = subprocess.run(
        ["mdb-export", db_path, table_name],
        capture_output=True,
        text=True,
        check=False,
    )

    if process.returncode != 0:
        issues.append(
            ImportIssue(
                source="accdb",
                reason="mdb_export_failed",
                raw_line=process.stderr.strip() or process.stdout.strip(),
            )
        )
        return records, issues

    reader = csv.DictReader(io.StringIO(process.stdout))
    for index, row in enumerate(reader, start=2):
        code = (row.get("CODICE") or "").strip()
        if not code:
            issues.append(
                ImportIssue(source="accdb", line_number=index, reason="missing_customer_code", raw_line=str(row))
            )
            continue

        records.append(
            CustomerRecord(
                source="accdb.tb1",
                customer_code=code,
                full_name=(row.get("COGNOME") or "").strip() or None,
                address=(row.get("RESIDENZA") or "").strip() or None,
                tax_code=(row.get("CODFISCALE") or "").strip() or None,
                vat_number=(row.get("PARTITAIVA") or "").strip() or None,
                raw={k: (v or "") for k, v in row.items()},
            )
        )

    return records, issues


def _load_with_pyodbc(db_path: str, table_name: str) -> tuple[list[CustomerRecord], list[ImportIssue]]:
    records: list[CustomerRecord] = []
    issues: list[ImportIssue] = []

    try:
        import pyodbc  # type: ignore
    except ImportError:
        issues.append(ImportIssue(source="accdb", reason="pyodbc_not_installed"))
        return records, issues

    conn_str = f"Driver={{MDBTools}};DBQ={db_path};"
    try:
        with pyodbc.connect(conn_str) as conn:
            cursor = conn.cursor()
            cursor.execute(f"SELECT CODICE, COGNOME, RESIDENZA, CODFISCALE, PARTITAIVA FROM {table_name}")
            for row in cursor.fetchall():
                code = str(row.CODICE).strip() if row.CODICE is not None else ""
                if not code:
                    continue
                records.append(
                    CustomerRecord(
                        source="accdb.tb1",
                        customer_code=code,
                        full_name=str(row.COGNOME).strip() if row.COGNOME is not None else None,
                        address=str(row.RESIDENZA).strip() if row.RESIDENZA is not None else None,
                        tax_code=str(row.CODFISCALE).strip() if row.CODFISCALE is not None else None,
                        vat_number=str(row.PARTITAIVA).strip() if row.PARTITAIVA is not None else None,
                    )
                )
    except Exception as exc:  # pragma: no cover
        issues.append(ImportIssue(source="accdb", reason="pyodbc_read_failed", raw_line=str(exc)))

    return records, issues


def load_customers_from_accdb(db_path: str, table_name: str = "TB1") -> tuple[list[CustomerRecord], list[ImportIssue]]:
    if shutil.which("mdb-export"):
        return _load_with_mdb_export(db_path, table_name)
    return _load_with_pyodbc(db_path, table_name)


def probe_accdb_support() -> str:
    if shutil.which("mdb-export"):
        return "ready: mdb-export available"
    return "partial: mdb-export missing, fallback pyodbc required"
