const { test, expect } = require('@playwright/test')
const { apiAs } = require('./authHelper')
const { lane, openAddFlyout, openCollected, queueApi, ticketCard, withAdminCapacity } = require('./helpers/queue')
const { confirmPickup } = require('./helpers/credits')
const { withAdmin } = require('./helpers/compliance')

// long flows (API set-up, offline round trips): more than the default 30 s
test.describe.configure({ timeout: 90_000 })

// The single undo of the header for every queue operation (docs/specs/fase-2-ux-offline.md §2.2
// and §2.4, catalogue E3-E4): registered only after the server's answer, checked through the API.
const undoButton = (page) => page.locator('[data-test-subj="undo-button"]')

async function undoLast(page, description) {
  await expect(undoButton(page)).toBeEnabled()
  if (description) await expect(undoButton(page)).toContainText(description)
  const answered = page.waitForResponse((response) => response.request().method() !== 'GET' && /\/api\/v1\/(queue-tickets\/undo|milling-batches\/\d+)\/$/.test(response.url()))
  await undoButton(page).click()
  const response = await answered
  expect(response.ok(), `undo: ${response.status()}`).toBeTruthy()
  await expect(undoButton(page)).toBeDisabled()
}

test.describe('Annulla delle operazioni di coda', () => {
  // The undo of a completion and the edit of its litres need the oil editable until the delivery:
  // since the domain review of wave E (A4) the default locks it at the completion, where only the
  // formal correction changes it (compliance.spec.js, A4). Restored afterwards.
  let restoreLock = null
  test.beforeAll(async () => {
    restoreLock = await withAdmin(async (adm1) => {
      const { oil_edit_lock: before } = await adm1.policy()
      await adm1.setPolicy({ oil_edit_lock: 'delivery' })
      return before
    })
  })
  test.afterAll(async () => {
    if (restoreLock) await withAdmin((adm1) => adm1.setPolicy({ oil_edit_lock: restoreLock }))
  })

  test('E3: accodamento da suggerimento, avvio (torna nella posizione di prima), completamento, ritiro, litri', async ({ page }) => {
    const q = queueApi(page)
    let ticketId = null
    await withAdminCapacity(3, async () => {
      try {
        await q.validatedWeighing('C0039', '180')
        await page.goto('/queue')

        await test.step('Accoda da suggerimento, poi annulla: la partita non esiste, il suggerimento torna', async () => {
          const flyout = await openAddFlyout(page)
          const suggestion = flyout.locator('[data-test-subj="queue-suggestion-card"]').filter({ hasText: 'C0039' })
          const created = page.waitForResponse((response) => response.url().includes('/api/v1/queue-tickets/enqueue-weighings/'))
          await suggestion.locator('[data-test-subj="queue-suggestion-enqueue"]').click()
          const ticket = await (await created).json()
          await expect(suggestion).toHaveCount(0)
          await flyout.locator('[data-test-subj="drawer-close"]').click()
          await expect(ticketCard(page, ticket)).toBeVisible()
          await undoLast(page, `#${ticket.queue_number}`)
          expect((await page.request.get(`/api/v1/queue-tickets/${ticket.id}/`)).status()).toBe(404)
          expect((await q.suggestions()).some((item) => item.customer_number === 'C0039')).toBe(true)
        })

        const ticket = await test.step('Accoda di nuovo (dal flyout)', async () => {
          const flyout = await openAddFlyout(page)
          const created = page.waitForResponse((response) => response.url().includes('/api/v1/queue-tickets/enqueue-weighings/'))
          await flyout.locator('[data-test-subj="queue-suggestion-card"]').filter({ hasText: 'C0039' }).locator('[data-test-subj="queue-suggestion-enqueue"]').click()
          const answer = await (await created).json()
          ticketId = answer.id
          await flyout.locator('[data-test-subj="drawer-close"]').click()
          return q.ticket(answer.id)
        })
        const card = ticketCard(page, ticket)

        await test.step('Avvio, poi annulla: di nuovo in coda nella posizione di prima', async () => {
          await card.locator('[data-test-subj="queue-action-milling"]').click()
          await expect(lane(page, 'milling').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
          await undoLast(page)
          await expect(lane(page, 'queued').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
          const back = await q.ticket(ticket.id)
          expect(back.status).toBe('queued')
          expect(back.position).toBe(ticket.position)
        })

        await test.step('Completamento con i litri, poi annulla: di nuovo in molitura', async () => {
          await card.locator('[data-test-subj="queue-action-milling"]').click()
          await card.locator('[data-test-subj="queue-action-completed"]').click()
          const dialog = page.locator('[data-test-subj="queue-complete-dialog"]')
          await dialog.locator('[data-test-subj="queue-batch-liters"]').fill('40')
          await dialog.locator('[data-test-subj="queue-complete-submit"]').click()
          await expect(lane(page, 'completed').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
          await undoLast(page)
          await expect(lane(page, 'milling').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
          expect(await q.ticketStatus(ticket.id)).toBe('milling')
        })

        await test.step('Ritiro, poi annulla: di nuovo pronta', async () => {
          await card.locator('[data-test-subj="queue-action-completed"]').click()
          const dialog = page.locator('[data-test-subj="queue-complete-dialog"]')
          await dialog.locator('[data-test-subj="queue-batch-liters"]').fill('40')
          await dialog.locator('[data-test-subj="queue-complete-submit"]').click()
          await card.locator('[data-test-subj="queue-action-collected"]').click()
          await confirmPickup(page) // WP-PAG: the office confirms the open balance
          await openCollected(page)
          await expect(lane(page, 'collected').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
          await undoLast(page)
          await expect(lane(page, 'completed').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()
          expect(await q.ticketStatus(ticket.id)).toBe('completed')
        })

        await test.step('Modifica dei litri, poi annulla: il valore di prima', async () => {
          await card.locator('[data-test-subj="queue-card-menu"]').click()
          await page.locator('[data-test-subj="queue-menu-edit-oil"]').click()
          const dialog = page.locator('[data-test-subj="queue-edit-oil-dialog"]')
          await expect(dialog.locator('[data-test-subj="queue-batch-liters"]')).toHaveValue('40.00')
          await dialog.locator('[data-test-subj="queue-batch-liters"]').fill('45.5')
          const saved = page.waitForResponse((response) => /\/api\/v1\/milling-batches\/\d+\/$/.test(response.url()) && response.request().method() === 'PATCH')
          await dialog.locator('[data-test-subj="queue-batch-save"]').click()
          const answer = await saved
          expect(answer.request().headers()['if-match']).toMatch(/^"\d+"$/)
          await expect(card.locator('[data-test-subj="queue-batch-oil"]')).toContainText(/45[.,]50 L/)
          expect((await q.ticket(ticket.id)).batch.oil_liters).toBe('45.50')
          await undoLast(page)
          await expect(card.locator('[data-test-subj="queue-batch-oil"]')).toContainText(/40[.,]00 L/)
          expect((await q.ticket(ticket.id)).batch.oil_liters).toBe('40.00')
        })
      } finally {
        // with its oil the partita stays (the milling is the oil's history)
        if (ticketId && ['queued', 'milling'].includes(await q.ticketStatus(ticketId))) await q.dispose(ticketId)
      }
    })
  })

  test('E3: inserimento manuale e rimozione, poi annulla: torna con lo stesso numero', async ({ page }) => {
    const q = queueApi(page)
    const ticket = await q.manualPartita('C0040', '95.00')
    try {
      await page.goto('/queue')
      const card = ticketCard(page, ticket)
      await card.locator('[data-test-subj="queue-card-menu"]').click()
      await page.locator('[data-test-subj="queue-menu-remove"]').click()
      // the confirmation names the partita
      await expect(page.locator('[data-test-subj="confirm-modal"]')).toContainText(`#${ticket.queue_number}`)
      // a destructive confirmation starts on "Cancel"
      const confirm = page.locator('[data-test-subj="confirmModalConfirmButton"]')
      await expect(page.locator('[data-test-subj="confirmModalCancelButton"]')).toBeFocused()
      await confirm.click()
      await expect(card).toHaveCount(0)
      expect((await page.request.get(`/api/v1/queue-tickets/${ticket.id}/`)).status()).toBe(404)

      await undoLast(page, `#${ticket.queue_number}`)
      const restored = (await q.active()).find((item) => item.customer?.customer_number === 'C0040' && item.queue_number === ticket.queue_number)
      expect(restored, 'the partita is back with its number').toBeTruthy()
      expect(restored.status).toBe('queued')
      await expect(lane(page, 'queued').locator(`[data-ticket-id="${restored.id}"]`)).toContainText(`#${ticket.queue_number}`)
      ticket.id = restored.id
    } finally {
      await q.dispose(ticket)
    }
  })

  test("E4: l'annulla dopo una modifica di un altro dispositivo è rifiutato e spiegato", async ({ page }) => {
    const q = queueApi(page)
    let ticket = null
    await withAdminCapacity(2, async () => {
      try {
        await page.goto('/queue')
        const flyout = await openAddFlyout(page)
        await flyout.locator('[data-test-subj="queue-add-tab-manual"]').click()
        await flyout.locator('[data-test-subj="queue-quick-enqueue-customer"]').fill('C0040')
        await page.getByRole('listbox').getByRole('option', { name: /C0040/ }).click()
        await flyout.locator('[data-test-subj="queue-quick-enqueue-kg"]').fill('77')
        const created = page.waitForResponse((response) => response.url().includes('/api/v1/queue-tickets/enqueue-customer/'))
        await flyout.locator('[data-test-subj="queue-quick-enqueue-submit"]').click()
        ticket = await (await created).json()
        await flyout.locator('[data-test-subj="drawer-close"]').click()
        await expect(undoButton(page)).toBeEnabled()

        // the office starts the milling from another device
        const office = await apiAs('office')
        try {
          await queueApi(office).setStatus(ticket, 'milling')
        } finally {
          await office.dispose()
        }
        await expect(lane(page, 'milling').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible({ timeout: 10_000 })

        const refused = page.waitForResponse((response) => response.url().includes('/api/v1/queue-tickets/undo/'))
        await undoButton(page).click()
        expect((await refused).status()).toBe(409)
        // the backend's Italian detail, or the translation of its code (stale_status) in English
        await expect(page.locator('[data-test-subj="toast"]').filter({ hasText: /non è più in coda|cambiato nel frattempo|changed in the meantime|no longer|annullamento non riuscito|undo failed/i })).toBeVisible()
        await expect(undoButton(page)).toBeDisabled()
        expect(await q.ticketStatus(ticket.id)).toBe('milling')
      } finally {
        await q.dispose(ticket)
      }
    })
  })
})
