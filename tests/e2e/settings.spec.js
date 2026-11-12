const { test, expect } = require('@playwright/test')
const { createUser, login, loginAs, logout } = require('./authHelper')

test.describe('Impostazioni', () => {
  test('un amministratore salva le impostazioni operative', async ({ page }) => {
    await loginAs(page, 'admin')
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible()
    // Save waits for the stored values (saving the placeholders would reset the prices)
    await expect(page.locator('[data-test-subj="settings-operational-save"]')).toBeEnabled()

    const saveResponse = page.waitForResponse((resp) => resp.url().includes('/api/v1/app-settings/') && resp.request().method() === 'PATCH')
    await page.locator('[data-test-subj="settings-operational-save"]').click()
    const response = await saveResponse
    expect(response.status()).toBe(200)
    // kilos and euros leave the page as decimal strings, never floats
    const sent = response.request().postDataJSON()
    expect(typeof sent.member_price_per_kg).toBe('string')
    expect(typeof sent.milling_capacity).toBe('number')
    await expect(page.locator('.euiToast')).toContainText(/Impostazioni operative salvate|Operational settings saved/)
  })

  test('un campo lasciato vuoto non diventa zero', async ({ page }) => {
    await loginAs(page, 'admin')
    const stored = await (await page.request.get('/api/v1/app-settings/')).json()
    await page.goto('/settings')
    const price = page.locator('[data-test-subj="settings-member_price_per_kg"]')
    await expect(page.locator('[data-test-subj="settings-operational-save"]')).toBeEnabled() // loaded
    await expect(price).toHaveValue(String(stored.member_price_per_kg))
    await price.fill('')
    const saveResponse = page.waitForResponse((resp) => resp.url().includes('/api/v1/app-settings/') && resp.request().method() === 'PATCH')
    await page.locator('[data-test-subj="settings-operational-save"]').click()
    expect((await saveResponse).status()).toBe(400)
    await expect(page.locator('body')).toContainText('member_price_per_kg')
    const after = await (await page.request.get('/api/v1/app-settings/')).json()
    expect(after.member_price_per_kg).toBe(stored.member_price_per_kg)
  })
})

// Moved unchanged from public-access.spec.js in WP0 (fase-2-ux-offline.md): it starts without
// a session, as it did there, and logs in by itself.
test.describe('Impostazioni: layout', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('settings page can scroll vertically', async ({ page }) => {
    await login(page)
    const suffix = Date.now().toString().slice(-6)
    await createUser(page, {
      username: `settings.admin.${suffix}`,
      password: 'Password123!',
      first_name: 'Settings',
      last_name: 'Admin',
      email: `settings.admin.${suffix}@example.com`,
      role: 'admin',
    })
    await logout(page)
    await login(page, `settings.admin.${suffix}`, 'Password123!')
    await page.goto('/#/settings')
    await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible()

    // On a short viewport the settings content must overflow and be scrollable.
    await page.setViewportSize({ width: 1280, height: 480 })
    await page.mouse.move(640, 300)
    await page.mouse.wheel(0, 1500)
    await expect
      .poll(() => page.evaluate(() => Math.max(window.scrollY, document.querySelector('main')?.scrollTop ?? 0)))
      .toBeGreaterThan(0)
  })
})
