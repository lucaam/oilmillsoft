"""The customers of the legacy Access database, through pyodbc when mdb-export is missing: the same
records as mdb-export, raw included (scripts/migrate_customers.py refuses a record without it)."""

import sys
import types
from datetime import datetime

from ingestion.sources import accdb

COLUMNS = ["CODICE", "COGNOME", "RESIDENZA", "CITTA", "SIGLA", "CELLULARE", "DATANASCITA", "SOCIO", "CODFISCALE", "PARTITAIVA"]
ROWS = [
    (1042, "ROSSI MARIO", "VIA ROMA 12", "MONOPOLI", "BA", None, datetime(1961, 3, 7), True, "RSSMRA61C07F376X", None),
    (None, "SENZA CODICE", None, None, None, None, None, False, None, None),
]


def _fake_pyodbc(monkeypatch, executed):
    class Cursor:
        description = [(name,) for name in COLUMNS]

        def execute(self, sql):
            executed.append(sql)

        def fetchall(self):
            return ROWS

    class Connection:
        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def cursor(self):
            return Cursor()

    module = types.ModuleType("pyodbc")
    module.connect = lambda conn_str: Connection()
    monkeypatch.setitem(sys.modules, "pyodbc", module)


def test_the_pyodbc_path_keeps_every_column_in_raw(monkeypatch):
    executed = []
    _fake_pyodbc(monkeypatch, executed)
    monkeypatch.setattr(accdb.shutil, "which", lambda name: None)  # no mdb-export
    records, issues = accdb.load_customers_from_accdb("/data/Oleificio.accdb", "TB1")
    assert executed == ["SELECT * FROM TB1"]
    (record,) = records
    assert (record.customer_code, record.full_name, record.tax_code, record.vat_number) == ("1042", "ROSSI MARIO", "RSSMRA61C07F376X", None)
    # text, as from mdb-export: what migrate_customers.py parses (city, province, phones, birth date)
    assert record.raw == {
        "CODICE": "1042", "COGNOME": "ROSSI MARIO", "RESIDENZA": "VIA ROMA 12", "CITTA": "MONOPOLI", "SIGLA": "BA",
        "CELLULARE": "", "DATANASCITA": "07/03/1961 00:00:00", "SOCIO": "1", "CODFISCALE": "RSSMRA61C07F376X", "PARTITAIVA": "",
    }
    assert [(issue.reason, issue.line_number) for issue in issues] == [("missing_customer_code", 3)]


def test_a_table_name_that_is_not_an_identifier_is_refused(monkeypatch):
    executed = []
    _fake_pyodbc(monkeypatch, executed)
    records, issues = accdb._load_with_pyodbc("/data/Oleificio.accdb", "TB1; DROP TABLE TB1")
    assert records == [] and executed == []
    assert issues[0].reason == "invalid_table_name"
