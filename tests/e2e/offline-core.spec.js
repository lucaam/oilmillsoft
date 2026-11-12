// Offline core (docs/specs/fase-2-ux-offline.md §3, catalog I1, I2, I12; WP3). The stack is
// plain HTTP like production: no service worker, so I12 is the offline START of a page that
// loads while the backend is down (nginx up, API 502), not a reload without a network.
const { test, expect } = require('@playwright/test')
const { SEED_PERSONAL_DATA, cachedUrls, dumpIndexedDb, goOffline, goOnline } = require('./helpers/offline')

const indicator = (page) => page.locator('[data-test-subj="sync-indicator"]')
const banner = (page) => page.locator('[data-test-subj="sync-banner"]')
const API = '**/api/v1/**'

test.describe('Offline core', () => {
  test('I1: offline the settings are refused on the device, without a request; online again everything goes', async ({ page, context }) => {
    await page.goto('/settings')
    const save = page.locator('[data-test-subj="settings-operational-save"]')
    await expect(save).toBeEnabled() // loaded
    await expect(indicator(page)).toContainText('Online')
    await expect(banner(page)).toHaveCount(0)
    const stored = await (await page.request.get('/api/v1/app-settings/')).json()

    const writes = []
    page.on('request', (request) => {
      if (request.url().includes('/api/v1/') && request.method() !== 'GET') writes.push(`${request.method()} ${request.url()}`)
    })
    await goOffline(context, page)
    await expect(banner(page)).toBeVisible()
    await expect(banner(page)).toContainText(/Connessione assente|No connection/)
    await expect(banner(page)).toContainText(/Cancellazioni, prezzi, impostazioni|Deletions, prices, settings/)

    await save.click()
    await expect(page.locator('body')).toContainText(/non disponibile offline|not available offline/)
    expect(writes).toEqual([]) // refused here: no PATCH left the page

    await goOnline(context, page)
    await expect(banner(page)).toHaveCount(0)
    expect(writes).toEqual([])
    const after = await (await page.request.get('/api/v1/app-settings/')).json()
    expect(after.member_price_per_kg).toBe(stored.member_price_per_kg)
  })

  test('I2: the network is up but the API does not answer: "server unreachable", then online again', async ({ page }) => {
    await page.goto('/queue')
    await expect(indicator(page)).toContainText('Online')
    await page.route(API, (route) => route.abort('connectionrefused'))
    try {
      // the next page asks the API, which does not answer
      await page.locator('[data-test-subj="app-sidebar"] a[href="/weighings"]').click()
      await expect(indicator(page)).toContainText(/Server non raggiungibile|Server unreachable/)
      await expect(banner(page)).toContainText(/Server non raggiungibile|Server unreachable/)
    } finally {
      await page.unroute(API)
    }
    // the probe (every 10 s) finds the API again
    await expect(indicator(page)).toContainText('Online', { timeout: 20_000 })
    await expect(banner(page)).toHaveCount(0)
  })

  test('I12: with the backend down the app starts from the session snapshot, with no personal data on the device', async ({ page }) => {
    // a working session first: it leaves the snapshot of the user (no names, no e-mail)
    await page.goto('/customers')
    await expect(page.locator('[data-test-subj="sync-indicator"]')).toContainText('Online')
    await expect(page.locator('body')).toContainText('C0001')

    await page.route(API, (route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<html>502 Bad Gateway</html>' }))
    try {
      await page.reload()
      await expect(banner(page)).toContainText(/Server non raggiungibile|Server unreachable/)
      await expect(banner(page)).toContainText(/Sessione da verificare|Session to verify/)
      await expect(indicator(page)).toContainText(/Server non raggiungibile|Server unreachable/)
      await expect(page.locator('input[name="username"]')).toHaveCount(0) // not the login page

      const dump = await dumpIndexedDb(page)
      const session = dump.snapshots.find((record) => record.key === 'device:session')
      expect(Object.keys(session.data).sort()).toEqual(['auto_close_fullscreen_views', 'id', 'is_superuser', 'role', 'username'])
      expect(JSON.stringify(dump)).not.toMatch(SEED_PERSONAL_DATA)
      expect((await cachedUrls(page)).filter((url) => url.includes('/api/'))).toEqual([])
    } finally {
      await page.unroute(API)
    }
    // the server is back: the session is verified and the banner goes
    await expect(indicator(page)).toContainText('Online', { timeout: 20_000 })
    await expect(banner(page)).toHaveCount(0)
    await expect(page.locator('body')).toContainText('C0001')
  })
})
