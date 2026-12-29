# shellcheck shell=bash
# Sourced by backup.sh and restore.sh: the `docker compose` command of the production stack.
#
# OILMILL_ENV_FILE (default .env, from the repository root): the env file of the target stack. Its
# COMPOSE_FILE names the compose files (default docker-compose.prod.yml; with HTTPS also
# infra/https/compose.yml), passed explicitly: without them compose would pick the repository's
# docker-compose.yml, the development stack. Its COMPOSE_PROFILES (the devices) and
# COMPOSE_PROJECT_NAME (a test copy) are read by compose itself. A variable of the shell wins over
# the env file, as for compose.

die() {
  echo "error: $*" >&2
  exit 1
}

REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$REPO" || exit 1

ENV_FILE=${OILMILL_ENV_FILE:-.env}
[ -f "$ENV_FILE" ] || die "env file '$ENV_FILE' not found (set OILMILL_ENV_FILE)"
ENV_FILE="$(cd "$(dirname "$ENV_FILE")" && pwd)/$(basename "$ENV_FILE")"
# the services' env_file in docker-compose.prod.yml
export OILMILL_ENV_FILE="$ENV_FILE"

# env_value NAME: the shell's value, otherwise the last assignment in the env file (quotes removed)
env_value() {
  local name=$1 line
  if [ -n "${!name+x}" ]; then
    printf '%s\n' "${!name}"
    return
  fi
  line=$(grep -E "^[[:space:]]*(export[[:space:]]+)?${name}=" "$ENV_FILE" | tail -n 1) || true
  line=${line#*=}
  line=${line%\"}
  line=${line#\"}
  line=${line%\'}
  line=${line#\'}
  printf '%s\n' "$line"
}

COMPOSE_FILES=$(env_value COMPOSE_FILE)
COMPOSE_FILES=${COMPOSE_FILES:-docker-compose.prod.yml}
COMPOSE=(docker compose --env-file "$ENV_FILE")
IFS=: read -r -a _compose_files <<< "$COMPOSE_FILES"
for _file in "${_compose_files[@]}"; do
  [ -n "$_file" ] || continue
  [ "$(basename "$_file")" != docker-compose.yml ] || die "COMPOSE_FILE names docker-compose.yml, the development stack"
  [ -f "$_file" ] || die "compose file '$_file' not found (COMPOSE_FILE in $ENV_FILE)"
  COMPOSE+=(-f "$_file")
done

compose() {
  "${COMPOSE[@]}" "$@"
}

PROJECT=$(compose config --format json | sed -n 's/^  "name": "\([^"]*\)",*$/\1/p' | head -n 1)
[ -n "$PROJECT" ] || die "cannot read the compose project (docker compose config failed?)"

# has_volume NAME: the stack declares the volume (caddy_data comes with infra/https/compose.yml).
# The list is read whole first: `grep -q` in the pipe would close it early and, with pipefail,
# compose's SIGPIPE would turn a match into a failure.
has_volume() {
  local volumes
  volumes=$(compose config --volumes)
  grep -qx "$1" <<< "$volumes"
}

# volume_name KEY: the docker name of the stack's volume KEY, empty when not created yet. Compose
# labels the volumes it creates; a bare `-v KEY:` on a service that does not declare KEY would name
# a new global volume instead.
volume_name() {
  local names
  names=$(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT" \
    --filter "label=com.docker.compose.volume=$1")
  printf '%s\n' "${names%%$'\n'*}"
}
