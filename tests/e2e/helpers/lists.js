// Helpers of the list specs (tanks, revenue, users, tablet customers, audit, dashboard). Data is
// created through the API for the customers reserved to these specs (C0051-C0055) and removed in
// `finally`.
const { expect } = require('@playwright/test')
const { csrfHeaders, customerByNumber } = require('../authHelper')

async function okJson(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

// A manual weighing of `netKg` for the customer, validated (billed): it counts in the revenue
// and on the dashboard. `request` is any APIRequestContext with a staff session.
async function validatedWeighing(request, customerNumber, netKg, occurredAt = new Date().toISOString()) {
  const customer = await customerByNumber(request, customerNumber)
  const created = await okJson(await request.post('/api/v1/weighings/manual/', {
    data: { customer_id: customer.id, occurred_at: occurredAt, net_kg: netKg, movement_type: 1 },
    headers: await csrfHeaders(request),
  }), `manual weighing for ${customerNumber}`)
  await okJson(await request.post(`/api/v1/weighings/${created.id}/validate/`, { headers: await csrfHeaders(request) }), `validate ${created.id}`)
  return { ...created, customer }
}

// Deleting a validated weighing takes an administrator: pass the superuser's page.request.
async function deleteWeighing(request, id) {
  if (!id) return
  const response = await request.delete(`/api/v1/weighings/${id}/`, { headers: await csrfHeaders(request) })
  expect([204, 404], `delete weighing ${id}`).toContain(response.status())
}

// The ⋯ menu of a row of the shared DataTable.
async function openRowMenu(row) {
  await row.locator('[data-test-subj="data-table-row-menu"]').first().click()
}

// The single "Annulla ultima azione" of the header (desktop: one click undoes).
async function undoLast(page) {
  const undo = page.locator('[data-test-subj="undo-button"]')
  await expect(undo).toBeEnabled()
  const done = page.waitForResponse((response) => response.request().method() !== 'GET' && response.url().includes('/api/v1/'))
  await undo.click()
  return done
}

async function expectNoHorizontalScroll(page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }))
  expect(scrollWidth, 'page scrolls sideways').toBeLessThanOrEqual(innerWidth)
}

// Closes the toasts on screen: stacked at the bottom right they sit over the last columns of a
// table (the row actions), and Playwright refuses a click they intercept. A closed toast fades
// out for a moment (a second click may hit it) and a new one may arrive: retried until none.
async function dismissToasts(page) {
  const close = page.locator('[data-test-subj="toast"] [data-test-subj="toast-close"]')
  await expect(async () => {
    if (await close.count() > 0) await close.first().click({ timeout: 2_000 })
    await expect(close).toHaveCount(0, { timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
}

// Shows columns a DataTable hides by default, from its column chooser (`keys`: the fields).
async function showColumns(table, keys) {
  await table.locator('[data-test-subj="data-table-columns"]').click()
  for (const key of keys) await table.page().locator(`[data-test-subj="data-table-column-${key}"]`).check()
  await table.page().keyboard.press('Escape')
}

module.exports = { deleteWeighing, dismissToasts, expectNoHorizontalScroll, okJson, openRowMenu, showColumns, undoLast, validatedWeighing }
