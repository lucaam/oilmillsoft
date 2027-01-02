const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const {
  LANES,
  board,
  expectNoHorizontalScroll,
  expectTouchTarget,
  isBatchPatch,
  isSetStatus,
  lane,
  laneOf,
  menuMoves,
  openAddFlyout,
  openCollected,
  queueApi,
  recordRequests,
  ticketCard,
  withAdminCapacity,
} = require('./helpers/queue')

// long flows (API set-up, offline round trips): more than the default 30 s
test.describe.configure({ timeout: 90_000 })

// The board of lanes (docs/specs/fase-2-ux-offline.md §2.2, catalogue D5-D12). The seed keeps
// one partita milling with a capacity of 1; the specs use the customers reserved to WP5
// (C0036-C0040) and give back what they change.
const PRIMARY = { registered: 'queued', accepted: 'queued', queued: 'milling', milling: 'completed', completed: 'collected', collected: null }

test.describe('Bacheca della coda', () => {
  // the toggle of the collected lane is a button, taller than a title: every header is as tall
  // as a button, so the four titles stay on one line
  test('D5b: i titoli delle quattro corsie stanno alla stessa altezza', async ({ page }) => {
    await page.goto('/queue')
    await expect(board(page)).toHaveAttribute('data-layout', 'columns')
    await expect(page.locator('[data-test-subj="queue-lane-toggle-collected"]')).toBeVisible()
    const tops = await page.locator('[data-test-subj^="queue-lane-header-"] h2').evaluateAll((titles) => titles.map((title) => Math.round(title.getBoundingClientRect().top)))
    expect(tops).toHaveLength(4)
    expect(new Set(tops).size, `the titles' tops: ${tops.join(', ')}`).toBe(1)
  })

  test('D5: conteggi delle corsie come l\'API, capienza piena e "Avvia" fermo con il motivo scritto', async ({ page }) => {
    const q = queueApi(page)
    const ticket = await q.manualPartita('C0036', '210.00')
    try {
      await page.goto('/queue')
      await expect(board(page)).toHaveAttribute('data-layout', 'columns')
      const active = await q.active()
      for (const name of LANES) {
        const expected = active.filter((item) => laneOf(item.status) === name).length
        await expect(page.locator(`[data-test-subj="queue-lane-count-${name}"]`), name).toHaveText(String(expected))
      }
      // the seeded partita #2 is milling on the single slot
      await expect(page.locator('[data-test-subj="queue-capacity"]')).toContainText('1/1')
      const card = ticketCard(page, ticket)
      await expect(lane(page, 'queued').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
      await expect(card.locator('[data-test-subj="queue-action-milling"]')).toBeDisabled()
      await expect(card.locator('[data-test-subj="queue-action-reason"]')).toHaveText(/(Capienza piena|Capacity full) 1\/1/)
    } finally {
      await q.dispose(ticket)
    }
  })

  test('D6: con capienza 2 avvia, poi completa dal dialog con UNA set-status e i litri', async ({ page }) => {
    const q = queueApi(page)
    await withAdminCapacity(2, async () => {
      const ticket = await q.manualPartita('C0036', '333.50')
      try {
      await page.goto('/queue')
      const card = ticketCard(page, ticket)
      const statusRequests = recordRequests(page, isSetStatus)
      const batchPatches = recordRequests(page, isBatchPatch)

      await card.locator('[data-test-subj="queue-action-milling"]').click()
      await expect(lane(page, 'milling').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
      await expect(page.locator('[data-test-subj="queue-capacity"]')).toContainText('2/2')
      // the other partite in the queue cannot start now, and say why
      const others = lane(page, 'queued').locator('[data-test-subj="queue-action-milling"]')
      await expect(others.first()).toBeVisible()
      await expect(lane(page, 'queued').locator('[data-test-subj="queue-action-milling"]:enabled')).toHaveCount(0)
      await expect(lane(page, 'queued').locator('[data-test-subj="queue-action-reason"]').first()).toContainText('2/2')

      await card.locator('[data-test-subj="queue-action-completed"]').click()
      const dialog = page.locator('[data-test-subj="queue-complete-dialog"]')
      await dialog.locator('[data-test-subj="queue-batch-liters"]').fill('52.4')
      await dialog.locator('[data-test-subj="queue-complete-submit"]').click()
      await expect(dialog).toHaveCount(0)

      const ready = lane(page, 'completed').locator(`[data-ticket-id="${ticket.id}"]`)
      await expect(ready.locator('[data-test-subj="queue-batch-oil"]')).toContainText(/52[.,]40 L/)
      await expect(ready.locator('[data-test-subj="queue-batch-oil"]')).toContainText(/14[.,]39%/)
      await expect(page.locator('[data-test-subj="queue-capacity"]')).toContainText('1/2')
      const completions = statusRequests.filter((sent) => sent.body.status === 'completed')
      expect(completions).toHaveLength(1)
      expect(completions[0].body).toMatchObject({ status: 'completed', expect_status: 'milling', oil_liters: '52.4' })
      expect(completions[0].headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/)
      expect(batchPatches).toEqual([])
      const stored = await q.ticket(ticket.id)
      expect(stored.status).toBe('completed')
      expect(stored.batch).toMatchObject({ oil_liters: '52.40', oil_kg: '48.00', oil_measured_unit: 'l' })
      } finally {
        // completed with its oil it stays; left milling or queued by a failure, it goes
        if (['queued', 'milling'].includes(await q.ticketStatus(ticket.id))) await q.dispose(ticket)
      }
    })
    // the capacity is back to the seed's
    expect((await (await page.request.get('/api/v1/app-settings/')).json()).milling_capacity).toBe(1)
  })

  test('D7: inserimento manuale dal flyout, poi annulla dall\'header', async ({ page }) => {
    const q = queueApi(page)
    let ticketId = null
    try {
      await page.goto('/queue')
      const flyout = await openAddFlyout(page)
      await flyout.locator('[data-test-subj="queue-add-tab-manual"]').click()
      await flyout.locator('[data-test-subj="queue-quick-enqueue-customer"]').fill('C0037')
      await page.getByRole('listbox').getByRole('option', { name: /C0037/ }).click()
      await flyout.locator('[data-test-subj="queue-quick-enqueue-kg"]').fill('120')
      const created = page.waitForResponse((response) => response.url().includes('/api/v1/queue-tickets/enqueue-customer/'))
      await flyout.locator('[data-test-subj="queue-quick-enqueue-submit"]').click()
      const answer = await created
      expect(answer.status()).toBe(201)
      const ticket = await answer.json()
      ticketId = ticket.id
      await flyout.locator('[data-test-subj="drawer-close"]').click()

      // the next number of the campaign, in the first lane
      const { campaign } = await q.ticket(ticket.id)
      const numbers = (await q.active()).filter((item) => item.campaign === campaign && item.id !== ticket.id).map((item) => item.queue_number)
      expect(ticket.queue_number).toBeGreaterThan(Math.max(0, ...numbers))
      const card = lane(page, 'queued').locator(`[data-ticket-id="${ticket.id}"]`)
      await expect(card).toContainText(`#${ticket.queue_number}`)
      await expect(card).toContainText(/120 kg/)

      const undo = page.locator('[data-test-subj="undo-button"]')
      await expect(undo).toBeEnabled()
      await undo.click()
      await expect(ticketCard(page, ticket)).toHaveCount(0)
      expect((await page.request.get(`/api/v1/queue-tickets/${ticket.id}/`)).status()).toBe(404)
      ticketId = null
    } finally {
      await q.dispose(ticketId)
    }
  })

  test('D8: "Avanza…" mostra l\'anteprima; un secondo invio con lo stesso expected_completed_id non completa altro', async ({ page }) => {
    const q = queueApi(page)
    let ticket = null
    try {
      // a partita milling since longer than the seeded #2 (started in the half hour before the seed): Avanza
      // completes it; with the capacity at 1 it starts nothing
      ticket = await q.manualPartita('C0038', '250.00')
      await withAdminCapacity(2, () => q.setStatus(ticket, 'milling', { occurred_at: new Date(Date.now() - 90 * 60_000).toISOString() }))
      const before = await q.active()
      const seededMilling = before.filter((item) => item.status === 'milling' && item.id !== ticket.id).map((item) => item.id)
      const queuedIds = before.filter((item) => item.status === 'queued').map((item) => item.id)

      await page.goto('/queue')
      await expect(lane(page, 'milling').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
      await page.locator('[data-test-subj="queue-advance"]').click()
      const dialog = page.locator('[data-test-subj="queue-advance-dialog"]')
      await expect(dialog.locator('[data-test-subj="queue-advance-preview"]')).toContainText(`#${ticket.queue_number} (C0038)`)
      await expect(dialog.locator('[data-test-subj="queue-advance-preview"]')).toContainText(/nessuna partita da avviare|no batch to start/i)

      // another device advances first, with the same expectation
      const office = await apiAs('office')
      try {
        const first = await queueApi(office).client.post('/queue-tickets/advance-queue/', { expected_completed_id: ticket.id })
        expect(first.ok(), await first.text()).toBeTruthy()
      } finally {
        await office.dispose()
      }
      const second = page.waitForResponse((response) => response.url().includes('/api/v1/queue-tickets/advance-queue/'))
      await dialog.locator('[data-test-subj="queue-advance-confirm"]').click()
      const refused = await second
      expect(refused.status()).toBe(409)
      expect(refused.request().postDataJSON()).toEqual({ expected_completed_id: ticket.id })
      expect((await refused.json()).code).toBe('already_advanced')
      await expect(dialog.locator('[data-test-subj="queue-advance-error"]')).toContainText(/avanzata|advanced/i)

      // nothing else was completed or started
      const after = await q.active()
      for (const id of seededMilling) expect(after.find((item) => item.id === id)?.status, `milling ${id}`).toBe('milling')
      for (const id of queuedIds) expect(after.find((item) => item.id === id)?.status, `queued ${id}`).toBe('queued')
      expect(after.find((item) => item.id === ticket.id).status).toBe('completed')
    } finally {
      if (ticket) {
        await withAdminCapacity(3, async () => {
          if ((await q.ticketStatus(ticket.id)) === 'completed') await q.setStatus(ticket, 'milling')
          await q.dispose(ticket)
        })
      }
    }
  })

  test('D8b: con una completa in attesa su questo dispositivo "Avanza…" nomina la partita del server e invia sempre expected_completed_id', async ({ page }) => {
    const q = queueApi(page)
    const milling = (await q.active()).filter((item) => item.status === 'milling')
      .sort((a, b) => String(a.batch?.started_at || '9').localeCompare(String(b.batch?.started_at || '9')))
    expect(milling.length, 'the seed keeps one partita milling').toBeGreaterThan(0)
    const oldest = milling[0]
    const advanceBodies = []
    // opCreated: set to true only after the pending badge confirms the operation is in the outbox.
    // If the test fails before that point there is nothing to clean up in IndexedDB.
    let opCreated = false
    // outboxClear: null = op was never created (outbox assert skipped); true/false = IndexedDB wait result.
    let outboxClear = null
    try {
      await page.goto('/queue')
      // the completion of the oldest milling stays waiting on this device (5xx: retried)
      await page.route('**/api/v1/queue-tickets/*/set-status/', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"boom"}' }))
      const card = ticketCard(page, oldest)
      await card.locator('[data-test-subj="queue-action-completed"]').click()
      await page.locator('[data-test-subj="queue-complete-skip"]').click()
      await expect(card.locator('[data-test-subj="queue-card-pending"]')).toBeVisible()
      opCreated = true // operation is in the outbox: the finally block must discard it

      // the server is not asked to advance for real: only what the page would send is checked
      await page.route('**/api/v1/queue-tickets/advance-queue/', (route) => {
        advanceBodies.push(route.request().postDataJSON())
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ completed_id: null, started_queue_numbers: [] }) })
      })
      await page.locator('[data-test-subj="queue-advance"]').click()
      const dialog = page.locator('[data-test-subj="queue-advance-dialog"]')
      // before the fix the preview left out the partita with an operation and sent no key: the
      // server completed a partita the dialog had not named
      await expect(dialog.locator('[data-test-subj="queue-advance-preview"]')).toContainText(`#${oldest.queue_number} (${oldest.customer.customer_number})`)
      await expect(dialog.locator('[data-test-subj="queue-advance-waiting"]')).toBeVisible()
      await dialog.locator('[data-test-subj="queue-advance-confirm"]').click()
      await expect.poll(() => advanceBodies.length).toBe(1)
      expect(advanceBodies[0]).toHaveProperty('expected_completed_id', oldest.id)
    } finally {
      await page.unroute('**/api/v1/queue-tickets/advance-queue/').catch(() => {})
      // Wait until the operation is between retries (discard button visible) before discarding it.
      // If the test failed before the operation was created the button never appears: swallow the timeout.
      const card = ticketCard(page, oldest)
      try {
        await expect(card.locator('[data-test-subj="queue-card-discard"]')).toBeVisible({ timeout: 10_000 })
        await card.locator('[data-test-subj="queue-card-discard"]').click()
      } catch { /* operation was not created, or page already closed: nothing to discard */ }
      // locator.click() returns on event dispatch; outbox.discard() commits the IndexedDB delete
      // asynchronously. Poll IndexedDB until no non-done outbox item targets this ticket.
      // Only attempt this when we confirmed the operation was created: outboxClear stays null
      // otherwise and the assertion below is skipped, letting the test's own error surface.
      //
      // The set-status route is intentionally NOT unrouted here: it is a page.route() handler and
      // dies with this test's page context. Any pending browser-context retry still gets the 500.
      // q.* uses page.request (APIRequestContext), which page.route() does not intercept at all.
      if (opCreated) {
        // page.evaluate awaits the read (waitForFunction took the returned promise itself as truthy)
        const clear = (id) => new Promise((res) => {
          const r = indexedDB.open('oilmill-offline')
          r.onerror = () => res(false)
          r.onsuccess = (e) => {
            const db = e.target.result
            if (!db.objectStoreNames.contains('outbox')) return res(false)
            const all = db.transaction('outbox', 'readonly').objectStore('outbox').getAll()
            all.onsuccess = (f) => res(f.target.result.every(
              (item) => item.state === 'done' || !String(item.request?.path ?? '').includes(`/queue-tickets/${id}/`),
            ))
            all.onerror = () => res(false)
          }
        })
        outboxClear = await expect.poll(() => page.evaluate(clear, oldest.id), { timeout: 15_000 }).toBe(true)
          .then(() => true, () => false)
      }
    }
    // Both asserts are after the finally so the test's own error is reported first when the try
    // block failed. outboxClear is null when the op was never created: skip the outbox assert then.
    if (outboxClear !== null) {
      expect(outboxClear, 'the completion stayed in the outbox after the discard').toBe(true)
    }
    expect(await q.ticketStatus(oldest.id)).toBe('milling')
  })

  test('D8c: senza la capienza (insights non disponibili) "Avanza…" non ne assume una sola', async ({ page }) => {
    const q = queueApi(page)
    const ticket = await q.manualPartita('C0039', '180.00')
    try {
      await page.route('**/api/v1/operations/insights/', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"down"}' }))
      await page.goto('/queue')
      await expect(page.locator('[data-test-subj="queue-insights-unavailable"]')).toBeVisible()
      await expect(lane(page, 'queued').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
      await page.locator('[data-test-subj="queue-advance"]').click()
      const preview = page.locator('[data-test-subj="queue-advance-preview"]')
      await expect(preview).toContainText(/fino alla capienza|up to the capacity/)
      await expect(preview).not.toContainText(/nessuna partita da avviare|no batch to start/i)
      await page.locator('[data-test-subj="queue-advance-cancel"]').click()
      await expect(page.locator('[data-test-subj="queue-advance-dialog"]')).toHaveCount(0)
    } finally {
      await page.unroute('**/api/v1/operations/insights/').catch(() => {})
      await q.dispose(ticket)
    }
  })

  test('D9: la partita ritirata 3 giorni fa è nell\'archivio del server, non in bacheca', async ({ page }) => {
    const archived = await (await page.request.get('/api/v1/queue-tickets/?scope=archived')).json()
    const old = archived.find((item) => item.customer?.customer_number === 'C0001' && item.status === 'collected')
    expect(old, 'the seeded archived partita').toBeTruthy()
    await page.goto('/queue')
    await openCollected(page)
    await expect(ticketCard(page, old)).toHaveCount(0)
    await page.locator('[data-test-subj="queue-tab-archive"]').click()
    const row = page.locator(`[data-test-subj="queue-archive-row"][data-ticket-id="${old.id}"]`)
    await expect(row).toContainText(`#${old.queue_number}`)
    await expect(row).toContainText('C0001')
    await expect(row).toContainText(/13[.,]75 L/)
    await expect(board(page)).toHaveCount(0)
    // the archive holds the collected partite only (a ready one stays on the board): no filter by state
    expect(archived.every((item) => item.status === 'collected')).toBe(true)
    await expect(page.locator('[data-test-subj="queue-archive-list"] [data-test-subj^="data-table-chip-"]')).toHaveCount(0)
    expect(await page.evaluate(() => window.localStorage.getItem('oilmill.archivedQueueTickets'))).toBeNull()
  })

  test('D10: ogni card ha una sola azione primaria e il menu ⋯ offre le altre mosse del server', async ({ page }) => {
    const q = queueApi(page)
    await page.goto('/queue')
    await openCollected(page)
    const active = await q.active()
    const sample = Object.values(Object.fromEntries(active.map((item) => [laneOf(item.status), item])))
    expect(sample.map((item) => laneOf(item.status)).sort()).toEqual([...LANES].sort())
    for (const ticket of sample) {
      const card = ticketCard(page, ticket)
      await expect(card, `#${ticket.queue_number}`).toBeVisible()
      const primaries = await card.locator('[data-test-subj^="queue-action-"]').evaluateAll((nodes) => nodes
        .map((node) => node.getAttribute('data-test-subj'))
        .filter((subject) => subject !== 'queue-action-reason'))
      const primary = PRIMARY[ticket.status]
      expect(primaries, `#${ticket.queue_number} ${ticket.status}`).toEqual(primary && ticket.allowed_transitions.includes(primary) ? [`queue-action-${primary}`] : [])
      const menu = await menuMoves(page, card)
      const offered = [...(primaries.length ? [primary] : []), ...menu].sort()
      expect(offered, `#${ticket.queue_number} ${ticket.status}`).toEqual([...ticket.allowed_transitions].sort())
    }
  })

  test('D11: una set-status che fallisce con 500 resta sulla card, senza undo', async ({ page }) => {
    const q = queueApi(page)
    await withAdminCapacity(2, async () => {
      const ticket = await q.manualPartita('C0038', '150.00')
      try {
        await page.goto('/queue')
        await expect(page.locator('[data-test-subj="undo-button"]')).toBeDisabled()
        await page.route('**/api/v1/queue-tickets/*/set-status/', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"boom"}' }))
        await ticketCard(page, ticket).locator('[data-test-subj="queue-action-milling"]').click()
        const card = ticketCard(page, ticket)
        await expect(card.locator('[data-test-subj="queue-card-error"]')).toContainText('500')
        await expect(page.locator('[data-test-subj="undo-button"]')).toBeDisabled()
        // nothing reached the server; the operation is dropped from the card
        await card.locator('[data-test-subj="queue-card-discard"]').click()
        await expect(card.locator('[data-test-subj="queue-card-error"]')).toHaveCount(0)
        await page.unroute('**/api/v1/queue-tickets/*/set-status/')
        await expect(lane(page, 'queued').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
        expect(await q.ticketStatus(ticket.id)).toBe('queued')
        expect(await q.statusEvents(ticket.id)).toEqual([])
      } finally {
        await page.unroute('**/api/v1/queue-tickets/*/set-status/').catch(() => {})
        await q.dispose(ticket)
      }
    })
  })
})

test.describe('Bacheca sul tablet @tablet', () => {
  test.use({ hasTouch: true })

  async function checkTargets(page, where) {
    for (const subj of ['queue-add-open', 'queue-advance', 'queue-tab-board', 'queue-tab-archive', 'queue-search']) {
      await expectTouchTarget(page.locator(`[data-test-subj="${subj}"]`), `${where}: ${subj}`)
    }
    const visibleCards = page.locator('[data-test-subj="queue-ticket-card"]:visible')
    for (const card of (await visibleCards.all()).slice(0, 6)) {
      for (const control of await card.locator('[data-test-subj^="queue-action-"]:not([data-test-subj="queue-action-reason"]), [data-test-subj="queue-card-menu"]').all()) {
        await expectTouchTarget(control, `${where}: ${await control.getAttribute('data-test-subj')}`)
      }
    }
  }

  test('D12 @tablet: quattro colonne in orizzontale, schede con i conteggi in verticale, bersagli da 48 px', async ({ page }) => {
    await loginAs(page, 'tablet')
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/queue')
    await expect(board(page)).toHaveAttribute('data-layout', 'columns')
    for (const name of LANES) await expect(lane(page, name)).toBeVisible()
    await expectTouchTarget(page.locator('[data-test-subj="queue-lane-toggle-collected"]'), 'collected toggle')
    await checkTargets(page, 'landscape')
    await expectNoHorizontalScroll(page)

    await page.setViewportSize({ width: 800, height: 1280 })
    await expect(board(page)).toHaveAttribute('data-layout', 'tabs')
    const active = await queueApi(page).active()
    for (const name of LANES) {
      const tab = page.locator(`[data-test-subj="queue-lane-tab-${name}"]`)
      await expectTouchTarget(tab, `tab ${name}`)
      if (name !== 'milling') {
        await expect(tab.locator(`[data-test-subj="queue-lane-count-${name}"]`)).toHaveText(String(active.filter((item) => laneOf(item.status) === name).length))
      }
    }
    await page.locator('[data-test-subj="queue-lane-tab-completed"]').tap()
    await expect(lane(page, 'completed')).toBeVisible()
    await expect(lane(page, 'queued')).toHaveCount(0)
    await checkTargets(page, 'portrait')
    await expectNoHorizontalScroll(page)
  })

  test('@tablet "Completa" apre con il focus sul titolo: la tastiera non copre i pulsanti', async ({ page }) => {
    await loginAs(page, 'tablet')
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/queue')
    const complete = lane(page, 'milling').locator('[data-test-subj="queue-action-completed"]').first()
    await complete.tap()
    const dialog = page.locator('[data-test-subj="queue-complete-dialog"]')
    await expect(dialog.getByRole('heading', { level: 2 })).toBeFocused()
    await expect(dialog.locator('[data-test-subj="queue-batch-liters"]')).not.toBeFocused()
    await dialog.locator('[data-test-subj="queue-complete-cancel"]').tap()
    await expect(dialog).toHaveCount(0)
  })
})
