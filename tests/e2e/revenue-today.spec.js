const { test, expect } = require('@playwright/test')
const { deleteWeighing, validatedWeighing } = require('./helpers/lists')

// Revenue: J4 of the catalog (docs/specs/fase-2-ux-offline.md §4.2). The repricing uses a
// weighing of C0053 (reserved to WP8) dated yesterday: today's seeded revenue stays as it is.

// The table pages and sorts by amount: other specs add customers to every period (partite
// typed by hand count their milling too), so a row is found by searching its customer code.
const search = (page) => page.locator('[data-test-subj="data-table-search"]')

const millDay = (offset = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86_400_000))

test.describe('Ricavi', () => {
  test('raggruppa le pesate validate di oggi per cliente con kg e importo', async ({ page }) => {
    await page.goto('/revenue_today')
    await expect(page.locator('main')).toContainText(/Ricavi stimati|Estimated revenue/i)
    await search(page).fill('C0001')

    // Mario Rossi (member, 0.15 €/kg): 312.5 + 187.25 kg = 499.75 kg.
    // Amounts are rounded per weighing line (46.88 + 28.09), hence 74.97 €.
    const row = page.locator('[data-test-subj="revenue-row-C0001"]')
    await expect(row).toContainText(/499[.,]75/)
    await expect(row).toContainText(/0[.,]15/)
    await expect(row).toContainText(/74[.,]97/)

    // Weighing details start expanded; the row's primary action toggles them.
    await expect(page.locator('main')).toContainText(/312[.,]5 kg/)
    await expect(page.locator('main')).toContainText(/187[.,]25 kg/)
    await row.locator('[data-test-subj="revenue-details"]').click()
    await expect(page.locator('main')).not.toContainText(/312[.,]5 kg/)
    await expect(page.locator('[data-test-subj="revenue-export"]')).toBeEnabled()
  })

  test('J4: il periodo cambia i ricavi e il nuovo prezzo resta dopo il reload', async ({ page }) => {
    const yesterday = millDay(-1)
    const occurredAt = new Date(`${yesterday}T09:00:00+01:00`).toISOString()
    let weighing = null
    try {
      weighing = await validatedWeighing(page.request, 'C0053', '200.000', occurredAt)
      const row = page.locator('[data-test-subj="revenue-row-C0053"]')

      await test.step('Today: the weighing of yesterday is not there', async () => {
        await page.goto('/revenue_today')
        await search(page).fill('C0001')
        await expect(page.locator('[data-test-subj="revenue-row-C0001"]')).toBeVisible()
        await search(page).fill('C0053')
        await expect(page.locator('[data-test-subj="revenue-row-C0001"]')).toHaveCount(0)
        await expect(row).toHaveCount(0)
      })

      await test.step('Yesterday and Week: it is', async () => {
        await page.locator('[data-test-subj="revenue-period-yesterday"]').click()
        await expect(page).toHaveURL(new RegExp(`date_from=${yesterday}&date_to=${yesterday}`))
        await expect(row).toContainText(/200 kg/)
        await search(page).fill('C0001')
        await expect(page.locator('[data-test-subj="revenue-row-C0001"]')).toHaveCount(0)
        await search(page).fill('C0053')
        await page.locator('[data-test-subj="revenue-period-week"]').click()
        await expect(page).toHaveURL(new RegExp(`date_from=${millDay(-6)}&date_to=${millDay()}`))
        await search(page).fill('C0053')
        await expect(row).toContainText(/200 kg/)
        await search(page).fill('C0001')
        await expect(page.locator('[data-test-subj="revenue-row-C0001"]')).toBeVisible()
        await search(page).fill('C0053')
        await page.locator('[data-test-subj="revenue-period-yesterday"]').click()
        await expect(page.locator('[data-test-subj="revenue-period-yesterday"]')).toHaveAttribute('aria-pressed', 'true')
      })

      await test.step('A new price from the modal (administrators)', async () => {
        await search(page).fill('C0053')
        await row.locator('[data-test-subj="revenue-edit-price"]').click()
        const modal = page.locator('[data-test-subj="revenue-price-modal"]')
        await modal.locator('[data-test-subj="revenue-price-input"]').fill('0.135')
        await expect(modal.locator('[data-test-subj="revenue-price-preview"]')).toContainText(/27[.,]00/)
        const patched = page.waitForResponse((response) => response.url().includes('/api/v1/revenue/customers/') && response.request().method() === 'PATCH')
        await modal.locator('[data-test-subj="revenue-price-save"]').click()
        const response = await patched
        expect(response.ok()).toBeTruthy()
        expect(response.request().postDataJSON()).toEqual({ price_per_kg: '0.135', date_from: yesterday, date_to: yesterday })
        await expect(modal).toHaveCount(0)
        await expect(row).toContainText(/27[.,]00/)
        await expect(row).toContainText(/0[.,]135/)
      })

      await test.step('It stays after the reload and on the server', async () => {
        await page.reload()
        await search(page).fill('C0053')
        await expect(row).toContainText(/27[.,]00/)
        await expect(row).toContainText(/0[.,]135/)
        const data = await (await page.request.get(`/api/v1/revenue/customers/?date_from=${yesterday}&date_to=${yesterday}`)).json()
        const serverRow = data.customers.find((customer) => customer.customer_number === 'C0053')
        expect(serverRow.amount_due).toBe('27.00')
        expect(serverRow.weighings.map((line) => line.price_per_kg)).toEqual(['0.1350'])
      })
    } finally {
      await deleteWeighing(page.request, weighing?.id)
    }
  })
})
