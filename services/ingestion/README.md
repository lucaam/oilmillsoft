# Ingestion Service

Service responsibilities:

- Read legacy Excel and ACCDB exports
- Parse Extrim K54 logs in resilient mode
- Emit normalized records for Django ingestion APIs

## Run

### One-off import (legacy files to JSONL)

```bash
cd services/ingestion
python -m venv .venv
source .venv/bin/activate
pip install -e .[dev]
python -m ingestion.main once \
	--forklift-log /path/to/logtest.Txt \
	--forklift-backup /path/to/backup_file.txt \
	--excel /path/to/conferimenti.xlsx \
	--pesate-csv /path/to/pesate.csv \
	--accdb /path/to/Olificio.accdb \
	--out-dir ./data/ingestion
```

### Forklift daemon (continuous)

The daemon follows the Extrim K54 log and sends each event to the backend through ingest contract v2 ([docs/ingest-contract.md](../../docs/ingest-contract.md)). The field the log calls "netto" is the gross weight.
- **Authentication.** The daemon authenticates with the forklift's device key. Anonymous ingest is refused.
- **Resilience.** It saves its position after every acknowledged batch, survives log rotation, and never stops on backend errors (it retries with backoff).

```bash
INGEST_DEVICE_TOKEN=<OILMILL_FORKLIFT_DEVICE_TOKEN> python -m ingestion.main daemon \
	--forklift-log /data/forklift/extrim.log \
	--backend-url http://backend:8010 \
	--state-file /data/state/forklift_offset.json \
	--poll-seconds 2
```

| Option | Variable | Default |
|---|---|---|
| `--forklift-log` | `FORKLIFT_LOG_PATH` | `/data/forklift/extrim.log` |
| `--backend-url` | `BACKEND_URL` | `http://backend:8010` |
| `--state-file` | `INGEST_STATE_FILE` | `./data/state/forklift_offset.json` |
| `--poll-seconds` | `INGEST_POLL_SECONDS` | `2` |
| `--batch-size` | `INGEST_BATCH_SIZE` | `100` |
| (device key) | `INGEST_DEVICE_TOKEN` | none: required |

Where it runs:
- **Development:** the `ingestion` service of `docker-compose.yml`, with the development key.
- **Production:** the `forklift-daemon` service of `docker-compose.prod.yml` (`--profile forklift`), with `OILMILL_FORKLIFT_DEVICE_TOKEN` from `.env`.

### Tests

```bash
docker compose --profile test run --rm ingestion-test   # ruff + pytest
```

## Output

- `customers.jsonl`: customer registry rows normalized from ACCDB; `scripts/migrate_customers.py` creates them in the backend (docs/go-live.md, step 6)
- `weighings.jsonl`: weighing rows normalized from log/backup/excel/csv
- `issues.jsonl`: malformed lines and parser warnings

## Source Mapping

- `connettorefrantoio`: Extrim log/backup parsing and legacy LAVORO column mapping (B,C,G,J)
- `databaseviewer`: ACCDB customer table `TB1` mapping (`CODICE`, `COGNOME`, `RESIDENZA`, `CODFISCALE`, `PARTITAIVA`)
- `py-aggiorna-pesate`: CSV fields (`Data`, `Dato 1`, `Dato 3`) and movement semantics
- `sianfilegen`: downstream compatibility for customer/operation records
