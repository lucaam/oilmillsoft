// Helpers of the customers specs (WP7 of fase-2-ux-offline.md). The seed reserves C0046-C0050
// for them (oilmill/seeding.py): fillers "Cliente E2E NN" without tax code, phone, mobile or
// e-mail. A test that changes one restores it in `finally` (withCustomer).
//   const customer = await customerApi(request).byNumber('C0046')
//   await withCustomer(request, 'C0046', { tax_code: 'RSSMRA80A01H501U', phone: '0801234567' }, async (customer) => { ... }, ['mobile'])
//   await showRow(page, 'C0046')             the row, searched by its number (the list pages)
//   await openEdit(page, 'C0046')            the flyout of the row's "Modifica"
//   const writes = recordWrites(page)        the API writes the page sends from now on
const { expect } = require('@playwright/test')
const { csrfHeaders, customerByNumber } = require('../authHelper')

// A valid Italian tax code that no seeded customer has (the seed's C0001 uses RSSMRA80A01H501U).
const TEST_TAX_CODE = 'BNCLCU80A01H501X'

function customerApi(request) {
  return {
    byNumber: (number) => customerByNumber(request, number),
    async get(id) {
      const response = await request.get(`/api/v1/customers/${id}/`)
      expect(response.ok(), `GET customer ${id}`).toBeTruthy()
      return response.json()
    },
    async patch(id, data) {
      const response = await request.patch(`/api/v1/customers/${id}/`, { data, headers: await csrfHeaders(request) })
      expect(response.ok(), `PATCH customer ${id}: ${await response.text()}`).toBeTruthy()
      return response.json()
    },
    async remove(id) {
      const response = await request.delete(`/api/v1/customers/${id}/`, { headers: await csrfHeaders(request) })
      expect([204, 404], `DELETE customer ${id}`).toContain(response.status())
    },
    async named(firstName) {
      const response = await request.get(`/api/v1/customers/?search=${encodeURIComponent(firstName)}&page_size=200`)
      expect(response.ok()).toBeTruthy()
      const data = await response.json()
      return (data.results ?? data).filter((customer) => customer.first_name === firstName)
    },
  }
}

// `setup` applied to the customer for the test; at the end the fields of `setup` and of
// `alsoRestore` are put back as the seed had them.
async function withCustomer(request, number, setup, fn, alsoRestore = []) {
  const api = customerApi(request)
  const original = await api.byNumber(number)
  const fields = [...new Set([...Object.keys(setup), ...alsoRestore])]
  const restore = Object.fromEntries(fields.map((field) => [field, original[field] ?? '']))
  try {
    const prepared = Object.keys(setup).length ? await api.patch(original.id, setup) : original
    return await fn(prepared)
  } finally {
    await api.patch(original.id, restore)
  }
}

const row = (page, number) => page.locator(`[data-test-subj="customer-row-${number}"]`)
const form = (page) => page.locator('[data-test-subj="customer-form"]')
const formField = (page, field) => form(page).locator(`[data-test-subj="customer-form-${field}"]`)

// The list pages by the window's height: the row of a customer is shown by searching its number
async function showRow(page, number) {
  await page.locator('[data-test-subj="data-table-search"]').fill(number)
  await expect(row(page, number)).toBeVisible()
  return row(page, number)
}

async function reloadShowing(page, number) {
  await page.reload()
  return showRow(page, number)
}

async function openEdit(page, number) {
  await showRow(page, number)
  await row(page, number).locator('[data-test-subj="customer-edit"]').click()
  await expect(form(page)).toBeVisible()
  return form(page)
}

// The API writes (POST, PATCH, PUT, DELETE) of the page from now on: [{ method, url, headers, body }]
function recordWrites(page) {
  const writes = []
  page.on('request', (request) => {
    if (!request.url().includes('/api/v1/') || ['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return
    writes.push({ method: request.method(), url: request.url(), headers: request.headers(), body: request.postDataJSON?.() ?? null })
  })
  return writes
}

module.exports = { TEST_TAX_CODE, customerApi, form, formField, openEdit, recordWrites, reloadShowing, row, showRow, withCustomer }
