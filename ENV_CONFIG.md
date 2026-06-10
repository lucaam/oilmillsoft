# Environment Configuration Guide

## Overview

The application now uses environment-driven configuration for API URLs instead of hardcoded values. This follows the 12-factor app methodology for better DevOps practices.

## Environment Variables

### For Frontend Applications

The frontend apps (office-web, tablet-web, public-queue-web) support these environment variables:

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
- Frontend apps automatically detect the backend via DNS (service name `backend:8000`)
- From the host machine, services are accessible on:
  - Backend API: `http://localhost:8010`
  - Office console: `http://localhost:5173`
  - Tablet view: `http://localhost:5174`
  - Public queue: `http://localhost:5175`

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
- `OILMILL_REDIS_URL`: Redis connection string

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
3. **Update `OILMILL_ALLOWED_HOSTS`** to your actual domain names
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
