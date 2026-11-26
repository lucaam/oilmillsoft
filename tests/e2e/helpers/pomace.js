// Data helpers of the WG-S spec (pomace.spec.js; docs/specs/parere-ondata-g.md §2): the rules the
// spec changes (the pomace fields of the by-products section, the spreading section, the mill's
// legal data of the DDT) kept as they were and restored in afterAll; a company that receives the
// pomace (F2WGSD<nn>, with VAT number and SIAN subject code) and a milled partita (F2WGS<nn>)
// through the API. Movements, DDT, notices and events are immutable: the spec never deletes them
// and the next run's seed wipes them.
//
//   test.beforeAll(saveRules)
//   test.afterAll(restoreRules)
//   const w = pomaceApi(page)
//   const company = await w.company()
//   const ticket = await w.milledPartita()
const { expect } = require('@playwright/test')
const { apiAs } = require('../authHelper')
const { api } = require('./fase2')
const { MILL_DATA } = require('./bottling')

const POMACE_FIELDS = ['sian_pomace_percent', 'pomace_ownership_default', 'pomace_value_per_tonne']
const SPREADING_FIELDS = ['spreading_region', 'av_storage_warning_days']
const saved = { pomace: null, spreading: null, mill: null }

const millDay = (offset = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86_400_000))
// "400.00" -> /400[.,]00/: a quantity in either language
const amountPattern = (value) => new RegExp(String(value).replace('.', '[.,]'))
// the kg of `olives` at `percent` %, at the cent HALF_UP as the server computes them
const pomaceKg = (olives, percent) => {
  const cents = (value) => BigInt(String(value).replace('.', '').padEnd(String(value).split('.')[0].length + 2, '0'))
  const product = cents(olives) * cents(percent) // ten-thousandths × 100
  const rounded = (product + 5000n) / 10000n
  const text = rounded.toString().padStart(3, '0')
  return `${text.slice(0, -2)}.${text.slice(-2)}`
}

async function json(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

async function asAdmin(fn) {
  const admin = await apiAs('admin')
  try {
    return await fn(api(admin.request))
  } finally {
    await admin.dispose()
  }
}

// beforeAll: the rules as they were, and the mill's legal data for the DDT of the pomace
async function saveRules() {
  await asAdmin(async (admin) => {
    const byproducts = await admin.getJson('/admin-policy/byproducts/')
    saved.pomace = Object.fromEntries(POMACE_FIELDS.map((field) => [field, byproducts[field]]))
    const spreading = await admin.getJson('/admin-policy/spreading/')
    saved.spreading = Object.fromEntries(SPREADING_FIELDS.map((field) => [field, spreading[field]]))
    const settings = await admin.getJson('/app-settings/')
    saved.mill = Object.fromEntries(Object.keys(MILL_DATA).map((field) => [field, settings[field] ?? '']))
    await json(await admin.patch('/app-settings/', MILL_DATA), 'set the mill data')
    await json(await admin.patch('/admin-policy/spreading/', { spreading_region: '' }), 'spreading off')
  })
}

async function restoreRules() {
  await asAdmin(async (admin) => {
    if (saved.pomace) await json(await admin.patch('/admin-policy/byproducts/', saved.pomace), 'restore the pomace rules')
    if (saved.spreading) await json(await admin.patch('/admin-policy/spreading/', saved.spreading), 'restore the spreading rules')
    if (saved.mill) await json(await admin.patch('/app-settings/', saved.mill), 'restore the mill data')
  })
}

function pomaceApi(target) {
  const client = api(target)
  return {
    client,
    summary: () => client.getJson('/pomace/summary/'),
    movement: (id) => client.getJson(`/pomace/movements/${id}/`),
    // a company with VAT number and SIAN subject code: the counterparty of a G3
    async company() {
      // a company: its "ragione sociale" in full_name
      const customer = await client.createCustomer('F2WGSD', { first_name: '', last_name: '', full_name: 'Sansificio E2E s.r.l.',
        vat_number: '01234567897' })
      await json(await client.put(`/customers/${customer.id}/sian-subject/`, { sian_subject_code: 'E2ESIAN01' }), 'subject code')
      return customer
    },
    // a partita of 1000 kg gross milled and completed (the hooks record its pomace)
    async milledPartita() {
      const customer = await client.createCustomer('F2WGS')
      return client.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 1000, oilKg: '150.00' })
    },
  }
}

module.exports = { amountPattern, millDay, pomaceApi, pomaceKg, restoreRules, saveRules }
