// Data helpers of the credits and reconciliation specs (WP-PAG+ADM-5,
// docs/specs/amministrazione-sian-pacchetti.md §5.6): F2PAG and F2REC customers made through the
// API, a partita picked up without delivery (its provisional credit is the charges' total), a
// credit made overdue by an agreed due date, payments with their commercial document.
//
//   const c = creditsApi(page)
//   const { customer, ticket, credit } = await c.pickedUpPartita('F2PAG', { grossKg: 300 })
//   await c.makeOverdue(credit)                       // as e2e.admin, due yesterday
//   await c.pay(customer, '10.00', { method: 'pos' })  // with a new commercial document
const { expect } = require('@playwright/test')
const { apiAs } = require('../authHelper')
const { api } = require('./fase2')

const millDay = (offset = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86_400_000))
// "26.38" -> /26[.,]38/: an amount in either language
const amountPattern = (value) => new RegExp(String(value).replace('.', '[.,]'))
let documentNumber = Date.now() % 100000

async function json(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

function creditsApi(target) {
  const client = api(target)
  const self = {
    client,
    // a completed partita of `grossKg` (dated yesterday) picked up through the API: the credit
    // of the pickup without delivery
    async pickedUpPartita(prefix, { grossKg = 300, oilKg = '45.00', customer: existing } = {}) {
      const customer = existing ?? await client.createCustomer(prefix)
      const ticket = await client.createCompletedPartita({ customerNumber: customer.customer_number, grossKg, oilKg })
      await json(await client.post(`/queue-tickets/${ticket.id}/set-status/`, { status: 'collected' }), `pick up ${ticket.id}`)
      const credit = await self.creditOf(customer, ticket)
      return { customer, ticket, credit }
    },
    async creditOf(customer, ticket) {
      const account = await client.getJson(`/customers/${customer.id}/account/`)
      const credit = account.credits.find((item) => item.ticket_id === ticket.id)
      expect(credit, `credit of partita ${ticket.id}`).toBeTruthy()
      return credit
    },
    async account(customer) {
      return client.getJson(`/customers/${customer.id}/account/`)
    },
    // an agreed due date in the past (ADMINS): the credit is overdue
    async makeOverdue(credit, days = 3) {
      const admin = await apiAs('admin')
      try {
        await json(await admin.patch(`/api/v1/credits/${credit.id}/`, {
          due_date: millDay(-days), agreement_note: 'E2E: scadenza nel passato',
        }), `due date of credit ${credit.id}`)
      } finally {
        await admin.dispose()
      }
    },
    commercial() {
      documentNumber += 1
      return { kind: 'commercial', number: `E2E-${documentNumber}`, issued_on: millDay() }
    },
    async pay(customer, amount, { method = 'pos', ...extra } = {}) {
      const body = { customer_id: customer.id, amount: String(amount), method, ...extra }
      if (!('fiscal_document' in extra || 'fiscal_document_id' in extra || 'document_pending_reason' in extra)) {
        body.fiscal_document = self.commercial()
      }
      return json(await client.post('/payments/', body), `payment of ${customer.customer_number}`)
    },
    async items(query = '') {
      return client.getJson(`/reconciliation/items/?page_size=200${query ? `&${query}` : ''}`)
    },
    // review of wave E, C1: the delivery of a completed partita paid with the molenda on its
    // milling line (the list's molenda), into the seed's tank S2 ("T002"); every warning that asks
    // a confirmation is confirmed with a reason. Returns the delivery's answer ({settlement, ...}).
    async deliverWithMolenda(ticket) {
      const tanks = await client.getJson('/storage-tanks/?page_size=200')
      const tank = (tanks.results ?? tanks).find((item) => item.sian_code === 'S2' || item.code === 'T002')
      expect(tank, 'the seed tank S2').toBeTruthy()
      const path = `/queue-tickets/${ticket.id}/delivery/`
      const body = { payment_mode: 'oil', covered_line_ids: ['auto-0'], tank_id: tank.id }
      let response = await client.post(path, body)
      if (response.status() === 409) {
        const data = await response.json()
        expect(data.code, `${path}: ${JSON.stringify(data)}`).toBe('confirmation_required')
        const codes = (data.warnings || []).map((warning) => warning.code)
        response = await client.post(path, {
          ...body, acknowledge: codes, confirmations: codes.map((code) => ({ code, reason: 'Collaudo E2E della certificazione' })),
        })
      }
      return json(response, `delivery of ${ticket.id}`)
    },
  }
  return self
}

// The credits section of the administrative rules changed for `fn` (as e2e.admin) and put back
// afterwards: `fields` like { milling_certification_grace_days: 0 }.
async function withCreditsPolicy(fields, fn) {
  const admin = await apiAs('admin')
  const client = api(admin.request)
  const before = await client.getJson('/admin-policy/credits/')
  try {
    await json(await client.patch('/admin-policy/credits/', fields), 'credits policy')
    return await fn()
  } finally {
    const restore = Object.fromEntries(Object.keys(fields).map((field) => [field, before[field]]))
    await json(await client.patch('/admin-policy/credits/', restore), 'credits policy restored')
    await admin.dispose()
  }
}

// The office picking up a partita that leaves a balance confirms the warning (PAG-4): the specs
// of the queue that pick up as STAFF call this after `queue-action-collected`. A partita with
// nothing to pay shows no warning: the wait gives up without failing.
async function confirmPickup(page) {
  const modal = page.locator('[data-test-subj="pickup-open-balance-modal"]')
  await modal.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {})
  if (await modal.count()) {
    await modal.locator('[data-test-subj="confirmModalConfirmButton"]').click()
    await expect(modal).toHaveCount(0)
  }
}

module.exports = { amountPattern, confirmPickup, creditsApi, millDay, withCreditsPolicy }
