# Backend (Django)

Django 5 + DRF + Channels + Celery, PostgreSQL and Redis. Run it with the compose stacks of the repository root (README.md): `docker compose up --build` for development, `docker-compose.prod.yml` in production.

- `config/`: settings (`settings.py`; `settings_test.py` for the suite), URLs, ASGI, Celery.
- `oilmill/`: the application. Business logic in `oilmill/services/`, permissions in `oilmill/permissions.py`, tests in `oilmill/tests/`.
- `oilmill_dev/`: development and E2E tools only (Debug page endpoints, `seeding.py`, `manage.py seed_e2e`). Installed only with `OILMILL_ENABLE_DEBUG_ENDPOINTS=true` and `OILMILL_DEBUG` on; left out of the image by `.dockerignore`.

Tests (PostgreSQL only):

```bash
docker compose --profile test run --rm backend-test   # from the repository root: ruff, makemigrations --check, pytest
```
