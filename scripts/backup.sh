#!/usr/bin/env bash
# Encrypted backup of the production stack (docs/go-live.md §3), one archive with:
# - db.dump: the database (pg_dump, custom format), protected archive included;
# - media.tar: the uploads (mill logo);
# - env: the env file. Its OILMILL_SECRET_KEY keys the HMAC of the bookings' contacts, the portal
#   keys, the sessions and the setup code: data restored under another key loses them;
# - caddy_data.tar, when the stack has the HTTPS override: Caddy's certificates and, in internal
#   mode, its local CA (lost, every device must trust a new root);
# - meta.txt: date, commit and compose project.
# The dump is listed by pg_restore before encrypting and the archive is decrypted and listed after
# writing; backups older than OILMILL_BACKUP_KEEP_DAYS days (default 30, 0 = keep all) are removed.
# OILMILL_BACKUP_VERIFY_RESTORE=1 also restores the dump into a scratch database of the same
# Postgres (<db>_backup_verify, dropped at the end): it needs room for a second copy of the data.
# From cron, nightly (the script moves to the repository root):
#   OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass /opt/oilmillsoft/scripts/backup.sh /srv/backups
# OILMILL_ENV_FILE: the env file of the stack (default .env). Restore with scripts/restore.sh.
set -euo pipefail

DEST_ARG=${1:-./backups}
# relative to the caller's directory, before _compose.sh moves to the repository root
case $DEST_ARG in
  /*) DEST=$DEST_ARG ;;
  *) DEST="$PWD/$DEST_ARG" ;;
esac
PASS_FILE=${OILMILL_BACKUP_PASSPHRASE_FILE:?set OILMILL_BACKUP_PASSPHRASE_FILE (file with the passphrase)}
case $PASS_FILE in
  /*) ;;
  *) PASS_FILE="$PWD/$PASS_FILE" ;;
esac
KEEP_DAYS=${OILMILL_BACKUP_KEEP_DAYS:-30}
VERIFY_RESTORE=${OILMILL_BACKUP_VERIFY_RESTORE:-0}

# shellcheck source=scripts/_compose.sh
. "$(dirname "$0")/_compose.sh"

[ -r "$PASS_FILE" ] || die "cannot read the passphrase file $PASS_FILE"
case $KEEP_DAYS in
  '' | *[!0-9]*) die "OILMILL_BACKUP_KEEP_DAYS must be a number of days" ;;
esac
case $VERIFY_RESTORE in
  0 | 1) ;;
  *) die "OILMILL_BACKUP_VERIFY_RESTORE must be 0 or 1" ;;
esac

umask 077
STAMP=$(date +%Y%m%d-%H%M%S)
OUT="$DEST/oilmill-$STAMP.tar.gpg"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP" "$OUT.partial"' EXIT
mkdir -p "$DEST"

echo "backup of project '$PROJECT' ($COMPOSE_FILES)"
# shellcheck disable=SC2016 # the variables are expanded by the shell of the postgres container
compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$TMP/db.dump"
compose exec -T postgres pg_restore --list < "$TMP/db.dump" > /dev/null || die "the database dump does not read back"
# shellcheck disable=SC2016 # the variables are expanded by the shell of the postgres container
if [ "$VERIFY_RESTORE" = 1 ]; then
  drop_verify_db() { compose exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" --if-exists "${POSTGRES_DB}_backup_verify"'; }
  drop_verify_db
  compose exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" "${POSTGRES_DB}_backup_verify"'
  if ! compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "${POSTGRES_DB}_backup_verify" --no-owner --exit-on-error --single-transaction' < "$TMP/db.dump"; then
    drop_verify_db || true
    die "the database dump does not restore"
  fi
  # an empty dump, or one of another database, restores too: the copy must have the migrations
  MIGRATIONS=$(compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "${POSTGRES_DB}_backup_verify" -tAc "SELECT count(*) FROM django_migrations"') || MIGRATIONS=0
  drop_verify_db
  [ "$MIGRATIONS" -gt 0 ] 2> /dev/null || die "the restored dump has no applied migrations"
  echo "the dump restores ($MIGRATIONS migrations applied) into a scratch database, dropped"
fi
compose run --rm --no-deps -T backend tar -C /app -cf - media > "$TMP/media.tar"
cp "$ENV_FILE" "$TMP/env"
FILES=(meta.txt db.dump media.tar env)
if has_volume caddy_data; then
  CADDY_VOLUME=$(volume_name caddy_data)
  if [ -n "$CADDY_VOLUME" ]; then
    # root reads Caddy's files (uid 1000, private keys 0600): the backend runs with no capability
    compose run --rm --no-deps -T --user 0:0 --cap-add DAC_READ_SEARCH -v "$CADDY_VOLUME:/caddy_data:ro" backend \
      tar -C /caddy_data -cf - . > "$TMP/caddy_data.tar"
    FILES+=(caddy_data.tar)
  else
    echo "caddy_data does not exist yet (Caddy never started): not in this backup"
  fi
fi
{
  echo "created=$(date -Iseconds)"
  echo "commit=$(git -C "$REPO" rev-parse HEAD 2> /dev/null || echo unknown)"
  echo "project=$PROJECT"
} > "$TMP/meta.txt"

tar -C "$TMP" -cf - "${FILES[@]}" |
  gpg --batch --yes --pinentry-mode loopback --passphrase-file "$PASS_FILE" \
    --symmetric --cipher-algo AES256 -o "$OUT.partial"
LISTED=$(gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$PASS_FILE" --decrypt "$OUT.partial" | tar -tf -)
for file in "${FILES[@]}"; do
  grep -qx "$file" <<< "$LISTED" || die "verification failed: $file missing from $OUT.partial"
done
mv "$OUT.partial" "$OUT"
echo "backup written and verified: $OUT (${FILES[*]})"

if [ "$KEEP_DAYS" -gt 0 ]; then
  find "$DEST" -maxdepth 1 -name 'oilmill-*.tar.gpg' -mtime +"$KEEP_DAYS" -print -delete |
    sed 's/^/removed (older than '"$KEEP_DAYS"' days): /'
fi
