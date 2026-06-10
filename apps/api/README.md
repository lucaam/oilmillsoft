# API Service

FastAPI service for core oil mill operations.

## Endpoints (initial)

- `GET /healthz`
- `GET /api/v1/customers`
- `POST /api/v1/customers`

## Run

```bash
python -m venv .venv
source .venv/bin/activate
pip install -e .[dev]
uvicorn app.main:app --reload --port 8000
```
