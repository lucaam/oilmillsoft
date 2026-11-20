// Data helpers of the F6+ADM-2 specs (molenda.spec.js, stock.spec.js, tanks.spec.js;
// docs/specs/amministrazione-sian-pacchetti.md §4.6). Customers are F2MOL<nn>; the partite are
// the criteria's: 275 kg of a non-member, 41.25 L of oil (37.79 kg at 0.9160), priced by the
// seed's "Listino E2E" (molenda 10 %). Tank movements are immutable: specs never delete them,
// they use their own tanks (or the seed's S1 for a single partita) and leave the reversed ones.
//
//   const s = stockApi(page)                         // the page's session (admin by default)
//   const customer = await s.customer()              // a new F2MOLnn
//   const tank = await s.createTank({ capacity: '1000' })
//   await s.openingBalance({ tank, customer, kg: '500.00' })
const { expect } = require('@playwright/test')
const { apiAs } = require('../authHelper')
const { api } = require('./fase2')
const { queueApi, withAdminCapacity } = require('./queue')

const PREFIX = 'F2MOL'
// "37.79" -> /37[.,]79/: a quantity in either language
const kgPattern = (value) => new RegExp(String(value).replace('.', '[.,]'))

async function ok(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

function stockApi(pageOrRequest) {
  const client = api(pageOrRequest)
  const self = {
    client,

    customer: (fields = {}) => client.createCustomer(PREFIX, fields),

    async tankByCode(code) {
      const page = await client.getJson('/storage-tanks/?page_size=200')
      const tank = (page.results ?? page).find((item) => item.code === code)
      expect(tank, `tank ${code}`).toBeTruthy()
      return tank
    },

    async tank(id) {
      return client.getJson(`/storage-tanks/${id}/`)
    },

    // A tank of the spec (codes M<time>, unique per run), with a SIAN code when given.
    async createTank({ capacity = '1000', sianCode = '', name = 'Botte F2MOL' } = {}) {
      const code = `M${Date.now().toString().slice(-7)}${Math.floor(Math.random() * 10)}`
      return ok(await client.post('/storage-tanks/', { code, name, capacity_liters: capacity, sian_code: sianCode, status: 'available' }),
        `create tank ${code}`)
    },

    // An opening balance (policy stock_adjustment_roles: the admin by default).
    async openingBalance({ tank, customer = null, kg }) {
      return ok(await client.post('/stock/opening-balances/', {
        tank_id: tank.id, customer_id: customer ? customer.id : null, kg: String(kg), reason: 'Giacenza di avvio per il collaudo',
      }), 'opening balance')
    },

    async withdraw({ tank, customer, kg }) {
      return ok(await client.post('/stock/withdrawals/', { tank_id: tank.id, customer_id: customer.id, kg: String(kg) }), 'withdrawal')
    },

    // The kg of `customer` (null: the mill) in `tank`, from its owners.
    async ownerKg(tank, customer) {
      const current = await self.tank(tank.id)
      const owner = current.owners.find((item) => item.customer_id === (customer ? customer.id : null))
      return owner ? owner.kg : '0.00'
    },

    // A partita of `customer` milling now (75 kg of olives over the seed's capacity: the admin
    // raises it for the start and gives it back). Returns the ticket.
    async millingPartita(customer, kg = '275.00') {
      const office = await apiAs('office')
      try {
        const q = queueApi(office)
        const ticket = await q.manualPartita(customer.customer_number, kg)
        await withAdminCapacity(5, () => q.setStatus(ticket, 'milling'))
        return ticket
      } finally {
        await office.dispose()
      }
    },

    // A partita completed with 41.25 L, its oil in `tank` (T0B) when given, else returned (T0A).
    async completedPartita(customer, { tank = null, oilLiters = '41.25' } = {}) {
      const ticket = await self.millingPartita(customer)
      const destination = tank ? { destination: 't0b', tank_id: tank.id } : { destination: 't0a' }
      await ok(await client.post(`/queue-tickets/${ticket.id}/set-status/`, { status: 'completed', oil_liters: oilLiters, ...destination }),
        `complete partita ${ticket.id}`)
      return client.getJson(`/queue-tickets/${ticket.id}/`)
    },
  }
  return self
}

module.exports = { kgPattern, stockApi }
