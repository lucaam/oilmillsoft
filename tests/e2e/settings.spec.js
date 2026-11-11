const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')

test.describe('Impostazioni', () => {
  test('un amministratore salva le impostazioni operative', async ({ page }) => {
    await loginAs(page, 'admin')
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible()

    const saveResponse = page.waitForResponse((resp) => resp.url().includes('/api/v1/app-settings/') && resp.request().method() === 'PATCH')
    await page.getByRole('button', { name: 'Salva impostazioni operative' }).click()
    expect((await saveResponse).status()).toBe(200)
    await expect(page.locator('body')).toContainText('Impostazioni operative salvate')
  })
})
