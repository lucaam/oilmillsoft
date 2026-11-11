const { test, expect } = require('@playwright/test')

test.describe('Ricavi di oggi', () => {
  test('raggruppa le pesate validate di oggi per cliente con kg e importo', async ({ page }) => {
    await page.goto('/revenue_today')
    await expect(page.locator('main')).toContainText(/Ricavi stimati|Estimated revenue/i)

    // Mario Rossi (member, 0.15 €/kg): 312.5 + 187.25 kg = 499.75 kg.
    // Amounts are rounded per weighing line (46.88 + 28.09), hence 74.97 €.
    const row = page.locator('tbody tr').filter({ hasText: 'Mario Rossi' }).first()
    await expect(row).toContainText(/499[.,]75/)
    await expect(row).toContainText(/0[.,]15/)
    await expect(row).toContainText(/74[.,]97/)

    // Weighing details start expanded; the row action toggles them.
    await expect(page.locator('main')).toContainText(/312[.,]5 kg/)
    await expect(page.locator('main')).toContainText(/187[.,]25 kg/)
    await row.locator('[data-test-subj="revenue-details"]').click()
    await expect(page.locator('main')).not.toContainText(/312[.,]5 kg/)
  })
})
