Public Queue and Privacy

Overview
- `GET /api/v1/public-queue/` returns a privacy-friendly, masked snapshot of current queue tickets and timing estimates suitable for public displays.
- `POST /api/v1/public-queue/unlock/` allows revealing the full customer name for a ticket after the caller provides a matching birth year. The endpoint records an audit event `public.unlock` on success.

Security & Privacy considerations
- Do not expose PII by default: public endpoints return masked names and no contact details.
- The `public_unlock` endpoint is sensitive; protect it in production by:
  - Enforcing HTTPS and reverse-proxy TLS termination (see `infra/reverse-proxy/nginx.public-queue.conf.example`).
  - Rate-limiting requests and adding CAPTCHA or extra verification for public forms to prevent brute-force guessing of birth years.
  - Logging and auditing: every successful unlock writes `public.unlock` audit event. Retain these logs for a limited period and review regularly.
  - Consider obfuscating the unlock link with an expiring token rather than exposing a simple ticket id parameter.

GDPR / Data retention
- Treat the unlock flow as a data disclosure event. Record minimal metadata (ticket_id, customer_number, timestamp, ip if available) and retain per your retention policy.
- Implement an administrative setting to configure audit retention days (AppConfiguration `audit_history_days`).
- Provide a way for customers to request deletion/redaction of log entries where feasible.

Deployment notes
- Add Nginx proxy route for the public queue UI (example in `infra/reverse-proxy/nginx.public-queue.conf.example`).
- If hosting the public UI separately, ensure it calls `GET /api/v1/public-queue/` and not internal, non-masked endpoints.
- Monitor traffic and consider a small CDN or caching layer for the public queue page to reduce load; set short TTLs to keep timings accurate.

Developer notes
- Frontend UI: `apps/web-ui/src/pages/PublicQueueViewPage.jsx`
- Backend views: `apps/backend/oilmill/views.py` (`public_queue`, `public_unlock`)
- URLs: `apps/backend/config/urls.py` register `public-queue/` and `public-queue/unlock/`.

Suggested improvements
- Use an expiring unlock token embedded in the QR code (server generates token tied to ticket id, expires in X minutes).
- Require a second factor (PIN shown on receipt) instead of birth year where higher privacy is required.
