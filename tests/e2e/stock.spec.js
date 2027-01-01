const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { openEdit } = require('./helpers/customers')
const { queueApi, ticketCard, withAdminCapacity } = require('./helpers/queue')
const { kgPattern, stockApi } = require('./helpers/stock')

// ADM-2 (docs/specs/amministrazione-sian-pacchetti.md §4.6): the T0B destination of a milling,
// the stock per tank and owner, withdrawals that never go below zero, reversals with a reason
// (no deletion any more) and the deposit statement of a customer. F2MOL customers; the 500 kg
// deposit sits in a tank of the spec, the seed's S1 (T001) only takes the partita of ADM2-1.

test.describe.configure({ timeout: 120_000 })

// the tank's flyout from the tanks page, searched by its code: the tanks of the earlier specs may
// push it past the first page
async function openTank(page, code) {
  await page.goto('/tanks')
  await page.locator('[data-test-subj="tanks-table"] [data-test-subj="data-table-search"]').fill(code)
  const row = page.locator(`[data-test-subj="tanks-row-${code}"]`)
  await expect(row).toBeVisible()
  await row.locator('[data-test-subj="tanks-detail-open"]').click()
  const detail = page.locator(`[data-test-subj="tanks-detail-${code}"]`)
  await expect(detail).toBeVisible()
  return detail
}

// A partita a failed test left milling would fill the seed's slot for the next specs.
async function releaseIfMilling(ticket) {
  if (!ticket) return
  const office = await apiAs('office')
  try {
    const q = queueApi(office)
    if ((await q.ticketStatus(ticket.id)) === 'milling') await q.setStatus(ticket, 'completed', { oil_liters: '41.25', destination: 't0a' })
  } finally {
    await office.dispose()
  }
}

test('ADM2-1: the tablet completes a partita "In deposito" in S1; the card shows "T0B · S1" and the tank 37.79 kg of the customer', async ({ page }) => {
  await loginAs(page, 'admin')
  const s = stockApi(page)
  const customer = await s.customer()
  const ticket = await s.millingPartita(customer)
  try {
    await loginAs(page, 'tablet')
    await page.goto('/queue')
    const card = ticketCard(page, ticket)
    await card.locator('[data-test-subj="queue-action-completed"]').click()
    const dialog = page.locator('[data-test-subj="queue-complete-dialog"]')
    await expect(dialog).toBeVisible()
    await dialog.locator('[data-test-subj="oil-unit-l"]').click()
    await dialog.locator('[data-test-subj="queue-batch-liters"]').fill('41.25')
    await dialog.locator('[data-test-subj="stock-destination-t0b"]').click()
    await dialog.locator('[data-test-subj="stock-destination-tank"]').click()
    await page.locator('[data-test-subj="stock-destination-tank-option-T001"]').click()
    const sent = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith(`/queue-tickets/${ticket.id}/set-status/`))
    await dialog.locator('[data-test-subj="queue-complete-submit"]').click()
    const body = (await sent).postDataJSON()
    expect(body).toMatchObject({ status: 'completed', oil_liters: '41.25', destination: 't0b' })
    await expect(dialog).toHaveCount(0)
    await expect(card.locator('[data-test-subj="stock-destination-badge"]')).toHaveText(/T0B · S1/)
    await page.reload()
    await expect(ticketCard(page, ticket).locator('[data-test-subj="stock-destination-badge"]')).toHaveText(/T0B · S1/)

    await loginAs(page, 'office')
    const detail = await openTank(page, 'T001')
    await expect(detail.locator(`[data-test-subj="tanks-owner-row-${customer.customer_number}"]`)).toContainText(kgPattern('37.79'))
  } finally {
    await releaseIfMilling(ticket)
  }
})

test.describe.serial('Giacenze, ritiri, storni, conto deposito', () => {
  let customer = null
  let tank = null
  let withdrawal = null

  test('ADM2-2: a withdrawal of 501 kg from a 500 kg deposit is refused; one of 10 kg leaves 490.00', async ({ page }) => {
    await loginAs(page, 'admin')
    const s = stockApi(page)
    customer = await s.customer()
    tank = await s.createTank({ sianCode: 'S8' })
    await s.openingBalance({ tank, customer, kg: '500.00' })

    await loginAs(page, 'office')
    await page.goto('/tanks')
    await page.locator('[data-test-subj="tanks-new-withdrawal"]').click()
    const flyout = page.locator('[data-test-subj="stock-withdrawal-flyout"]')
    await expect(flyout).toBeVisible()
    // CustomerPicker: the subject is on its input, the options are listed by the server's search
    await flyout.locator('[data-test-subj="stock-withdrawal-customer"]').fill(customer.customer_number)
    await page.getByRole('listbox').getByRole('option', { name: new RegExp(customer.customer_number) }).click()
    await flyout.locator('[data-test-subj="stock-withdrawal-tank"]').selectOption(String(tank.id))
    await flyout.locator('[data-test-subj="stock-withdrawal-kg"]').fill('501')
    await flyout.locator('[data-test-subj="stock-withdrawal-doc"]').fill('DDT 77')
    const refused = page.waitForResponse((response) => response.url().endsWith('/stock/withdrawals/'))
    await flyout.locator('[data-test-subj="stock-withdrawal-save"]').click()
    expect((await refused).status()).toBe(409)
    await expect(flyout.locator('[data-test-subj="stock-withdrawal-error"]')).toHaveAttribute('data-code', 'stock_negative')
    await expect(flyout.locator('[data-test-subj="stock-withdrawal-error"]')).toContainText(kgPattern('500.00'))

    await flyout.locator('[data-test-subj="stock-withdrawal-kg"]').fill('10')
    const done = page.waitForResponse((response) => response.url().endsWith('/stock/withdrawals/'))
    await flyout.locator('[data-test-subj="stock-withdrawal-save"]').click()
    const response = await done
    expect(response.status()).toBe(201)
    const body = await response.json()
    withdrawal = body.movement
    expect(body.balance_kg).toBe('490.00')
    await expect(flyout).toHaveCount(0)

    const detail = await openTank(page, tank.code)
    await expect(detail.locator(`[data-test-subj="tanks-owner-row-${customer.customer_number}"]`)).toContainText(kgPattern('490.00'))
  })

  test('ADM2-3: the admin reverses the withdrawal with a reason; the row says "Stornato" and nothing can be deleted', async ({ page }) => {
    expect(withdrawal, 'ADM2-2 must have completed').toBeTruthy()
    await loginAs(page, 'admin')
    const detail = await openTank(page, tank.code)
    const row = detail.locator(`[data-test-subj="tanks-movement-row-${withdrawal.id}"]`)
    await expect(row).toBeVisible()
    await row.locator('[data-test-subj="tanks-reverse-movement"]').click()
    const confirm = page.locator('[data-test-subj="tanks-reverse-modal"]')
    await expect(confirm).toBeVisible()
    await confirm.locator('[data-test-subj="tanks-reverse-reason"]').fill('Ritiro registrato per errore')
    const reversed = page.waitForResponse((response) => response.url().endsWith(`/tank-movements/${withdrawal.id}/reverse/`))
    await confirm.locator('[data-test-subj="tanks-reverse-confirm"]').click()
    expect((await reversed).status()).toBe(201)
    await expect(row.locator('[data-test-subj="tanks-movement-reversed"]')).toBeVisible()
    await expect(row.locator('[data-test-subj="tanks-reverse-movement"]')).toHaveCount(0)
    // a reversed movement has no actions at all (TankDetailFlyout renders no actions on reversed rows)
    await expect(row.getByRole('button')).toHaveCount(0)
    await expect(detail.locator(`[data-test-subj="tanks-owner-row-${customer.customer_number}"]`)).toContainText(kgPattern('500.00'))
    // and through the API neither: the movements are immutable
    const s = stockApi(page)
    expect((await s.client.delete(`/tank-movements/${withdrawal.id}/`)).status()).toBe(405)
  })

  test('ADM2-4: the "Conto deposito" tab of the customer shows load, withdrawal, reversal and the balance', async ({ page }) => {
    expect(withdrawal, 'ADM2-2 must have completed').toBeTruthy()
    await loginAs(page, 'office')
    await page.goto('/customers')
    const form = await openEdit(page, customer.customer_number)
    await form.locator('[data-test-subj="stock-tab"]').click()
    const panel = page.locator('[data-test-subj="stock-panel"]')
    await expect(panel).toBeVisible()
    const statement = panel.locator('[data-test-subj="stock-statement"]')
    await expect(statement.locator('[data-test-subj^="stock-statement-row-"]')).toHaveCount(3)
    await expect(statement.locator(`[data-test-subj="stock-statement-row-${withdrawal.id}"]`)).toContainText(kgPattern('490.00'))
    await expect(statement.locator(`[data-test-subj="stock-statement-row-${withdrawal.id}"] [data-test-subj="stock-statement-reversed"]`)).toBeVisible()
    await expect(panel.locator('[data-test-subj="stock-balance-total"]')).toContainText(kgPattern('500.00'))
    await expect(panel.locator(`[data-test-subj="stock-balance-${tank.code}"]`)).toContainText(kgPattern('500.00'))
  })
})

// After a confirmed mix of organic oil with conventional oil, the tank keeps the qualification
// they share (conventional), saved on the load and shown on the tank and its movement.
test('B5: a confirmed mix of organic and conventional oil leaves the tank conventional, with its badge', async ({ page }) => {
  await loginAs(page, 'admin')
  const s = stockApi(page)
  const tank = await s.createTank({ name: 'Botte miscela F2MOL' })
  await s.completedPartita(await s.customer(), { tank }) // conventional oil in the tank (T0B)

  // an organic partita, completed T0A, then moved into the tank confirming the mix
  const organic = await s.customer()
  const weighing = await s.client.createValidatedWeighing({ customer: organic, grossKg: 300 })
  const provenance = await s.client.put(`/weighings/${weighing.id}/provenance/`, {
    cultivar_id: null, harvest_date: null, harvest_method: '', is_organic: true, certification: '', certification_name: '', parcels: [],
  })
  expect(provenance.ok(), await provenance.text()).toBeTruthy()
  const enqueued = await s.client.post('/queue-tickets/enqueue-weighings/', { customer_id: organic.id })
  expect(enqueued.ok(), await enqueued.text()).toBeTruthy()
  const ticket = await enqueued.json()
  const q = queueApi(page)
  await withAdminCapacity(5, () => q.setStatus(ticket, 'milling'))
  await q.setStatus(ticket, 'completed', { oil_liters: '41.25', destination: 't0a' })
  const batch = (await s.client.getJson(`/queue-tickets/${ticket.id}/`)).batch
  const refused = await s.client.put(`/milling-batches/${batch.id}/destination/`, { sian_mode: 't0b', tank_id: tank.id })
  expect((await refused.json()).code).toBe('confirmation_required')
  const moved = await s.client.put(`/milling-batches/${batch.id}/destination/`, { sian_mode: 't0b', tank_id: tank.id, acknowledge: ['tank_mixed_origin'] })
  expect(moved.ok(), await moved.text()).toBeTruthy()
  const [load] = (await moved.json()).movements
  expect(load.qualification_after).toEqual([{ is_organic: false, certification: '', certification_name: '' }])
  expect(await s.tank(tank.id)).toMatchObject({ origins: [{ is_organic: false, certification: '' }], mixed_origin: { movement_id: load.id } })

  const detail = await openTank(page, tank.code)
  await expect(detail.locator(`[data-test-subj="stock-qualification-${tank.id}"]`)).toContainText(/Convenzionale|Conventional/)
  await expect(detail.locator('[data-test-subj="stock-qualification-mixed"]')).toBeVisible()
  await expect(detail.locator(`[data-test-subj="tanks-movement-row-${load.id}"] [data-test-subj="tanks-movement-mixed"]`)).toBeVisible()
})
