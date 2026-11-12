#!/usr/bin/env sh
# Restore an encrypted backup made by scripts/backup.sh into the production stack.
# DESTRUCTIVE: the current database and uploads are replaced. Usage:
#   OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/restore.sh backup.tar.gpg --yes
set -eu

FILE=${1:?usage: scripts/restore.sh <backup.tar.gpg> --yes}
[ "${2:-}" = "--yes" ] || { echo "This replaces the current data. Re-run with --yes to confirm." >&2; exit 2; }
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env"
PASS_FILE=${OILMILL_BACKUP_PASSPHRASE_FILE:?set OILMILL_BACKUP_PASSPHRASE_FILE (file with the passphrase)}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

gpg --batch --pinentry-mode loopback --passphrase-file "$PASS_FILE" --decrypt "$FILE" | tar -C "$TMP" -xf -
[ -s "$TMP/db.dump" ] || { echo "no database dump in $FILE" >&2; exit 1; }

# stop everything that writes, keep the databases up
$COMPOSE stop web backend worker beat socket-reader forklift-daemon 2>/dev/null || true
$COMPOSE exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < "$TMP/db.dump"
$COMPOSE run --rm --no-deps -T backend sh -c 'rm -rf /app/media/* && tar -C /app -xf -' < "$TMP/media.tar"
$COMPOSE up -d
echo "restored from $FILE"
