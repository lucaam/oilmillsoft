"""Customers registered at the desk: POST /api/v1/customers/ as the staff account, with the
data of oilmill_sim.anagrafica (the server assigns the customer number). The log names the
customer by id and number only."""

from __future__ import annotations

import logging
from random import Random

from .anagrafica import GeneratedCustomer, lookup_filter, random_customer
from .api import Backend
from .runtime import PermanentError, Runtime

log = logging.getLogger("sim.customers")


def run(runtime: Runtime, rng: Random, backend: Backend | None, *, company_share: float, member_share: float,
        incomplete_share: float, min_interval: float, max_interval: float, count: int, dry_run: bool) -> int:
    log.info("clienti: aziende %.0f%%, soci %.0f%%, incompleti %.0f%%%s", company_share * 100, member_share * 100,
             incomplete_share * 100, " (dry run: nessun invio)" if dry_run else "")
    # Kept across retries: a backend outage resends the same customer. Once a POST went out its
    # answer may have been lost after the commit (backend restarting): look it up before
    # sending it again, or the database would hold it twice.
    pending: list[GeneratedCustomer] = []
    sent: list[bool] = [False]

    def perform() -> bool:
        if not pending:
            pending.append(random_customer(rng, company_share=company_share, member_share=member_share,
                                           incomplete_share=incomplete_share))
            sent[0] = False
        customer = pending[0]
        if dry_run:
            pending.clear()
            log.info("creerei un cliente: %s", customer.summary())
            return True
        created = None
        if sent[0]:
            found = backend.results("/api/v1/customers/", **lookup_filter(customer.payload))
            created = found[0] if found else None
        if created is None:
            sent[0] = True
            try:
                created = backend.post("/api/v1/customers/", customer.payload)
            except PermanentError:
                pending.clear()  # refused as it is: the next event is a new customer
                raise
        pending.clear()
        log.info("cliente creato: id %s, numero %s (%s)", created.get("id"), created.get("customer_number"),
                 customer.summary())
        return True

    return runtime.run_paced(perform, rng=rng, min_interval=min_interval, max_interval=max_interval, count=count,
                             what="nuovo cliente")
