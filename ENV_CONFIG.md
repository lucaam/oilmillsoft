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

Each frontend app has a `.env` file with defaults:

```
VITE_API_HOST=localhost:8010
VITE_API_PROTO=http
VITE_WS_PROTO=ws
```

You can override these by creating `.env.local` or setting environment variables before running `npm run dev`.

### For Docker Compose

When running `docker compose up`:
- The frontend app automatically detects the backend via DNS (service name `backend:8000`)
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
- `OILMILL_ENABLE_DEBUG_ENDPOINTS` (default `false`): data reset and seed endpoints, development and E2E only.
- `OILMILL_OIDC_ENABLED` (default `false`): SSO kill switch; while off every OIDC endpoint answers 404.

### Optional OIDC / SSO configuration

To enable generic OAuth/OIDC login with providers such as Authentik or Authelia, set:

- `OILMILL_OIDC_ENABLED=true`
- `OILMILL_OIDC_PROVIDER_URL`: OpenID Connect discovery endpoint, e.g. `https://auth.example.com/.well-known/openid-configuration`
- `OILMILL_OIDC_CLIENT_ID`: OAuth client ID
- `OILMILL_OIDC_CLIENT_SECRET`: OAuth client secret
- `OILMILL_OIDC_CALLBACK_URL`: Redirect URI registered in the provider, e.g. `http://localhost:8010/api/v1/auth/oidc/callback/`
- `OILMILL_OIDC_LOGIN_REDIRECT_URL`: frontend URL to return to after login, default `/`
- `OILMILL_OIDC_GROUP_ATTRIBUTE`: claim name that contains group membership, default `groups`
- `OILMILL_OIDC_ROLE_MAP`: JSON mapping of provider groups to internal roles, for example:

```json
{"admin": ["admin", "administrators"], "office": ["office", "staff"], "tablet": ["tablet", "operators"], "viewer": ["viewer"]}
```

The provider groups are mapped to internal app roles, and the backend keeps those roles in `UserProfile` so permissions are preserved.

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
5. **Redis memory limits** set to 256MB max to prevent excessive memory usage

## Troubleshooting

### Frontend cannot connect to API
- Check that backend is running: `curl http://localhost:8010/healthz`
- Verify port 8010 is exposed and not blocked by firewall
- Check browser console for CORS errors

### WebSocket connection fails
- WebSocket protocol is auto-detected from API protocol
- For HTTP API: uses `ws://` protocol
- For HTTPS API: uses `wss://` protocol

### Daphne not found errors
These have been fixed in the latest Dockerfile. If you see these, ensure:
1. Rebuild the image: `docker compose build --no-cache backend`
2. All Python dependencies are installed: `pip install -e .` in backend directory
