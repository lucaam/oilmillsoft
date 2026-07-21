#!/usr/bin/env bash
set -euo pipefail

# Orchestrazione E2E: build/avvia servizi, migrazioni, seed, esegui Playwright
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

echo "Starting services with docker compose..."
docker compose up -d --build

echo "Applying migrations..."
docker compose exec backend python manage.py migrate --noinput

echo "Seeding demo data..."
docker compose exec backend python manage.py seed_demo

echo "Running Playwright tests from container on compose network..."
docker run --rm \
	--network oilmillsoft_default \
	-e PLAYWRIGHT_BASE_URL=http://web-ui:5176 \
	-v "$ROOT_DIR:/work" \
	-w /work \
	mcr.microsoft.com/playwright:v1.60.0-jammy \
	bash -lc "./node_modules/.bin/playwright test"

echo "E2E finished."
