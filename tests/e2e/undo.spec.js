const { test, expect } = require('@playwright/test')
const { csrfHeaders, login } = require('./authHelper')
const { TEST_TAX_CODE, customerApi, form } = require('./helpers/customers')

// E1 of fase-2-ux-offline.md §4.2: the creation of a customer is undone from the single undo of
// the header. The deletion of a customer has no undo (owner decision UX-4): it recreated a
// different customer, with another id and without the fields it lost.

test.beforeEach(async ({ page }) => {
  await login(page)
  await page.goto('/customers')
  await expect(page.locator('[data-test-subj="customer-row-C0001"]')).toBeVisible()
})

test('E1: la creazione di un cliente si annulla dall\'header, anche dopo il reload', async ({ page }) => {
  const suffix = Date.now().toString().slice(-6)
  const firstName = `Undo${suffix}`
  const api = customerApi(page.request)
  const undoButton = page.locator('[data-test-subj="undo-button"]')
  try {
    await page.locator('[data-test-subj="customers-new"]').click()
    await page.locator('[data-test-subj="customer-form-last_name"]').fill('E2E')
    await page.locator('[data-test-subj="customer-form-first_name"]').fill(firstName)
    await page.locator('[data-test-subj="customer-form-tax_code"]').fill(TEST_TAX_CODE)
    await page.locator('[data-test-subj="customer-form-phone"]').fill('021234567')
    await page.locator('[data-test-subj="customer-form-street_name"]').fill('Garibaldi')
    await page.locator('[data-test-subj="customer-form-street_number"]').fill('12')
    await page.locator('[data-test-subj="customer-form-save"]').click()
    await expect(form(page)).toHaveCount(0)

    const created = page.locator('tbody tr', { hasText: firstName })
    await expect(created).toBeVisible()
    const [customer] = await api.named(firstName)
    await expect(undoButton).toBeEnabled()
    await expect(undoButton).toContainText(customer.customer_number)

    const deleted = page.waitForResponse((response) => response.request().method() === 'DELETE' && response.url().endsWith(`/api/v1/customers/${customer.id}/`))
    await undoButton.click()
    expect((await deleted).status()).toBe(204)
    await expect(created).toHaveCount(0)
    expect((await page.request.get(`/api/v1/customers/${customer.id}/`)).status()).toBe(404)

    await page.reload()
    await expect(page.locator('[data-test-subj="customer-row-C0001"]')).toBeVisible()
    await expect(page.locator('tbody tr', { hasText: firstName })).toHaveCount(0)
  } finally {
    for (const leftover of await api.named(firstName)) await api.remove(leftover.id)
  }
})

test('UX-4: eliminare un cliente chiede conferma con il focus su "Annulla" e non lascia nulla da annullare', async ({ page }) => {
  const suffix = Date.now().toString().slice(-6)
  const firstName = `Elimina${suffix}`
  const api = customerApi(page.request)
  const undoButton = page.locator('[data-test-subj="undo-button"]')
  const created = await page.request.post('/api/v1/customers/', {
    data: { first_name: firstName, last_name: 'E2E', tax_code: TEST_TAX_CODE, phone: '021234567', street_type: 'Via', street_name: 'Roma', street_number: '1', country_code: 'IT' },
    headers: await csrfHeaders(page.request),
  })
  expect(created.ok()).toBeTruthy()
  const customer = await created.json()
  try {
    await page.reload()
    const target = page.locator(`[data-test-subj="customer-row-${customer.customer_number}"]`)
    await expect(target).toBeVisible()
    await target.locator('[data-test-subj="customer-delete"]').click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(customer.customer_number)
    // Enter or a stray tap keeps the customer: the focus is on "Annulla"
    await expect(dialog.locator('[data-test-subj="confirmModalCancelButton"]')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    expect((await page.request.get(`/api/v1/customers/${customer.id}/`)).status()).toBe(200)

    await target.locator('[data-test-subj="customer-delete"]').click()
    const deleted = page.waitForResponse((response) => response.request().method() === 'DELETE' && response.url().endsWith(`/api/v1/customers/${customer.id}/`))
    await page.getByRole('dialog').locator('[data-test-subj="confirmModalConfirmButton"]').click()
    expect((await deleted).status()).toBe(204)
    await expect(target).toHaveCount(0)
    // nothing to undo: a "recreate" would give a different customer
    await expect(undoButton).toBeDisabled()
  } finally {
    for (const leftover of await api.named(firstName)) await api.remove(leftover.id)
  }
})
