#!/usr/bin/env bash
# Installability and caching audit of a running OilMillSoft web front (docs/specs/pwa-notifiche.md).
#   pwa-audit.sh <origin> [--cacert FILE] [--dist DIR]
#   pwa-audit.sh https://frantoio.example.it
#   pwa-audit.sh https://frantoio.lan --cacert oilmill-ca.crt --dist apps/web-ui/dist
# Exit status 1 if any check fails. Needs curl and python3.
set -uo pipefail

origin="${1:?usage: pwa-audit.sh <origin> [--cacert FILE] [--dist DIR]}"
origin="${origin%/}"
shift
curl_opts=(-s --max-time 10)
dist=""
while [ $# -gt 0 ]; do
  case "$1" in
    --cacert) curl_opts+=(--cacert "$2"); shift 2 ;;
    --dist) dist="$2"; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

failures=0
pass() { printf 'PASS  %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; failures=$((failures + 1)); }
header() { curl "${curl_opts[@]}" -o /dev/null -D - "$origin$1" | tr -d '\r' | grep -i "^$2:" | head -1 | cut -d: -f2- | sed 's/^ *//'; }
status() { curl "${curl_opts[@]}" -o /dev/null -w '%{http_code}' "$origin$1"; }
no_cache() {
  local value; value="$(header "$1" cache-control)"
  if printf '%s' "$value" | grep -qiE 'no-cache|no-store|max-age=0'; then pass "$1 Cache-Control: $value"; else fail "$1 Cache-Control must be no-cache (got '${value:-none}')"; fi
}

# 1. secure context and redirect
host="${origin#*://}"
case "$origin" in
  https://*) pass "HTTPS origin"
    location="$(curl "${curl_opts[@]}" -o /dev/null -D - "http://$host/queue?audit=1" | tr -d '\r' | grep -i '^location:' | cut -d' ' -f2)"
    case "$location" in https://*"/queue?audit=1") pass "HTTP redirects to $location" ;; *) fail "HTTP must redirect to HTTPS keeping path and query (got '${location:-none}')" ;; esac ;;
  http://localhost*|http://127.0.0.1*) pass "localhost is a secure context" ;;
  *) fail "not HTTPS: no install, no push, no offline reload on this origin"
     echo; echo "pwa-audit: stopped, the other checks need a secure origin"; exit 1 ;;
esac

# 2. app shell
index="$(curl "${curl_opts[@]}" "$origin/")"
[ "$(status /)" = 200 ] && pass "/ answers 200" || fail "/ does not answer 200"
no_cache /index.html
printf '%s' "$index" | grep -q 'rel="manifest"' && pass "index.html links the manifest" || fail "index.html has no <link rel=\"manifest\">"
asset="$(printf '%s' "$index" | grep -oE '/assets/[^"]+\.js' | head -1)"
if [ -n "$asset" ]; then
  value="$(header "$asset" cache-control)"
  printf '%s' "$value" | grep -qi immutable && pass "$asset is immutable" || fail "$asset must be Cache-Control immutable (got '${value:-none}')"
else
  fail "no /assets/*.js referenced by index.html"
fi

# 3. manifest and icons
no_cache /manifest.webmanifest
type="$(header /manifest.webmanifest content-type)"
printf '%s' "$type" | grep -qi 'application/manifest+json' && pass "manifest Content-Type: $type" || fail "manifest Content-Type must be application/manifest+json (got '${type:-none}')"
manifest="$(curl "${curl_opts[@]}" "$origin/manifest.webmanifest")"
icons="$(printf '%s' "$manifest" | python3 -I -c '
import json, sys
try:
    m = json.load(sys.stdin)
except ValueError:
    print("ERR manifest is not JSON"); sys.exit()
for key in ("id", "name", "short_name", "start_url", "scope", "theme_color", "background_color"):
    if not m.get(key):
        print("ERR manifest without " + key)
if m.get("display") not in ("standalone", "fullscreen", "minimal-ui"):
    print("ERR display must be standalone, fullscreen or minimal-ui")
icons = m.get("icons") or []
sizes = {s for i in icons for s in str(i.get("sizes", "")).split()}
for size in ("192x192", "512x512"):
    if size not in sizes:
        print("ERR no " + size + " icon")
if not any("maskable" in str(i.get("purpose", "")) for i in icons):
    print("ERR no maskable icon")
for i in icons:
    print("ICON " + i.get("src", ""))
')"
printf '%s\n' "$icons" | grep '^ERR' | sed 's/^ERR /manifest: /' | while read -r line; do echo "FAIL  $line"; done
errors="$(printf '%s\n' "$icons" | grep -c '^ERR')"
failures=$((failures + errors))
[ "$errors" = 0 ] && pass "manifest fields, 192/512 and maskable icons"
for src in $(printf '%s\n' "$icons" | sed -n 's/^ICON //p'); do
  case "$src" in /*) path="$src" ;; *) path="/$src" ;; esac
  code="$(status "$path")"; ctype="$(header "$path" content-type)"
  if [ "$code" = 200 ] && printf '%s' "$ctype" | grep -qi '^image/'; then pass "icon $path"; else fail "icon $path: $code ${ctype:-no type}"; fi
done

# 4. service worker
no_cache /sw.js
sw="$(curl "${curl_opts[@]}" "$origin/sw.js")"
ctype="$(header /sw.js content-type)"
printf '%s' "$ctype" | grep -qi javascript && pass "/sw.js Content-Type: $ctype" || fail "/sw.js must be served as JavaScript (got '${ctype:-none}'): an SPA fallback here breaks the install"
# heuristic on the built worker: each prefix written as a regexp (\/api) or a string ("/api")
for prefix in api ws admin static media healthz manuale; do
  if printf '%s' "$sw" | grep -qE "(\\\\/|\"/|'/)${prefix}([^A-Za-z0-9_-]|\$)"; then
    pass "sw.js names /$prefix (navigation denylist)"
  else
    fail "sw.js does not name /$prefix: the navigation denylist must exclude it"
  fi
done

# 5. build output
if [ -n "$dist" ]; then
  if grep -rqE 'VAPID_PRIVATE|BEGIN (EC )?PRIVATE KEY' "$dist"; then fail "the build contains a private key or its variable name"; else pass "no VAPID private key in $dist"; fi
  if [ -n "${OILMILL_VAPID_PRIVATE_KEY:-}" ] && grep -rqF "$OILMILL_VAPID_PRIVATE_KEY" "$dist"; then fail "the build contains OILMILL_VAPID_PRIVATE_KEY"; fi
fi

echo
[ "$failures" = 0 ] && { echo "pwa-audit: all checks passed"; exit 0; }
echo "pwa-audit: $failures check(s) failed"; exit 1
