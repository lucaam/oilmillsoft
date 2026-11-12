const { test, expect } = require('@playwright/test')
const { csrfHeaders, loginAs } = require('./authHelper')

// Smoke tests that prove the tablet and phone Playwright projects pick up @-tagged tests.
// Each test lives in its own describe so the describe title does not bleed the sibling tag
// into the other project's grep filter.
// The viewport and touch assertions make these tests FAIL if run in the wrong project
// (e.g. chromium at 1440×900 would fail the width check, and desktop has no touch).

test.describe('Smoke tablet', () => {
  // tag in test title only — matches grep: /@tablet/ in the tablet project
  test('@tablet: la coda pubblica è accessibile su viewport tablet', async ({ page }) => {
    // Verify this actually runs in the tablet project (1280×800, touch).
    const vp = page.viewportSize()
    expect(vp.width).toBe(1280)
    expect(vp.height).toBe(800)
    const hasTouch = await page.evaluate(() => navigator.maxTouchPoints > 0 || 'ontouchstart' in window)
    expect(hasTouch).toBe(true)

    await page.goto('/public_queue')
    await expect(page.locator('body')).toBeVisible()
    await expect(page.getByRole('heading').first()).toBeVisible()
  })
})

test.describe('Smoke phone', () => {
  // tag in test title only — matches grep: /@phone/ in the phone project
  test('@phone: la coda pubblica è accessibile su viewport phone', async ({ page }) => {
    // Verify this actually runs in the phone project (Pixel 7: 412×839, touch).
    const vp = page.viewportSize()
    expect(vp.width).toBe(412)
    const hasTouch = await page.evaluate(() => navigator.maxTouchPoints > 0 || 'ontouchstart' in window)
    expect(hasTouch).toBe(true)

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
    // Set a non-default preference via API, then navigate and verify it is never overwritten.
    // The listener is attached BEFORE the first page load to catch any spurious PATCH on mount.
    await loginAs(page, 'office')

    // Set a specific non-default preference (only one type enabled vs. the office default of all).
    const nonDefaultPrefs = ['customer.created']
    const setResp = await page.request.patch('/api/v1/me/', {
      data: { notification_preferences: nonDefaultPrefs },
      headers: await csrfHeaders(page.request),
    })
    expect(setResp.ok(), 'set non-default notification_preferences').toBeTruthy()

    // Attach listener BEFORE the first navigation to catch any PATCH fired on component mount.
    const patches = []
    page.on('request', (req) => {
      if (req.method() === 'PATCH' && req.url().includes('/api/v1/me/')) patches.push(req.url())
    })

    try {
      await page.goto('/settings')
      await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible()

      // Navigate away and back: preferences must not be re-sent.
      await page.goto('/dashboard')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.goto('/settings')
      await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible()

      expect(patches).toEqual([])

      // The server still holds our specific non-default preference, not the role default.
      const after = await (await page.request.get('/api/v1/me/')).json()
      expect(after.notification_preferences).toEqual(nonDefaultPrefs)
    } finally {
      // Restore the full office default so subsequent tests start from a known state.
      const defaultPrefs = ['customer.created', 'customer.updated', 'weighing.created', 'weighing.updated', 'queue.created', 'queue.updated']
      await page.request.patch('/api/v1/me/', {
        data: { notification_preferences: defaultPrefs },
        headers: await csrfHeaders(page.request),
      })
    }
  })
})
