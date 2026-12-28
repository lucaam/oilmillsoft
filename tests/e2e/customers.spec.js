const { test, expect, request, devices } = require('@playwright/test')
const { SEED_USERS, apiLogin, csrfHeaders, login } = require('./authHelper')
const { TEST_TAX_CODE, customerApi, form, formField, openEdit, row, showRow } = require('./helpers/customers')

// The customer registry (fase-2-ux-offline.md §2.3, WP7): F1 list and creation, F3 quality
// chips with their counts, search and Province kept in the address (never the free text), F5
// the list on a phone. Edits are in customers-edit.spec.js, offline in offline-customers.spec.js.

const chip = (page, id) => page.locator(`[data-test-subj="data-table-chip-${id}"]`)
const count = async (page, query) => {
  const response = await page.request.get(`/api/v1/customers/?${query}&page_size=1`)
  expect(response.ok(), `GET customers ?${query}`).toBeTruthy()
  return (await response.json()).count
}
// the number in the chip, the count of its customers
const chipCount = async (page, id) => Number((await chip(page, id).innerText()).match(/(\d+)\s*$/)?.[1])

test.describe('Anagrafica clienti', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await page.goto('/customers')
    await expect(row(page, 'C0001')).toBeVisible()
  })

  test('lista clienti visibile, oltre la prima pagina del server', async ({ page }) => {
    await expect(page.locator('main h1')).toContainText(/Clienti|Customers/i)
    // C2 of the audit: every customer, not the first API page (25)
    expect(await chipCount(page, 'all')).toBe(await count(page, 'ordering=customer_number'))
    await expect(page.locator('[data-test-subj="data-table-count"]')).toContainText(String(await count(page, 'ordering=customer_number')))
  })

  test('F1: crea un cliente dalla UI col numero suggerito', async ({ page }) => {
    const suffix = Date.now().toString().slice(-6)
    const firstName = `PW${suffix}`
    const api = customerApi(page.request)
    try {
      await page.locator('[data-test-subj="customers-new"]').click()
      await expect(form(page)).toContainText(/il prossimo è \S+|next is \S+/)
      await page.getByPlaceholder('Rossi', { exact: true }).fill('Demo')
      await page.getByPlaceholder('Mario', { exact: true }).fill(firstName)
      await page.getByPlaceholder('RSSMRA80A01H501U').fill(TEST_TAX_CODE)
      await page.getByPlaceholder('+39 02 1234567').fill('021234567')
      await page.getByPlaceholder('Garibaldi').fill('Garibaldi')
      await page.locator('[data-test-subj="customer-form-street_number"]').fill('12')
      const created = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/customers/'))
      await page.locator('[data-test-subj="customer-form-save"]').click()
      const response = await created
      expect(response.status()).toBe(201)
      expect(response.request().headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/)
      const customer = await response.json()

      await expect(form(page)).toHaveCount(0)
      const createdRow = await showRow(page, customer.customer_number)
      await expect(createdRow).toContainText(firstName)
      await expect(createdRow).toContainText('Demo')
      const [stored] = await api.named(firstName)
      expect(stored).toMatchObject({ last_name: 'Demo', tax_code: TEST_TAX_CODE, street_name: 'Garibaldi', street_number: '12', phone: '021234567', email: '' })
    } finally {
      for (const customer of await api.named(firstName)) await api.remove(customer.id)
    }
  })

  test('F1 F3: i chip di qualità contano e filtrano; Provincia e chip restano dopo reload e "indietro", il testo no', async ({ page }) => {
    const rows = page.locator('tbody tr')
    await test.step('No button group: chips with the counts of the server', async () => {
      await expect(page.locator('[data-test-subj^="customers-quality-"]')).toHaveCount(0)
      expect(await chipCount(page, 'missing_fiscal')).toBe(await count(page, 'quick_filter=missing_fiscal'))
      expect(await chipCount(page, 'missing_mobile')).toBe(await count(page, 'quick_filter=missing_mobile'))
      expect(await chipCount(page, 'missing_email')).toBe(await count(page, 'quick_filter=missing_email'))
      expect(await chipCount(page, 'needs_correction')).toBe(await count(page, 'needs_correction=true'))
    })

    await test.step('"Senza email": C0001 (no e-mail in the seed) yes, De Luca (with one) no', async () => {
      await chip(page, 'missing_email').click()
      await expect(chip(page, 'missing_email')).toHaveAttribute('aria-pressed', 'true')
      await expect(row(page, 'C0001')).toBeVisible()
      await expect(rows.filter({ hasText: 'De Luca' })).toHaveCount(0)
    })

    await test.step('"Senza CF/P.IVA": C0005 yes, C0004 (P.IVA) and C0001 (CF) no', async () => {
      await chip(page, 'missing_fiscal').click()
      await expect(chip(page, 'missing_email')).toHaveAttribute('aria-pressed', 'false') // one chip at a time
      await expect(row(page, 'C0005')).toBeVisible()
      await expect(row(page, 'C0004')).toHaveCount(0)
      await expect(row(page, 'C0001')).toHaveCount(0)
      await expect(page.locator('[data-test-subj="data-table-count"]')).toContainText(`${await count(page, 'quick_filter=missing_fiscal')} `)
    })

    await test.step('Province BA: C0005 (München) goes, the Bari customers without CF (C0002) stay', async () => {
      await page.locator('[data-test-subj="data-table-toolbar"] button', { hasText: /Provincia|Province/ }).click()
      await page.getByRole('option', { name: 'BA' }).click()
      await page.keyboard.press('Escape')
      await expect(row(page, 'C0005')).toHaveCount(0)
      await expect(row(page, 'C0002')).toBeVisible()
      await expect(page.locator('[data-test-subj="data-table-clause-province"]')).toBeVisible()
      await expect(page).toHaveURL(/customers\.q=/)
    })

    await test.step('The free text filters the rows but never reaches the address', async () => {
      // the chips and the Province are clauses of the same box: the text goes after them
      const search = page.locator('[data-test-subj="data-table-search"]')
      await search.fill(`${await search.inputValue()} C0046`)
      await expect(rows).toHaveCount(1)
      await expect(row(page, 'C0046')).toBeVisible()
      await page.waitForTimeout(600) // past the debounce of the address
      expect(decodeURIComponent(page.url())).not.toContain('C0046')
      expect(decodeURIComponent(page.url())).toContain('is:missing_fiscal')
    })

    await test.step('Reload and "back" keep the chip and the Province, not the text', async () => {
      await page.reload()
      await expect(chip(page, 'missing_fiscal')).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('[data-test-subj="data-table-clause-province"]')).toBeVisible()
      // the box shows the clauses of the address again, without the number typed before
      await expect(page.locator('[data-test-subj="data-table-search"]')).toHaveValue('is:missing_fiscal province:BA')
      await expect(row(page, 'C0002')).toBeVisible()
      await expect(row(page, 'C0005')).toHaveCount(0)

      await page.goto('/dashboard')
      await page.goBack()
      await expect(chip(page, 'missing_fiscal')).toHaveAttribute('aria-pressed', 'true')
      await expect(row(page, 'C0002')).toBeVisible()
      await expect(row(page, 'C0005')).toHaveCount(0)

      await page.locator('[data-test-subj="data-table-reset"]').click()
      await expect(row(page, 'C0005')).toBeVisible()
      await expect(row(page, 'C0001')).toBeVisible()
    })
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
      data: { first_name: `Notifica${suffix}`, last_name: 'E2E', tax_code: TEST_TAX_CODE, phone: '021234567', street_type: 'Via', street_name: 'Roma', street_number: '1', country_code: 'IT' },
      headers: await csrfHeaders(office),
    })
    expect(created.ok()).toBeTruthy()
    const customer = await created.json()
    try {
      const toast = page.locator('[data-test-subj="toast"]').filter({ hasText: /Nuovo cliente|New customer/ })
      await expect(toast).toBeVisible({ timeout: 10_000 })
      await toast.click()
      await expect(page).toHaveURL(/\/customers/)
      await expect(page.locator('[data-test-subj="data-table-search"]')).toHaveValue(customer.customer_number)
      await expect(row(page, customer.customer_number)).toBeVisible()
      // the number searched for a notification is not written in the address either
      await page.waitForTimeout(600)
      expect(decodeURIComponent(page.url())).not.toContain(customer.customer_number)
    } finally {
      await office.delete(`/api/v1/customers/${customer.id}/`, { headers: await csrfHeaders(office) })
      await office.dispose()
    }
  })
})

test.describe('Anagrafica sul tablet @tablet', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true })

  test('@tablet niente modifica in cella al tocco; "Modifica" e i chip sono bersagli da 48 px', async ({ page }) => {
    await login(page)
    await page.goto('/customers')
    const first = row(page, 'C0001')
    await expect(first).toBeVisible()
    await expect(page.locator('[data-test-subj^="customer-inline-"]')).toHaveCount(0)
    for (const target of [first.locator('[data-test-subj="customer-edit"]'), chip(page, 'missing_email')]) {
      const box = await target.boundingBox()
      expect(box.height).toBeGreaterThanOrEqual(48)
    }
    await first.locator('[data-test-subj="customer-edit"]').tap()
    await expect(form(page)).toBeVisible()
    await expect(formField(page, 'last_name')).toHaveValue('Rossi')
    // no keyboard on open: the focus is not in a field
    expect(await page.evaluate(() => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName))).toBe(false)
  })
})

// defaultBrowserType cannot change inside a file (it needs another worker): Pixel 7 is Chromium anyway
const { defaultBrowserType: _browser, ...PIXEL_7 } = devices['Pixel 7']

test.describe('Anagrafica sul telefono @phone', () => {
  test.use(PIXEL_7)

  test('@phone F5: le righe sono card con "Modifica", che apre il form a tutto schermo; niente modifica in cella', async ({ page }) => {
    await login(page)
    await page.goto('/customers')
    const card = row(page, 'C0001')
    await expect(card).toBeVisible()
    await expect(card).toContainText('C0001 · Mario Rossi')
    await expect(page.locator('[data-test-subj^="customer-inline-"]')).toHaveCount(0)
    // no sideways scrolling: the list fits the phone
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

    const edit = card.locator('[data-test-subj="customer-edit"]')
    const cardBox = await card.boundingBox()
    const editBox = await edit.boundingBox()
    expect(editBox.width).toBeGreaterThan(cardBox.width * 0.7) // full width in the card
    expect(editBox.height).toBeGreaterThanOrEqual(48)

    await edit.tap()
    const flyout = form(page)
    await expect(flyout).toBeVisible()
    const viewport = page.viewportSize()
    const flyoutBox = await flyout.boundingBox()
    // EUI's "fill" flyout: the whole screen but the strip that closes it
    expect(flyoutBox.width).toBeGreaterThanOrEqual(viewport.width * 0.88)
    await expect(formField(page, 'last_name')).toHaveValue('Rossi')
    await page.locator('[data-test-subj="customer-form-cancel"]').tap()
    await expect(flyout).toHaveCount(0)
  })
})

test('il dettaglio del cliente mostra il numero nel titolo, non il nome', async ({ page }) => {
  await login(page)
  await page.goto('/customers')
  await openEdit(page, 'C0002')
  await expect(page.locator('#customer-form-heading')).toHaveText(/(Modifica cliente|Edit customer) C0002$/)
})
