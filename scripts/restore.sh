#!/usr/bin/env bash
# Restore an encrypted backup of scripts/backup.sh into the stack of OILMILL_ENV_FILE (default
# .env). DESTRUCTIVE for that stack's database and uploads. Usage:
#   OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/restore.sh backup.tar.gpg --yes
#
# - The dump is restored into a new database, swapped in only when it is complete: a failed restore
#   leaves the current data untouched. The replaced database stays as <db>_before_restore until the
#   next restore.
# - The services running before (the devices' profiles included) are started again, plus those of
#   COMPOSE_PROFILES.
# - The env file is never overwritten: a different OILMILL_SECRET_KEY is reported (docs/go-live.md
#   §3 extracts the backup's copy).
# - A test copy on the same server: its own env file with another COMPOSE_PROJECT_NAME and
#   OILMILL_HTTP_PORT, COMPOSE_FILE=docker-compose.prod.yml, no COMPOSE_PROFILES,
#   OILMILL_OUTBOUND_MESSAGES_ENABLED=false (its database holds the real contacts) and
#   OILMILL_ENV_FILE naming that file, docs/go-live.md §3.
set -euo pipefail

FILE_ARG=${1:?usage: scripts/restore.sh <backup.tar.gpg> --yes}
[ "${2:-}" = "--yes" ] || {
  echo "This replaces the data of the target stack. Re-run with --yes to confirm." >&2
  exit 2
}
case $FILE_ARG in
  /*) FILE=$FILE_ARG ;;
  *) FILE="$PWD/$FILE_ARG" ;;
esac
PASS_FILE=${OILMILL_BACKUP_PASSPHRASE_FILE:?set OILMILL_BACKUP_PASSPHRASE_FILE (file with the passphrase)}
case $PASS_FILE in
  /*) ;;
  *) PASS_FILE="$PWD/$PASS_FILE" ;;
esac

# shellcheck source=scripts/_compose.sh
. "$(dirname "$0")/_compose.sh"

[ -r "$FILE" ] || die "cannot read $FILE"
[ -r "$PASS_FILE" ] || die "cannot read the passphrase file $PASS_FILE"

umask 077
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$PASS_FILE" --decrypt "$FILE" | tar -C "$TMP" -xf -
[ -s "$TMP/db.dump" ] || die "no database dump in $FILE"
[ -f "$TMP/media.tar" ] || die "no uploads in $FILE"

OUTBOUND=$(env_value OILMILL_OUTBOUND_MESSAGES_ENABLED)
echo "restoring $FILE into project '$PROJECT' ($COMPOSE_FILES, env $ENV_FILE)"
echo "outgoing e-mails, SMS and pushes of this stack: $([ "${OUTBOUND:-true}" = false ] && echo off || echo ON)"
if [ -f "$TMP/meta.txt" ]; then
  backup_commit=$(sed -n 's/^commit=//p' "$TMP/meta.txt")
  current_commit=$(git -C "$REPO" rev-parse HEAD 2> /dev/null || echo unknown)
  if [ "$backup_commit" != "$current_commit" ]; then
    echo "WARNING: the backup was made at commit $backup_commit, this checkout is $current_commit." >&2
    echo "         The backend migrates the restored data at start; to go back, check out the backup's commit first." >&2
  fi
fi
if [ -f "$TMP/env" ]; then
  key_of() { grep -E '^[[:space:]]*OILMILL_SECRET_KEY=' "$1" | tail -n 1 | sha256sum | cut -d' ' -f1; }
  if [ "$(key_of "$TMP/env")" != "$(key_of "$ENV_FILE")" ]; then
    echo "WARNING: OILMILL_SECRET_KEY of $ENV_FILE differs from the backup's: the bookings' contact HMACs," >&2
    echo "         the portal keys and the sessions do not match the restored data (docs/go-live.md §3)." >&2
  fi
fi

# interactive runs stop here until the operator confirms the target (docs/go-live.md §3)
if [ -t 0 ]; then
  printf "Type the project name '%s' to restore into it: " "$PROJECT"
  read -r answer
  [ "$answer" = "$PROJECT" ] || die "not confirmed, nothing changed"
fi

# the database must be up, a fresh stack's too
compose up -d --wait postgres redis
compose exec -T postgres pg_restore --list < "$TMP/db.dump" > /dev/null || die "the database dump does not read back"

# stop everything but the databases, and start it again at the end (the devices' profiles too)
RUNNING=$(compose ps --services --status running | grep -vx -e postgres -e redis || true)
# shellcheck disable=SC2086 # one service name per word
[ -z "$RUNNING" ] || compose stop $RUNNING
restart() {
  compose up -d
  # shellcheck disable=SC2086
  [ -z "$RUNNING" ] || compose up -d $RUNNING
}

# shellcheck disable=SC2016 # the variables are expanded by the shell of the postgres container
compose exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" --if-exists "${POSTGRES_DB}_restore" && createdb -U "$POSTGRES_USER" "${POSTGRES_DB}_restore"'
# shellcheck disable=SC2016 # the variables are expanded by the shell of the postgres container
if ! compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "${POSTGRES_DB}_restore" --no-owner --exit-on-error --single-transaction' < "$TMP/db.dump"; then
  compose exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" --if-exists "${POSTGRES_DB}_restore"' || true
  restart
  die "the restore failed: the current data is untouched"
fi
# shellcheck disable=SC2016 # the variables are expanded by the shell of the postgres container
compose exec -T postgres sh -c 'psql -q -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 -v db="$POSTGRES_DB" -v new="${POSTGRES_DB}_restore" -v old="${POSTGRES_DB}_before_restore"' << 'SQL'
DROP DATABASE IF EXISTS :"old";
SELECT count(pg_terminate_backend(pid)) AS closed FROM pg_stat_activity WHERE datname IN (:'db', :'new') AND pid <> pg_backend_pid() \gset
ALTER DATABASE :"db" RENAME TO :"old";
ALTER DATABASE :"new" RENAME TO :"db";
SQL

compose run --rm --no-deps -T backend sh -c 'rm -rf /app/media/* && tar -C /app -xf -' < "$TMP/media.tar"
if [ -f "$TMP/caddy_data.tar" ]; then
  if has_volume caddy_data; then
    # a new server: the stack's volumes exist once its containers are created
    [ -n "$(volume_name caddy_data)" ] || compose up --no-start > /dev/null
    CADDY_VOLUME=$(volume_name caddy_data)
    [ -n "$CADDY_VOLUME" ] || die "the database and the uploads are restored, but the caddy_data volume cannot be created"
    # owned by Caddy's user (uid 1000), also from a backup of the root Caddy before; root needs
    # these capabilities back (the backend runs with none) for files that are not its own
    compose run --rm --no-deps -T --user 0:0 --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER \
      -v "$CADDY_VOLUME:/caddy_data" backend \
      sh -c 'find /caddy_data -mindepth 1 -delete && tar -C /caddy_data -xf - && chown -R 1000:1000 /caddy_data' < "$TMP/caddy_data.tar"
  else
    echo "caddy_data not restored: this stack has no HTTPS override (COMPOSE_FILE)"
  fi
fi

restart
echo "restored from $FILE; the previous database is kept as <db>_before_restore until the next restore"
