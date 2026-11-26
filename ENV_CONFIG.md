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

The backend uses environment variables defined in `docker-compose.yml`:

- `OILMILL_SECRET_KEY`: Django secret key (change in production!)
- `OILMILL_DEBUG`: Enable debug mode (set to `false` in production)
- `OILMILL_ALLOWED_HOSTS`: Comma-separated list of allowed hosts
- `OILMILL_DATABASE_URL`: PostgreSQL connection string
- `OILMILL_REDIS_URL`: Redis connection string (Celery broker, channel layer, shared cache for throttling)

### Secrets and keys

- `OILMILL_SECRET_KEY`: required when `OILMILL_DEBUG` is off (the backend refuses to start with an empty or development key).
- `OILMILL_SECRET_KEY_FALLBACKS`: comma-separated previous keys, to rotate `OILMILL_SECRET_KEY` without logging everybody out.
- `OILMILL_SCALE_DEVICE_TOKEN`, `OILMILL_FORKLIFT_DEVICE_TOKEN`: keys of the scale reader and of the forklift daemon (at least 24 characters, e.g. `python -c "import secrets; print(secrets.token_urlsafe(32))"`). They are applied at startup by `manage.py ensure_device_tokens`; the devices send them as `Authorization: Device <key>`. The development defaults in `docker-compose.yml` are refused when `OILMILL_DEBUG` is off.
- `OILMILL_TEMPERATURE_DEVICE_TOKEN` (wave G, WG-Q): the key of the temperature probes of the millings, scope `temperature` only (no weighing source). They post `{readings: [{source_ref, line, point, measured_at, celsius, probe_ref?}]}` to `/api/v1/quality/temperature-readings/ingest/`; `(source, source_ref)` is idempotent. Empty: no probe.
- `OILMILL_PLANT_DEVICE_TOKEN` (wave H, WH-I, optional): the key of the plant gateway (OPC-UA or Modbus, read only), scope `plant` only (no weighing source). Its ingest endpoint is WH-I's; the gateway never receives writes from the backend. Empty: no gateway.

### Reverse proxy, hosts and public links

- `OILMILL_CSRF_TRUSTED_ORIGINS`: comma-separated browser origins (scheme + host + port) allowed to send authenticated writes and to open websockets.
- `OILMILL_CORS_ALLOWED_ORIGINS`: only if the UI is served from another origin.
- `OILMILL_NUM_PROXIES`: number of trusted reverse proxies that append the client IP to `X-Forwarded-For` (nginx in production = `1`). Default `0`: the header is ignored and `REMOTE_ADDR` is used, so a client cannot choose its own rate-limit bucket. Set it above 0 only when the backend port is not reachable directly (the development compose publishes 8010, so it keeps 0).
- `OILMILL_USE_X_FORWARDED_HOST`: trust the proxy's `X-Forwarded-Host` (needed for correct absolute links behind Vite or nginx).
- `OILMILL_SECURE_PROXY_SSL_HEADER`: trust `X-Forwarded-Proto: https` from the proxy (TLS terminated by nginx).
- `OILMILL_PUBLIC_BASE_URL`: public address used in QR codes and public links, e.g. `https://frantoio.example.it`.
- `OILMILL_SECURE_COOKIES`, `OILMILL_HSTS_SECONDS`: secure cookies and HSTS once the site is served over HTTPS.

### Login and public endpoints

- `OILMILL_THROTTLE_LOGIN` (default `10/min`): login attempts per client IP, for the API and the Django admin, logged-in sessions included.
- `OILMILL_LOGIN_MAX_FAILURES` (default `10`): wrong passwords per username *and client IP* in 15 minutes before the login refuses that username from that IP. Usernames are compared normalised (NFKC, case-insensitive).
- `OILMILL_LOGIN_MAX_FAILURES_TOTAL` (default `50`): wrong passwords per username from any IP in 15 minutes (distributed guessing). Anyone can deliberately keep an account locked this way: `python manage.py unlock_login <username>` clears it.
- `OILMILL_THROTTLE_PUBLIC_UNLOCK` (default `10/min`): attempts per client IP on the public name unlock (each public link also has its own lockout, stored in the database).
- `OILMILL_THROTTLE_PUBLIC_BOOKING` (default `10/hour`) and `OILMILL_THROTTLE_PUBLIC_BOOKING_READ` (default `120/min`): the online booking's requests and code resends, and its public reads, per client IP (wave H, WH-B; a contact also has at most 3 active bookings, and a code 5 attempts).
- `OILMILL_ENABLE_DEBUG_ENDPOINTS` (default `false`): installs the development tools (`apps/backend/oilmill_dev`: the Debug page's reset and seed endpoints, `manage.py seed_e2e`). Development and E2E stacks only: with `OILMILL_DEBUG` off the backend refuses to start with it, and the production image does not contain the app.
- `OILMILL_OIDC_ENABLED` (default `false`): SSO kill switch; while off every OIDC endpoint answers 404 (see "SSO (OIDC)" below).

### Production stack (`.env` of `docker-compose.prod.yml`)

The template is [.env.example](.env.example). Besides the variables above:
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`: the database (the backend's `OILMILL_DATABASE_URL` is built from them).
- `OILMILL_HTTP_PORT` (default `80`): the port nginx publishes.
- `OILMILL_SCALE_PORT` (default `9001`): TCP port of the scale reader, published with `--profile scale`.
- `OILMILL_SCALE_ALLOWED_IPS`: IPs allowed to connect to the scale reader in `tcp_listen` mode (comma-separated; `*` = any host). **Required with the scale:**
  - empty in production: every connection is refused;
  - empty in development: any host is accepted, with a warning.
- `OILMILL_FORKLIFT_LOG_DIR` (default `./data/forklift`): host folder with the Extrim K54 log (`extrim.log`), mounted read-only by the forklift daemon (`--profile forklift`).
- `OILMILL_VAPID_PUBLIC_KEY`, `OILMILL_VAPID_PRIVATE_KEY`, `OILMILL_VAPID_SUBJECT`: web push keys (optional).
- `OILMILL_LOG_LEVEL` (default `INFO`): level of the backend logs.
- `OILMILL_PROTECTED_FILE_MAX_BYTES` (default `10485760`, 10 MiB): the largest file of the protected archive (quality certificates, FatturaPA XML and SdI receipts, FIR and technical reports, HACCP attachments and documents). The archive accepts only PDF, PNG, JPEG, ZIP, P7M, XML, CSV and TXT, and only when the bytes match the extension. nginx refuses larger requests first (`client_max_body_size 11m` in `apps/web-ui/nginx/default.conf`): raising this limit means raising that one too.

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

Both backend and Redis services have health checks configured:

```bash
# Check backend health
curl http://localhost:8010/healthz

# Check Redis
redis-cli -h localhost ping
```

## Security Notes

1. **Production deployment**: Change `OILMILL_SECRET_KEY` to a secure random value
2. **Set `OILMILL_DEBUG=false`** in production environments
3. **Update `OILMILL_ALLOWED_HOSTS`** to your actual domain names (the default with debug off is `localhost,127.0.0.1,backend`; `backend` is the name the scale reader and the ingestion daemon use inside compose)
4. **Celery worker runs as non-root** (user ID 1000) for security
5. **Redis** runs with `noeviction` (it is the Celery broker: keys must never be dropped) and a 256MB limit

## Troubleshooting

### Frontend cannot connect to API
- Check that backend is running: `curl http://localhost:8010/healthz`
- Verify port 8010 is exposed and not blocked by firewall
- Check browser console for CORS errors

### WebSocket connection fails
- WebSocket protocol is auto-detected from API protocol
- For HTTP API: uses `ws://` protocol
- For HTTPS API: uses `wss://` protocol
