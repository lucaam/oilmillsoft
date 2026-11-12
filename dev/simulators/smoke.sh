#!/usr/bin/env bash
# Smoke test of the development simulators on an ISOLATED stack: compose project
# "oilmill-sim-smoke", its own network and volumes, no published ports, the forklift log in a
# project volume (never ./data/forklift). The development stack and its data are not touched.
#
# The simulators run at a fast pace for SIM_SMOKE_SECONDS (default 90; the backend is restarted
# halfway), are stopped with SIGTERM, and the API must show: every K54 line as one weighing
# through the ingestion daemon (known and unknown codes), exactly one weighing per scale load,
# the customers created (complete and to correct), the queue moved by the office simulator, and
# no personal data in the simulators' logs. Then `down -v`.
#
#   dev/simulators/smoke.sh
#   SIM_SMOKE_OFFICE=0 dev/simulators/smoke.sh     # without the office simulator
#   KEEP_STACK=1 dev/simulators/smoke.sh           # leave the stack up to look around
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT_DIR"

PROJECT="${SIM_SMOKE_PROJECT:-oilmill-sim-smoke}"
# teardown runs `down -v`: refuse anything that is not a simulators' smoke project
case "$PROJECT" in
  oilmill-sim-*) ;;
  *) echo "Refusing to run: SIM_SMOKE_PROJECT must start with 'oilmill-sim-' (got '$PROJECT')" >&2; exit 2 ;;
esac
RUN_SECONDS="${SIM_SMOKE_SECONDS:-90}"
OFFICE="${SIM_SMOKE_OFFICE:-1}"

COMPOSE=(docker compose -p "$PROJECT" -f docker-compose.yml -f dev/simulators/compose.yml -f dev/simulators/compose.smoke.yml)
SIMS=(sim-forklift sim-scale sim-customers)
if [ "$OFFICE" = "1" ]; then
  COMPOSE+=(--profile office)
  SIMS+=(sim-office)
fi

WORK="$(mktemp -d)"
chmod 755 "$WORK"  # read by the check container's non-root user

cleanup() {
  status=$?
  if [ "${KEEP_STACK:-0}" = "1" ]; then
    echo "KEEP_STACK=1: stack '$PROJECT' left running (stop with: ${COMPOSE[*]} down -v)"
  else
    "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  fi
  rm -rf "$WORK"
  exit "$status"
}
trap cleanup EXIT

# a fast pace (the compose defaults are minutes) and a fixed seed: the same data at every run
export SIM_SEED="${SIM_SEED:-20261112}"
export SIM_FORKLIFT_MIN=2 SIM_FORKLIFT_MAX=4 SIM_FORKLIFT_UNKNOWN_SHARE=0.3 SIM_FORKLIFT_CODES_REFRESH=5
export SIM_SCALE_MIN=3 SIM_SCALE_MAX=5
export SIM_CUSTOMERS_MIN=2 SIM_CUSTOMERS_MAX=4
export SIM_OFFICE_MIN=2 SIM_OFFICE_MAX=4 SIM_OFFICE_MIN_MILLING=5 SIM_OFFICE_COLLECT_AFTER=5 SIM_OFFICE_ASSIGN_AFTER=10

echo "==> Isolated stack '$PROJECT': database, backend"
"${COMPOSE[@]}" up -d --build --wait postgres redis backend

echo "==> Ingestion daemon, socket reader, simulators: ${SIMS[*]}"
"${COMPOSE[@]}" up -d --build ingestion socket-reader "${SIMS[@]}"

half=$((RUN_SECONDS / 2))
echo "==> Running for ${RUN_SECONDS}s; the backend restarts after ${half}s"
sleep "$half"
"${COMPOSE[@]}" restart backend >/dev/null
restarted_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
sleep "$((RUN_SECONDS - half))"

echo "==> SIGTERM to the simulators"
"${COMPOSE[@]}" stop -t 20 "${SIMS[@]}" >/dev/null
failed=0
for service in "${SIMS[@]}"; do
  code="$(docker inspect -f '{{.State.ExitCode}}' "$("${COMPOSE[@]}" ps -aq "$service")")"
  if [ "$code" != "0" ]; then
    echo "FALLITO: $service uscito con codice $code (atteso 0 dopo SIGTERM)"
    failed=1
  fi
done

"${COMPOSE[@]}" logs --no-color --no-log-prefix "${SIMS[@]}" > "$WORK/simulators.log"
chmod 644 "$WORK/simulators.log"
count() { "${COMPOSE[@]}" logs --no-color --no-log-prefix ${2:+--since "$2"} "$1" | grep -c "$3" || true; }
forklift_lines="$(count sim-forklift "" "pesata muletto:")"
scale_loads="$(count sim-scale "" "stabile: lordo")"
customers_created="$(count sim-customers "" "cliente creato:")"
echo "    righe K54: $forklift_lines, carichi bilancia: $scale_loads, clienti creati: $customers_created"

# after the backend restart every API simulator went on by itself
after_restart_customers="$(count sim-customers "$restarted_at" "cliente creato:")"
if [ "$after_restart_customers" -lt 1 ]; then
  echo "FALLITO: nessun cliente creato dopo il riavvio del backend"
  failed=1
fi
if [ "$OFFICE" = "1" ]; then
  after_restart_office="$(count sim-office "$restarted_at" "partita n\.\|pesata [0-9]* \(validata\|assegnata\)\|avanzamento coda")"
  if [ "$after_restart_office" -lt 1 ]; then
    echo "FALLITO: nessuna azione dell'ufficio dopo il riavvio del backend"
    failed=1
  fi
  echo "    dopo il riavvio del backend: $after_restart_customers clienti, $after_restart_office azioni dell'ufficio"
fi

echo "==> Checks through the API"
office_flag=()
[ "$OFFICE" = "1" ] && office_flag=(--office)
"${COMPOSE[@]}" run --rm --no-deps -T -v "$WORK:/smoke:ro" --entrypoint python sim-customers -m oilmill_sim.smoke \
  --forklift-lines "$forklift_lines" --scale-loads "$scale_loads" --customers-created "$customers_created" \
  ${office_flag[@]+"${office_flag[@]}"} --logs /smoke/simulators.log || failed=1

if [ "$failed" != "0" ]; then
  echo "==> Simulators' log (last 80 lines)"
  tail -n 80 "$WORK/simulators.log"
  exit 1
fi
echo "==> smoke OK"
