// Data helpers of the by-products spec (ADM-6, docs/specs/amministrazione-sian-pacchetti.md §10.6):
// an article made through the API with a unique code (the stack may keep the articles of an
// earlier run), its "Sottoprodotto" item in the price list in force (the seed's "Listino E2E"),
// productions and sales, the reconciliation items of a sale. The item is deactivated and the
// policy restored in afterAll (restore()); articles, movements and sales are never deleted
// (immutable, voided), and the next run's seed wipes them.
//
//   const b = byproductsApi(page)                 // the page's session (one per test)
//   const product = await b.createProduct()       // as e2e.admin: NOCnnnnn, 20 kg, verified
//   await b.priceItem(product)                    // 3.5000 / 4.0000 at 22 %
//   await b.produce(product, 50)
//   test.afterAll(restoreByproducts)              // what any helper changed, as it was
const { expect } = require('@playwright/test')
const { apiAs } = require('../authHelper')
const { api } = require('./fase2')

const millDay = (offset = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86_400_000))
// "40.00" -> /40[.,]00/: an amount in either language
const amountPattern = (value) => new RegExp(String(value).replace('.', '[.,]'))
let sequence = Date.now() % 100000
const nextCode = (prefix = 'NOC') => {
  sequence += 1
  return `${prefix}${String(sequence).padStart(5, '0')}`
}
const NOTE = 'E2E: scheda tecnica del fornitore e parere del consulente ambientale'
// what the helpers of a spec changed (shared by the helpers of its tests, whose pages end with
// each test): the price items to deactivate and the policy value to restore
const created = { items: [], policy: null }

async function json(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

// as e2e.admin in a context of its own: articles, price list items and policies are the ADMINS'
async function asAdmin(fn) {
  const admin = await apiAs('admin')
  try {
    return await fn(api(admin.request))
  } finally {
    await admin.dispose()
  }
}

async function restorePolicy() {
  if (created.policy === null) return
  await asAdmin(async (admin) => {
    await json(await admin.patch('/admin-policy/byproducts/', { byproduct_unverified_sale: created.policy }), 'restore the policy')
  })
  created.policy = null
}

// afterAll: the items deactivated (a sale protects them from a deletion), the policy as it was
async function restoreByproducts() {
  await asAdmin(async (admin) => {
    for (const { listId, itemId } of created.items.splice(0)) {
      const response = await admin.patch(`/price-lists/${listId}/items/${itemId}/`, { is_active: false })
      expect([200, 404, 409], `deactivate item ${itemId}: ${await response.text()}`).toContain(response.status())
    }
  })
  await restorePolicy()
}

function byproductsApi(target) {
  const client = api(target)
  const self = {
    client,
    nextCode,
    async createProduct({ code = nextCode(), classification = 'by_product', weight = '20' } = {}) {
      return asAdmin(async (admin) => json(await admin.post('/byproducts/', {
        code, name: `Nocciolino sacco ${weight} kg`, unit_weight_kg: weight, kind: 'nocciolino',
        ...(classification !== 'unverified' ? { classification, classification_note: NOTE } : {}),
      }), `article ${code}`))
    },
    // the price list in force today; the spec needs it not frozen by closed charges
    async currentList() {
      const list = await client.getJson(`/price-lists/current/?date=${millDay()}`)
      expect(list.in_use, `the list in force (${list.name}) is frozen by closed charges`).toBe(false)
      return list
    },
    async priceItem(product, { member = '3.5000', nonMember = '4.0000', vatRate = '22.00' } = {}) {
      const list = await self.currentList()
      const item = await asAdmin(async (admin) => json(await admin.post(`/price-lists/${list.id}/items/`, {
        kind: 'by_product', code: product.code, name: product.name, unit: 'piece', price_member: member, price_non_member: nonMember,
        vat_rate: vatRate, by_product: product.id,
      }), `price item ${product.code}`))
      self.remember(list, item)
      return item
    },
    remember(list, item) {
      created.items.push({ listId: list.id, itemId: item.id })
    },
    async produce(product, units) {
      return json(await client.post(`/byproducts/${product.id}/movements/`, { kind: 'production', units }), `production of ${product.code}`)
    },
    async product(product) {
      const rows = await client.getJson('/byproducts/')
      const found = rows.find((row) => row.id === product.id)
      expect(found, `article ${product.code}`).toBeTruthy()
      return found
    },
    async sale(product, units, body = {}) {
      return json(await client.post('/byproducts/sales/', {
        lines: [{ product_id: product.id, units }], method: 'pos', document_pending_reason: 'E2E: documento commerciale da emettere',
        ...body,
      }), `sale of ${product.code}`)
    },
    async saleItems(sale) {
      const page = await client.getJson('/reconciliation/items/?code=SALE_WITHOUT_DOCUMENT&page_size=200')
      return page.results.filter((item) => item.sale?.id === sale.id)
    },
    // the policy of the articles not verified, restored by restore()
    async setUnverifiedPolicy(value) {
      await asAdmin(async (admin) => {
        const current = await admin.getJson('/admin-policy/byproducts/')
        if (created.policy === null) created.policy = current.byproduct_unverified_sale
        await json(await admin.patch('/admin-policy/byproducts/', { byproduct_unverified_sale: value }), 'by-products policy')
      })
    },
    restorePolicy,
  }
  return self
}

module.exports = { NOTE, amountPattern, byproductsApi, millDay, nextCode, restoreByproducts }
