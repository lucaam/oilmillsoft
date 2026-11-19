// Data helpers of the ADM-1 spec (docs/specs/amministrazione-sian-pacchetti.md §3.6, E2E
// compliance.spec.js): customers F2ADM1nn with a campaign profile, milled oil and a queued
// partita made through the API, the compliance policy changed and restored, the milling
// capacity raised for a start. Paths relative to /api/v1.
//
//   const adm1 = complianceApi(admin.request)
//   const { customer, ticket } = await adm1.p09Customer()      // 300 kg loaded, 500 kg queued at 18 %
//   await adm1.withPolicy({ self_use_policy: 'block' }, async () => { ... })
const { expect } = require('@playwright/test')
const { apiAs } = require('../authHelper')
const { api } = require('./fase2')

async function json(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

function complianceApi(target) {
  const client = api(target)
  const self = {
    client,
    async profile(customerId, body) {
      return json(await client.patch(`/customers/${customerId}/compliance/`, body), `PATCH compliance of ${customerId}`)
    },
    async compliance(customerId) {
      return client.getJson(`/customers/${customerId}/compliance/`)
    },
    async policy() {
      return client.getJson('/admin-policy/compliance/')
    },
    async setPolicy(body) {
      return json(await client.patch('/admin-policy/compliance/', body), 'PATCH the compliance policy')
    },
    // `changes` for the time of `fn`, then the previous values back (also when `fn` fails).
    async withPolicy(changes, fn) {
      const before = await self.policy()
      const restore = Object.fromEntries(Object.keys(changes).map((key) => [key, before[key]]))
      await self.setPolicy(changes)
      try {
        return await fn()
      } finally {
        await self.setPolicy(restore)
      }
    },
    // ADM1-P09: no fascicolo, 300.00 kg of oil loaded at this mill (a partita completed with it,
    // its fascicolo set "present" only while it is milled), and a partita of 500.00 kg queued
    // with the customer's prudent yield 18.00 %: forecast 90.00, total 390.00 kg.
    async p09Customer() {
      const customer = await client.createCustomer('F2ADM1')
      await self.profile(customer.id, { oil_destination: 'self_use', fascicolo_status: 'present' })
      const milled = await client.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 1000, oilKg: '300.00' })
      await self.profile(customer.id, { fascicolo_status: 'absent', forecast_yield_percent: '18.00' })
      const ticket = await json(await client.post('/queue-tickets/enqueue-customer/', { customer_id: customer.id, olives_kg: '500.00' }),
        `enqueue ${customer.customer_number}`)
      return { customer, milled, ticket }
    },
    // A completed partita of a new customer with its oil in litres (the correction's case).
    async completedPartita(oilLiters = '41.25') {
      const customer = await client.createCustomer('F2ADM1')
      await self.profile(customer.id, { oil_destination: 'self_use', fascicolo_status: 'present' })
      const ticket = await client.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 275, oilLiters })
      return { customer, ticket }
    },
    async pendingCorrections(batchId) {
      const page = await client.getJson(`/oil-corrections/?batch_id=${batchId}&status=pending`)
      return page.results ?? page
    },
    // Best effort: a pending correction withdrawn (by an administrator), a queued partita removed.
    async cleanUp({ batchId, ticketId } = {}) {
      if (batchId) {
        for (const correction of await self.pendingCorrections(batchId)) {
          await client.post(`/oil-corrections/${correction.id}/cancel/`, {})
        }
      }
      if (ticketId) {
        const response = await client.get(`/queue-tickets/${ticketId}/`)
        if (response.ok()) {
          const ticket = await response.json()
          if (ticket.status === 'milling') await client.post(`/queue-tickets/${ticketId}/set-status/`, { status: 'queued' })
          if (['registered', 'accepted', 'queued', 'milling'].includes(ticket.status)) await client.post(`/queue-tickets/${ticketId}/remove/`, {})
        }
      }
    },
  }
  return self
}

// As e2e.admin from a context of its own, whatever the page's role.
async function withAdmin(fn) {
  const admin = await apiAs('admin')
  try {
    return await fn(complianceApi(admin.request), admin)
  } finally {
    await admin.dispose()
  }
}

// The milling capacity raised so that one more partita may start (the seed keeps one milling),
// restored afterwards.
async function withFreeSlot(fn) {
  return withAdmin(async (adm1) => {
    const settings = await adm1.client.getJson('/app-settings/')
    const active = await adm1.client.getJson('/queue-tickets/?scope=active')
    const milling = (active.results ?? active).filter((item) => item.status === 'milling').length
    await json(await adm1.client.patch('/app-settings/', { milling_capacity: Math.max(settings.milling_capacity, milling + 1) }), 'raise the capacity')
    try {
      return await fn()
    } finally {
      await json(await adm1.client.patch('/app-settings/', { milling_capacity: settings.milling_capacity }), 'restore the capacity')
    }
  })
}

module.exports = { complianceApi, withAdmin, withFreeSlot }
