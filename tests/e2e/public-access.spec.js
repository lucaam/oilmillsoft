const { test, expect } = require('@playwright/test')
const { login, logout, createUser } = require('./authHelper')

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
    // Seed: ticket #1 is Giuseppe D'Angelo, born 1975-03-15. The TV shows the token as a QR
    // code to everybody: no unlock link on the TV, and the year alone is not enough.
    const queue = await (await page.request.get('/api/v1/public-queue/')).json()
    const ticket = queue.queue.find((item) => item.queue_number === 1)
    expect(ticket.public_unlock_url).toBeUndefined()
    const detail = await (await page.request.get(`/api/v1/public/links/${ticket.public_token}/`)).json()
    expect(detail.weighing.public_unlock_url).toContain(`t=${ticket.public_token}`)

    await page.goto(`/public/unlock?t=${ticket.public_token}`)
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
    await expect(page.locator('body')).toContainText('Stato lavorazione')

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
})