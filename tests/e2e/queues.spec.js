const { test, expect, request } = require('@playwright/test')
const { SEED_USERS, apiLogin, csrfHeaders, loginAs } = require('./authHelper')

test.describe('Coda molitura', () => {
  test('mostra le partite del seed con numero e cliente', async ({ page }) => {
    await page.goto('/queue')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Coda Attiva|Active Queue/i)

    const cards = page.locator('[data-test-subj="queue-ticket-card"]')
    await expect(cards.filter({ hasText: "Giuseppe D'Angelo" })).toContainText('#1')
    await expect(cards.filter({ hasText: 'Società Agricola Olivi del Sud' })).toContainText('#2')
    await expect(cards.filter({ hasText: 'Zoë Ünal' })).toContainText('#3')
    // collected tickets stay on the board (status "Ritirato") until the operator archives them
    await expect(cards.filter({ hasText: 'Anna Maria De Luca' })).toContainText('#4')
    await expect(cards.filter({ hasText: 'Anna Maria De Luca' })).toContainText(/Ritirato|Collected/)
  })

  test('la coda si aggiorna in tempo reale quando un altro utente accoda un cliente', async ({ page, baseURL }) => {
    // Audit H6: the board never refreshed. Realtime events (ids only) trigger a refetch;
    // the fallback poll is 30 s, so seeing the ticket within 10 s proves the websocket path.
    await page.goto('/queue')
    await expect(page.locator('[data-test-subj="queue-ticket-card"]').first()).toBeVisible()

    // Empty storage: inheriting the admin cookie, Django's login() would flush the admin session.
    const office = await request.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
    await apiLogin(office, SEED_USERS.office.username, SEED_USERS.office.password)
    const search = await (await office.get('/api/v1/customers/?search=C0010')).json()
    const customer = search.results.find((item) => item.customer_number === 'C0010')
    const enqueue = await office.post('/api/v1/queue-tickets/enqueue-customer/', {
      data: { customer_id: customer.id, olives_kg: 123 },
      headers: await csrfHeaders(office),
    })
    expect(enqueue.ok()).toBeTruthy()

    await expect(page.locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: 'Cliente E2E 10' })).toBeVisible({ timeout: 10_000 })
    await office.dispose()
  })

  test('il logout dello stesso account da un altro tablet non ferma gli aggiornamenti live', async ({ page, baseURL }) => {
    // Security review M3: logout closed the sockets of the *user* on every device, and the
    // client never reconnected: the other tablets went silent until a reload.
    await loginAs(page, 'tablet')
    await page.goto('/queue')
    const cards = page.locator('[data-test-subj="queue-ticket-card"]')
    await expect(cards.first()).toBeVisible()

    const empty = { cookies: [], origins: [] }
    const otherTablet = await request.newContext({ baseURL, storageState: empty })
    await apiLogin(otherTablet, SEED_USERS.tablet.username, SEED_USERS.tablet.password)
    expect((await otherTablet.post('/api/v1/auth/logout/', { headers: await csrfHeaders(otherTablet) })).ok()).toBeTruthy()

    const office = await request.newContext({ baseURL, storageState: empty })
    await apiLogin(office, SEED_USERS.office.username, SEED_USERS.office.password)
    const headers = await csrfHeaders(office)
    const search = await (await office.get('/api/v1/customers/?search=C0013')).json()
    const customer = search.results.find((item) => item.customer_number === 'C0013')
    const enqueue = await office.post('/api/v1/queue-tickets/enqueue-customer/', { data: { customer_id: customer.id, olives_kg: 99 }, headers })
    expect(enqueue.ok()).toBeTruthy()
    const ticket = await enqueue.json()
    try {
      // the fallback poll is 30 s: seeing it within 10 s proves this tablet's socket is alive
      await expect(cards.filter({ hasText: 'Cliente E2E 13' })).toBeVisible({ timeout: 10_000 })
    } finally {
      await office.post(`/api/v1/queue-tickets/${ticket.id}/remove/`, { headers })
      await otherTablet.dispose()
      await office.dispose()
    }
  })

  test('un ticket rimesso in coda tiene il suo numero e torna in fondo, anche sulla TV', async ({ page }) => {
    // Per-campaign numbering: a number is never reassigned, the order is the server-side
    // position. Dedicated tickets (C0011, C0012) leave the seeded ones untouched.
    const api = page.request
    const headers = await csrfHeaders(api)
    const setCapacity = (value) => api.patch('/api/v1/app-settings/', { data: { milling_capacity: value }, headers })
    const setStatus = async (ticket, status) => {
      const response = await api.post(`/api/v1/queue-tickets/${ticket.id}/set-status/`, { data: { status }, headers })
      expect(response.ok(), `${status}: ${await response.text()}`).toBeTruthy()
    }
    const enqueue = async (customerNumber) => {
      const search = await (await api.get(`/api/v1/customers/?search=${customerNumber}`)).json()
      const customer = search.results.find((item) => item.customer_number === customerNumber)
      const response = await api.post('/api/v1/queue-tickets/enqueue-customer/', { data: { customer_id: customer.id, olives_kg: 200 }, headers })
      expect(response.ok()).toBeTruthy()
      return response.json()
    }
    const order = (texts, ...needles) => needles.map((needle) => texts.findIndex((text) => text.includes(needle)))

    expect((await setCapacity(3)).ok()).toBeTruthy()
    const first = await enqueue('C0011')
    const second = await enqueue('C0012')
    try {
      expect(second.queue_number).toBe(first.queue_number + 1)
      await setStatus(first, 'milling')
      await setStatus(first, 'queued') // back in the queue: same number, after the other ticket

      await page.goto('/queue')
      const cards = page.locator('[data-test-subj="queue-ticket-card"]')
      await expect(cards.filter({ hasText: 'Cliente E2E 11' })).toContainText(`#${first.queue_number}`)
      const [secondCard, firstCard] = order(await cards.allInnerTexts(), 'Cliente E2E 12', 'Cliente E2E 11')
      expect(secondCard).toBeGreaterThanOrEqual(0)
      expect(secondCard).toBeLessThan(firstCard)

      // The TV lists the partite in milling by queue position, not by number.
      await setStatus(second, 'milling')
      await setStatus(first, 'milling')
      await page.goto('/public_queue')
      const millingRows = page.locator('h4').filter({ hasText: /C001[12]/ })
      await expect(millingRows).toHaveCount(2)
      const [secondRow, firstRow] = order(await millingRows.allInnerTexts(), 'C0012', 'C0011')
      expect(secondRow).toBe(0)
      expect(firstRow).toBe(1)
      await expect(millingRows.nth(1)).toContainText(`#${first.queue_number}`)
    } finally {
      for (const ticket of [first, second]) await api.post(`/api/v1/queue-tickets/${ticket.id}/remove/`, { headers })
      expect((await setCapacity(1)).ok()).toBeTruthy()
    }
  })
})
