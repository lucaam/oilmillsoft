# Environment Configuration Guide

## Overview

The application now uses environment-driven configuration for API URLs instead of hardcoded values. This follows the 12-factor app methodology for better DevOps practices.

## Environment Variables

### For Frontend Applications

The frontend app `web-ui` supports these environment variables:

- **VITE_API_HOST**: API server host (default: `localhost:8010` in dev, or auto-detect in production)
- **VITE_API_PROTO**: Protocol for API (`http` or `https`, default: `http` in dev, auto-detected in prod)
- **VITE_WS_PROTO**: WebSocket protocol (`ws` or `wss`, default: `ws` in dev, auto-detected based on VITE_API_PROTO)

### Configuration Files

No `.env` file is needed. To override the defaults, create `apps/web-ui/.env.local` or set the variables before running `npm run dev`, for example:

```
VITE_API_HOST=http://localhost:8010
```

### For Docker Compose

When running `docker compose up`:
- The Vite dev server proxies `/api`, `/ws`, `/admin`, `/media` and `/healthz` to `http://backend:8010`, the backend service on the compose network. `VITE_API_HOST` changes the proxy target.
- From the host machine, services are accessible on:
  - Backend API: `http://localhost:8010`
  - Main web UI: `http://localhost:5176`

### Configuration at Runtime

The `config.js` module in each frontend app handles URL resolution dynamically:

1. **Development mode** (Vite): Uses `VITE_API_HOST` environment variable or defaults to `localhost:8010`
2. **Production mode**: Auto-detects from `window.location.hostname` and protocol

This allows the same build to work across different environments without rebuilding.

## Backend Configuration

The backend reads environment variables: in production from `.env` (the `env_file` of `docker-compose.prod.yml`, template [.env.example](.env.example)), in development from `docker-compose.yml`. A variable read by the settings and not listed here has a safe default.

- `OILMILL_SECRET_KEY`: Django secret key (change in production!)
- `OILMILL_DEBUG`: Enable debug mode (set to `false` in production)
- `OILMILL_ALLOWED_HOSTS`: Comma-separated list of allowed hosts
- `OILMILL_DATABASE_URL`: PostgreSQL connection string
- `OILMILL_REDIS_URL`: Redis connection string (Celery broker, channel layer, shared cache for throttling)

### Secrets and keys

- `OILMILL_SECRET_KEY`: required when `OILMILL_DEBUG` is off (the backend refuses to start with an empty or development key).
- `OILMILL_SECRET_KEY_FALLBACKS`: comma-separated previous keys, to rotate `OILMILL_SECRET_KEY` without logging everybody out.
- `OILMILL_SCALE_DEVICE_TOKEN`, `OILMILL_FORKLIFT_DEVICE_TOKEN`: keys of the scale reader and of the forklift daemon (at least 24 characters, e.g. `python -c "import secrets; print(secrets.token_urlsafe(32))"`). They are applied at startup by `manage.py ensure_device_tokens`; the devices send them as `Authorization: Device <key>`. The development defaults in `docker-compose.yml` are refused when `OILMILL_DEBUG` is off. **Empty or unset: the device is off**, its token is revoked at the next start (audited as `device.deactivated`, shown as off in the dashboard); a key set again re-enables it. A device switched off in the Django admin stays off whatever the variable.
- `OILMILL_TEMPERATURE_DEVICE_TOKEN` (wave G, WG-Q): the key of the temperature probes of the millings, scope `temperature` only (no weighing source). They post `{readings: [{source_ref, line, point, measured_at, celsius, probe_ref?}]}` to `/api/v1/quality/temperature-readings/ingest/`; `(source, source_ref)` is idempotent. Empty: no probe (revoked, as above).
- The plant gateway (wave H, WH-I: OPC-UA or Modbus, read only) is deferred and has no ingest endpoint: `ensure_device_tokens` issues no token for it, whatever `OILMILL_PLANT_DEVICE_TOKEN` says, and revokes one issued before.

### Reverse proxy, hosts and public links

- `OILMILL_CSRF_TRUSTED_ORIGINS`: comma-separated browser origins (scheme + host + port) allowed to send authenticated writes and to open websockets.
- `OILMILL_CORS_ALLOWED_ORIGINS`: only if the UI is served from another origin.
- `OILMILL_NUM_PROXIES`: number of trusted reverse proxies that append the client IP to `X-Forwarded-For`. Default of the backend `0`: the header is ignored and `REMOTE_ADDR` is used, so a client cannot choose its own rate-limit bucket. Set it above 0 only when the backend port is not reachable directly (the development compose publishes 8010, so it keeps 0). `docker-compose.prod.yml` sets `${OILMILL_NUM_PROXIES:-1}` for the backend **and for nginx**:
  - `1`: nginx alone faces the browsers; nginx sends its own scheme as `X-Forwarded-Proto` and never forwards a client's;
  - `2`: Caddy (`infra/https/compose.yml`) or another TLS proxy in front of nginx; nginx forwards the proxy's `X-Forwarded-Proto`. Only when nginx publishes no port to the browsers (docs/go-live.md §2).
- `OILMILL_BACKEND_UPSTREAM`, `OILMILL_LISTEN_PORT` (web image, nginx): the backend's `host:port` (default `backend:8010`, the compose service) and nginx's port (default `8080`: nginx runs as a non-root user, and `docker-compose.prod.yml` publishes it on `OILMILL_HTTP_PORT`). The Helm chart (`charts/oilmillsoft`, [docs/deploy/kubernetes.md](docs/deploy/kubernetes.md)) sets its backend Service and `web.containerPort`.
- `OILMILL_USE_X_FORWARDED_HOST`: trust the proxy's `X-Forwarded-Host` (needed for correct absolute links behind Vite or nginx).
- `OILMILL_SECURE_PROXY_SSL_HEADER`: trust `X-Forwarded-Proto: https` from the proxy (TLS terminated in front of nginx, by Caddy or another proxy).
- `OILMILL_ALLOWED_HOSTS`: the names the browsers use. `localhost`, `127.0.0.1`, `[::1]` and `backend` (the devices' address inside compose) are always added: the container healthcheck calls `http://127.0.0.1:8010/healthz`.
- `OILMILL_PUBLIC_BASE_URL`: public address used in QR codes and public links, e.g. `https://frantoio.example.it`.
- `OILMILL_SECURE_COOKIES`, `OILMILL_HSTS_SECONDS`: secure cookies and HSTS once the site is served over HTTPS.

### Login and public endpoints

- `OILMILL_THROTTLE_LOGIN` (default `10/min`): login attempts per client IP, for the API and the Django admin, logged-in sessions included.
- `OILMILL_LOGIN_MAX_FAILURES` (default `10`): wrong passwords per username *and client IP* in 15 minutes before the login refuses that username from that IP. Usernames are compared normalised (NFKC, case-insensitive).
- `OILMILL_LOGIN_MAX_FAILURES_TOTAL` (default `50`): wrong passwords per username from any IP in 15 minutes (distributed guessing). Anyone can deliberately keep an account locked this way: `python manage.py unlock_login <username>` clears it.
- `OILMILL_THROTTLE_PUBLIC_UNLOCK` (default `10/min`): attempts per client IP on the public name unlock (each public link also has its own lockout, stored in the database).
- `OILMILL_THROTTLE_PUBLIC_BOOKING` (default `10/hour`) and `OILMILL_THROTTLE_PUBLIC_BOOKING_READ` (default `120/min`): the online booking's requests and code resends, and its public reads, per client IP (a contact also has at most 3 active bookings, and a code 5 attempts).
- `OILMILL_THROTTLE_PUBLIC_READ` (default `120/min`): anonymous reads that have no limit of their own (TV and public queue, public links and their QR, app settings, ISTAT, portal), per client IP. The TV reads every 30 s, so one IP serves many screens; the client IP comes from `X-Forwarded-For` as counted by `OILMILL_NUM_PROXIES`.
- `OILMILL_ENABLE_DEBUG_ENDPOINTS` (default `false`): installs the development tools (`apps/backend/oilmill_dev`: the Debug page's reset and seed endpoints, `manage.py seed_e2e`). Development and E2E stacks only: with `OILMILL_DEBUG` off the backend refuses to start with it, and the production image does not contain the app.
- `OILMILL_OIDC_ENABLED` (default `false`): SSO kill switch; while off every OIDC endpoint answers 404 (see "SSO (OIDC)" below).

### Sessions, offline and outgoing data

- `OILMILL_SESSION_DAYS` (default `30`): how long a login lasts (cookie and database session). Shared tablets may want fewer.
- `OILMILL_LOGOUT_REDIRECT_URL` (default `/`): where the browser goes after a logout.
- `OILMILL_OFFLINE_MAX_AGE_HOURS` (default `48`): the oldest operation the offline outbox of a device may still send (the `occurred_at` of a queue move).
- `OILMILL_IDEMPOTENCY_TTL_HOURS` (default `72`): how long the server keeps the outcome of an `Idempotency-Key`, so a late retry finds it. It must be longer than `OILMILL_OFFLINE_MAX_AGE_HOURS`: the backend refuses to start otherwise (docs/architecture.md, "Contratto offline").
- `OILMILL_BOOKING_VERIFICATIONS_PER_DAY` (default `300`) and `OILMILL_BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY` (default `6`): verification codes the online booking may send in a local day, all contacts together and per contact; above either, the office confirms the booking.
- `OILMILL_ADDRESS_LOOKUP_ENABLED` (default `true`): the address suggestions of the customer form send what the office types to Nominatim (`nominatim.openstreetmap.org`, a third party). `false`: `GET /api/v1/address/suggestions/` answers `404 {"code": "address_lookup_disabled"}` whatever the query, nothing leaves the server, and the UI hides the suggestions.
- `OILMILL_OUTBOUND_MESSAGES_ENABLED` (default `true`): e-mails and SMS of the notices (partite and bookings) and web pushes. `false` on a restored copy or a test stack, whose database holds the real contacts and the real SMTP/SMS settings: a notice ends `failed`/`channel_disabled`, the push key is ignored, nothing is sent (docs/go-live.md §3).

### Production stack (`.env` of `docker-compose.prod.yml`)

The template is [.env.example](.env.example). Besides the variables above:
- `COMPOSE_FILE` (compose's own): the compose files, `docker-compose.prod.yml:infra/https/compose.yml` with HTTPS, `docker-compose.prod.yml` alone in plain HTTP. In `.env`, every `docker compose` command from the repository root and `scripts/backup.sh`, `restore.sh` use the same files; without it compose would take `docker-compose.yml`, the development stack.
- `COMPOSE_PROFILES` (compose's own): the devices, `scale` (scale reader) and `forklift` (forklift daemon), comma separated.
- `COMPOSE_PROJECT_NAME` (compose's own, default `oilmill`): another name for a test copy on the same server (docs/go-live.md §3).
- `OILMILL_ENV_FILE` (default `.env`): the env file the services load, when it is not `.env` (a test copy); also read by `scripts/backup.sh` and `restore.sh`. For a test copy set it in the shell **and** in the copy's own env file (docs/go-live.md §3): there it makes compose load the copy's file in hand-typed commands too, never the production `.env`.
- `OILMILL_IMAGE_TAG` (default `prod`): the tag of the built images (`oilmill-backend`, `oilmill-web`, `oilmill-ingestion`); a new tag per release keeps the previous images for a rollback.
- `OILMILL_LOG_MAX_SIZE` (default `10m`), `OILMILL_LOG_MAX_FILES` (default `5`): rotation of every container's log (json-file driver).
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`: the database (the backend's `OILMILL_DATABASE_URL` is built from them).
- `OILMILL_HTTP_PORT` (default `80`): the port nginx publishes.
- `OILMILL_SCALE_PORT` (default `9001`): the server port of the scale reader (profile `scale`), where the indicator connects in `tcp_listen` mode. Inside the container the reader always listens on 9001 (`SCALE_LISTEN_PORT`), whatever the TCP port of the settings page, which is the scale's own in `tcp_connect` mode.
- `OILMILL_SCALE_ALLOWED_IPS`: IPs allowed to connect to the scale reader in `tcp_listen` mode (comma-separated; `*` = any host). **Required with the scale:**
  - empty in production: every connection is refused;
  - empty in development: any host is accepted, with a warning.
- `OILMILL_SCALE_ZERO_BAND_KG` (default `2.0`): readings below this weight mean "platform empty" and re-arm the capture.
- `OILMILL_FORKLIFT_LOG_DIR` (default `./data/forklift`): host folder with the Extrim K54 log (`extrim.log`), mounted read-only by the forklift daemon (profile `forklift`).
- `OILMILL_VAPID_PUBLIC_KEY`, `OILMILL_VAPID_PRIVATE_KEY`, `OILMILL_VAPID_SUBJECT`: web push keys (optional).
- `OILMILL_LOG_LEVEL` (default `INFO`): level of the backend logs.
- Backups (`scripts/backup.sh`, from the shell or cron, not from `.env`): `OILMILL_BACKUP_PASSPHRASE_FILE` (required, the file with the gpg passphrase) and `OILMILL_BACKUP_KEEP_DAYS` (default `30`, `0` = keep every backup).
- `OILMILL_PROTECTED_FILE_MAX_BYTES` (default `10485760`, 10 MiB): the largest file of the protected archive (quality certificates, FatturaPA XML and SdI receipts, FIR and technical reports, HACCP attachments and documents). The archive accepts only PDF, PNG, JPEG, ZIP, P7M, XML, CSV and TXT, and only when the bytes match the extension. nginx refuses larger requests first (`client_max_body_size 11m` in `apps/web-ui/nginx/default.conf`): raising this limit means raising that one too.

### Device services

Set by `docker-compose.prod.yml`, not by `.env`; listed for a reader run by hand.
- Scale reader (`oilmill/socket_reader_service.py`): `BACKEND_URL` (default `http://backend:8010/api/v1`), `SCALE_DEVICE_TOKEN`, `SCALE_ALLOWED_IPS`, `SCALE_SPOOL_PATH`, `SCALE_DEAD_LETTER_PATH` (default `scale-rejected.jsonl` next to the spool), `SCALE_ZERO_BAND_KG`, `SCALE_LISTEN_PORT`. The transport and its parameters come from the settings page (`GET /api/v1/admin/scale-config/`); `SCALE_TRANSPORT`, `SCALE_HOST`, `SCALE_PORT`, `SCALE_LISTEN_HOST`, `SCALE_SERIAL_PORT`, `SCALE_BAUDRATE`, `SCALE_PARITY`, `SCALE_DATA_BITS` and `SCALE_STOP_BITS` are only the fallbacks of an empty value there, or of a backend unreachable at start.
- Forklift daemon (`services/ingestion`): `BACKEND_URL` (default `http://backend:8010`), `INGEST_DEVICE_TOKEN`, `FORKLIFT_LOG_PATH`, `INGEST_STATE_FILE` (its dead letter is `<name>.deadletter.jsonl` next to it), `INGEST_POLL_SECONDS` (default `2`), `INGEST_BATCH_SIZE` (default `100`).

### Development and E2E only

Never in production: `OILMILL_DEBUG=true`, `OILMILL_ENABLE_DEBUG_ENDPOINTS`, `OILMILL_ALLOW_SEED_WIPE` (`seed_e2e`), `OILMILL_SUPERUSER_USERNAME` and `OILMILL_SUPERUSER_PASSWORD` (`manage.py ensure_superuser`, used by the development and E2E stacks; production creates the first superuser from the login page or with `createsuperuser`), `OILMILL_OIDC_BACKCHANNEL_URL`.

### SSO (OIDC)

OpenID Connect, authorization code with PKCE (authlib). The provider-side setup, the development identity provider (Dex) and the security rules are in [dev/sso/README.md](dev/sso/README.md).

- `OILMILL_OIDC_ENABLED` (default `false`): the installation's kill switch. While off, every OIDC endpoint answers 404 and the login page hides the SSO button, whatever the stored settings say.
- The settings live in the database (Administration → SSO). With `OILMILL_OIDC_ISSUER` set, `manage.py configure_sso` (run at every backend start) writes them from these variables; unset optional ones take their defaults, and edits in the admin page last until the next start:
  - `OILMILL_OIDC_ISSUER`, `OILMILL_OIDC_CLIENT_ID`, `OILMILL_OIDC_CLIENT_SECRET` (required together);
  - `OILMILL_OIDC_CALLBACK_URL` (default: `/api/v1/auth/oidc/callback/` on the address in use);
  - `OILMILL_OIDC_SCOPES` (default `openid email profile groups`), `OILMILL_OIDC_GROUPS_CLAIM` (default `groups`);
  - `OILMILL_OIDC_ROLE_MAP` (JSON `{"office": ["oilmill-office"], ...}`), `OILMILL_OIDC_DEFAULT_ROLE` (empty = refused; `viewer`, `forklift`, `tablet` or `office`);
  - `OILMILL_OIDC_ALLOW_LOCAL_LOGIN`, `OILMILL_OIDC_AUTO_CREATE_USERS` (default `true`), `OILMILL_OIDC_LOGIN_REDIRECT_URL` (default `/`);
  - a wrong variable is logged as `SSO CONFIGURATION ERROR` and leaves the stored settings unchanged; the backend still starts (`configure_sso --strict` fails instead).
- `OILMILL_SSO_SESSION_HOURS` (default `12`): an SSO session ends this long after the login, activity or not, so a person disabled at the provider loses access within it.
- `OILMILL_OIDC_ALLOW_INSECURE_ISSUER` (default `false`): with debug off the provider must be `https` (loopback excepted), because over plain http anyone on the network can forge the tokens. `true` accepts a plain-http provider on a trusted LAN.
- `OILMILL_OIDC_BACKCHANNEL_URL`: development only; ignored with debug off (see the README).
- `OILMILL_OIDC_HTTP_TIMEOUT_SECONDS` (default `10`), `OILMILL_THROTTLE_SSO` (default `30/min`, SSO start and callback per client IP).

## Health Checks

Every service of `docker-compose.prod.yml` and of `infra/https/compose.yml` has a healthcheck: `docker compose ps` shows it (docs/go-live.md §5). The scale reader and the forklift daemon mark themselves alive in a file of `/tmp` (`oilmill.socket_reader_service.health_check`, `python -m ingestion.health`). The backend's `/healthz` is also served by nginx (`curl http://<host>/healthz`); in development the backend port is published (`curl http://localhost:8010/healthz`).

## Security Notes

1. **Production deployment**: Change `OILMILL_SECRET_KEY` to a secure random value
2. **Set `OILMILL_DEBUG=false`** in production environments
3. **Update `OILMILL_ALLOWED_HOSTS`** to your actual domain names (`localhost`, `127.0.0.1`, `[::1]` and `backend`, the name the scale reader and the ingestion daemon use inside compose, are always allowed)
4. **Non-root**: the backend, the worker, beat, the scale reader and the forklift daemon run as user ID 1000; nginx as user 101 on the container's port 8080, with no capability; Caddy (`infra/https`) as user 1000 with `NET_BIND_SERVICE` alone (ports 80 and 443)
5. **Redis** runs with `noeviction` (it is the Celery broker: keys must never be dropped) and a 256MB limit

## Troubleshooting

### Frontend cannot connect to API
- Check that backend is running: `docker compose ps` (production) or `curl http://localhost:8010/healthz` (development, port 8010 published)
- Check browser console for CORS errors

### WebSocket connection fails
- WebSocket protocol is auto-detected from API protocol
- For HTTP API: uses `ws://` protocol
- For HTTPS API: uses `wss://` protocol
