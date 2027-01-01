const { test, expect, request } = require('@playwright/test')
const { SEED_USERS, apiLogin, csrfHeaders, loginAs } = require('./authHelper')
const { isBatchPatch, isSetStatus, lane, openAddFlyout, openCollected, queueApi, recordRequests, ticketCard } = require('./helpers/queue')
const { confirmPickup } = require('./helpers/credits')

// long flows (API set-up, offline round trips): more than the default 30 s
test.describe.configure({ timeout: 90_000 })

// The queue flows of Phase 1 on the board (docs/specs/fase-2-ux-offline.md §2.2, D2-D4, E2),
// in litres: OLIO-3 of fase-2-funzioni-competitor.md (the device's oil unit is L by default).
const cardOf = (page, text) => page.locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: text })

test.describe('Coda molitura', () => {
  test('mostra le partite del seed nelle loro corsie, con numero e cliente', async ({ page }) => {
    await page.goto('/queue')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/^(Coda|Queue)$/)

    await expect(lane(page, 'queued').locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: "Giuseppe D'Angelo" })).toContainText('#1')
    await expect(lane(page, 'milling').locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: 'Società Agricola Olivi del Sud' })).toContainText('#2')
    await expect(lane(page, 'completed').locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: 'Zoë Ünal' })).toContainText('#3')
    // collected partite stay on the board (lane "Ritirate", closed by default) for two days
    await expect(cardOf(page, 'Anna Maria De Luca')).toHaveCount(0)
    await openCollected(page)
    await expect(lane(page, 'collected').locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: 'Anna Maria De Luca' })).toContainText('#4')
  })

  test('D4: la coda si aggiorna in tempo reale quando un altro utente accoda un cliente', async ({ page, baseURL }) => {
    // Audit H6: the board never refreshed. Realtime events (ids only) trigger a refetch;
    // the fallback poll is 30 s, so seeing the ticket within 10 s proves the websocket path.
    await page.goto('/queue')
    await expect(page.locator('[data-test-subj="queue-ticket-card"]').first()).toBeVisible()

    // Empty storage: inheriting the admin cookie, Django's login() would flush the admin session.
    const office = await request.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
    await apiLogin(office, SEED_USERS.office.username, SEED_USERS.office.password)
    const ticket = await queueApi(office).manualPartita('C0010', '123')
    try {
      await expect(lane(page, 'queued').locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: 'Cliente E2E 10' })).toBeVisible({ timeout: 10_000 })
    } finally {
      await queueApi(office).dispose(ticket)
      await office.dispose()
    }
  })

  test('D4: il logout dello stesso account da un altro tablet non ferma gli aggiornamenti live', async ({ page, baseURL }) => {
    // Security review M3: logout closed the sockets of the *user* on every device, and the
    // client never reconnected: the other tablets went silent until a reload.
    await loginAs(page, 'tablet')
    await page.goto('/queue')
    await expect(page.locator('[data-test-subj="queue-ticket-card"]').first()).toBeVisible()

    const empty = { cookies: [], origins: [] }
    const otherTablet = await request.newContext({ baseURL, storageState: empty })
    await apiLogin(otherTablet, SEED_USERS.tablet.username, SEED_USERS.tablet.password)
    expect((await otherTablet.post('/api/v1/auth/logout/', { headers: await csrfHeaders(otherTablet) })).ok()).toBeTruthy()

    const office = await request.newContext({ baseURL, storageState: empty })
    await apiLogin(office, SEED_USERS.office.username, SEED_USERS.office.password)
    const ticket = await queueApi(office).manualPartita('C0013', '99')
    try {
      // the fallback poll is 30 s: seeing it within 10 s proves this tablet's socket is alive
      await expect(cardOf(page, 'Cliente E2E 13')).toBeVisible({ timeout: 10_000 })
    } finally {
      await queueApi(office).dispose(ticket)
      await otherTablet.dispose()
      await office.dispose()
    }
  })

  test('D2, E2: due pesate di un cliente: una partita, molitura e olio in una richiesta, ritiro, annulla', async ({ page }) => {
    // One partita per customer, buttons from the server's allowed transitions, the completion
    // with its litres in ONE set-status, the undo of the header by event id.
    const q = queueApi(page)
    const headers = await csrfHeaders(page.request)
    const setCapacity = (value) => page.request.patch('/api/v1/app-settings/', { data: { milling_capacity: value }, headers })
    for (const gross of ['200', '150']) await q.validatedWeighing('C0014', gross)
    // room for two more in milling whatever the other tests left there; the mill's value comes back
    const capacity = (await (await page.request.get('/api/v1/app-settings/')).json()).milling_capacity
    expect((await setCapacity(50)).ok()).toBeTruthy()
    try {
      await page.goto('/queue')
      const flyout = await openAddFlyout(page)
      const suggestion = flyout.locator('[data-test-subj="queue-suggestion-card"]').filter({ hasText: 'C0014' })
      await expect(suggestion).toContainText(/2 (pesate|weighings)/)
      await suggestion.locator('[data-test-subj="queue-suggestion-enqueue"]').dblclick() // a double click still makes one partita
      await expect(suggestion).toHaveCount(0)
      await flyout.locator('[data-test-subj="drawer-close"]').click()

      const card = cardOf(page, 'Cliente E2E 14')
      await expect(card).toHaveCount(1)
      await expect(lane(page, 'queued').locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: 'Cliente E2E 14' })).toBeVisible()
      // 200 kg gross = 2 crates (11 kg) -> 189; 150 kg = 1 crate (5.5 kg) -> 144.5
      await expect(card).toContainText(/333[.,]5/)
      await expect(card.locator('[data-test-subj="queue-action-collected"]')).toHaveCount(0) // not offered while queued

      const statusRequests = recordRequests(page, isSetStatus)
      const batchPatches = recordRequests(page, isBatchPatch)
      await card.locator('[data-test-subj="queue-action-milling"]').click()
      await expect(lane(page, 'milling').locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: 'Cliente E2E 14' })).toBeVisible()
      await card.locator('[data-test-subj="queue-action-completed"]').click()
      const dialog = page.locator('[data-test-subj="queue-complete-dialog"]')
      // the field has the cursor: the dialog was opened to type the litres
      await expect(dialog.locator('[data-test-subj="queue-batch-liters"]')).toBeFocused()
      await dialog.locator('[data-test-subj="queue-batch-liters"]').fill('52.4')
      await expect(dialog.locator('[data-test-subj="oil-help"]')).toContainText(/48[.,]00 kg/)
      await dialog.locator('[data-test-subj="queue-complete-submit"]').click()
      await expect(dialog).toHaveCount(0)

      const ready = lane(page, 'completed').locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: 'Cliente E2E 14' })
      await expect(ready.locator('[data-test-subj="queue-batch-oil"]')).toContainText(/52[.,]40 L/)
      // 52.4 L x 0.916 = 48.00 kg on 333.5 kg: 14.39 %, i.e. 0.157 L/kg
      await expect(ready.locator('[data-test-subj="queue-batch-oil"]')).toContainText(/14[.,]39%/)
      await expect(ready.locator('[data-test-subj="queue-batch-oil"]')).toContainText(/0[.,]157/)
      // one operation: start, then the completion with its litres; never a PATCH of the batch
      expect(statusRequests.map((sent) => sent.body.status)).toEqual(['milling', 'completed'])
      expect(statusRequests[1].body.oil_liters).toBe('52.4')
      expect(batchPatches).toEqual([])

      // Read the ticket ID before moving to collected: after multiple repetitions, the collected
      // lane can hold several C0014 tickets (moved there by the finally block), so we must
      // identify this specific ticket by ID rather than by customer name text alone.
      const thisTicketId = await ready.getAttribute('data-ticket-id')
      await ready.locator('[data-test-subj="queue-action-collected"]').click()
      await confirmPickup(page) // the office confirms the open balance
      await openCollected(page)
      await expect(lane(page, 'collected').locator(`[data-test-subj="queue-ticket-card"][data-ticket-id="${thisTicketId}"]`)).toBeVisible()

      // E2: the undo of the header undoes the pickup through its audit event
      const undo = page.locator('[data-test-subj="undo-button"]')
      await expect(undo).toBeEnabled()
      await undo.click()
      await expect(lane(page, 'completed').locator(`[data-test-subj="queue-ticket-card"][data-ticket-id="${thisTicketId}"]`).locator('[data-test-subj="queue-action-collected"]')).toBeVisible()
      const ticketId = Number(thisTicketId)
      expect(await q.ticketStatus(ticketId)).toBe('completed')
    } finally {
      // a partita left milling by a failure would fill the seed's single slot;
      // a completed ticket (with oil) blocks a new enqueue for the same customer on the next
      // repetition: move it to collected so the active-ticket constraint is lifted
      const c14 = (await q.active()).filter((ticket) => ticket.customer?.customer_number === 'C0014')
      for (const item of c14) {
        if (item.status === 'completed') await q.setStatus(item, 'collected').catch(() => {})
        else await q.dispose(item)
      }
      expect((await setCapacity(capacity)).ok()).toBeTruthy()
    }
  })

  test('D3: un ticket rimesso in coda tiene il suo numero e torna in fondo, anche sulla TV', async ({ page }) => {
    // Per-campaign numbering: a number is never reassigned, the order is the server-side
    // position. Dedicated tickets (C0011, C0012) leave the seeded ones untouched.
    const q = queueApi(page)
    const headers = await csrfHeaders(page.request)
    const setCapacity = (value) => page.request.patch('/api/v1/app-settings/', { data: { milling_capacity: value }, headers })
    const order = (texts, ...needles) => needles.map((needle) => texts.findIndex((text) => text.includes(needle)))

    // room for two more in milling whatever the other tests left there; the mill's value comes back
    const capacity = (await (await page.request.get('/api/v1/app-settings/')).json()).milling_capacity
    expect((await setCapacity(50)).ok()).toBeTruthy()
    const first = await q.manualPartita('C0011', '200')
    const second = await q.manualPartita('C0012', '200')
    try {
      expect(second.queue_number).toBe(first.queue_number + 1)
      await q.setStatus(first, 'milling')
      await q.setStatus(first, 'queued') // back in the queue: same number, after the other ticket

      await page.goto('/queue')
      const queued = lane(page, 'queued').locator('[data-test-subj="queue-ticket-card"]')
      await expect(ticketCard(page, first)).toContainText(`#${first.queue_number}`)
      await expect(ticketCard(page, second)).toBeVisible()
      const [secondCard, firstCard] = order(await queued.allInnerTexts(), 'Cliente E2E 12', 'Cliente E2E 11')
      expect(secondCard).toBeGreaterThanOrEqual(0)
      expect(secondCard).toBeLessThan(firstCard)

      // The TV lists the partite in milling by queue position, not by number.
      await q.setStatus(second, 'milling')
      await q.setStatus(first, 'milling')
      await page.goto('/public_queue')
      const millingRows = page.locator('[data-test-subj="public-milling-item"]').filter({ hasText: /C001[12]/ })
      await expect(millingRows).toHaveCount(2)
      const [secondRow, firstRow] = order(await millingRows.allInnerTexts(), 'C0012', 'C0011')
      expect(secondRow).toBe(0)
      expect(firstRow).toBe(1)
      await expect(millingRows.nth(1)).toContainText(`#${first.queue_number}`)
    } finally {
      // only partite not yet milled can be removed: back in the queue first
      for (const ticket of [first, second]) {
        await q.setStatus(ticket, 'queued').catch(() => {})
        expect((await page.request.post(`/api/v1/queue-tickets/${ticket.id}/remove/`, { headers })).status()).toBe(200)
      }
      expect((await setCapacity(capacity)).ok()).toBeTruthy()
    }
  })
})

test("l'email al cliente si invia solo a mano e un canale non utilizzabile lo dice", async ({ page }) => {
  // Anna Maria De Luca: seeded collected, with an email but no consent (F8: off until the
  // office records it): the button is disabled and says why, nothing is sent (notices.spec.js)
  await page.goto('/queue')
  await openCollected(page)
  const card = cardOf(page, 'Anna Maria De Luca')
  await expect(card).toBeVisible()
  const email = card.locator('[data-test-subj="queue-notify-email"]')
  await expect(email).toHaveAttribute('data-reason', 'no_consent')
  await expect(email).toBeDisabled()
})
