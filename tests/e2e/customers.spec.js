const { test, expect, request } = require('@playwright/test');
const { SEED_USERS, apiLogin, csrfHeaders, login } = require('./authHelper');

test.beforeEach(async ({ page }) => {
  await login(page)
  await page.goto('/customers');
});

test('lista clienti visibile', async ({ page }) => {
  await expect(page.locator('main h1')).toContainText(/Clienti|Customers/i);
});

test('crea cliente via UI', async ({ page }) => {
  const suffix = Date.now().toString().slice(-6)
  const firstName = `PW${suffix}`
  const lastName = 'Demo'

  await page.getByRole('button', { name: /New customer|Nuovo cliente/i }).click()
  await page.getByPlaceholder('Rossi', { exact: true }).fill(lastName)
  await page.getByPlaceholder('Mario', { exact: true }).fill(firstName)
  await page.getByPlaceholder('RSSMRA80A01H501U').fill('RSSMRA80A01H501U')
  await page.getByPlaceholder('+39 02 1234567').fill('021234567')
  await page.getByPlaceholder('Garibaldi').fill('Garibaldi')
  await page.getByPlaceholder('12 oppure 12/A').fill('12')

  await page.getByRole('button', { name: /Salva|Save/i }).first().click()
  // one field per column: the first and the last name are two cells of the same row
  const row = page.locator('tbody tr', { hasText: firstName })
  await expect(row).toBeVisible()
  await expect(row).toContainText(lastName)
  await expect(row).toContainText('Garibaldi')

});

test('i filtri di qualità mostrano i clienti senza dati e il prossimo numero libero', async ({ page }) => {
  // Lost in the EUI migration: registry quality quick filters and the next-number hint.
  await page.goto('/customers')
  const rows = page.locator('tbody tr')
  await expect(rows.filter({ hasText: 'De Luca' }).first()).toBeVisible()

  await page.locator('[data-test-subj="customers-quality-missing_email"]').click()
  await expect(rows.filter({ hasText: 'C0001' })).toHaveCount(1) // Mario Rossi, seeded without email
  await expect(rows.filter({ hasText: 'De Luca' })).toHaveCount(0) // seeded with an email

  await page.getByRole('button', { name: /Nuovo cliente|New customer/ }).click()
  await expect(page.locator('body')).toContainText(/il prossimo è \d+|next is \d+/)
})

test('un campo si modifica nella tabella con conferma e un valore rifiutato resta da correggere', async ({ page }) => {
  const before = (await (await page.request.get('/api/v1/customers/?search=C0001')).json()).results.find((item) => item.customer_number === 'C0001')
  const row = page.locator('[data-test-subj="customer-row-C0001"]')
  await expect(row).toBeVisible()
  try {
    await row.locator('[data-test-subj="customer-inline-mobile"]').click()
    await row.locator('[data-test-subj="customer-inline-input-mobile"]').fill('+393337654321')
    await row.locator('[data-test-subj="customer-inline-save"]').click()
    await expect(page.locator('.euiToast')).toContainText(/Cliente aggiornato|Customer updated/)
    await page.reload()
    await expect(page.locator('[data-test-subj="customer-row-C0001"] [data-test-subj="customer-inline-mobile"]')).toContainText('+393337654321')

    // the server refuses an invalid email: the field stays open with the reason
    await page.locator('[data-test-subj="customer-row-C0001"] [data-test-subj="customer-inline-email"]').click()
    await page.locator('[data-test-subj="customer-row-C0001"] [data-test-subj="customer-inline-input-email"]').fill('non-una-email')
    await page.locator('[data-test-subj="customer-row-C0001"] [data-test-subj="customer-inline-save"]').click()
    await expect(page.locator('.euiToast').last()).toContainText(/email/i)
    await expect(page.locator('[data-test-subj="customer-row-C0001"] [data-test-subj="customer-inline-input-email"]')).toBeVisible()
    await page.locator('[data-test-subj="customer-row-C0001"] [data-test-subj="customer-inline-cancel"]').click()

    // another office changes the mobile: the cell follows without a reload (it stayed stale)
    await page.request.patch(`/api/v1/customers/${before.id}/`, { data: { mobile: '+393339998877' }, headers: await csrfHeaders(page.request) })
    await expect(page.locator('[data-test-subj="customer-row-C0001"] [data-test-subj="customer-inline-mobile"]')).toContainText('+393339998877', { timeout: 10_000 })
  } finally {
    await page.request.patch(`/api/v1/customers/${before.id}/`, { data: { mobile: before.mobile || '' }, headers: await csrfHeaders(page.request) })
  }
})

test('la notifica di un nuovo cliente aperto da un altro ufficio porta al cliente in anagrafica', async ({ page, baseURL }) => {
  // the toast comes from the websocket: it must be connected before the other office acts
  const socket = page.waitForEvent('websocket', (ws) => ws.url().includes('/ws/operations/'))
  await page.goto('/dashboard')
  await socket
  await page.waitForTimeout(1000) // handshake and group join
  const office = await request.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  await apiLogin(office, SEED_USERS.office.username, SEED_USERS.office.password)
  const suffix = Date.now().toString().slice(-6)
  const created = await office.post('/api/v1/customers/', {
    data: { first_name: `Notifica${suffix}`, last_name: 'E2E', tax_code: 'RSSMRA80A01H501U', phone: '021234567', street_type: 'Via', street_name: 'Roma', street_number: '1', country_code: 'IT' },
    headers: await csrfHeaders(office),
  })
  expect(created.ok()).toBeTruthy()
  const customer = await created.json()
  try {
    const toast = page.locator('.euiToast').filter({ hasText: /Nuovo cliente|New customer/ })
    await expect(toast).toBeVisible({ timeout: 10_000 })
    await toast.click()
    await expect(page).toHaveURL(/\/customers/)
    await expect(page.locator('[data-test-subj="data-table-search"]')).toHaveValue(customer.customer_number)
    await expect(page.locator(`[data-test-subj="customer-row-${customer.customer_number}"]`)).toBeVisible()
  } finally {
    await office.delete(`/api/v1/customers/${customer.id}/`, { headers: await csrfHeaders(office) })
    await office.dispose()
  }
})
