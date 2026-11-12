#!/usr/bin/env bash
# Run the Playwright suite against an ISOLATED stack (compose project "oilmill-e2e",
# own network and volumes, no published ports). The seed wipes operational data, so
# never point this at the development or production stack.
#
#   scripts/run_e2e.sh                     # whole suite
#   scripts/run_e2e.sh tests/e2e/queues.spec.js --grep "suggerimenti"
#   KEEP_STACK=1 scripts/run_e2e.sh ...    # leave the stack running for debugging
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

PROJECT="${E2E_PROJECT:-oilmill-e2e}"
# The seed wipes data and teardown runs `down -v`: refuse anything that is not an E2E project.
case "$PROJECT" in
  *-e2e) ;;
  *) echo "Refusing to run: E2E_PROJECT must end with '-e2e' (got '$PROJECT')" >&2; exit 2 ;;
esac
COMPOSE=(docker compose -p "$PROJECT" -f docker-compose.yml -f docker-compose.e2e.yml)
# sso: Dex (dev/sso), the identity provider of the SSO specs
SERVICES=(postgres redis sso backend worker web-ui)

# The browser image must match the installed @playwright/test version exactly.
PW_VERSION="$(node -p "require('./package-lock.json').packages['node_modules/@playwright/test'].version")"
PW_IMAGE="mcr.microsoft.com/playwright:v${PW_VERSION}-noble"

cleanup() {
  if [ "${KEEP_STACK:-0}" = "1" ]; then
    echo "KEEP_STACK=1: stack '$PROJECT' left running (stop with: ${COMPOSE[*]} down -v)"
  else
    "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

echo "==> Starting isolated stack '$PROJECT'"
"${COMPOSE[@]}" up -d --build --wait "${SERVICES[@]}"

echo "==> Migrations, superuser, deterministic seed"
"${COMPOSE[@]}" exec -T backend python manage.py migrate --noinput
"${COMPOSE[@]}" exec -T backend python manage.py ensure_superuser
"${COMPOSE[@]}" exec -T backend python manage.py seed_e2e

echo "==> Playwright ${PW_VERSION}"
set +e
docker run --rm \
  --network "${PROJECT}_default" \
  --user "$(id -u):$(id -g)" \
  -e HOME=/tmp \
  -e CI="${CI:-}" \
  -e PLAYWRIGHT_BASE_URL=http://web-ui:5176 \
  -v "$ROOT_DIR:/work" \
  -w /work \
  "$PW_IMAGE" \
  bash -c '[ -d node_modules/@playwright/test ] || npm ci --no-audit --no-fund; npx playwright test "$@"' _ "$@"
status=$?
set -e

echo "==> Playwright exit code: $status (report: playwright-report/, traces: test-results/)"
exit "$status"
