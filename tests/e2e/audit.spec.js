const { test, expect } = require('@playwright/test')
const { csrfHeaders, customerByNumber } = require('./authHelper')
const { okJson } = require('./helpers/lists')

// Movements (audit): J5 of the catalog (docs/specs/fase-2-ux-offline.md §4.2). The partita is
// typed by hand for C0054 (reserved to WP8) and removed in `finally` if the undo did not.

async function openTypeFilter(page) {
  await page.locator('[data-test-subj="data-table-toolbar"]').getByRole('combobox', { name: /^(Event type|Tipo evento)/ }).click()
  const listbox = page.getByRole('listbox')
  await expect(listbox).toBeVisible()
  return listbox
}

test.describe('Movimenti', () => {
  test('J5: il filtro per tipo tiene tutte le opzioni e l\'annullamento da Movimenti è vero sul server', async ({ page }) => {
    const request = page.request
    const customer = await customerByNumber(request, 'C0054')
    const ticket = await okJson(await request.post('/api/v1/queue-tickets/enqueue-customer/', {
      data: { customer_id: customer.id, olives_kg: '123.45' },
      headers: await csrfHeaders(request),
    }), 'manual partita for C0054')
    try {
      await page.goto('/audit')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(/Registro attività|Activity log/i)

      let optionCount
      await test.step('Choose the type: the options are the types the role reads, and stay all there', async () => {
        const types = await okJson(await request.get('/api/v1/audit-events/types/'), 'the event types of the role')
        expect(types).toContain('queue.enqueued')
        const listbox = await openTypeFilter(page)
        optionCount = await listbox.getByRole('option').first().getAttribute('aria-setsize')
        expect(Number(optionCount)).toBe(types.length)
        const fetched = page.waitForResponse((response) => response.url().includes('/api/v1/audit-events/') && response.url().includes('event_type=queue.enqueued'))
        // a long list is virtualized, with its search: narrow it to the option first (the types are the database's)
        const search = page.locator('[data-test-subj="data-table-filter-search-event_type"]')
        if (await search.count()) await search.fill('Queued')
        const option = listbox.getByRole('option').filter({ hasText: /Queued|Inserimento in coda/ })
        await expect(option).toHaveCount(1)
        await option.click()
        await fetched // the type is a server filter too
        await page.keyboard.press('Escape')
        await expect(page.locator('[data-test-subj="audit-server-filter"]')).toBeVisible()
        await expect(page.locator('[data-test-subj="data-table-clause-event_type"]')).toBeVisible()

        const again = await openTypeFilter(page)
        expect(await again.getByRole('option').first().getAttribute('aria-setsize')).toBe(optionCount)
        await page.keyboard.press('Escape')
      })

      await test.step('Undo the queueing from its row', async () => {
        const row = page.locator(`[data-test-subj="audit-row-${ticket.event_id}"]`)
        await expect(row).toContainText(`#${ticket.queue_number}`)
        await expect(row).toContainText('C0054')
        const undone = page.waitForResponse((response) => response.url().includes('/api/v1/queue-tickets/undo/'))
        await row.locator('[data-test-subj="audit-undo"]').click()
        const response = await undone
        expect(response.status()).toBe(200)
        expect(response.request().postDataJSON()).toEqual({ event_id: ticket.event_id })
        expect((await request.get(`/api/v1/queue-tickets/${ticket.id}/`)).status()).toBe(404)
        // undone once: no second undo on that row
        await expect(row.locator('[data-test-subj="audit-undo"]')).toHaveCount(0)
      })

      await test.step('The undo names the partita by its number, never by its id', async () => {
        const undos = await okJson(await request.get('/api/v1/audit-events/?event_type=queue.undo.enqueued&limit=20'), 'the undone queueings')
        const undo = undos.find((event) => event.payload?.ticket_id === ticket.id)
        expect(undo?.payload).toMatchObject({ queue_number: ticket.queue_number })
        await page.goto('/audit')
        const row = page.locator(`[data-test-subj="audit-row-${undo.id}"]`)
        await expect(row).toContainText(new RegExp(`(n\\. |#)${ticket.queue_number}\\b`))
        await expect(row).not.toContainText(/ticket #/i)
      })
    } finally {
      if ((await request.get(`/api/v1/queue-tickets/${ticket.id}/`)).ok()) {
        await request.post(`/api/v1/queue-tickets/${ticket.id}/remove/`, { headers: await csrfHeaders(request) })
      }
    }
  })

  test('il motivo di una correzione si legge sotto l\'evento', async ({ page }) => {
    const request = page.request
    const customer = await customerByNumber(request, 'C0054')
    const weighing = await okJson(await request.post('/api/v1/weighings/manual/', {
      data: { customer_id: customer.id, occurred_at: new Date().toISOString(), gross_kg: '250', movement_type: 1 },
      headers: await csrfHeaders(request),
    }), 'manual weighing for C0054')
    try {
      const reason = `Tara rifatta sul posto ${weighing.id}`
      await okJson(await request.patch(`/api/v1/weighings/${weighing.id}/`, {
        data: { tare_kg: '12.000', reason },
        headers: { ...(await csrfHeaders(request)), 'If-Match': `"${weighing.version}"` },
      }), 'the corrected tare')
      const events = await okJson(await request.get('/api/v1/audit-events/?event_type=weighing.edited&limit=20'), 'the edits')
      const edited = events.find((event) => event.payload?.weighing_id === weighing.id)
      expect(edited?.payload?.reason).toBe(reason)
      await page.goto('/audit')
      await expect(page.locator(`[data-test-subj="audit-row-${edited.id}"] [data-test-subj="audit-event-reason"]`)).toHaveText(new RegExp(`^(Motivo|Reason): ${reason}$`))
    } finally {
      await request.delete(`/api/v1/weighings/${weighing.id}/`, { headers: await csrfHeaders(request) })
    }
  })
})
