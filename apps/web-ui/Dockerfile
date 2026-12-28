# Build context: repository root (npm workspace with a single root package-lock.json).
#   docker build -f apps/web-ui/Dockerfile --target dev .
FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web-ui/package.json apps/web-ui/package.json
RUN npm ci --workspace apps/web-ui --no-audit --no-fund

# Development server (source is bind-mounted by docker-compose.yml).
FROM deps AS dev
COPY apps/web-ui apps/web-ui
WORKDIR /app/apps/web-ui
EXPOSE 5176
CMD ["npx", "vite", "--host", "0.0.0.0", "--port", "5176"]

# Production bundle (served by the nginx stage of the production compose).
FROM deps AS build
COPY apps/web-ui apps/web-ui
RUN npm run --workspace apps/web-ui build

# The manuals (docs/manuale, a static Astro Starlight site): a standalone npm project with its
# own lockfile, outside the workspace, so it never changes the build of the UI. Its build
# fails on a broken internal link.
FROM node:24-slim AS docs
WORKDIR /docs
COPY docs/manuale/package.json docs/manuale/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY docs/manuale ./
RUN npm run build

# Production front end: the built bundle behind nginx, which also proxies the backend
# (/api, /ws, /admin), serves the collected static files, the uploads and the manuals (/manuale/).
FROM nginx:1.27-alpine AS prod
COPY apps/web-ui/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web-ui/dist /usr/share/nginx/html
COPY --from=docs /docs/dist /usr/share/nginx/html/manuale
EXPOSE 80
