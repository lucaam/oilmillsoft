const { test, expect } = require('@playwright/test')
const { lane, openAddFlyout, queueApi } = require('./helpers/queue')

// long flows (API set-up, offline round trips): more than the default 30 s
test.describe.configure({ timeout: 90_000 })

const SUGGESTION = '[data-test-subj="queue-suggestion-card"]'

test.describe('Suggerimenti di accodamento', () => {
  test('D1: un suggerimento si accoda dal flyout come UNA partita con tutte le pesate del cliente', async ({ page }) => {
    const q = queueApi(page)
    let ticketId = null
    try {
      await page.goto('/queue')
      const flyout = await openAddFlyout(page)
      await expect(flyout.locator('[data-test-subj="queue-add-tab-suggestions"]')).toHaveAttribute('aria-selected', 'true')
      const suggestion = flyout.locator(SUGGESTION).filter({ hasText: 'C0001 - Mario Rossi' })
      // two validated, not yet queued deliveries: 312.5 + 187.25 kg, formatted for people
      await expect(suggestion).toContainText(/2 (pesate|weighings) · 499[.,]75 kg/)
      // the card itself is not a button any more: only its "Accoda" enqueues
      await suggestion.locator('strong').click()
      await expect(suggestion).toHaveCount(1)

      const created = page.waitForResponse((response) => response.url().includes('/api/v1/queue-tickets/enqueue-weighings/') && response.request().method() === 'POST')
      await suggestion.locator('[data-test-subj="queue-suggestion-enqueue"]').click()
      const answer = await created
      expect(answer.status()).toBe(201)
      ticketId = (await answer.json()).id
      await expect(suggestion).toHaveCount(0)
      await flyout.locator('[data-test-subj="euiFlyoutCloseButton"]').click()

      const card = lane(page, 'queued').locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: 'Mario Rossi' })
      await expect(card).toBeVisible()

      // Audit M12: only the first weighing (Min(id)) was enqueued, the rest stayed suggested.
      await page.reload()
      await expect(card).toHaveCount(1)
      await expect(card).toContainText(/499[.,]75/)
      const reopened = await openAddFlyout(page)
      await expect(reopened.locator(SUGGESTION).filter({ hasText: 'Mario Rossi' })).toHaveCount(0)
      expect((await q.suggestions()).filter((item) => item.customer_number === 'C0001')).toEqual([])
      const ticket = await q.ticket(ticketId)
      expect(ticket.olives_kg).toBe('499.75')
      expect(ticket.weighings).toHaveLength(2)
    } finally {
      // the seeded suggestion comes back for the other specs
      await q.dispose(ticketId)
    }
  })
})
