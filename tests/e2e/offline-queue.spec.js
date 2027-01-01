const path = require('path')
const { test, expect } = require('@playwright/test')
const { AUTH_DIR, SEED_USERS, apiAs, login, loginAs } = require('./authHelper')
const { SEED_PERSONAL_DATA, dumpIndexedDb, goOffline, goOnline } = require('./helpers/offline')
const { isBatchPatch, isSetStatus, lane, queueApi, recordRequests, ticketCard, withAdminCapacity } = require('./helpers/queue')

// long flows (API set-up, offline round trips): more than the default 30 s
test.describe.configure({ timeout: 90_000 })

// The queue offline (docs/specs/fase-2-ux-offline.md §3.1, §3.3, §3.6, catalogue I3-I6, I13,
// I14): the operation waits on the device, the card shows it, the server receives it once.
// I12b (reload offline from the service worker) is out: no HTTPS on the LAN, no service worker.
// The "other device" is an API context (apiAs), never touched by setOffline.

// Status changes of a ticket as the audit has them (STAFF reads the audit).
async function statusEvents(ticketId) {
  const admin = await apiAs('admin')
  try {
    return await queueApi(admin).statusEvents(ticketId)
  } finally {
    await admin.dispose()
  }
}

async function partita(customerNumber, kg, status = 'queued') {
  const office = await apiAs('office')
  try {
    const q = queueApi(office)
    const ticket = await q.manualPartita(customerNumber, kg)
    if (status === 'milling') await q.setStatus(ticket, 'milling')
    return ticket
  } finally {
    await office.dispose()
  }
}

async function dispose(ticket) {
  if (!ticket) return
  const office = await apiAs('office')
  try {
    await queueApi(office).dispose(ticket)
  } finally {
    await office.dispose()
  }
}

async function serverStatus(ticketId) {
  const office = await apiAs('office')
  try {
    return await queueApi(office).ticketStatus(ticketId)
  } finally {
    await office.dispose()
  }
}

test.describe('Coda offline', () => {
  test('I3: offline "Avvia" va subito in molitura in attesa; online arriva UNA volta, con l\'ora del fatto', async ({ page, context }) => {
    await withAdminCapacity(2, async () => {
      const ticket = await partita('C0036', '180.00')
      try {
        await loginAs(page, 'tablet')
        await page.goto('/queue')
        const card = ticketCard(page, ticket)
        await expect(card.locator('[data-test-subj="queue-action-milling"]')).toBeEnabled()

        await goOffline(context, page)
        // nothing reaches the board offline: the badge never says "live"
        await expect(page.locator('[data-test-subj="queue-realtime"]')).toHaveAttribute('data-updates', 'offline')
        await card.locator('[data-test-subj="queue-action-milling"]').click()
        await expect(lane(page, 'milling').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
        await expect(card.locator('[data-test-subj="queue-card-pending"]')).toBeVisible()
        // the queue's estimate is not the milling's: no end until the server has the start
        await expect(card.locator('[data-test-subj="queue-card-details"]')).not.toContainText(/fine stimata|fine a momenti|estimated end|ending any moment/)
        expect(await serverStatus(ticket.id)).toBe('queued')
        // nothing personal on the device: the board's snapshot and the outbox
        expect(JSON.stringify(await dumpIndexedDb(page))).not.toMatch(SEED_PERSONAL_DATA)

        await goOnline(context, page)
        await expect(card.locator('[data-test-subj="queue-card-pending"]')).toHaveCount(0, { timeout: 20_000 })
        await expect(lane(page, 'milling').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
        expect(await serverStatus(ticket.id)).toBe('milling')
        const events = await statusEvents(ticket.id)
        expect(events).toHaveLength(1)
        expect(events[0].payload.client?.queued_at).toBeTruthy()
        expect(events[0].actor_username).toBe(SEED_USERS.tablet.username)
      } finally {
        await dispose(ticket)
      }
    })
  })

  test('I4: offline "Avvia" mentre l\'ufficio avvia e completa: conflitto, "tieni il server" svuota l\'outbox', async ({ page, context }) => {
    await withAdminCapacity(3, async () => {
      const ticket = await partita('C0037', '160.00')
      try {
        await loginAs(page, 'tablet')
        await page.goto('/queue')
        const card = ticketCard(page, ticket)
        await expect(card.locator('[data-test-subj="queue-action-milling"]')).toBeEnabled()
        await goOffline(context, page)
        await card.locator('[data-test-subj="queue-action-milling"]').click()
        await expect(card.locator('[data-test-subj="queue-card-pending"]')).toBeVisible()

        const office = await apiAs('office')
        try {
          await queueApi(office).setStatus(ticket, 'milling')
          await queueApi(office).setStatus(ticket, 'completed')
        } finally {
          await office.dispose()
        }

        await goOnline(context, page)
        await expect(card.locator('[data-test-subj="queue-card-conflict"]')).toBeVisible({ timeout: 20_000 })
        await expect(page.locator('[data-test-subj="sync-banner"]')).toContainText(/1 (operazione|operation)/)
        await card.locator('[data-test-subj="queue-card-resolve"]').click()
        const modal = page.locator('[data-test-subj="conflict-modal"]')
        await expect(modal.locator('[data-test-subj="conflict-server"]')).toContainText(/Pronta|Ready/)
        await expect(modal.locator('#conflict-choice-server')).toBeChecked()
        await modal.locator('[data-test-subj="conflict-confirm"]').click()
        await expect(modal).toHaveCount(0)
        await expect(card.locator('[data-test-subj="queue-card-conflict"]')).toHaveCount(0)
        await expect(lane(page, 'completed').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
        await expect(page.locator('[data-test-subj="sync-banner"]')).toHaveCount(0)
        expect(await serverStatus(ticket.id)).toBe('completed')
        const events = await statusEvents(ticket.id)
        expect(events.map((event) => event.actor_username)).toEqual([SEED_USERS.office.username, SEED_USERS.office.username])
      } finally {
        // completed without oil: it can go back and leave the queue
        const office = await apiAs('office')
        try {
          const q = queueApi(office)
          if ((await q.ticketStatus(ticket.id)) === 'completed') await q.setStatus(ticket, 'milling')
          await q.dispose(ticket)
        } finally {
          await office.dispose()
        }
      }
    })
  })

  test('I5: due tablet offline avviano la stessa partita: il secondo riceve "già applicata", nessun conflitto', async ({ browser }) => {
    await withAdminCapacity(2, async () => {
      const ticket = await partita('C0038', '140.00')
      const storageState = path.join(AUTH_DIR, 'tablet.json')
      const first = await browser.newContext({ storageState })
      const second = await browser.newContext({ storageState })
      try {
        const pages = [await first.newPage(), await second.newPage()]
        for (const page of pages) {
          await page.goto('/queue')
          await expect(ticketCard(page, ticket).locator('[data-test-subj="queue-action-milling"]')).toBeEnabled()
        }
        await goOffline(first, pages[0])
        await goOffline(second, pages[1])
        for (const page of pages) {
          await ticketCard(page, ticket).locator('[data-test-subj="queue-action-milling"]').click()
          await expect(ticketCard(page, ticket).locator('[data-test-subj="queue-card-pending"]')).toBeVisible()
        }
        await goOnline(first, pages[0])
        await expect.poll(() => serverStatus(ticket.id), { timeout: 20_000 }).toBe('milling')
        const answered = pages[1].waitForResponse((response) => isSetStatus(response.request()), { timeout: 30_000 })
        await goOnline(second, pages[1])
        const replay = await answered
        expect(replay.status()).toBe(200)
        expect((await replay.json()).already_applied).toBe(true)
        for (const page of pages) {
          const card = ticketCard(page, ticket)
          await expect(card.locator('[data-test-subj="queue-card-pending"]')).toHaveCount(0, { timeout: 20_000 })
          await expect(card.locator('[data-test-subj="queue-card-conflict"]')).toHaveCount(0)
          await expect(page.locator('[data-test-subj="conflict-modal"]')).toHaveCount(0)
          await expect(lane(page, 'milling').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
        }
        expect(await statusEvents(ticket.id)).toHaveLength(1)
      } finally {
        await first.close()
        await second.close()
        await dispose(ticket)
      }
    })
  })

  test('I6: offline completa con i litri e poi li corregge: UNA richiesta con i litri finali', async ({ page, context }) => {
    let ticket = null
    await withAdminCapacity(3, async () => {
      ticket = await partita('C0039', '300.00', 'milling')
    })
    try {
      await loginAs(page, 'tablet')
      await page.goto('/queue')
      const card = ticketCard(page, ticket)
      await expect(lane(page, 'milling').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
      const statusRequests = recordRequests(page, isSetStatus)
      const batchPatches = recordRequests(page, isBatchPatch)

      await goOffline(context, page)
      await card.locator('[data-test-subj="queue-action-completed"]').click()
      const dialog = page.locator('[data-test-subj="queue-complete-dialog"]')
      await dialog.locator('[data-test-subj="oil-unit-l"]').click()
      await dialog.locator('[data-test-subj="queue-batch-liters"]').fill('40')
      await dialog.locator('[data-test-subj="queue-complete-submit"]').click()
      await expect(dialog).toHaveCount(0)
      await expect(lane(page, 'completed').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
      await expect(card.locator('[data-test-subj="queue-card-pending-oil"]')).toContainText(/40[.,]00 L/)

      await card.locator('[data-test-subj="queue-card-menu"]').click()
      await page.locator('[data-test-subj="queue-menu-edit-oil"]').click()
      const edit = page.locator('[data-test-subj="queue-edit-oil-dialog"]')
      await expect(edit.locator('[data-test-subj="queue-batch-liters"]')).toHaveValue('40')
      await edit.locator('[data-test-subj="queue-batch-liters"]').fill('45')
      await edit.locator('[data-test-subj="queue-batch-save"]').click()
      await expect(edit).toHaveCount(0)
      await expect(card.locator('[data-test-subj="queue-card-pending-oil"]')).toContainText(/45[.,]00 L/)

      await goOnline(context, page)
      await expect(card.locator('[data-test-subj="queue-card-pending"]')).toHaveCount(0, { timeout: 20_000 })
      await expect(card.locator('[data-test-subj="queue-batch-oil"]')).toContainText(/45[.,]00 L/)
      expect(statusRequests).toHaveLength(1)
      expect(statusRequests[0].body).toMatchObject({ status: 'completed', expect_status: 'milling', oil_liters: '45' })
      expect(batchPatches).toEqual([])
      const office = await apiAs('office')
      try {
        expect((await queueApi(office).ticket(ticket.id)).batch).toMatchObject({ oil_liters: '45.00' })
      } finally {
        await office.dispose()
      }
    } finally {
      if ((await serverStatus(ticket.id)) === 'milling') await dispose(ticket)
    }
  })

  test("I13: logout con un'operazione in attesa; un altro utente vede solo il conteggio; al rientro l'invio parte", async ({ page }) => {
    await withAdminCapacity(2, async () => {
      const ticket = await partita('C0040', '120.00')
      const route = '**/api/v1/queue-tickets/*/set-status/'
      try {
        await loginAs(page, 'tablet')
        await page.goto('/queue')
        // the server refuses for now (500): the operation waits on the device, online
        await page.route(route, (request) => request.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"down"}' }))
        await ticketCard(page, ticket).locator('[data-test-subj="queue-action-milling"]').click()
        await expect(ticketCard(page, ticket).locator('[data-test-subj="queue-card-pending"]')).toBeVisible()

        await page.locator('[data-test-subj="shell-user-menu"]').click()
        await page.locator('[data-test-subj="shell-logout"]').click()
        const warning = page.locator('[data-test-subj="logout-pending-modal"]')
        await expect(warning).toContainText(/1/)
        await expect(page.locator('[data-test-subj="logout-pending-cancel"]')).toBeFocused()
        await page.locator('[data-test-subj="logout-pending-keep"]').click()
        await expect(page.locator('input[name="username"]')).toBeVisible()

        await login(page, SEED_USERS.office.username, SEED_USERS.office.password)
        await page.goto('/queue')
        await page.locator('[data-test-subj="sync-indicator"]').click()
        await expect(page.locator('[data-test-subj="sync-indicator-other-users"]')).toContainText(/1 (operazione|operation)/)
        // no details of somebody else's operation: no number, no customer
        await expect(page.locator('[data-test-subj="sync-indicator-panel"]')).not.toContainText(`#${ticket.queue_number}`)
        await expect(page.locator('[data-test-subj="sync-indicator-panel"]')).not.toContainText('C0040')
        expect(await serverStatus(ticket.id)).toBe('queued')

        await page.unroute(route)
        await loginAs(page, 'tablet')
        await page.goto('/queue')
        await expect.poll(() => serverStatus(ticket.id), { timeout: 60_000 }).toBe('milling')
        const events = await statusEvents(ticket.id)
        expect(events.map((event) => event.actor_username)).toEqual([SEED_USERS.tablet.username])
      } finally {
        await page.unroute(route).catch(() => {})
        await dispose(ticket)
      }
    })
  })

  test("I14: sessione persa mentre si è offline: l'outbox aspetta il login, poi invia", async ({ page, context }) => {
    await withAdminCapacity(2, async () => {
      const ticket = await partita('C0036', '110.00')
      try {
        await loginAs(page, 'tablet')
        await page.goto('/queue')
        await expect(ticketCard(page, ticket).locator('[data-test-subj="queue-action-milling"]')).toBeEnabled()
        await goOffline(context, page)
        await ticketCard(page, ticket).locator('[data-test-subj="queue-action-milling"]').click()
        await expect(ticketCard(page, ticket).locator('[data-test-subj="queue-card-pending"]')).toBeVisible()
        await context.clearCookies()
        await context.setOffline(false)
        // the server no longer knows the device: sign in again
        await expect(page.locator('input[name="username"]')).toBeVisible({ timeout: 30_000 })
        expect(await serverStatus(ticket.id)).toBe('queued')

        await page.locator('input[name="username"]').fill(SEED_USERS.tablet.username)
        await page.locator('input[name="password"]').fill(SEED_USERS.tablet.password)
        await page.locator('button[type="submit"]').click()
        await expect.poll(() => serverStatus(ticket.id), { timeout: 60_000 }).toBe('milling')
        await page.goto('/queue')
        await expect(lane(page, 'milling').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
        await expect(ticketCard(page, ticket).locator('[data-test-subj="queue-card-pending"]')).toHaveCount(0)
      } finally {
        await dispose(ticket)
      }
    })
  })
})
