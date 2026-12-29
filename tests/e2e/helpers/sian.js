// Data helpers of the ADM-4 spec (docs/specs/amministrazione-sian-pacchetti.md §9.6, E2E
// sian.spec.js): customers F2ADM4nn with a CUAA and a fascicolo (so that the subject and the
// fascicolo checks pass), partite milled T0A through the API (the hooks create their drafts),
// the lines of a partita, the `sian` policy changed and restored. Paths relative to /api/v1.
//
//   const adm4 = sianApi(page)                      // the page's session (admin by default)
//   const { customer, ticket, line } = await adm4.milledT0A({ oilKg: '48.00' })
//   await adm4.withPolicy({ sian_four_eyes: true }, async () => { ... })
//   const { customer, tank, ticket, line } = await adm4.pendingT0B()   // oil "in attesa" in a new tank
const { expect } = require('@playwright/test')
const { api } = require('./fase2')
const { stockApi } = require('./stock')

const PREFIX = 'F2ADM4'
// "48.00" -> /48(?:[.,]00)?/: a quantity in either language, as formatKg writes it (no trailing zeros)
const kgPattern = (value) => {
  const [whole, fraction = ''] = String(value).split('.')
  const trimmed = fraction.replace(/0+$/, '')
  return new RegExp(`${whole}${trimmed ? `[.,]${trimmed}` : ''}\\s?kg`)
}
// "2027-01-04" -> /^04\/01\/(2027|27)$/: a day as the UI shows it, in either language
const dayPattern = (iso) => {
  const [year, month, day] = iso.split('-')
  return new RegExp(`^${day}/${month}/(${year}|${year.slice(2)})$`)
}
// today and the days after it in the mill's time zone, as YYYY-MM-DD
const millDay = (offset = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86_400_000))
// a CUAA of 11 digits nobody else has (the format only is checked)
const uniqueCuaa = () => `9${String(Date.now()).slice(-8)}${String(Math.floor(Math.random() * 100)).padStart(2, '0')}`
const REASON = 'Verifica del collaudo del registro SIAN'

async function ok(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

function sianApi(pageOrRequest) {
  const client = api(pageOrRequest)
  const self = {
    client,

    // a new F2ADM4nn with its CUAA and the fascicolo present for the campaign
    async customer() {
      const customer = await client.createCustomer(PREFIX)
      await ok(await client.patch(`/customers/${customer.id}/compliance/`, { cuaa: uniqueCuaa(), fascicolo_status: 'present' }),
        `compliance profile of ${customer.customer_number}`)
      return customer
    },

    async lines(query) {
      return (await client.getJson(`/sian/operations/?${query}`)).results
    },

    async line(id) {
      return client.getJson(`/sian/operations/${id}/`)
    },

    // the T0A draft of a partita completed now with `oilKg` (the hooks create it at the completion)
    async milledT0A({ oilKg = '48.00', grossKg = 400, customer = null } = {}) {
      const owner = customer ?? await self.customer()
      const ticket = await client.createCompletedPartita({ customerNumber: owner.customer_number, grossKg, oilKg })
      const lines = await self.lines(`ticket_id=${ticket.id}`)
      expect(lines.map((item) => [item.code?.code, item.status]), `the drafts of partita ${ticket.id}`).toEqual([['T0A', 'draft']])
      return { customer: owner, ticket, line: lines[0] }
    },

    async policy() {
      return client.getJson('/admin-policy/sian/')
    },

    // `changes` for the time of `fn`, then the previous values back (also when `fn` fails)
    async withPolicy(changes, fn) {
      const before = await self.policy()
      const restore = Object.fromEntries(Object.keys(changes).map((key) => [key, before[key]]))
      await ok(await client.patch('/admin-policy/sian/', changes), 'PATCH the SIAN policy')
      try {
        return await fn(before)
      } finally {
        await ok(await client.patch('/admin-policy/sian/', restore), 'restore the SIAN policy')
      }
    },

    async edit(id, body) {
      return ok(await client.patch(`/sian/operations/${id}/`, { reason: REASON, ...body }), `PATCH line ${id}`)
    },

    // confirmed through the API, every warning of the lines acknowledged
    async confirm(ids) {
      const checks = await ok(await client.post('/sian/operations/check/', { ids }), 'check')
      const acknowledge = [...new Set(checks.results.flatMap((row) => (row.checks ?? []).filter((result) => !result.passed && result.severity === 'warn')
        .map((result) => result.code)))]
      return ok(await client.post('/sian/operations/confirm/', { ids, acknowledge }), 'confirm')
    },

    async discard(id, reason = 'Molitura di collaudo da non registrare') {
      return ok(await client.post(`/sian/operations/${id}/discard/`, { reason }), `discard line ${id}`)
    },

    async correctOil(ticket, oilKg, reason = 'Rilettura del contatore della centrifuga') {
      return ok(await client.post(`/milling-batches/${ticket.batch.id}/oil-corrections/`, { oil_kg: oilKg, reason }), `correct the oil of ${ticket.id}`)
    },

    async deadlines() {
      return client.getJson('/sian/deadlines/')
    },

    async items(customer) {
      return (await client.getJson(`/reconciliation/items/?customer_id=${customer.id}`)).results
    },

    // A tank of the spec (with its SIAN code) holding the oil of a partita of `customer` milled
    // T0B, "in attesa di classificazione": the T0B draft created by the hooks
    async pendingT0B({ customer = null, oilLiters = '41.25' } = {}) {
      const owner = customer ?? await self.customer()
      const stock = stockApi(pageOrRequest)
      const tank = await stock.createTank({ sianCode: `S${Date.now().toString().slice(-6)}`, name: 'Botte F2ADM4' })
      const ticket = await stock.completedPartita(owner, { tank, oilLiters })
      const lines = await self.lines(`ticket_id=${ticket.id}`)
      expect(lines.map((item) => [item.code?.code, item.status, item.category]), `the drafts of partita ${ticket.id}`).toEqual([['T0B', 'draft', 'pending']])
      return { customer: owner, tank, ticket, line: lines[0] }
    },

    // The milling of `ticket` moved to another destination (the hooks follow: a T0A sent gets its
    // cancellation, the T0B its draft)
    async changeDestination(ticket, body) {
      return ok(await client.put(`/milling-batches/${ticket.batch.id}/destination/`, body), `destination of batch ${ticket.batch.id}`)
    },

    async classifications(query = '') {
      return (await client.getJson(`/sian/classifications/?${query}`)).results
    },
  }
  return self
}

module.exports = { REASON, dayPattern, kgPattern, millDay, sianApi }
