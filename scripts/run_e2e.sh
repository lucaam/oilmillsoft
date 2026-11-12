#!/usr/bin/env bash
# Run the Playwright suite against an ISOLATED stack (compose project "oilmill-e2e",
# own network and volumes, no published ports). The seed wipes operational data, so
# never point this at the development or production stack.
#
#   scripts/run_e2e.sh                                   # whole suite
#   scripts/run_e2e.sh tests/e2e/queues.spec.js          # one spec
#   scripts/run_e2e.sh tests/e2e/queues.spec.js --grep "suggerimenti"
#   KEEP_STACK=1 scripts/run_e2e.sh ...                  # leave the stack running for debugging
#   E2E_PROJECTS=chromium,tablet scripts/run_e2e.sh ...  # specific projects only
#   E2E_FRESH=1 scripts/run_e2e.sh                       # empty DB, first-run-real.spec.js only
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
# In fresh mode, tear down any leftover stack first (e.g. left by KEEP_STACK=1) so the DB is empty.
if [ "${E2E_FRESH:-0}" = "1" ]; then
  "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
fi
"${COMPOSE[@]}" up -d --build --wait "${SERVICES[@]}"

echo "==> Migrations"
"${COMPOSE[@]}" exec -T backend python manage.py migrate --noinput

# E2E_FRESH=1: empty database — skip seed and superuser, read the setup code from the backend
# log and pass it to Playwright as OILMILL_E2E_SETUP_CODE.
if [ "${E2E_FRESH:-0}" = "1" ]; then
  echo "==> E2E_FRESH=1: skipping seed and superuser (empty DB run)"
  SETUP_OUTPUT="$("${COMPOSE[@]}" exec -T backend python manage.py first_run_setup 2>&1 || true)"
  # The code is formatted as XXXX-XXXX-XXXX in the command output.
  SETUP_CODE="$(echo "$SETUP_OUTPUT" | grep -oE '[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}' | head -1)"
  if [ -z "$SETUP_CODE" ]; then
    echo "ERROR: could not extract setup code from first_run_setup output:" >&2
    echo "$SETUP_OUTPUT" >&2
    exit 1
  fi
  echo "==> Setup code extracted (first_run_setup)"
  EXTRA_ENV=(-e "OILMILL_E2E_SETUP_CODE=${SETUP_CODE}" -e "E2E_FRESH=1")
else
  echo "==> Superuser, deterministic seed"
  "${COMPOSE[@]}" exec -T backend python manage.py ensure_superuser
  "${COMPOSE[@]}" exec -T backend python manage.py seed_e2e
  EXTRA_ENV=()
fi

# Build the --project flags from E2E_PROJECTS (comma-separated project names).
# Leading/trailing spaces in each name are trimmed for safety.
PW_PROJECTS=()
if [ -n "${E2E_PROJECTS:-}" ]; then
  IFS=',' read -ra _PROJECTS <<< "$E2E_PROJECTS"
  for _P in "${_PROJECTS[@]}"; do
    _P="${_P#"${_P%%[![:space:]]*}"}"   # ltrim
    _P="${_P%"${_P##*[![:space:]]}"}"   # rtrim
    [ -n "$_P" ] && PW_PROJECTS+=(--project "$_P")
  done
fi
# In fresh mode, always run only the fresh project (unless the caller overrides via E2E_PROJECTS).
if [ "${E2E_FRESH:-0}" = "1" ] && [ ${#PW_PROJECTS[@]} -eq 0 ]; then
  PW_PROJECTS=(--project fresh)
fi

echo "==> Playwright ${PW_VERSION}"
set +e
docker run --rm \
  --network "${PROJECT}_default" \
  --user "$(id -u):$(id -g)" \
  -e HOME=/tmp \
  -e CI="${CI:-}" \
  -e "E2E_FRESH=${E2E_FRESH:-0}" \
  -e "E2E_PROJECTS=${E2E_PROJECTS:-}" \
  ${EXTRA_ENV[@]+"${EXTRA_ENV[@]}"} \
  -e PLAYWRIGHT_BASE_URL=http://web-ui:5176 \
  -v "$ROOT_DIR:/work" \
  -w /work \
  "$PW_IMAGE" \
  bash -c '[ -d node_modules/@playwright/test ] || npm ci --no-audit --no-fund; npx playwright test "$@"' _ ${PW_PROJECTS[@]+"${PW_PROJECTS[@]}"} "$@"
status=$?
set -e

echo "==> Playwright exit code: $status (report: playwright-report/, traces: test-results/)"
exit "$status"
