const { test, expect, request } = require('@playwright/test')
const { SEED_USERS, apiLogin, csrfHeaders } = require('./authHelper')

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
})
