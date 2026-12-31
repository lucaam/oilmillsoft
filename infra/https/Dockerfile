# Caddy for the HTTPS front of the production stack (infra/https/compose.yml), built with one
# DNS provider module for the Let's Encrypt DNS-01 challenge. The internal mode (local CA)
# needs no module but runs the same image.
# The two images are written whole (not from one ARG) so that Renovate pins each with its digest.
FROM caddy:2.11.9-builder@sha256:409a9e515de42fb07fda78ac23b0c37f75d6a039858c399cad3de5c1c97eeeeb AS build
# The DNS module, a Go module: OILMILL_CADDY_DNS_MODULE of .env, which compose.yml passes (empty
# when unset), or else the default here, the only one in the repository (Renovate updates it).
ARG CADDY_DNS_MODULE
RUN xcaddy build --with "${CADDY_DNS_MODULE:-github.com/caddy-dns/cloudflare@v0.2.4}"

FROM caddy:2.11.9@sha256:ba5419d52b77fc3e52d78418342ed27f009d9d36dbae790d12a5dfbbde1b4ab7
COPY --from=build /usr/bin/caddy /usr/bin/caddy
COPY Caddyfile mode-acme_dns.caddy mode-internal.caddy /etc/caddy/
# Non-root (uid 1000). Ports 80 and 443 through the file capability cap_net_bind_service of the
# binary, which the builder image sets as the official image does: compose keeps NET_BIND_SERVICE
# (cap_add) and drops every other capability. The user owns /data (certificates, local CA) and
# /config, so a new volume starts with its ownership; a volume of a root Caddy needs a chown once
# (docs/go-live.md §4). The check fails the build if the capability is lost.
RUN test "$(getcap /usr/bin/caddy)" = "/usr/bin/caddy cap_net_bind_service=ep" \
    && chown -R 1000:1000 /data /config \
    && chmod 0700 /data/caddy /config/caddy
USER 1000:1000
# The admin API (on 127.0.0.1 only, Caddy's default) answers while the server runs
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:2019/config/"]
