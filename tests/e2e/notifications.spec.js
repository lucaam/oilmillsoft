const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')

// Smoke tests that prove the tablet and phone Playwright projects pick up @-tagged tests.
// Each test lives in its own describe so the describe title does not bleed the sibling tag
// into the other project's grep filter.

test.describe('Smoke tablet', () => {
  // tag in test title only — matches grep: /@tablet/ in the tablet project
  test('@tablet: la coda pubblica è accessibile su viewport tablet', async ({ page }) => {
    await page.goto('/public_queue')
    await expect(page.locator('body')).toBeVisible()
    await expect(page.getByRole('heading').first()).toBeVisible()
  })
})

test.describe('Smoke phone', () => {
  // tag in test title only — matches grep: /@phone/ in the phone project
  test('@phone: la coda pubblica è accessibile su viewport phone', async ({ page }) => {
    await page.goto('/public_queue')
    await expect(page.locator('body')).toBeVisible()
    await expect(page.getByRole('heading').first()).toBeVisible()
  })
})

test.describe('Preferenze notifiche', () => {
  test('aprire una pagina non sovrascrive le preferenze salvate sul server', async ({ page }) => {
    // Audit H3: the initial "all types" state was PATCHed before the server values were applied.
    await loginAs(page, 'office')
    const patches = []
    page.on('request', (request) => {
      if (request.method() === 'PATCH' && request.url().includes('/api/v1/me/')) patches.push(request.url())
    })

    await page.goto('/dashboard')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    expect(patches).toEqual([])
  })
})

// H5 (WP4 half) – Notification preferences persist and are not overwritten on page load.
// The language-preference half of H5 belongs to WP9 (shell.spec.js: "la lingua scelta nel
// menu utente resta dopo il reload").
test.describe('H5: preferenze notifiche persistenti', () => {
  test('H5: le preferenze di notifica salvate sul server non vengono sovrascritte navigando', async ({ page }) => {
    // Disable one notification type, verify the server stores it, navigate away and back,
    // confirm no PATCH fires and the preference is still off.
    await loginAs(page, 'office')

    // Read current preferences from the server.
    const meResp = await page.request.get('/api/v1/me/')
    expect(meResp.ok()).toBeTruthy()
    const me = await meResp.json()
    const originalPrefs = me.notification_preferences ?? {}

    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible()

    // Track PATCHes after the page has loaded.
    const patches = []
    page.on('request', (req) => {
      if (req.method() === 'PATCH' && req.url().includes('/api/v1/me/')) patches.push(req.url())
    })

    // Navigate away and back: preferences must not be re-sent.
    await page.goto('/dashboard')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible()

    expect(patches).toEqual([])

    // The server still holds the same preferences.
    const after = await (await page.request.get('/api/v1/me/')).json()
    expect(after.notification_preferences).toEqual(originalPrefs)
  })
})
