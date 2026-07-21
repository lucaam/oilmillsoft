const { test, expect } = require('@playwright/test')

test('admin can seed data and inspect dashboard and tanks', async ({ page }) => {
  await page.goto('/admin/login/?next=/admin/')
  await page.locator('input[name="username"]').fill('admin')
  await page.locator('input[name="password"]').fill('admin123')
  await page.getByRole('button', { name: /Accedi|Log in/i }).click()

  await expect(page.locator('body')).toContainText(/Site administration|Amministrazione/i)

  await page.goto('/')
  await expect(page.locator('body')).toContainText(/Dashboard Operativa|Dashboard/)
  await expect(page.locator('body')).toContainText(/dashboard\.tanks_fill|2 botti|B001/i)

  await page.getByRole('button', { name: /Botti|Tanks/i }).click()
  await expect(page.locator('body')).toContainText(/Botte Acciaio 1|B001/i)
  await expect(page.locator('body')).toContainText(/Movimenti recenti|carico/i)
})
