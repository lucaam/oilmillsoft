# Architecture (MVP)

## Stack

- Backend: FastAPI + SQLAlchemy + PostgreSQL + Redis
- Frontend: React + Vite (office, tablet, public queue)
- Ingestion: Python worker for Excel, ACCDB, forklift logs
- Infra: On-prem Docker Compose + reverse proxy allowlist rules

## Core Domain (first increment)

- Customer
- OliveDelivery
- QueueTicket
- MillingBatch
- OilLot
- Inventory
- EconomicEntry
- ForkliftEvent
- ImportJob
- AuditEvent

## Realtime Model

- Internal/tablet: WebSocket channel for queue and registration events
- Public queue: SSE or WebSocket in read-only mode with masked fields

## Security Baseline

- Role-based access: Admin, Office, Mill Operator, Public (anonymous)
- Strict public route allowlist via reverse proxy
- Audit trail on state transitions and data merges

## Future Extension Point

- SIAN outbox table + worker with retry policy
- Transport adapter starts as stub and can later be swapped to real transport
