#!/usr/bin/env sh
# Encrypted backup of the production stack: the database (pg_dump, custom format) and the
# uploads (mill logo). Run from the repository root, e.g. nightly from cron:
#   OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/backup.sh /srv/backups
# Restore with scripts/restore.sh; test a restore regularly (docs/go-live.md).
set -eu

COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env"
DEST=${1:-./backups}
PASS_FILE=${OILMILL_BACKUP_PASSPHRASE_FILE:?set OILMILL_BACKUP_PASSPHRASE_FILE (file with the passphrase)}
STAMP=$(date +%Y%m%d-%H%M%S)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$DEST"
$COMPOSE exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$TMP/db.dump"
$COMPOSE run --rm --no-deps -T backend tar -C /app -cf - media > "$TMP/media.tar"
tar -C "$TMP" -cf - db.dump media.tar \
  | gpg --batch --yes --pinentry-mode loopback --passphrase-file "$PASS_FILE" \
        --symmetric --cipher-algo AES256 -o "$DEST/oilmill-$STAMP.tar.gpg"
echo "backup written: $DEST/oilmill-$STAMP.tar.gpg"
