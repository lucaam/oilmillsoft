// Helpers of the weighings specs (docs/specs/fase-2-ux-offline.md §4.2 B, C, E5, I7-I9; WP6).
// Data reserved to WP6 by the seed (seeding.py): customers C0041-C0045 and the weighings without
// a customer e2e-W9 ... e2e-W12. Specs restore what they change in `finally`.
//   const w9 = await weighingByRef(page.request, 'e2e-W9')
//   const mine = await weighingsOf(page.request, 'C0041')
//   await pickCustomer(page, flyout, 'C0041')
//   await resetWeighing(request, w9.id)            // back to "without customer, not validated"
//   await closeCreationFollowUps(page)             // after a manual weighing: provenance, receipt
const { expect } = require('@playwright/test')
const { csrfHeaders } = require('../authHelper')

const API = '/api/v1'

// The weighings page on the week, not on its default "today": the seed's weighings of "today" stay
// in view even when a run crosses midnight, and the weighings a spec creates are the newest anyway.
// The spec of the period itself opens the default.
const WEIGHINGS_PAGE = '/weighings?period=week'

async function json(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

// A seeded weighing by its source_ref (e2e-W9): the search is "contains", e2e-W1 matches W10.
async function weighingByRef(request, ref) {
  const page = await json(await request.get(`${API}/weighings/?search=${encodeURIComponent(ref)}&page_size=200`), `search ${ref}`)
  const weighing = (page.results ?? page).find((item) => item.source_ref === ref)
  expect(weighing, `weighing ${ref}`).toBeTruthy()
  return weighing
}

async function weighingById(request, id) {
  return json(await request.get(`${API}/weighings/${id}/`), `GET weighing ${id}`)
}

// Every weighing of a customer (newest first).
async function weighingsOf(request, customerNumber) {
  const page = await json(await request.get(`${API}/weighings/?customer__customer_number=${encodeURIComponent(customerNumber)}&page_size=200`), `weighings of ${customerNumber}`)
  return page.results ?? page
}

async function customerByNumber(request, customerNumber) {
  const page = await json(await request.get(`${API}/customers/?search=${encodeURIComponent(customerNumber)}&page_size=200`), `customer ${customerNumber}`)
  const customer = (page.results ?? page).find((item) => item.customer_number === customerNumber)
  expect(customer, `customer ${customerNumber}`).toBeTruthy()
  return customer
}

async function post(request, path, data) {
  return request.post(`${API}${path}`, { ...(data === undefined ? {} : { data }), headers: await csrfHeaders(request) })
}

async function patch(request, path, data) {
  return request.patch(`${API}${path}`, { data, headers: await csrfHeaders(request) })
}

async function remove(request, path) {
  return request.delete(`${API}${path}`, { headers: await csrfHeaders(request) })
}

// A seeded weighing back to "without customer, not validated" (an administrator's session).
async function resetWeighing(request, id) {
  const current = await weighingById(request, id)
  if (current.is_validated) await json(await post(request, `/weighings/${id}/invalidate/`), `invalidate ${id}`)
  if (current.customer) await json(await patch(request, `/weighings/${id}/`, { customer_id: null }), `unassign ${id}`)
}

async function assignCustomer(request, weighingId, customerId) {
  return json(await post(request, `/weighings/${weighingId}/assign-customer/`, { customer_id: customerId }), `assign ${weighingId}`)
}

// Deletes the weighings a test created (an administrator's session: validated ones too).
async function deleteWeighings(request, ids) {
  for (const id of ids) {
    const response = await remove(request, `/weighings/${id}/`)
    expect([204, 404], `delete weighing ${id}`).toContain(response.status())
  }
}

// The manual weighing flyout, opened from the page header.
async function openManualWeighing(page) {
  await page.locator('[data-test-subj="manual-weighing-open"]').click()
  const flyout = page.locator('[data-test-subj="manual-weighing-flyout"]')
  await expect(flyout).toBeVisible()
  return flyout
}

// A customer in a picker, searched by number: EUI's CustomerComboBox (the subject on its
// wrapper, the input a combobox) or the shared CustomerPicker (the subject on its input).
async function pickCustomer(page, container, customerNumber, { picker } = {}) {
  const box = picker
    ? container.locator(`[data-test-subj="${picker}"]`).getByRole('combobox').or(container.locator(`input[data-test-subj="${picker}"]`)).first()
    : container.getByRole('combobox').or(container.locator('input[aria-haspopup="listbox"]')).first()
  await box.fill(customerNumber)
  // option names include search-highlight markers, so match on the customer code
  await page.getByRole('listbox').getByRole('option', { name: new RegExp(customerNumber) }).click()
}

const row = (page, subject) => page.locator(`[data-test-subj="weighing-row-${subject}"]`)

// What follows a manual weighing answered online (docs/specs/fase-2-funzioni-competitor.md
// §4 F2 and F4 UI), one after the other: the provenance flyout opens by itself, and once it is
// closed the receipt is offered (a toast with "Print receipt", or the modal straight away when
// `receipt-auto` is on). Closes both without saving or printing, for a spec that goes on with
// the row. Every intake role (forklift, office, admin, superuser) gets both.
async function closeCreationFollowUps(page) {
  const provenance = page.locator('[data-test-subj="prov-flyout"]')
  await expect(provenance, 'the provenance flyout opens after a manual weighing').toBeVisible()
  await provenance.locator('[data-test-subj="prov-cancel"]').click()
  await expect(provenance).toHaveCount(0)

  const modal = page.locator('[data-test-subj="receipt-modal"]')
  const print = page.locator('[data-test-subj="receipt-toast-print"]')
  await expect(modal.or(print), 'then the receipt is offered').toBeVisible()
  if (await modal.isVisible()) {
    await modal.locator('[data-test-subj="receipt-close"]').click()
    await expect(modal).toHaveCount(0)
  } else {
    await page.locator('[data-test-subj="toast"]', { has: print }).locator('[data-test-subj="toast-close"]').click()
    await expect(print).toHaveCount(0)
  }
}

// measured until it holds (a layout switch can replace the element between check and measure)
async function expectTouchTarget(locator, what) {
  await expect(locator, what).toBeVisible()
  await expect.poll(async () => {
    const box = await locator.boundingBox()
    return box ? Math.min(box.height, box.width) : 0
  }, { message: `${what}: at least 48×48 px` }).toBeGreaterThanOrEqual(48)
}

module.exports = {
  WEIGHINGS_PAGE,
  assignCustomer,
  closeCreationFollowUps,
  customerByNumber,
  deleteWeighings,
  expectTouchTarget,
  openManualWeighing,
  patch,
  pickCustomer,
  post,
  resetWeighing,
  row,
  weighingById,
  weighingByRef,
  weighingsOf,
}
