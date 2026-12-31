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
    // The queue page stores the `settings` snapshot (its transitions): the weighings page reads
    // it below while the API is away, so its data is "not up to date" until it reads the
    // settings again. Waited for, so the run is the same every time (it was a race: the banner
    // stayed after the reconnection whenever the snapshot was there).
    await expect.poll(async () => ((await dumpIndexedDb(page)).snapshots || []).some((record) => record.name === 'settings')).toBe(true)
    await page.route(API, (route) => route.abort('connectionrefused'))
    try {
      // the next page asks the API, which does not answer
      await page.locator('[data-test-subj="app-sidebar"] a[href="/weighings"]').click()
      await expect(indicator(page)).toContainText(/Server non raggiungibile|Server unreachable/)
      await expect(banner(page)).toContainText(/Server non raggiungibile|Server unreachable/)
    } finally {
      await page.unroute(API)
    }
    // the probe (every 10 s) finds the API again, and the page reads what it showed from the cache
    await expect(indicator(page)).toContainText('Online', { timeout: 20_000 })
    await expect(banner(page)).toHaveCount(0)
  })

  test('I12: with the backend down the app starts from the session snapshot, with no personal data on the device', async ({ page }) => {
    // a working session first: it leaves the snapshot of the user (no names, no e-mail)
    await page.goto('/customers')
    await expect(page.locator('[data-test-subj="sync-indicator"]')).toContainText('Online')
    await expect(page.locator('body')).toContainText('C0001')

    // The read cache as the wave C pages will fill it: the seeded queue, weighings,
    // suggestions and customers (names, tax codes, phones in the answers) through readThrough,
    // with the app's own modules.
    const saved = await page.evaluate(async () => {
      const cache = await import('/src/offline/readCache.js')
      const api = await import('/src/lib/api.js')
      const sizes = {}
      const read = async (name, fetcher) => {
        const { data, fromCache } = await cache.readThrough(name, fetcher)
        sizes[name] = { count: Array.isArray(data) ? data.length : (data.results || []).length, fromCache }
      }
      await read('queue', () => api.fetchAll('/queue-tickets/?scope=active'))
      await read('weighings', () => api.apiFetch('/weighings/?page_size=50'))
      await read('suggestions', () => api.apiFetch('/queue-tickets/suggestions/'))
      await read('customer_index', () => api.fetchAll('/customers/'))
      return sizes
    })
    expect(saved.queue.count).toBeGreaterThan(0)
    expect(saved.weighings.count).toBeGreaterThan(0)
    expect(saved.customer_index.count).toBeGreaterThan(5)
    const written = await dumpIndexedDb(page)
    const byName = Object.fromEntries(written.snapshots.map((record) => [record.name, record]))
    expect(Object.keys(byName)).toEqual(expect.arrayContaining(['queue', 'weighings', 'suggestions', 'customer_index', 'session']))
    expect(byName.queue.data[0].customer.masked).toMatch(/^\S\*\*\*( \S\*\*\*)?$/)
    expect(JSON.stringify(byName.customer_index.data)).toContain('C0001')
    expect(JSON.stringify(written)).not.toMatch(SEED_PERSONAL_DATA)

    await page.route(API, (route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<html>502 Bad Gateway</html>' }))
    try {
      await page.reload()
      await expect(banner(page)).toContainText(/Server non raggiungibile|Server unreachable/)
      await expect(banner(page)).toContainText(/Sessione da verificare|Session to verify/)
      await expect(indicator(page)).toContainText(/Server non raggiungibile|Server unreachable/)
      await expect(page.locator('input[name="username"]')).toHaveCount(0) // not the login page

      // the cached queue is there for the offline start, masked, and the banner dates it
      const offline = await page.evaluate(async () => {
        const cache = await import('/src/offline/readCache.js')
        const api = await import('/src/lib/api.js')
        const { data, fromCache } = await cache.readThrough('queue', () => api.fetchAll('/queue-tickets/?scope=active'))
        return { fromCache, masked: data.map((ticket) => ticket.customer?.masked) }
      })
      expect(offline.fromCache).toBe(true)
      expect(offline.masked.length).toBe(saved.queue.count)
      await expect(banner(page)).toContainText(/Dati delle \d\d:\d\d, non aggiornati|Data from \d\d:\d\d, not up to date/)

      const dump = await dumpIndexedDb(page)
      const session = dump.snapshots.find((record) => record.key === 'device:session')
      expect(Object.keys(session.data).sort()).toEqual(['auto_close_fullscreen_views', 'id', 'is_superuser', 'role', 'username'])
      expect(JSON.stringify(dump)).not.toMatch(SEED_PERSONAL_DATA)
      expect((await cachedUrls(page)).filter((url) => url.includes('/api/'))).toEqual([])
    } finally {
      await page.unroute(API)
    }
    // the server is back: the session is verified; the page re-reads (as on oilmill:resync)
    // and the banner goes
    await expect(indicator(page)).toContainText('Online', { timeout: 20_000 })
    const fresh = await page.evaluate(async () => {
      const cache = await import('/src/offline/readCache.js')
      const api = await import('/src/lib/api.js')
      return (await cache.readThrough('queue', () => api.fetchAll('/queue-tickets/?scope=active'))).fromCache
    })
    expect(fresh).toBe(false)
    await expect(banner(page)).toHaveCount(0)
    await expect(page.locator('body')).toContainText('C0001')
  })
})
