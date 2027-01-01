# Build context: repository root (npm workspace with a single root package-lock.json).
#   docker build -f apps/web-ui/Dockerfile --target dev .
FROM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web-ui/package.json apps/web-ui/package.json
RUN npm ci --workspace apps/web-ui --no-audit --no-fund

# Development server (source is bind-mounted by docker-compose.yml).
FROM deps AS dev
COPY apps/web-ui apps/web-ui
WORKDIR /app/apps/web-ui
EXPOSE 5176
# root, as docker-compose.yml runs the dev server on the bind-mounted sources: never in production
# nosemgrep: dockerfile.security.missing-user.missing-user
CMD ["npx", "vite", "--host", "0.0.0.0", "--port", "5176"]

# Production bundle (served by the nginx stage of the production compose).
FROM deps AS build
COPY apps/web-ui apps/web-ui
# The release (build-args of .github/workflows/release.yml), written into the bundle as
# import.meta.env.VITE_APP_* (src/lib/appVersion.js).
ARG OILMILL_VERSION=sviluppo
ARG OILMILL_COMMIT=
RUN VITE_APP_VERSION="$OILMILL_VERSION" VITE_APP_COMMIT="$OILMILL_COMMIT" \
    npm run --workspace apps/web-ui build

# The manuals (docs/manuale, a static Astro Starlight site): a standalone npm project with its
# own lockfile, outside the workspace, so it never changes the build of the UI. Its build
# fails on a broken internal link.
FROM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS docs
WORKDIR /docs
COPY docs/manuale/package.json docs/manuale/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY docs/manuale ./
RUN npm run build

# Production front end: the built bundle behind nginx, which also proxies the backend
# (/api, /ws, /admin), serves the collected static files, the uploads and the manuals (/manuale/).
# nginx runs as its own user (101) on 8080, master process included, in docker-compose.prod.yml
# as in the Helm chart: no port below 1024, no capability. nginx's mainline (an odd minor), the
# branch nginx recommends and Renovate moves to: no rule holds the image on the stable one.
FROM nginx:1.31-alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8 AS prod
# The image renders /etc/nginx/templates at start (envsubst): only the OILMILL_* variables, nginx's
# own $variables stay. OILMILL_NUM_PROXIES: 1 = nginx faces the browsers (docker-compose.prod.yml).
# OILMILL_BACKEND_UPSTREAM: the backend's host:port (the compose service; the Helm chart sets its own).
# OILMILL_LISTEN_PORT: nginx's port, above 1024 for a non-root user.
ENV NGINX_ENVSUBST_FILTER=^OILMILL_ \
    OILMILL_NUM_PROXIES=1 \
    OILMILL_BACKEND_UPSTREAM=backend:8010 \
    OILMILL_LISTEN_PORT=8080
COPY apps/web-ui/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY apps/web-ui/nginx/security-headers.conf apps/web-ui/nginx/proxy-headers.conf /etc/nginx/oilmill/
COPY apps/web-ui/nginx/templates/ /etc/nginx/templates/
COPY --from=build /app/apps/web-ui/dist /usr/share/nginx/html
COPY --from=docs /docs/dist /usr/share/nginx/html/manuale
# Non-root: no "user" directive (only a root master switches user), the pid file in /tmp, and
# nginx's user owns what it writes, the rendered templates (conf.d) and the temporary files of
# the requests (/var/cache/nginx). The Helm chart mounts emptyDirs on conf.d, /var/cache/nginx and
# /tmp (read-only root filesystem). The checks fail the build if a new nginx.conf drifts.
RUN sed -i -e '/^user[[:space:]]/d' -e 's|^pid[[:space:]].*|pid /tmp/nginx.pid;|' /etc/nginx/nginx.conf \
    && grep -qx 'pid /tmp/nginx.pid;' /etc/nginx/nginx.conf \
    && ! grep -q '^user[[:space:]]' /etc/nginx/nginx.conf \
    && chown -R 101:101 /etc/nginx/conf.d /var/cache/nginx
# The release in the labels of a local build too (release.yml writes its own over them).
ARG OILMILL_VERSION=sviluppo
ARG OILMILL_COMMIT=
LABEL org.opencontainers.image.version=${OILMILL_VERSION} \
      org.opencontainers.image.revision=${OILMILL_COMMIT}
# by its uid ("nginx"), which Kubernetes' runAsNonRoot can check
USER 101
EXPOSE 8080
# A static file, never /healthz (nginx passes it to the backend). The Helm chart has its own
# probes on the same kind of path (Kubernetes ignores HEALTHCHECK).
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
    CMD ["sh", "-c", "wget -q --spider \"http://127.0.0.1:${OILMILL_LISTEN_PORT}/\""]
