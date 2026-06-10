# Oil Mill Platform MVP

Monorepo for an on-prem oil mill platform rebuilt with a Django-first backend.

- Office management and customer registry
- Realtime tablet view for newly registered customers
- Internal and public queue views for milling status
- Forklift Extrim K54 log ingestion and traceability
- Bootstrapping from legacy Excel and Access (ACCDB)
- SIAN outbound placeholder integration

## Repository Structure

```
apps/
  backend/           # Django + DRF + Channels + Celery backend
  office-web/        # Office UI (React + Vite)
  tablet-web/        # Always-on tablet UI (React + Vite)
  public-queue-web/  # Public queue UI (React + Vite)
services/
  ingestion/         # Legacy import + forklift log parsers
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
cd apps/backend
python -m venv .venv && source .venv/bin/activate
pip install -e .[dev]
python manage.py migrate
python manage.py runserver 0.0.0.0:8000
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

- Finalize dedupe policy and manual merge workflow
- Build import jobs for ACCDB + Excel with confidence scoring
- Harden role permissions and audit trails
- Implement public queue masking rules and SIAN outbox worker
