const { test, expect } = require('@playwright/test')

test('admin can seed data and inspect dashboard and tanks', async ({ page }) => {
  await page.goto('http://127.0.0.1:8010/admin/login/?next=/admin/')
  await page.locator('input[name="username"]').fill('admin')
  await page.locator('input[name="password"]').fill('admin123')
  await page.getByRole('button', { name: /Accedi|Log in/i }).click()

  await expect(page.locator('body')).toContainText(/Site administration|Amministrazione/i)

  await page.goto('http://127.0.0.1:5176/')
  await expect(page.locator('body')).toContainText(/Dashboard Operativa|Dashboard/)
  await expect(page.locator('body')).toContainText(/Litri nelle botti|Riempimento botti/i)

  await page.getByRole('button', { name: /Botti/i }).click()
  await expect(page.locator('body')).toContainText(/Botte Acciaio 1|B001/i)
  await expect(page.locator('body')).toContainText(/Movimenti recenti|carico/i)
})
