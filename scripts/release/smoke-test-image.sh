#!/usr/bin/env bash
# Smoke test of a built image of OilMillSoft, as the release runs it (Pod Security "restricted":
# a non-root user, read-only root filesystem, no capabilities). No database, Redis or network.
#   scripts/release/smoke-test-image.sh <backend|web|ingestion> <image reference> [platform]
# Used by .github/workflows/release.yml (on the pushed digest) and release-dry-run.yml.
set -euo pipefail

component="${1:?usage: smoke-test-image.sh <backend|web|ingestion> <image> [platform]}"
image="${2:?usage: smoke-test-image.sh <backend|web|ingestion> <image> [platform]}"
platform="${3:-}"

run=(docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges
  --tmpfs /tmp)
if [ -n "$platform" ]; then
  run+=(--platform "$platform")
fi

check() {
  echo "--- $1"
  shift
  "$@"
}

case "$component" in
  backend)
    # The image's user, the production settings (a key is required with debug off), no
    # development app.
    check "runs as uid 1000" test "$("${run[@]}" "$image" id -u)" = 1000
    check "manage.py check (production settings)" "${run[@]}" \
      -e OILMILL_SECRET_KEY=smoke-test-0123456789abcdefghijklmnopqrstuvwxyz \
      "$image" python manage.py check --fail-level ERROR
    check "the development tools are not in the image" "${run[@]}" "$image" \
      sh -c 'test ! -e /app/oilmill_dev && test ! -e /app/oilmill/tests'
    check "the commands of the chart exist" "${run[@]}" \
      -e OILMILL_SECRET_KEY=smoke-test-0123456789abcdefghijklmnopqrstuvwxyz \
      "$image" sh -c 'for command in migrate collectstatic ensure_device_tokens configure_sso first_run_setup generate_vapid_keys; do python manage.py help "$command" >/dev/null || exit 1; done'
    check "daphne, celery and the scale reader import" "${run[@]}" "$image" \
      python -c 'import daphne.cli, celery, oilmill.socket_reader_service'
    # the scale reader's probe: no mark yet fails, a fresh one passes
    check "the scale reader's liveness check" "${run[@]}" "$image" sh -c \
      '! python -c "from oilmill.socket_reader_service import health_check; health_check()" && touch /tmp/scale-reader.alive && python -c "from oilmill.socket_reader_service import health_check; health_check()"'
    ;;
  web)
    # nginx as the image's user (101) on its port 8080, the way the chart runs it: a writable
    # copy of conf.d, the cache and the pid (/tmp) on tmpfs, the backend upstream resolvable
    # (nginx resolves it at start).
    check "runs as uid 101" test "$("${run[@]}" "$image" id -u)" = 101
    confd="$(mktemp -d)"
    trap 'rm -rf "$confd"' EXIT
    chmod 0777 "$confd"
    web=("${run[@]}" -v "$confd:/etc/nginx/conf.d" --tmpfs /var/cache/nginx:uid=101
      -e OILMILL_BACKEND_UPSTREAM=127.0.0.1:8010 -e OILMILL_NUM_PROXIES=2)
    check "copy of conf.d" "${run[@]}" -v "$confd:/work" "$image" \
      sh -c 'cp /etc/nginx/conf.d/* /work/'
    check "nginx -t (non-root, port 8080)" "${web[@]}" "$image" nginx -t
    check "rendered templates" grep -q 'listen 8080;' "$confd/listen.inc"
    check "the app, the service worker and the manuals" "${run[@]}" "$image" \
      sh -c 'test -s /usr/share/nginx/html/index.html && test -s /usr/share/nginx/html/sw.js && test -s /usr/share/nginx/html/manuale/index.html'
    # The news of the versions (the release writes /novita.json): never in the precache of the
    # service worker, served with no-cache. nginx started on the conf.d rendered above and asked
    # over the loopback: the image's file, or a 404 in a build without it, never the app's page.
    check "the service worker does not precache /novita.json" "${run[@]}" "$image" \
      sh -c '! grep -Eq "\"url\": ?\"/?novita\.json\"" /usr/share/nginx/html/sw.js'
    check "/novita.json with no-cache, never the app's page" "${web[@]}" --entrypoint sh "$image" -c '
      nginx 2>/dev/null || exit 1
      curl -sS -D /tmp/response -o /tmp/novita.json http://127.0.0.1:8080/novita.json || exit 1
      tr -d "\r" < /tmp/response > /tmp/headers
      grep -qi "^cache-control: no-cache$" /tmp/headers || { cat /tmp/headers >&2; exit 1; }
      if [ -e /usr/share/nginx/html/novita.json ]; then
        cmp -s /tmp/novita.json /usr/share/nginx/html/novita.json
      else
        grep -q "HTTP/1.1 404" /tmp/headers
      fi'
    ;;
  ingestion)
    check "runs as uid 1000" test "$("${run[@]}" "$image" id -u)" = 1000
    check "the daemon's command" "${run[@]}" "$image" python -m ingestion.main daemon --help
    # the probe's command: no mark yet fails, a fresh one passes
    check "the liveness check" "${run[@]}" "$image" \
      sh -c '! python -m ingestion.health && touch /tmp/ingestion-daemon.alive && python -m ingestion.health'
    ;;
  *)
    echo "unknown component '$component' (backend, web, ingestion)" >&2
    exit 2
    ;;
esac
echo "smoke test of $component passed: $image"
