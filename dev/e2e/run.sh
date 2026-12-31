#!/usr/bin/env bash
# Run the Playwright suite against an ISOLATED stack (compose project "oilmill-e2e",
# own network and volumes, no published ports). The seed wipes operational data, so
# never point this at the development or production stack.
#
#   dev/e2e/run.sh                                      # whole suite
#   dev/e2e/run.sh tests/e2e/queues.spec.js          # one spec
#   dev/e2e/run.sh tests/e2e/queues.spec.js --grep "suggerimenti"
#   KEEP_STACK=1 dev/e2e/run.sh ...                  # leave the stack running for debugging
#   E2E_PROJECTS=chromium,tablet dev/e2e/run.sh ...  # specific projects only
#   E2E_FRESH=1 dev/e2e/run.sh                       # empty DB, first-run-real.spec.js only
#   E2E_SEED=manuale dev/e2e/run.sh tests/e2e/zz-cattura.spec.js  # the data of the manual's screenshots
#                                                    # (seed_e2e --manuale: global rules change, not for the suite)
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT_DIR"

PROJECT="${E2E_PROJECT:-oilmill-e2e}"
# The seed wipes data and teardown runs `down -v`: refuse anything that is not an E2E project.
case "$PROJECT" in
  *-e2e) ;;
  *) echo "Refusing to run: E2E_PROJECT must end with '-e2e' (got '$PROJECT')" >&2; exit 2 ;;
esac

# E2E_SEED: the profile of the seed, the standard one by default; "manuale" adds the manual's screenshots data
SEED_ARGS=()
case "${E2E_SEED:-}" in
  "") ;;
  manuale) SEED_ARGS=(--manuale) ;;
  *) echo "Unknown E2E_SEED '${E2E_SEED}' (expected: manuale)" >&2; exit 2 ;;
esac

# PWA mode: activated when E2E_PROJECTS contains "pwa".  Adds the pwa overlay (Caddy,
# prod web-ui, push-sink, VAPID keys) and starts web-ui-prod instead of web-ui (dev).
# Mixing "pwa" with standard projects (chromium, tablet, phone) in the same run is not
# supported: they need different stacks.
_pwa_mode=false
case ",${E2E_PROJECTS:-}," in
  *,pwa,*) _pwa_mode=true ;;
esac

if [ "$_pwa_mode" = "true" ]; then
  COMPOSE=(docker compose -p "$PROJECT" -f docker-compose.yml -f dev/e2e/compose.yml -f dev/e2e/pwa.compose.yml)
  # web-ui-prod replaces the dev Vite server; caddy and push-sink are new PWA services.
  # sso: Dex (dev/sso), the identity provider of the SSO specs
  SERVICES=(postgres redis sso backend worker web-ui-prod caddy push-sink)
else
  COMPOSE=(docker compose -p "$PROJECT" -f docker-compose.yml -f dev/e2e/compose.yml)
  # sso: Dex (dev/sso), the identity provider of the SSO specs
  SERVICES=(postgres redis sso backend worker web-ui)
fi

# The browser image must match the installed @playwright/test version exactly, pinned by digest:
# another version in package-lock.json stops here until PW_IMAGE names its image.
# renovate: datasource=docker
PW_IMAGE="mcr.microsoft.com/playwright:v1.60.0-noble@sha256:9bd26ad900bb5e0f4dee75839e957a89ae89c2b7ab1e76050e559790e946b948"
PW_VERSION="$(node -p "require('./package-lock.json').packages['node_modules/@playwright/test'].version")"
case "$PW_IMAGE" in
  *":v${PW_VERSION}-noble@sha256:"*) ;;
  *)
    echo "PW_IMAGE is not the image of @playwright/test ${PW_VERSION} (package-lock.json): set its tag and digest," >&2
    echo "the Digest of: docker buildx imagetools inspect mcr.microsoft.com/playwright:v${PW_VERSION}-noble" >&2
    exit 2
    ;;
esac

# shellcheck disable=SC2329 # invoked by the EXIT trap below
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

# PWA mode: build the static files for the production nginx.  Must run after migrate
# (collectstatic copies admin CSS that Django discovers via installed apps).
if [ "$_pwa_mode" = "true" ]; then
  echo "==> Static files (collectstatic for web-ui-prod)"
  "${COMPOSE[@]}" exec -T backend python manage.py collectstatic --noinput
fi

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
  echo "==> Superuser, deterministic seed${E2E_SEED:+ (${E2E_SEED})}"
  "${COMPOSE[@]}" exec -T backend python manage.py ensure_superuser
  "${COMPOSE[@]}" exec -T backend python manage.py seed_e2e ${SEED_ARGS[@]+"${SEED_ARGS[@]}"}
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
    [ -n "$_P" ] && PW_PROJECTS+=("--project=$_P")
  done
fi
# In fresh mode, always run only the fresh project (unless the caller overrides via E2E_PROJECTS).
if [ "${E2E_FRESH:-0}" = "1" ] && [ ${#PW_PROJECTS[@]} -eq 0 ]; then
  PW_PROJECTS=(--project=fresh)
fi

echo "==> Playwright ${PW_VERSION}"
# In PWA mode the base URL is https://pwa.e2e (set per-project in playwright.config.js);
# the global env var still needs a value for the standard projects' setup step, so keep
# the web-ui address.  The pwa project's baseURL overrides it.
set +e
docker run --rm \
  --network "${PROJECT}_default" \
  --user "$(id -u):$(id -g)" \
  -e HOME=/tmp \
  -e CI="${CI:-}" \
  -e "E2E_FRESH=${E2E_FRESH:-0}" \
  -e "E2E_PROJECTS=${E2E_PROJECTS:-}" \
  -e "E2E_SEED=${E2E_SEED:-}" \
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
