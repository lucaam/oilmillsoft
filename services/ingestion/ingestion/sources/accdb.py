from __future__ import annotations

import csv
import io
import re
import shutil
import subprocess
from datetime import date, datetime

from ingestion.models import CustomerRecord, ImportIssue

# the Access table named on the command line (--accdb-table), interpolated in the SQL
TABLE_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}")


def _load_with_mdb_export(db_path: str, table_name: str) -> tuple[list[CustomerRecord], list[ImportIssue]]:
    records: list[CustomerRecord] = []
    issues: list[ImportIssue] = []

    # mdb-export of mdbtools from the PATH, an argument list (no shell); the table name of the
    # command line (--accdb-table)
    process = subprocess.run(  # noqa: S603
        ["mdb-export", db_path, table_name],  # noqa: S607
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


def _odbc_text(value) -> str:
    """A column value as text, like the mdb-export path, in the form scripts/migrate_customers.py
    parses from ``raw``: "" for NULL, 1/0 for booleans, day first for dates (parse_birth_date)."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, datetime):
        return value.strftime("%d/%m/%Y %H:%M:%S")
    if isinstance(value, date):
        return value.strftime("%d/%m/%Y 00:00:00")
    return str(value)


def _load_with_pyodbc(db_path: str, table_name: str) -> tuple[list[CustomerRecord], list[ImportIssue]]:
    records: list[CustomerRecord] = []
    issues: list[ImportIssue] = []

    if not TABLE_NAME.fullmatch(table_name):
        issues.append(ImportIssue(source="accdb", reason="invalid_table_name", raw_line=table_name))
        return records, issues
    try:
        import pyodbc  # type: ignore
    except ImportError:
        issues.append(ImportIssue(source="accdb", reason="pyodbc_not_installed"))
        return records, issues

    conn_str = f"Driver={{MDBTools}};DBQ={db_path};"
    try:
        with pyodbc.connect(conn_str) as conn:
            cursor = conn.cursor()
            # every column, as mdb-export: the migration reads city, phones, birth date... from raw
            cursor.execute(f"SELECT * FROM {table_name}")  # noqa: S608 (TABLE_NAME checked it above)
            columns = [column[0] for column in cursor.description]
            for index, values in enumerate(cursor.fetchall(), start=2):
                row = {column: _odbc_text(value) for column, value in zip(columns, values, strict=True)}
                code = row.get("CODICE", "").strip()
                if not code:
                    issues.append(
                        ImportIssue(source="accdb", line_number=index, reason="missing_customer_code", raw_line=str(row))
                    )
                    continue
                records.append(
                    CustomerRecord(
                        source="accdb.tb1",
                        customer_code=code,
                        full_name=row.get("COGNOME", "").strip() or None,
                        address=row.get("RESIDENZA", "").strip() or None,
                        tax_code=row.get("CODFISCALE", "").strip() or None,
                        vat_number=row.get("PARTITAIVA", "").strip() or None,
                        raw=row,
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
