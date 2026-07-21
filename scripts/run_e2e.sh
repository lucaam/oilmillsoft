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

echo "Installing node deps and Playwright browsers..."
npm ci
npx playwright install --with-deps

echo "Running Playwright tests..."
npm run test:e2e

echo "E2E finished."
