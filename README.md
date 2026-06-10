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

1. Start everything (one command, no manual configuration):

```bash
docker compose up --build
```

This starts:

- Backend API on `http://localhost:8010`
- Office web on `http://localhost:5173`
- Tablet web on `http://localhost:5174`
- Public queue web on `http://localhost:5175`
- PostgreSQL, Redis, Celery worker and ingestion service

If another process is already using `8000`, this setup still works because backend is published on `8010`.

2. Optional helper commands:

```bash
docker compose down
docker compose logs -f backend
```

## Next Steps

- Finalize dedupe policy and manual merge workflow
- Build import jobs for ACCDB + Excel with confidence scoring
- Harden role permissions and audit trails
- Implement public queue masking rules and SIAN outbox worker
