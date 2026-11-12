const { test, expect } = require('@playwright/test')
const { login, loginAs } = require('./authHelper')

// The tablet customers view (forklift landing page). Moved unchanged from
// roles-and-shell.spec.js in WP0 of fase-2-ux-offline.md.
test.describe('Vista tablet dei clienti', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test('la vista tablet dei clienti carica davvero i clienti, anche oltre la prima pagina', async ({ page }) => {
    // Security review A3: fetchAll added the API base twice (/api/v1/api/v1/customers/ = 404),
    // so the forklift landing page was empty while the spec only checked its title.
    await loginAs(page, 'forklift')
    await page.goto('/tablet_customers')
    await page.locator('[data-test-subj="tablet-customers-search"]').fill('C0035') // the 35th customer
    await expect(page.locator('tbody tr').filter({ hasText: 'C0035' })).toHaveCount(1)
    await expect(page.locator('tbody tr').filter({ hasText: 'Cliente E2E 35' })).toHaveCount(1)
  })
})
