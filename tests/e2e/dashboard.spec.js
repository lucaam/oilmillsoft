const { test, expect } = require('@playwright/test')
const { apiAs } = require('./authHelper')
const { deleteWeighing, validatedWeighing } = require('./helpers/lists')

// The dashboard follows the mill without a reload (WP8): a weighing validated on another
// device (the office's API session) reaches it through the realtime events. C0052 is reserved
// to WP8; the weighing is deleted in `finally`.

const number = async (locator) => Number((await locator.textContent()).replace(/[^\d]/g, ''))

test.describe('Dashboard', () => {
  test('una pesata validata via API aggiorna la dashboard senza ricaricare la pagina', async ({ page }) => {
    let loads = 0
    page.on('load', () => { loads += 1 })
    await page.goto('/dashboard')
    const weighings = page.locator('[data-test-subj="dashboard-metric-weighings-value"]')
    const oliveToday = page.locator('[data-test-subj="dashboard-metric-olive-today-value"]')
    await expect(weighings).toHaveText(/\d/)
    const before = await number(weighings)
    const oliveBefore = (await oliveToday.textContent()).trim()
    const loadsBefore = loads

    const office = await apiAs('office')
    let weighing = null
    try {
      weighing = await validatedWeighing(office.request, 'C0052', '111.111')
      await expect.poll(() => number(weighings), { timeout: 15_000 }).toBe(before + 1)
      await expect(oliveToday).not.toHaveText(oliveBefore)
      expect(loads, 'the page was reloaded').toBe(loadsBefore)
    } finally {
      await office.dispose()
      await deleteWeighing(page.request, weighing?.id)
    }
  })
})
