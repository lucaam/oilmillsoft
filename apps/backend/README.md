# Django Backend

Backend stack:

- Django + DRF for APIs and admin
- Channels for realtime customer events
- Celery for async workers
- PostgreSQL + Redis

## Quickstart

```bash
python -m venv .venv
source .venv/bin/activate
pip install -e .[dev]
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver 0.0.0.0:8000
```

## Realtime Test

1. Open WebSocket client on `ws://localhost:8000/ws/customers/`.
2. Create customer via `POST /api/v1/customers/`.
3. Receive `customer.created` event instantly.
