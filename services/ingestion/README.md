# Ingestion Service

Service responsibilities:

- Read legacy Excel and ACCDB exports
- Parse Extrim K54 logs in resilient mode
- Emit normalized records for Django ingestion APIs

## Run

```bash
cd services/ingestion
python -m venv .venv
source .venv/bin/activate
pip install -e .[dev]
python -m ingestion.main \
	--forklift-log /path/to/logtest.Txt \
	--forklift-backup /path/to/backup_file.txt \
	--excel /path/to/conferimenti.xlsx \
	--pesate-csv /path/to/pesate.csv \
	--accdb /path/to/Olificio.accdb \
	--out-dir ./data/ingestion
```

## Continuous Daemon Mode (production-like)

The application can continuously capture data from the forklift log and push them to backend APIs.

```bash
python -m ingestion.main daemon \
	--forklift-log /data/forklift/extrim.log \
	--backend-url http://backend:8000 \
	--state-file /data/forklift/state.json \
	--poll-seconds 2
```

In Docker Compose this mode is already enabled by default for the `ingestion` service.

## Output

- `customers.jsonl`: customer registry rows normalized from ACCDB
- `weighings.jsonl`: weighing rows normalized from log/backup/excel/csv
- `issues.jsonl`: malformed lines and parser warnings

## Source Mapping

- `connettorefrantoio`: Extrim log/backup parsing and legacy LAVORO column mapping (B,C,G,J)
- `databaseviewer`: ACCDB customer table `TB1` mapping (`CODICE`, `COGNOME`, `RESIDENZA`, `CODFISCALE`, `PARTITAIVA`)
- `py-aggiorna-pesate`: CSV fields (`Data`, `Dato 1`, `Dato 3`) and movement semantics
- `sianfilegen`: downstream compatibility for customer/operation records
