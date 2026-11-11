const { test, expect } = require('@playwright/test')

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
})
