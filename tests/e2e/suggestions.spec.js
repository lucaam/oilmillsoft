const { test, expect } = require('@playwright/test')

const MARIO = '[data-test-subj="queue-suggestion-card"]'

test.describe('Suggerimenti di accodamento', () => {
  test('le pesate validate non in coda di un cliente compaiono come suggerimento e si accodano con un clic', async ({ page }) => {
    await page.goto('/queue')
    const suggestion = page.locator(MARIO).filter({ hasText: 'C0001 - Mario Rossi' })
    // two validated, not yet queued deliveries: 312.5 + 187.25 kg
    await expect(suggestion).toContainText('499.75')

    await suggestion.click()

    await expect(page.locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: 'Mario Rossi' })).toBeVisible()
    await expect(suggestion).toHaveCount(0)
  })

  test.fixme('accodare un suggerimento crea UNA partita con tutte le pesate del cliente', async ({ page }) => {
    // Audit M12: only the first weighing (Min(id)) is enqueued, the rest stays suggested.
    // Fixed by Phase 1 step 20 (queue service + partita with N weighings).
    await page.goto('/queue')
    await page.locator(MARIO).filter({ hasText: 'C0001 - Mario Rossi' }).click()
    await page.reload()
    await expect(page.locator(MARIO).filter({ hasText: 'Mario Rossi' })).toHaveCount(0)
    await expect(page.locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: 'Mario Rossi' })).toContainText('499.75')
  })
})
