// F4 (docs/specs/fase-2-funzioni-competitor.md): the delivery receipt with QR and PIN, printed
// from the row action of a weighing (receipt-open) and its modal. Customers F2RIC<NN>; every
// weighing created here is deleted in afterAll (the receipt goes with it).
const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')
const { api } = require('./helpers/fase2')
const { openRowMenu } = require('./helpers/lists')
const { WEIGHINGS_PAGE, deleteWeighings, openManualWeighing, pickCustomer, row } = require('./helpers/weighings')

test.describe.configure({ mode: 'serial', timeout: 90_000 })

const created = []
let customer = null
let weighing = null

const receiptAnswer = (page, id) => page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/api/v1/weighings/${id}/receipt/`))

// The row's receipt action, in its ⋯ menu.
async function openReceipt(page, weighingId) {
  const line = row(page, weighingId)
  await expect(line).toBeVisible()
  await openRowMenu(line)
  await page.locator('[data-test-subj="receipt-open"]').first().click()
  const modal = page.locator('[data-test-subj="receipt-modal"]')
  await expect(modal).toBeVisible()
  return modal
}

// Print from the modal: the PDF answer, and the number and PIN the modal shows.
async function printFromModal(page, modal, id) {
  const answered = receiptAnswer(page, id)
  const popup = page.waitForEvent('popup', { timeout: 10_000 }).catch(() => null)
  await modal.locator('[data-test-subj="receipt-print"]').click()
  const response = await answered
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toContain('application/pdf')
  expect(response.headers()['cache-control']).toContain('no-store')
  const number = response.headers()['x-receipt-number']
  await expect(modal.locator('[data-test-subj="receipt-number"]')).toHaveAttribute('data-number', number)
  const opened = await popup
  await opened?.close()
  return { response, number, pin: response.headers()['x-receipt-pin'] ?? null }
}

async function showWeighings(page) {
  await page.goto(WEIGHINGS_PAGE)
  await page.locator('[data-test-subj="data-table-search"]').fill(customer.customer_number)
}

test.describe('Ricevuta di conferimento con QR e PIN', () => {
  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    try {
      const client = api(page)
      customer = await client.createCustomer('F2RIC')
      weighing = await client.createValidatedWeighing({ customer, grossKg: 410, occurredAt: new Date().toISOString() })
      created.push(weighing.id)
    } finally {
      await context.close()
    }
  })

  test.afterAll(async ({ browser }) => {
    const context = await browser.newContext()
    try {
      await deleteWeighings(context.request, created)
    } finally {
      await context.close()
    }
  })

  test('RIC-1: il mulettista stampa la copia cliente da 80 mm dalla riga: PDF, numero e PIN di 6 cifre', async ({ page }) => {
    await loginAs(page, 'forklift')
    await showWeighings(page)
    const modal = await openReceipt(page, weighing.id)
    await modal.locator('[data-test-subj="receipt-format-t80"]').click()
    await modal.locator('[data-test-subj="receipt-copy-customer"] label').click()

    const { number, pin } = await printFromModal(page, modal, weighing.id)

    expect(Number(number)).toBeGreaterThan(0)
    expect(pin).toMatch(/^\d{6}$/)
    await expect(modal.locator('[data-test-subj="receipt-pin-value"]')).toHaveText(pin)
    await expect(modal.locator('[data-test-subj="receipt-pin"]')).toContainText(/Ricevuta n\.|Receipt no\./)
    const status = await api(page).getJson(`/weighings/${weighing.id}/receipt/`)
    expect(String(status.number)).toBe(number)
    expect(status.pin_issued_at).toBeTruthy()
  })

  test('RIC-2: la ristampa mostra lo stesso numero e un PIN diverso', async ({ page }) => {
    await loginAs(page, 'forklift')
    await showWeighings(page)
    const modal = await openReceipt(page, weighing.id)
    const first = await printFromModal(page, modal, weighing.id)
    await expect(modal.locator('[data-test-subj="receipt-print"]')).toHaveText(/Ristampa|Reprint/)
    const second = await printFromModal(page, modal, weighing.id)

    expect(second.number).toBe(first.number)
    expect(second.pin).toMatch(/^\d{6}$/)
    expect(second.pin).not.toBe(first.pin) // one chance in a million to draw the same one
    await expect(modal.locator('[data-test-subj="receipt-pin-value"]')).toHaveText(second.pin)
    const status = await api(page).getJson(`/weighings/${weighing.id}/receipt/`)
    expect(String(status.number)).toBe(first.number)
    expect(status.print_count).toBeGreaterThanOrEqual(3) // RIC-1, then these two
  })

  test('RIC-3: la copia frantoio A4 non cambia il PIN', async ({ page }) => {
    await loginAs(page, 'office')
    const client = api(page)
    const before = await client.getJson(`/weighings/${weighing.id}/receipt/`)
    expect(before.pin_issued_at).toBeTruthy()

    await showWeighings(page)
    const modal = await openReceipt(page, weighing.id)
    await modal.locator('[data-test-subj="receipt-format-a4"]').click()
    await modal.locator('[data-test-subj="receipt-copy-mill"] label').click()
    const { response, number, pin } = await printFromModal(page, modal, weighing.id)

    expect(pin).toBeNull()
    expect(response.request().postDataJSON()).toMatchObject({ format: 'a4', copy: 'mill' })
    expect(number).toBe(String(before.number))
    await expect(modal.locator('[data-test-subj="receipt-pin-value"]')).toHaveCount(0)
    const after = await client.getJson(`/weighings/${weighing.id}/receipt/`)
    expect(after.pin_issued_at).toBe(before.pin_issued_at)
    expect(after.print_count).toBe(before.print_count + 1)
  })

  // A manual weighing from the page header, answered online: its id.
  async function createManual(page, grossKg) {
    const flyout = await openManualWeighing(page)
    await pickCustomer(page, flyout, customer.customer_number)
    await flyout.locator('[data-test-subj="manual-weighing-gross"]').fill(String(grossKg))
    const answered = page.waitForResponse((response) => response.url().includes('/api/v1/weighings/manual/') && response.request().method() === 'POST')
    await flyout.locator('[data-test-subj="manual-weighing-submit"]').click()
    const body = await (await answered).json()
    created.push(body.id)
    return body.id
  }

  // The provenance flyout opens first, by itself (F2); the receipt waits until it is closed.
  async function closeProvenanceFirst(page) {
    const provenance = page.locator('[data-test-subj="prov-flyout"]')
    await expect(provenance).toBeVisible()
    await expect(page.locator('[data-test-subj="receipt-toast-print"]')).toHaveCount(0)
    await expect(page.locator('[data-test-subj="receipt-modal"]')).toHaveCount(0)
    await provenance.locator('[data-test-subj="prov-cancel"]').click()
    await expect(provenance).toHaveCount(0)
  }

  test('RIC-4: dopo una pesata manuale, chiusa la provenienza, il toast "Stampa ricevuta" apre il modale', async ({ page }) => {
    await page.goto(WEIGHINGS_PAGE)
    await createManual(page, 120)
    await closeProvenanceFirst(page)

    await page.locator('[data-test-subj="receipt-toast-print"]').click()
    const modal = page.locator('[data-test-subj="receipt-modal"]')
    await expect(modal).toBeVisible()
    await expect(modal.locator('[data-test-subj="receipt-weighing"]')).toContainText(customer.customer_number)
    await modal.locator('[data-test-subj="receipt-close"]').click()
    await expect(modal).toHaveCount(0)
  })

  test('RIC-4b: con "apri da solo" il modale si apre dopo la provenienza, senza toast; la ricevuta è anche nel dettaglio', async ({ page }) => {
    // the device preference (receiptPrefs.js): format and auto-open only
    await page.addInitScript(() => window.localStorage.setItem('oilmill-receipt-prefs', JSON.stringify({ format: 't80', autoOpen: true })))
    await page.goto(WEIGHINGS_PAGE)
    const id = await createManual(page, 130)
    await closeProvenanceFirst(page)

    const modal = page.locator('[data-test-subj="receipt-modal"]')
    await expect(modal).toBeVisible()
    await expect(modal.locator('[data-test-subj="receipt-auto"]')).toHaveAttribute('aria-checked', 'true')
    await expect(page.locator('[data-test-subj="receipt-toast-print"]')).toHaveCount(0)
    await modal.locator('[data-test-subj="receipt-close"]').click()
    await expect(modal).toHaveCount(0)

    // the detail flyout offers the slot actions with their own subjects; the modal replaces it
    await page.locator('[data-test-subj="data-table-search"]').fill(customer.customer_number)
    await row(page, id).locator('[data-test-subj="weighing-open-details"]').click()
    const detail = page.locator('[data-test-subj="weighing-detail-flyout"]')
    await expect(detail).toBeVisible()
    await expect(detail.locator('[data-test-subj="prov-open"]')).toBeVisible()
    await detail.locator('[data-test-subj="receipt-open"]').click()
    await expect(modal).toBeVisible()
    await expect(detail).toHaveCount(0)
    const { number } = await printFromModal(page, modal, id)
    expect(Number(number)).toBeGreaterThan(0)
  })

  // OPS-A: a change of customer reissues the weighing's public link (public_link_reissued), so
  // the copy printed for the first customer carries a QR that no longer works
  test('RIC-6: cambiato il cliente di una pesata con la ricevuta stampata, il toast offre la ristampa', async ({ page }) => {
    const client = api(page)
    const other = await client.createCustomer('F2RIC')
    const first = await client.post('/weighings/manual/', {
      customer_id: customer.id, occurred_at: new Date().toISOString(), gross_kg: '210', movement_type: 1,
    })
    expect(first.ok(), `create manual weighing: HTTP ${first.status()}`).toBeTruthy()
    const { id } = await first.json()
    created.push(id)
    await client.printReceipt(id)

    await loginAs(page, 'office')
    await showWeighings(page)
    const line = row(page, id)
    await expect(line).toBeVisible()
    await openRowMenu(line)
    await page.locator('[data-test-subj="weighing-change-customer"]').first().click()
    const modal = page.locator('[data-test-subj="assign-customer-modal"]')
    await expect(modal).toBeVisible()
    await pickCustomer(page, modal, other.customer_number)
    const assigned = page.waitForResponse((response) => response.url().endsWith(`/api/v1/weighings/${id}/assign-customer/`))
    await modal.locator('[data-test-subj="weighing-assign-submit"]').click()
    const answer = await assigned
    expect(answer.status()).toBe(200)
    expect((await answer.json()).public_link_reissued).toBe(true)

    const toast = page.locator('[data-test-subj="toast"]').filter({ hasText: /Cliente cambiato|Customer changed/ })
    await expect(toast).toBeVisible()
    await toast.locator('[data-test-subj="receipt-reprint"]').click()
    const receipt = page.locator('[data-test-subj="receipt-modal"]')
    await expect(receipt).toBeVisible()
    await expect(receipt.locator('[data-test-subj="receipt-weighing"]')).toContainText(other.customer_number)
    await receipt.locator('[data-test-subj="receipt-close"]').click()
    await expect(receipt).toHaveCount(0)
  })

  test('RIC-5: tablet e viewer non stampano ricevute', async ({ page }) => {
    for (const role of ['tablet', 'viewer']) {
      await loginAs(page, role)
      const refused = await api(page).post(`/weighings/${weighing.id}/receipt/`, { format: 't80', copy: 'customer', lang: 'it' })
      expect(refused.status(), role).toBe(403)
    }
  })
})
