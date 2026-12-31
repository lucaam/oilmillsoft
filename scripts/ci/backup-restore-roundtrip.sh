#!/usr/bin/env bash
# A backup of scripts/backup.sh restored by scripts/restore.sh into another stack, and the two
# databases compared table by table (docs/go-live.md §3 does it by hand). Used by the
# "Production stack" job of .github/workflows/ci.yml, with the images it built. Locally:
#   OILMILL_ENV_FILE=/tmp/ci.env scripts/ci/backup-restore-roundtrip.sh
# OILMILL_ENV_FILE: an env file of docker-compose.prod.yml whose images exist (OILMILL_IMAGE_TAG);
# nothing is built. Two throwaway stacks, ROUNDTRIP_PROJECT-source and ROUNDTRIP_PROJECT-target
# (default oilmill-roundtrip), from copies of that env file without COMPOSE_PROFILES, with the web
# port on a free port of 127.0.0.1 and the outgoing messages off. They are removed at the end,
# their volumes too.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
base_env=${OILMILL_ENV_FILE:?set OILMILL_ENV_FILE (an env file of docker-compose.prod.yml)}
[ -f "$base_env" ] || { echo "error: env file '$base_env' not found" >&2; exit 1; }
name=${ROUNDTRIP_PROJECT:-oilmill-roundtrip}
# never the production stack (project "oilmill") nor the development one (oilmillsoft)
case $name in
  oilmill | oilmillsoft | '' | *[!a-z0-9_-]*)
    echo "error: ROUNDTRIP_PROJECT must be a throwaway project name, not '$name'" >&2
    exit 2
    ;;
esac
unset COMPOSE_FILE COMPOSE_PROFILES COMPOSE_PROJECT_NAME

umask 077
work=$(mktemp -d)
cd "$root"

# stack_env STACK: the env file of the stack, the base one with its own project
stack_env() {
  local file="$work/$1.env"
  if [ ! -f "$file" ]; then
    grep -vE '^[[:space:]]*(export[[:space:]]+)?(COMPOSE_FILE|COMPOSE_PROFILES|COMPOSE_PROJECT_NAME|OILMILL_HTTP_PORT|OILMILL_OUTBOUND_MESSAGES_ENABLED)=' \
      "$base_env" > "$file" || true
    cat >> "$file" << EOF
COMPOSE_FILE=docker-compose.prod.yml
COMPOSE_PROFILES=
COMPOSE_PROJECT_NAME=$name-$1
OILMILL_HTTP_PORT=127.0.0.1:
OILMILL_OUTBOUND_MESSAGES_ENABLED=false
EOF
  fi
  printf '%s\n' "$file"
}

# stack STACK ARGS...: docker compose on the stack, as scripts/_compose.sh runs it
stack() {
  local env
  env=$(stack_env "$1")
  shift
  OILMILL_ENV_FILE=$env docker compose --env-file "$env" -f docker-compose.prod.yml "$@"
}

# app_down STACK: everything stopped but Postgres, so nothing writes while it is read
app_down() {
  local running
  running=$(stack "$1" ps --services --status running | grep -vx postgres || true)
  # shellcheck disable=SC2086 # one service name per word
  [ -z "$running" ] || stack "$1" stop $running
}

# fingerprint STACK: one line per table (rows and a hash of their contents) and per sequence
fingerprint() {
  # shellcheck disable=SC2016 # the variables are expanded by the shell of the postgres container
  stack "$1" exec -T postgres sh -c 'psql -X -q -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' << 'SQL'
SELECT format('SELECT %L, count(*), md5(coalesce(string_agg(t::text, %L ORDER BY t::text), %L)) FROM %I.%I t',
              c.relname, E'\n', '', n.nspname, c.relname)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind IN ('r', 'p') AND n.nspname = 'public'
 ORDER BY c.relname \gexec
SELECT format('SELECT %L, last_value, is_called FROM %I.%I', c.relname, n.nspname, c.relname)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind = 'S' AND n.nspname = 'public'
 ORDER BY c.relname \gexec
SQL
}

# shellcheck disable=SC2329 # invoked by the EXIT trap below
cleanup() {
  local status=$?
  if [ "$status" -ne 0 ]; then
    for s in source target; do
      echo "::group::logs of the $s stack"
      stack "$s" logs --no-color --tail 80 2>&1 || true
      echo "::endgroup::"
    done
  fi
  for s in source target; do
    stack "$s" down -v --remove-orphans > /dev/null 2>&1 || true
  done
  rm -rf "$work"
  exit "$status"
}
trap cleanup EXIT

for s in source target; do
  project=$(stack "$s" config --format json | python3 -c 'import json, sys; print(json.load(sys.stdin)["name"])')
  [ "$project" = "$name-$s" ] || { echo "error: the $s stack would be project '$project'" >&2; exit 1; }
done

echo "==> Source stack $name-source: migrations, a superuser, an upload"
stack source up -d --wait --wait-timeout 900 --no-build backend
# a throwaway password, passed by name: never on a command line
OILMILL_SUPERUSER_PASSWORD=$(head -c 24 /dev/urandom | base64)
export OILMILL_SUPERUSER_PASSWORD
stack source exec -T -e OILMILL_SUPERUSER_USERNAME=ci-roundtrip -e OILMILL_SUPERUSER_PASSWORD \
  backend python manage.py ensure_superuser
# What the app creates at first use, created here, before the backup: the restored stack starts
# its worker and beat, the source only its backend, and the comparison must see the data, not
# which of them came first. On a fresh database:
# - the one-row configurations (AdminPolicy, AppConfiguration...) are created by their first
#   get_current(), which a task of beat does (the no-shows, every 30 minutes);
# - two tasks of beat create a row once (the reconciliation scan the current campaign, the staff
#   digest the audit event of its day): run once here, each task finds nothing to do again when
#   beat fires it in the target.
stack source exec -T backend python manage.py shell -v 0 -c '
from celery.utils.imports import symbol_by_name
from django.apps import apps
from django.conf import settings

import config.celery  # noqa: F401 (the Celery app of the tasks)

singletons = sorted((m for m in apps.get_models() if callable(getattr(m, "get_current", None))), key=lambda m: m.__name__)
for model in singletons:
    model.get_current()
print("one-row configurations:", ", ".join(m.__name__ for m in singletons))
for name, entry in settings.CELERY_BEAT_SCHEDULE.items():
    symbol_by_name(entry["task"]).apply(args=entry.get("args", ()), kwargs=entry.get("kwargs", {}), throw=True)
print("tasks of beat run once:", ", ".join(settings.CELERY_BEAT_SCHEDULE))
'
marker="roundtrip $(date -Iseconds) $RANDOM"
# shellcheck disable=SC2016 # $1 belongs to the container's shell
stack source exec -T backend sh -c 'mkdir -p /app/media/ci-roundtrip && printf "%s" "$1" > /app/media/ci-roundtrip/marker.txt' _ "$marker"
app_down source
fingerprint source > "$work/source.txt"

echo "==> Backup (scripts/backup.sh)"
head -c 32 /dev/urandom | base64 > "$work/passphrase"
OILMILL_ENV_FILE=$(stack_env source) OILMILL_BACKUP_PASSPHRASE_FILE="$work/passphrase" OILMILL_BACKUP_KEEP_DAYS=0 \
  scripts/backup.sh "$work/backups"
archives=("$work"/backups/oilmill-*.tar.gpg)
[ "${#archives[@]}" -eq 1 ] && [ -s "${archives[0]}" ] || { echo "error: no single backup in $work/backups" >&2; exit 1; }

echo "==> Restore (scripts/restore.sh) into the empty stack $name-target"
OILMILL_ENV_FILE=$(stack_env target) OILMILL_BACKUP_PASSPHRASE_FILE="$work/passphrase" \
  scripts/restore.sh "${archives[0]}" --yes < /dev/null
# the restored stack starts whole and healthy
stack target up -d --wait --wait-timeout 900 --no-build
restored=$(stack target exec -T backend cat /app/media/ci-roundtrip/marker.txt)
app_down target
fingerprint target > "$work/target.txt"

echo "==> Comparison"
tables=$(wc -l < "$work/source.txt")
[ "$tables" -gt 50 ] || { echo "error: only $tables tables and sequences in the source database" >&2; exit 1; }
grep -q "^auth_user|1|" "$work/source.txt" || { echo "error: the source has not exactly the superuser" >&2; exit 1; }
if ! diff -u "$work/source.txt" "$work/target.txt"; then
  echo "error: the restored database differs from the backed up one (above: table|rows|md5, sequence|last value|called)" >&2
  exit 1
fi
[ "$restored" = "$marker" ] || { echo "error: the upload did not come back (got '$restored')" >&2; exit 1; }
echo "backup and restore round trip passed: $tables tables and sequences equal, the upload restored"
