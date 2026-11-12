# OilMillSoft

On-premises management software for an olive mill: weighings, queue of partite and milling, customers and members, oil storage, revenue, and public queue screens for customers.

- **Intake.** Weighings from the scale (TCP/serial reader), from the Extrim K54 forklift (log daemon) and by hand, with crate tare and validation.
- **Queue and milling.** A partita is the deliveries of one customer milled together. Numbers restart every campaign (1 July – 30 June); the queue is ordered by position. The milling records oil and yield; ETAs are shown on the TV and on the customer's QR page.
- **Office.** Customer registry with tax-code/VAT checks and data-quality filters, revenue per customer over any date range (CSV for Excel), roles and audit trail.
- **Realtime.** Pages refresh through authenticated websockets (ids only, never personal data); field devices report a heartbeat to the dashboard.

What comes next (documents, SIAN register, by-products, bottling, cooperative) is in [docs/ROADMAP.md](docs/ROADMAP.md).

## Repository

```
apps/backend/        Django 5 + DRF + Channels + Celery (business logic in oilmill/services/)
apps/web-ui/         React 18 + Vite + Elastic UI (src/lib: API client, formatting, undo)
services/ingestion/  legacy imports (ACCDB, Excel, CSV) and the forklift log daemon
tests/e2e/           Playwright end-to-end suite
docs/                audit, roadmap, ingest contract, go-live runbook, guidelines
```

## Development

```bash
docker compose up --build        # Linux with a VPN: add -f docker-compose.linux.yml
```

- Backend `http://localhost:8010`, UI `http://localhost:5176`.
- Development device keys are set in the compose file.
- First start: the login page offers to create the first superuser. It asks for the setup code the backend prints at startup (`docker compose logs backend`). Alternatively: `docker compose exec backend python manage.py createsuperuser`.
- Background activity (forklift, scale, customers, office) for watching the pages refresh: the opt-in simulators in [dev/simulators/](dev/simulators/README.md).
- SSO with a local identity provider (Dex, test users per role): `docker compose -f docker-compose.yml -f dev/sso/compose.yml up --build`, see [dev/sso/README.md](dev/sso/README.md), which also covers real providers in production.

## Tests

```bash
docker compose --profile test run --rm backend-test      # ruff + makemigrations --check + pytest (PostgreSQL)
docker compose --profile test run --rm ingestion-test    # ingestion parsers and daemon
npm ci && npm run -w apps/web-ui lint && npm run -w apps/web-ui test -- --run && npm run -w apps/web-ui build
scripts/run_e2e.sh                                       # isolated stack (project oilmill-e2e), seeded data
```

## Production

`docker-compose.prod.yml` publishes only nginx, plus the scale's TCP port with `--profile scale` (restricted to `OILMILL_SCALE_ALLOWED_IPS`). Settings come from `.env`, whose template is [.env.example](.env.example). The runbook is [docs/go-live.md](docs/go-live.md): installation, HTTPS, encrypted backups and restore tests, updates. Environment variables are listed in [ENV_CONFIG.md](ENV_CONFIG.md); the device ingest API is described in [docs/ingest-contract.md](docs/ingest-contract.md).

## Contributing

See [docs/development-guidelines.md](docs/development-guidelines.md) and [CLAUDE.md](CLAUDE.md), which covers the invariants: Decimal quantities, local dates, locks, audit, personal data, migrations, i18n and tests.
