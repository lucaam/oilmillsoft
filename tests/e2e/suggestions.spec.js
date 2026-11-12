const { test, expect } = require('@playwright/test')

const SUGGESTION = '[data-test-subj="queue-suggestion-card"]'

test.describe('Suggerimenti di accodamento', () => {
  test('un suggerimento si accoda con un clic come UNA partita con tutte le pesate del cliente', async ({ page }) => {
    await page.goto('/queue')
    const suggestion = page.locator(SUGGESTION).filter({ hasText: 'C0001 - Mario Rossi' })
    // two validated, not yet queued deliveries: 312.5 + 187.25 kg, formatted for people
    await expect(suggestion).toContainText(/499[.,]75 kg (to mill|da molire)/)

    await suggestion.click()

    const card = page.locator('[data-test-subj="queue-ticket-card"]').filter({ hasText: 'Mario Rossi' })
    await expect(card).toBeVisible()
    await expect(suggestion).toHaveCount(0)

    // Audit M12: only the first weighing (Min(id)) was enqueued, the rest stayed suggested.
    await page.reload()
    await expect(page.locator(SUGGESTION).filter({ hasText: 'Mario Rossi' })).toHaveCount(0)
    await expect(card).toHaveCount(1)
    await expect(card).toContainText('499.75')
  })
})
