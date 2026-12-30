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
    ;;
  web)
    # nginx as its own user (101) on 8080, the way the chart runs it: a writable copy of
    # conf.d, the backend upstream resolvable (nginx resolves it at start).
    confd="$(mktemp -d)"
    trap 'rm -rf "$confd"' EXIT
    chmod 0777 "$confd"
    web=("${run[@]}" --user 101:101 -v "$confd:/etc/nginx/conf.d"
      --tmpfs /var/cache/nginx:uid=101 --tmpfs /run:uid=101
      -e OILMILL_LISTEN_PORT=8080 -e OILMILL_BACKEND_UPSTREAM=127.0.0.1:8010 -e OILMILL_NUM_PROXIES=2)
    check "copy of conf.d" "${run[@]}" --user 101:101 -v "$confd:/work" "$image" \
      sh -c 'cp /etc/nginx/conf.d/* /work/'
    check "nginx -t (non-root, port 8080)" "${web[@]}" "$image" nginx -t
    check "rendered templates" grep -q 'listen 8080;' "$confd/listen.inc"
    check "the app, the service worker and the manuals" "${run[@]}" "$image" \
      sh -c 'test -s /usr/share/nginx/html/index.html && test -s /usr/share/nginx/html/sw.js && test -s /usr/share/nginx/html/manuale/index.html'
    ;;
  ingestion)
    check "runs as uid 1000" test "$("${run[@]}" "$image" id -u)" = 1000
    check "the daemon's command" "${run[@]}" "$image" python -m ingestion.main daemon --help
    ;;
  *)
    echo "unknown component '$component' (backend, web, ingestion)" >&2
    exit 2
    ;;
esac
echo "smoke test of $component passed: $image"
