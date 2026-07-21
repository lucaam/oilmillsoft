const { test, expect } = require('@playwright/test')
const { login } = require('./authHelper')

test.beforeEach(async ({ page }) => {
  await login(page)
  await page.goto('/#/revenue_today')
})

test('revenue today shows summary cards and grouped weighing details', async ({ page }) => {
  await expect(page.locator('main')).toContainText(/Estimated revenue|Ricavi stimati/i)
  await expect(page.locator('body')).toContainText(/Totale stimato/i)
  await expect(page.locator('body')).toContainText(/Olive processate/i)

  const detailsButton = page.getByRole('button', { name: /Close|Chiudi|Open|Apri|Details|Dettagli/i }).first()
  if (await detailsButton.count()) {
    await detailsButton.click()
    await expect(page.locator('body')).toContainText(/Weighings|Pesate/i)
  }
})
