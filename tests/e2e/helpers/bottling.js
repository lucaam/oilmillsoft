// Data helpers of the ADM-3 spec (bottling.spec.js; docs/specs/amministrazione-sian-pacchetti.md
// §8.6): customers F2ADM3<nn>, each with its own tank (codes A3<time>) and a deposit of 500.00 kg
// created through the API (an opening balance, policy stock_adjustment_roles: an administrator's
// session), the seeded 5 L can (LAT5, migration 0080), the requests and their TL. Movements,
// lots and DDT are immutable: the spec never deletes them, it leaves them on its own customers.
//
//   const b = bottlingApi(admin.request)               // an administrator's session
//   const { customer, tank } = await b.deposit('500.00')
//   const order = await b.order(customer, [['LAT5', 30]])
//   const { run } = await b.run(order, tank, '137.40', [['LAT5', 30]])
//   await b.withMillData(async () => { ... })          // the mill's legal data, restored after
const { expect } = require('@playwright/test')
const { api } = require('./fase2')

const PREFIX = 'F2ADM3'
const MILL_DATA = {
  legal_name: 'Frantoio E2E s.r.l.',
  registered_office: 'Via degli Ulivi 1, 70033 Corato (BA)',
  plant_address: 'Contrada Lama 7, 70033 Corato (BA)',
  vat_number: '01234567897',
  tax_code: '01234567897',
}
// "137.40" -> /137[.,]40/: a quantity in either language
const amountPattern = (value) => new RegExp(String(value).replace('.', '[.,]'))

async function ok(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

function bottlingApi(pageOrRequest) {
  const client = api(pageOrRequest)
  const formats = {}
  const self = {
    client,

    customer: () => client.createCustomer(PREFIX),

    async createTank() {
      const code = `A3${Date.now().toString().slice(-7)}${Math.floor(Math.random() * 10)}`
      return ok(await client.post('/storage-tanks/', { code, name: 'Botte F2ADM3', capacity_liters: '1000', sian_code: '', status: 'available' }),
        `create tank ${code}`)
    },

    // A new customer with `kg` in a new tank (an opening balance).
    async deposit(kg = '500.00') {
      const customer = await self.customer()
      const tank = await self.createTank()
      await ok(await client.post('/stock/opening-balances/', {
        tank_id: tank.id, customer_id: customer.id, kg: String(kg), reason: 'Giacenza di avvio per il collaudo',
      }), 'opening balance')
      return { customer, tank }
    },

    // A catalogue format by its code (the seeded ones: LAT5, LAT3, BOT100...).
    async format(code) {
      if (!formats[code]) {
        const list = await client.getJson('/packaging-formats/?page_size=200')
        formats[code] = (list.results ?? list).find((item) => item.code === code)
        expect(formats[code], `format ${code}`).toBeTruthy()
      }
      return formats[code]
    },

    // A request of `customer`: `lines` [[formatCode, quantity]].
    async order(customer, lines) {
      const body = { customer_id: customer.id, lines: [] }
      for (const [code, quantity] of lines) body.lines.push({ format_id: (await self.format(code)).id, quantity })
      return (await ok(await client.post('/bottling/orders/', body), 'create request')).order
    },

    // The TL of `order` from `tank`: `lines` [[formatCode, units]]; `options` more fields of
    // the body ({ labelled: false } for a TL1). The category is a code of oil_categories.py.
    async run(order, tank, kg, lines, options = {}) {
      const body = { tank_id: tank.id, bulk_kg: String(kg), category: 'evo', ...options, lines: [] }
      for (const [code, units] of lines) body.lines.push({ format_id: (await self.format(code)).id, units })
      return ok(await client.post(`/bottling/orders/${order.id}/runs/`, body), `TL of request ${order.id}`)
    },

    async statementBalance(customer) {
      return (await client.getJson(`/customers/${customer.id}/stock-statement/`)).balance_kg
    },

    // The mill's legal data (the sender of the DDT) for the duration of `fn`, then as they were.
    async withMillData(fn) {
      const stored = await client.getJson('/app-settings/')
      const restore = Object.fromEntries(Object.keys(MILL_DATA).map((field) => [field, stored[field] ?? '']))
      await ok(await client.patch('/app-settings/', MILL_DATA), 'set the mill data')
      try {
        return await fn()
      } finally {
        await ok(await client.patch('/app-settings/', restore), 'restore the mill data')
      }
    },
  }
  return self
}

module.exports = { MILL_DATA, amountPattern, bottlingApi }
