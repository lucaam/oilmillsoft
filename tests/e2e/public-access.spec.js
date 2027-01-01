const { test, expect, devices } = require('@playwright/test')
const { apiAs } = require('./authHelper')
const { api } = require('./helpers/fase2')

// defaultBrowserType cannot change inside a file (it needs another worker): Pixel 7 is Chromium anyway
const { defaultBrowserType: _browser, ...PIXEL_7 } = devices['Pixel 7']
const PUBLIC_QUEUE_API = '**/api/v1/public-queue/'

// A public payload as the server builds it (masked names), with `ready` partite ready for pickup.
function fakePublicQueue({ ready = 0, milling = 0, queued = 0 } = {}) {
  const statuses = [...Array(milling).fill('milling'), ...Array(ready).fill('completed'), ...Array(queued).fill('queued')]
  return {
    queue: statuses.map((status, idx) => ({
      id: idx + 1,
      queue_number: idx + 1,
      position: idx + 1,
      status,
      olives_kg: 200 + idx,
      oil_liters: status === 'completed' ? 30 : 0,
      started_at: status === 'queued' ? null : new Date(Date.now() - 20 * 60000).toISOString(),
      completed_at: status === 'completed' ? new Date(Date.now() - (ready - idx) * 60000).toISOString() : null,
      customer: { full_name: null, masked: `T*** ${idx + 1}`, customer_number: `T${String(idx + 1).padStart(3, '0')}` },
    })),
    insights: { kpis: { avg_milling_minutes: 50 }, queue_snapshot: { predicted_next_start_in_minutes: 10 }, predictions: [] },
    branding: { mill_name: 'Terravecchia', mill_logo_url: '' },
    public_queue: { carousel_enabled: true, max_cards_per_page: 4, carousel_seconds: 15 },
  }
}

// "settings page can scroll vertically" moved to settings.spec.js (WP0 of fase-2-ux-offline.md).
test.describe('Public Access And Layout', () => {
  // Public screens are used by anonymous visitors (TV, customers' phones).
  test.use({ storageState: { cookies: [], origins: [] } })

  test('public routes are accessible without login and login page hides notifications', async ({ page }) => {
    const queue = await (await page.request.get('/api/v1/public-queue/')).json()
    const token = queue.queue.find((ticket) => ticket.public_token)?.public_token
    expect(token).toBeTruthy()
    await page.goto(`/public/unlock?t=${token}`)
    await expect(page.locator('body')).toContainText(/Sblocco nome pubblico|Unlock/i)
    await expect(page.getByRole('button', { name: /Notifiche|Notifications/i })).toHaveCount(0)

    await page.goto('/#/public_queue')
    await expect(page.locator('body')).toContainText(/Dashboard pubblica in tempo reale|Pronti al ritiro|Stato lavorazione|Live public dashboard|Ready for pickup|Milling status/i)
    await expect(page.getByRole('button', { name: /Notifiche|Notifications/i })).toHaveCount(0)

    await page.goto('/')
    await expect(page.locator('body')).toContainText(/Accedi con le tue credenziali|Sign in with your credentials/i)
    await expect(page.getByRole('button', { name: /Notifiche|Notifications/i })).toHaveCount(0)
  })

  test('la coda pubblica non espone mai i nomi completi dei clienti', async ({ page }) => {
    // Audit S1: insights.predictions[].customer_name leaked full names to anonymous visitors.
    const seededNames = ["Giuseppe D'Angelo", 'Società Agricola Olivi del Sud', 'Zoë Ünal', 'Anna Maria De Luca']
    const api = await page.request.get('/api/v1/public-queue/')
    expect(api.ok()).toBeTruthy()
    const raw = await api.text()
    for (const name of seededNames) expect(raw).not.toContain(name)

    await page.goto('/public_queue')
    await expect(page.locator('[data-test-subj="public-ticket-card"]').first()).toBeVisible()
    for (const name of seededNames) await expect(page.locator('body')).not.toContainText(name)
    await expect(page.locator('body')).toContainText('Z*** Ü***')
  })

  test('lo sblocco del nome funziona solo dal link con token e con la data di nascita completa', async ({ page }) => {
    // Seed: ticket #1 is Giuseppe D'Angelo, born 1975-03-15. The TV shows its QR to everybody:
    // no unlock link on the TV, its token opens no receipt's link, and the year alone is not enough.
    const queue = await (await page.request.get('/api/v1/public-queue/')).json()
    const ticket = queue.queue.find((item) => item.queue_number === 1)
    expect(ticket.public_unlock_url).toBeUndefined()
    expect((await page.request.get(`/api/v1/public/links/${encodeURIComponent(ticket.public_token)}/`)).status()).toBe(404)
    // the receipt's link of the partita's weighing, as the office gives it ("Rigenera link pubblico")
    const office = await apiAs('office')
    let token
    try {
      const client = api(office.request)
      const weighings = await client.getJson('/weighings/?page_size=200')
      const weighing = (weighings.results ?? weighings).find((item) => item.queue_ticket_id === ticket.id)
      expect(weighing, 'the weighing of ticket #1').toBeTruthy()
      token = await client.reissuePublicToken(weighing)
    } finally {
      await office.dispose()
    }
    const detail = await (await page.request.get(`/api/v1/public/links/${token}/`)).json()
    expect(detail.weighing.public_unlock_url).toContain(`t=${token}`)

    await page.goto(`/public/unlock?t=${token}`)
    await page.locator('[data-test-subj="public-unlock-birth-date"]').fill('1975-03-16')
    await page.locator('[data-test-subj="public-unlock-submit"]').click()
    await expect(page.locator('body')).toContainText(/non corrisponde/i)

    await page.locator('[data-test-subj="public-unlock-birth-date"]').fill('1975-03-15')
    await page.locator('[data-test-subj="public-unlock-submit"]').click()
    await expect(page.locator('body')).toContainText("Giuseppe D'Angelo")

    await page.goto('/public/unlock?ticket_id=1')
    await expect(page.locator('body')).toContainText(/Link non valido|Invalid link/)
  })

  test('public queue shows customer code alongside visible customer details', async ({ page }) => {
    // ?lang= pins the TV language whatever the browser's: the E2E browser is English
    await page.goto('/#/public_queue?lang=it')
    await expect(page.locator('[data-test-subj="public-ticket-card"]').first()).toContainText('Codice cliente')
    await expect(page.locator('body')).toContainText('Stato della molitura')

    // not remembered: without the parameter the screen follows the browser again, and
    // <html lang> follows the language (index.html says "it")
    await page.goto('/#/public_queue')
    await page.reload() // a hash change alone does not restart the app
    await expect(page.locator('[data-test-subj="public-ticket-card"]').first()).toContainText('Customer code')
    await expect(page.locator('body')).toContainText('Milling status')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  })

  test('public queue keeps cards readable when many completed orders are present', async ({ page }) => {
    const fakeQueue = Array.from({ length: 60 }).map((_, idx) => ({
      id: idx + 1,
      queue_number: idx + 1,
      status: idx < 45 ? 'completed' : (idx < 52 ? 'queued' : 'milling'),
      olives_kg: (120 + idx).toFixed(2),
      weighing_id: null,
      customer: {
        full_name: null,
        masked: `CLI*** TES*** ${idx + 1}`,
        customer_number: `C${String(idx + 1).padStart(4, '0')}`,
      },
    }))

    await page.route('**/api/v1/public-queue/', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          queue: fakeQueue,
          branding: { mill_name: 'Terravecchia', mill_logo_url: '' },
          public_queue: {
            carousel_enabled: true,
            max_cards_per_page: 8,
            carousel_seconds: 2,
          },
        }),
      })
    })

    await page.route('**/api/v1/operations/insights/', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          kpis: { avg_milling_minutes: 50 },
          queue_snapshot: { predicted_next_start_in_minutes: 10 },
          predictions: [],
        }),
      })
    })

    await page.goto('/#/public_queue')
    await expect(page.locator('[data-test-subj="public-ticket-card"]').first()).toBeVisible()

    const metrics = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('[data-test-subj="public-ticket-card"]'))
      const heights = cards.map((card) => card.getBoundingClientRect().height)
      return {
        count: cards.length,
        minHeight: heights.length ? Math.min(...heights) : 0,
        maxHeight: heights.length ? Math.max(...heights) : 0,
      }
    })

    expect(metrics.count).toBeGreaterThan(0)
    expect(metrics.count).toBeLessThanOrEqual(8)
    expect(metrics.minHeight).toBeGreaterThan(30)
    expect(metrics.maxHeight).toBeGreaterThanOrEqual(metrics.minHeight)
    await expect(page.locator('body')).toContainText(/(Pagina|Page) 1\/\d+|(cambio tra|next in) \d+s/i)
  })

  test('public queue carousel rotates ready pages automatically', async ({ page }) => {
    const fakeQueue = Array.from({ length: 6 }).map((_, idx) => ({
      id: idx + 1,
      queue_number: idx + 1,
      status: 'completed',
      olives_kg: (220 + idx).toFixed(2),
      weighing_id: null,
      customer: {
        full_name: null,
        masked: `ROT*** ${idx + 1}`,
        customer_number: `R${String(idx + 1).padStart(3, '0')}`,
      },
    }))

    await page.route('**/api/v1/public-queue/', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          queue: fakeQueue,
          branding: { mill_name: 'Terravecchia', mill_logo_url: '' },
          public_queue: {
            carousel_enabled: true,
            max_cards_per_page: 2,
            carousel_seconds: 1,
          },
        }),
      })
    })

    await page.route('**/api/v1/operations/insights/', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          kpis: { avg_milling_minutes: 50 },
          queue_snapshot: { predicted_next_start_in_minutes: 10 },
          predictions: [],
        }),
      })
    })

    await page.goto('/#/public_queue')
    await expect(page.locator('body')).toContainText(/(Pagina|Page) 1\/3/i)
    await expect(page.locator('[data-test-subj="public-ticket-card"]').first()).toContainText(/ROT\*\*\* 1/i)

    await expect.poll(async () => {
      return await page.locator('[data-test-subj="public-carousel-page"]').first().innerText()
    }, { timeout: 5000 }).toMatch(/(Pagina|Page) [23]\/3/i)
  })

  test('la TV dice quando i dati non sono aggiornati e torna normale quando la coda risponde', async ({ page }) => {
    // G5 of fase-2-ux-offline.md §4.2: one poll every 30 s; "stale" from the first failed one,
    // with the age of the data once it passes a minute
    await page.clock.install()
    await page.goto('/public_queue')
    const card = page.locator('[data-test-subj="public-ticket-card"]').first()
    const stale = page.locator('[data-test-subj="public-stale"]')
    await expect(card).toBeVisible()
    await expect(stale).toHaveCount(0)

    let refused = 0
    await page.route(PUBLIC_QUEUE_API, (route) => {
      refused += 1
      return route.fulfill({ status: 503, contentType: 'text/plain', body: 'Service Unavailable' })
    })
    await page.clock.fastForward(30_000)
    await expect.poll(() => refused).toBe(1)
    await expect(stale).toHaveText(/^(Data not updated|Dati non aggiornati)$/) // a failed refresh is news at once
    await page.clock.fastForward(31_000)
    await expect.poll(() => refused).toBe(2)
    await expect(stale).toBeVisible()
    await expect(stale).toContainText(/1 min/)
    await expect(card).toBeVisible() // the last data stay on screen, marked as old
    await expect(page.locator('[data-test-subj="public-error"]')).toHaveCount(0)

    await page.unroute(PUBLIC_QUEUE_API)
    const answered = page.waitForResponse((response) => response.url().includes('/api/v1/public-queue/') && response.status() === 200)
    await page.clock.fastForward(30_000)
    await answered
    await expect(stale).toHaveCount(0)
  })

  test('senza risposta al primo caricamento la TV dice che la coda non è disponibile, non che è vuota', async ({ page }) => {
    await page.route(PUBLIC_QUEUE_API, (route) => route.fulfill({ status: 503, contentType: 'text/plain', body: 'Service Unavailable' }))
    await page.goto('/public_queue')
    await expect(page.locator('[data-test-subj="public-error"]')).toBeVisible()
    await expect(page.locator('body')).not.toContainText(/No tickets with an active QR|Nessun ticket con QR/)
    await expect(page.locator('[data-test-subj="public-ticket-list"]')).toHaveCount(0)
  })

  test.describe('@phone', () => {
    test.use(PIXEL_7)

    test('@phone la coda pubblica sul telefono scorre fino ai pronti al ritiro', async ({ page }) => {
      // G6: the kiosk layout (100vh, overflow hidden) cut the "ready" list on phones
      await page.route(PUBLIC_QUEUE_API, (route) => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(fakePublicQueue({ ready: 30, milling: 2, queued: 6 })),
      }))
      await page.goto('/public_queue')
      await expect(page.locator('[data-test-subj="public-kiosk"]')).toHaveAttribute('data-layout', 'scroll')
      const ready = page.locator('[data-test-subj="public-status-panel"] [data-test-subj="public-ready-item"]')
      await expect(ready).toHaveCount(30)
      const lastReady = ready.last()
      await expect(lastReady).not.toBeInViewport()

      // the page itself scrolls, as with a finger: no inner box, nothing hidden
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await expect(lastReady).toBeInViewport()
      await expect(lastReady).toContainText('T032')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    })

    test('@phone la coda pubblica sul telefono mette lo stato della molitura sotto le schede, a tutta larghezza', async ({ page }) => {
      await page.route(PUBLIC_QUEUE_API, (route) => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(fakePublicQueue({ ready: 3, milling: 1, queued: 2 })),
      }))
      await page.goto('/public_queue')
      const list = page.locator('[data-test-subj="public-ticket-list"]')
      const panel = page.locator('[data-test-subj="public-status-panel"]')
      await expect(panel.locator('[data-test-subj="public-ready-item"]')).toHaveCount(3)
      const [cards, status] = [await list.boundingBox(), await panel.boundingBox()]
      expect(status.y).toBeGreaterThanOrEqual(cards.y + cards.height)
      expect(Math.round(status.width)).toBe(Math.round(cards.width))
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    })
  })
})