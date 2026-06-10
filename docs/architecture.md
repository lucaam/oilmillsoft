# Architecture (Django-First MVP)

## Stack

- Backend: Django 5 + Django REST Framework + Channels + Celery
- Database: PostgreSQL
- Realtime bus: Redis (channels layer + celery broker)
- Frontend: React + Vite (office/tablet/public)
- Ingestion: Python service for ACCDB, Excel, Extrim K54 logs

## Core Domain (Sprint 1)

- Customer: canonical registry after dedupe
- QueueTicket: customer arrival and queue position
- MillingBatch: active milling lifecycle and operator status
- AuditEvent: immutable operational history

## Realtime

- Event `customer.created` is pushed via WebSocket channel `customers`.
- Tablet subscribes for new arrivals without polling.
- Public view consumes only masked queue payloads.

## Security Baseline

- Roles: Admin, Office, Mill Operator, Public
- Strict separation between internal API and public read-only API
- Mandatory audit writes on queue and milling transitions

## Integration Roadmap

- Extrim K54 parser worker + dead-letter queue
- Legacy ACCDB/Excel bootstrap with reconciliation dashboard
- SIAN adapter through outbox + retry worker (stub transport in MVP)
