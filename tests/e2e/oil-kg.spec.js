const { test, expect } = require('@playwright/test')
const { apiAs, csrfHeaders, loginAs } = require('./authHelper')
const { lane, queueApi, ticketCard, withAdminCapacity } = require('./helpers/queue')

// long flows (API set-up, offline round trips): more than the default 30 s
test.describe.configure({ timeout: 90_000 })

// F1 (docs/specs/fase-2-funzioni-competitor.md): the oil in kg or litres with the configured
// density, the yield %, the low-yield badge and the two operational settings. OLIO-3 is
// queues.spec.js, which runs in litres (the default unit of a device).

// A partita of `kg` olives milling now (started by the office, the capacity raised and given back).
async function millingPartita(customerNumber, kg) {
  const office = await apiAs('office')
  try {
    const q = queueApi(office)
    const ticket = await q.manualPartita(customerNumber, kg)
    await withAdminCapacity(3, () => q.setStatus(ticket, 'milling'))
    return ticket
  } finally {
    await office.dispose()
  }
}

// A partita a failed test left milling would fill the seed's single slot for the next specs.
async function releaseIfMilling(ticket) {
  if (!ticket) return
  const office = await apiAs('office')
  try {
    const q = queueApi(office)
    if ((await q.ticketStatus(ticket.id)) === 'milling') await q.dispose(ticket)
  } finally {
    await office.dispose()
  }
}

async function completeFromDialog(page, ticket, { unit, value }) {
  await ticketCard(page, ticket).locator('[data-test-subj="queue-action-completed"]').click()
  const dialog = page.locator('[data-test-subj="queue-complete-dialog"]')
  await expect(dialog).toBeVisible()
  if (unit === 'kg') await dialog.locator('[data-test-subj="oil-unit-kg"]').click()
  else await dialog.locator('[data-test-subj="oil-unit-l"]').click()
  const field = dialog.locator(`[data-test-subj="${unit === 'kg' ? 'queue-batch-kg' : 'queue-batch-liters'}"]`)
  await field.fill(value)
  const sent = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith(`/queue-tickets/${ticket.id}/set-status/`))
  await dialog.locator('[data-test-subj="queue-complete-submit"]').click()
  const body = (await sent).postDataJSON()
  await expect(dialog).toHaveCount(0)
  return body
}

test.describe('Olio in kg, densità e resa', () => {
  test('OLIO-1: il tablet registra 48 kg; la card mostra 52,40 L e la resa, anche dopo il reload', async ({ page }) => {
    const ticket = await millingPartita('C0037', '333.50')
    try {
    await loginAs(page, 'tablet')
    await page.goto('/queue')
    await expect(lane(page, 'milling').locator(`[data-ticket-id="${ticket.id}"]`)).toBeVisible()

    await ticketCard(page, ticket).locator('[data-test-subj="queue-action-completed"]').click()
    const dialog = page.locator('[data-test-subj="queue-complete-dialog"]')
    // litres by default; the kilos on request, remembered on this device
    await expect(dialog.locator('[data-test-subj="queue-batch-liters"]')).toBeVisible()
    await dialog.locator('[data-test-subj="oil-unit-kg"]').click()
    await dialog.locator('[data-test-subj="queue-batch-kg"]').fill('48')
    // the tablet does not read the settings: the litres are an estimate with the default density
    await expect(dialog.locator('[data-test-subj="oil-help"]')).toContainText(/52[.,]40 L/)
    await expect(dialog.locator('[data-test-subj="oil-help"]')).toContainText(/14[.,]39\s%/)
    const sent = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith(`/queue-tickets/${ticket.id}/set-status/`))
    await dialog.locator('[data-test-subj="queue-complete-submit"]').click()
    const body = (await sent).postDataJSON()
    expect(body).toMatchObject({ status: 'completed', oil_kg: '48' })
    expect(body).not.toHaveProperty('oil_liters')

    const summary = lane(page, 'completed').locator(`[data-ticket-id="${ticket.id}"] [data-test-subj="queue-batch-oil"]`)
    await expect(summary).toContainText(/52[.,]40 L · 48[.,]00 kg · (resa|yield) 14[.,]39\s%/)
    expect(await page.evaluate(() => window.localStorage.getItem('oilmill-oil-unit'))).toBe('kg')

    await page.reload()
    await expect(summary).toContainText(/52[.,]40 L · 48[.,]00 kg · (resa|yield) 14[.,]39\s%/)
    const stored = await queueApi(page).ticket(ticket.id)
    expect(stored.batch).toMatchObject({ oil_kg: '48.00', oil_liters: '52.40', oil_measured_unit: 'kg', oil_density_kg_per_l: '0.9160', yield_percent: '14.39' })

    // the next dialog opens in kilos: the unit is the device's
    await ticketCard(page, ticket).locator('[data-test-subj="queue-card-menu"]').click()
    await page.locator('[data-test-subj="queue-menu-edit-oil"]').click()
    const edit = page.locator('[data-test-subj="queue-edit-oil-dialog"]')
    await expect(edit.locator('[data-test-subj="queue-batch-kg"]')).toHaveValue('48.00')
    await edit.locator('[data-test-subj="queue-batch-cancel"]').click()
    } finally {
      await releaseIfMilling(ticket)
    }
  })

  test('OLIO-2: la densità a 0,9200 vale per le registrazioni successive; la resa sotto l\'attesa è segnalata', async ({ page }) => {
    await loginAs(page, 'admin')
    const headers = await csrfHeaders(page.request)
    const settings = await (await page.request.get('/api/v1/app-settings/')).json()
    const original = { oil_density_kg_per_l: settings.oil_density_kg_per_l, expected_yield_percent: settings.expected_yield_percent }
    const earlier = await millingPartita('C0038', '333.50')
    let later = null
    try {
      // a partita recorded with the density in force before the change
      await page.goto('/queue')
      expect(await completeFromDialog(page, earlier, { unit: 'l', value: '52.4' })).toMatchObject({ oil_liters: '52.4' })
      const before = (await queueApi(page).ticket(earlier.id)).batch
      expect(before).toMatchObject({ oil_kg: '48.00', oil_density_kg_per_l: '0.9160' })

      await page.goto('/settings')
      await expect(page.locator('[data-test-subj="settings-operational-save"]')).toBeEnabled()
      const density = page.locator('[data-test-subj="settings-oil-density"]')
      await expect(density).toHaveValue('0.9160')
      // a decimal text field (four decimals kept as typed), not a number input with a step
      await expect(density).toHaveAttribute('inputmode', 'decimal')
      await density.fill('0.9200')
      await page.locator('[data-test-subj="settings-expected-yield"]').fill('16')
      const saved = page.waitForResponse((response) => response.url().includes('/api/v1/app-settings/') && response.request().method() === 'PATCH')
      await page.locator('[data-test-subj="settings-operational-save"]').click()
      const answer = await saved
      expect(answer.status()).toBe(200)
      expect(answer.request().postDataJSON()).toMatchObject({ oil_density_kg_per_l: '0.9200', expected_yield_percent: '16' })
      expect(await answer.json()).toMatchObject({ oil_density_kg_per_l: '0.9200', expected_yield_percent: '16.00' })

      // a new recording in litres uses the new density: 50 L x 0.92 = 46.00 kg
      later = await millingPartita('C0039', '400.00')
      await page.goto('/queue')
      await ticketCard(page, later).locator('[data-test-subj="queue-action-completed"]').click()
      const dialog = page.locator('[data-test-subj="queue-complete-dialog"]')
      await dialog.locator('[data-test-subj="oil-unit-l"]').click()
      await dialog.locator('[data-test-subj="queue-batch-liters"]').fill('50')
      // the administrator reads the density: no estimate
      await expect(dialog.locator('[data-test-subj="oil-help"]')).toContainText(/46[.,]00 kg · (resa|yield) 11[.,]50\s%/)
      await dialog.locator('[data-test-subj="queue-complete-submit"]').click()
      await expect(dialog).toHaveCount(0)
      expect((await queueApi(page).ticket(later.id)).batch).toMatchObject({ oil_liters: '50.00', oil_kg: '46.00', oil_density_kg_per_l: '0.9200', yield_percent: '11.50' })
      // the earlier partita did not change
      expect((await queueApi(page).ticket(earlier.id)).batch).toMatchObject({ oil_kg: before.oil_kg, oil_liters: before.oil_liters, oil_density_kg_per_l: '0.9160' })

      // both are below the expected 16 %
      for (const ticket of [earlier, later]) {
        await expect(ticketCard(page, ticket).locator('[data-test-subj="oil-yield-below"]')).toContainText(/16[.,]00\s%/)
      }
    } finally {
      const restored = await page.request.patch('/api/v1/app-settings/', { data: original, headers })
      expect(restored.ok(), await restored.text()).toBeTruthy()
      await releaseIfMilling(earlier)
      await releaseIfMilling(later)
    }
  })
})
