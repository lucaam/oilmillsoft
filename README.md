# Oil Mill Platform MVP

Monorepo for an on-prem oil mill platform:

- Office management and customer registry
- Realtime tablet view for newly registered customers
- Internal and public queue views for milling status
- Forklift Extrim K54 log ingestion and traceability
- Bootstrapping from legacy Excel and Access (ACCDB)
- SIAN outbound placeholder integration

## Repository Structure

```
apps/
  api/               # FastAPI backend
  office-web/        # Office UI (React + Vite)
  tablet-web/        # Always-on tablet UI (React + Vite)
  public-queue-web/  # Public queue UI (React + Vite)
services/
  ingestion/         # Legacy import + forklift ingestion service
infra/
  reverse-proxy/     # Nginx templates for LAN/public exposure
docs/
  architecture.md    # Architecture and phased roadmap
```

## Day-1 Runbook

1. Start local infrastructure:

```bash
docker compose up -d postgres redis
```

2. Run backend API:

```bash
cd apps/api
python -m venv .venv && source .venv/bin/activate
pip install -e .[dev]
uvicorn app.main:app --reload --port 8000
```

3. Run frontend apps:

```bash
npm install
npm run dev:office
npm run dev:tablet
npm run dev:public
```

4. Run ingestion service:

```bash
cd services/ingestion
python -m venv .venv && source .venv/bin/activate
pip install -e .[dev]
python -m ingestion.main
```

## Next Steps

- Add SQLAlchemy models + Alembic migrations for core entities
- Add auth and RBAC
- Add WebSocket events for realtime tablet/public queue propagation
- Add Excel and ACCDB import pipelines with dedupe review queue
- Stabilize forklift parser state machine and diagnostics
