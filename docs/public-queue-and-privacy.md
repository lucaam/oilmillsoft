Public Queue and Privacy

Overview
- `GET /api/v1/public-queue/` returns a privacy-friendly, masked snapshot of current queue tickets and timing estimates suitable for public displays.
- `GET /api/v1/public/links/<token>/` is the public page of a weighing (the target of its QR code): masked name, weights, queue position. The token is unguessable but not secret (the TV shows it to everybody); the old id-based URLs were enumerable and are gone.
- `POST /api/v1/public/links/<token>/unlock/` reveals the full customer name when the caller sends the customer's full date of birth (`{"birth_date": "YYYY-MM-DD"}`). The endpoint records an audit event `public.unlock` on success.

Security & Privacy considerations
- Do not expose PII by default: public endpoints return masked names and no contact details.
- The unlock endpoint is sensitive. Today:
  - a throttle per client IP (`OILMILL_THROTTLE_PUBLIC_UNLOCK`, default 10/min);
  - per link, every 5th wrong date locks it for an hour and 15 wrong dates disable the unlock until the office reissues the link (the counters are shared with the PIN of the customer portal);
  - every successful unlock writes a `public.unlock` audit event, kept for the audit retention (docs/go-live.md §5);
  - HTTPS with Caddy in front of nginx (docs/go-live.md §2).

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
- Backend views: `apps/backend/oilmill/views/profile_public.py` (`public_queue`, `public_link_detail`, `public_link_qr`, `public_link_unlock`)
- URLs: `apps/backend/config/urls.py` registers `public-queue/` and `public/links/<token>/` (with `qr/` and `unlock/`).

Suggested improvements
- Links already expire and can be revoked or reissued by the office; the receipt's PIN opens the customer portal.
