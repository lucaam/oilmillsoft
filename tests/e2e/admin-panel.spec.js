const { test, expect } = require('@playwright/test')

test('admin can seed data and inspect dashboard and tanks', async ({ page }) => {
  await page.goto('/admin/login/?next=/admin/')
  await page.locator('input[name="username"]').fill('admin')
  await page.locator('input[name="password"]').fill('admin123')
  await page.getByRole('button', { name: /Accedi|Log in/i }).click()

  await expect(page.locator('body')).toContainText(/Site administration|Amministrazione/i)

  await page.goto('/')
  await expect(page.locator('body')).toContainText(/Dashboard Operativa|Dashboard/)
  await expect(page.locator('body')).toContainText(/Tank fill levels|Riempimento botti/i)

  await page.getByRole('link', { name: /Botti|Tanks/i }).click()
  await expect(page.getByRole('heading', { name: /Botti e Serbatoi|Tanks/i, level: 1 })).toBeVisible()
  await expect(page.locator('body')).toContainText(/Movimenti recenti|carico/i)
})
