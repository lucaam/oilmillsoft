const { test, expect } = require('@playwright/test')
const { ADMIN } = require('./authHelper')

// Starts anonymous: it exercises the Django admin login form itself.
test.use({ storageState: { cookies: [], origins: [] } })

test('il superuser accede all\'admin Django e vede dashboard e botti', async ({ page }) => {
  await page.goto('/admin/login/?next=/admin/')
  await page.locator('input[name="username"]').fill(ADMIN.username)
  await page.locator('input[name="password"]').fill(ADMIN.password)
  await page.getByRole('button', { name: /Accedi|Log in/i }).click()
  await expect(page.locator('body')).toContainText(/Site administration|Amministrazione/i)

  await page.goto('/')
  await expect(page.locator('body')).toContainText(/Dashboard Operativa|Dashboard/)
  await expect(page.locator('body')).toContainText(/Tank fill levels|Riempimento botti/i)

  await page.getByRole('link', { name: /Botti|Tanks/i }).click()
  await expect(page.getByRole('heading', { name: /Botti e Serbatoi|Tanks/i, level: 1 })).toBeVisible()
  await expect(page.locator('main')).toContainText('Botte Nord')
})
