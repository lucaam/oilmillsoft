# Caddy for the HTTPS front of the production stack (infra/https/compose.yml), built with one
# DNS provider module for the Let's Encrypt DNS-01 challenge. The internal mode (local CA)
# needs no module but runs the same image.
# The two images are written whole (not from one ARG) so that Renovate pins each with its digest.
FROM caddy:2.11.9-builder@sha256:409a9e515de42fb07fda78ac23b0c37f75d6a039858c399cad3de5c1c97eeeeb AS build
ARG CADDY_DNS_MODULE=github.com/caddy-dns/cloudflare@v0.2.4
RUN xcaddy build --with ${CADDY_DNS_MODULE}

FROM caddy:2.11.9@sha256:ba5419d52b77fc3e52d78418342ed27f009d9d36dbae790d12a5dfbbde1b4ab7
COPY --from=build /usr/bin/caddy /usr/bin/caddy
COPY Caddyfile mode-acme_dns.caddy mode-internal.caddy /etc/caddy/
