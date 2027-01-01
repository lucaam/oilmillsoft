const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { lane, openCollected, ticketCard } = require('./helpers/queue')
const { api } = require('./helpers/fase2')
const { kgPattern, stockApi } = require('./helpers/stock')

// F6 + ADM-2 (docs/specs/fase-2-funzioni-competitor.md §4 F6; amministrazione-sian-pacchetti.md
// §4.6): the delivery of the oil with the molenda of the seed's "Listino E2E" (10 %), on T0A
// partite (MOL-1...MOL-4) and on a T0B one (ADM2-5). Partite of 275 kg of a non-member, 41.25 L
// = 37.79 kg of oil, made through the API for F2MOL customers.

test.describe.configure({ timeout: 120_000 })

const modal = (page) => page.locator('[data-test-subj="delivery-modal"]')

async function openDelivery(page, ticket) {
  await page.goto('/queue')
  const card = ticketCard(page, ticket)
  await card.locator('[data-test-subj="delivery-open"]').click()
  await expect(modal(page)).toBeVisible()
  await expect(modal(page).locator('[data-test-subj="delivery-oil"]')).toContainText(kgPattern('37.79'))
}

// a radio's subject is on its wrapper
async function choosePayment(page, mode) {
  await modal(page).locator(`[data-test-subj="delivery-payment-${mode}"] input`).check()
}

// Confirm, and once more when the server asks to confirm its warnings (409 confirmation_required):
// the answer of the delivery, with `asked` (the codes of the 409, [] without one) and
// `confirmation` (the body of the second request).
async function confirmDelivery(page, ticket) {
  const sent = () => page.waitForResponse((response) => response.request().method() === 'POST'
    && response.url().endsWith(`/queue-tickets/${ticket.id}/delivery/`))
  let answer = sent()
  await modal(page).locator('[data-test-subj="delivery-confirm"]').click()
  let response = await answer
  let asked = []
  let confirmation = null
  if (response.status() === 409 && (await response.json()).code === 'confirmation_required') {
    const warnings = (await response.json()).warnings
    asked = warnings.map((warning) => warning.code)
    await expect(modal(page).locator('[data-test-subj="delivery-warnings"]')).toBeVisible()
    // every code the server asked about is on screen (also those of ADM-1), none dropped
    for (const code of asked) await expect(modal(page).locator(`[data-test-subj="delivery-warning-${code}"]`)).toBeVisible()
    // a warning that requires a reason (FASCICOLO_NO_SALE after the domain round) gets one
    for (const warning of warnings.filter((item) => item.reason_required)) {
      await modal(page).locator(`[data-test-subj="delivery-confirm-reason-${warning.code}"]`).fill('Collaudo E2E: conferma con motivo')
    }
    answer = sent()
    await modal(page).locator('[data-test-subj="delivery-confirm"]').click()
    response = await answer
    confirmation = response.request().postDataJSON()
  }
  expect(response.status(), await response.text()).toBe(201)
  await expect(modal(page)).toHaveCount(0)
  return { ...(await response.json()), asked, confirmation }
}

// The stock policy set to `changes` (as the admin); returns the previous values of those fields.
async function setStockPolicy(changes) {
  const admin = await apiAs('admin')
  try {
    const client = api(admin.request)
    const before = await client.getJson('/admin-policy/stock/')
    const patched = await client.patch('/admin-policy/stock/', changes)
    expect(patched.ok(), await patched.text()).toBeTruthy()
    return Object.fromEntries(Object.keys(changes).map((key) => [key, before[key]]))
  } finally {
    await admin.dispose()
  }
}

// The stock policy for the time of `fn`, then the previous values back.
async function withStockPolicy(changes, fn) {
  const restore = await setStockPolicy(changes)
  try {
    return await fn()
  } finally {
    await setStockPolicy(restore)
  }
}

test.describe.serial('Consegna e molenda (T0A)', () => {
  let ticket = null
  // F6 as the competitors' spec: the molenda without a tank, a warning to confirm. Since the
  // domain review (B1) the policy requires a tank by default (MOL-5): restored afterwards.
  let restoreTank = null
  test.beforeAll(async () => {
    restoreTank = await setStockPolicy({ molenda_tank_required: false })
  })
  test.afterAll(async () => {
    if (restoreTank) await setStockPolicy(restoreTank)
  })

  test('MOL-1: the modal shows 3.78 kg of molenda and 34.01 kg to return; after the confirmation the card is collected with the badge', async ({ page }) => {
    await loginAs(page, 'office')
    const s = stockApi(page)
    const customer = await s.customer()
    ticket = await s.completedPartita(customer)
    await openDelivery(page, ticket)
    await choosePayment(page, 'oil')
    await expect(modal(page).locator('[data-test-subj="delivery-molenda-kg"]')).toContainText(kgPattern('3.78'))
    await expect(modal(page).locator('[data-test-subj="delivery-returned-kg"]')).toContainText(kgPattern('34.01'))
    const body = await confirmDelivery(page, ticket)
    expect(body.settlement).toMatchObject({ payment_mode: 'oil', molenda_kg: '3.78', oil_returned_kg: '34.01' })
    expect(body.warnings.map((warning) => warning.code)).toContain('molenda_without_tank')
    // one confirmation for both packages: ADM-1's FASCICOLO_NO_SALE (a customer without a
    // fascicolo hands oil over as molenda) next to ADM-2's molenda_without_tank; since the domain
    // review (A1, A8) the first one takes a structured reason, "other" with its text by default
    expect(body.asked).toEqual(expect.arrayContaining(['FASCICOLO_NO_SALE', 'molenda_without_tank']))
    expect(body.confirmation.acknowledge).toEqual(expect.arrayContaining(['molenda_without_tank']))
    expect(body.confirmation.confirmations).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'FASCICOLO_NO_SALE', reason_code: 'other', reason: 'Collaudo E2E: conferma con motivo' }),
    ]))

    await openCollected(page)
    const card = lane(page, 'collected').locator(`[data-ticket-id="${ticket.id}"]`)
    await expect(card.locator('[data-test-subj="delivery-badge"]')).toContainText(kgPattern('3.78'))
  })

  test('MOL-2: "Annulla consegna" brings the partita back to ready and "Ritirato" is offered again', async ({ page }) => {
    expect(ticket, 'MOL-1 must have completed').toBeTruthy()
    await loginAs(page, 'office')
    await page.goto('/queue')
    await openCollected(page)
    const collected = lane(page, 'collected').locator(`[data-ticket-id="${ticket.id}"]`)
    await collected.locator('[data-test-subj="delivery-undo"]').click()
    // delivered from "pronta" (status_after_undo completed): the confirmation says it goes back there
    await expect(page.locator('[data-test-subj="confirm-modal"]')).toContainText(/torna "pronta"|is "ready" again/)
    const undone = page.waitForResponse((response) => response.url().endsWith(`/queue-tickets/${ticket.id}/delivery/undo/`))
    await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
    expect((await undone).status()).toBe(200)
    const ready = lane(page, 'completed').locator(`[data-ticket-id="${ticket.id}"]`)
    await expect(ready).toBeVisible()
    await expect(ready.locator('[data-test-subj="queue-action-collected"]')).toBeVisible()
    await expect(ready.locator('[data-test-subj="delivery-open"]')).toBeVisible()
    // the tank movements are never deleted: none was made (no tank), the delivery is gone
    const s = stockApi(page)
    expect((await s.client.get(`/queue-tickets/${ticket.id}/delivery/`)).status()).toBe(404)
  })
})

test('MOL-3: in cash with 2 tins the modal shows the amount due; after the confirmation the partita is collected', async ({ page }) => {
  await loginAs(page, 'office')
  const s = stockApi(page)
  const customer = await s.customer()
  const ticket = await s.completedPartita(customer)
  const open = await s.client.getJson(`/queue-tickets/${ticket.id}/charges/`)
  const tin = open.available_items.find((item) => item.code === 'LAT5')
  expect(tin, 'the 5 L tin of the Listino E2E').toBeTruthy()
  expect((await s.client.post(`/queue-tickets/${ticket.id}/charges/`, { item_id: tin.id, quantity: '2' })).status()).toBe(201)
  const charges = await s.client.getJson(`/queue-tickets/${ticket.id}/charges/`)

  await openDelivery(page, ticket)
  await expect(modal(page).locator('[data-test-subj="delivery-cash-due"]')).toContainText(kgPattern(charges.total))
  const body = await confirmDelivery(page, ticket)
  expect(body.settlement).toMatchObject({ payment_mode: 'cash', amount_due_cash: charges.total, molenda_kg: '0.00' })
  await openCollected(page)
  await expect(lane(page, 'collected').locator(`[data-ticket-id="${ticket.id}"] [data-test-subj="delivery-badge"]`)).toBeVisible()
})

test('MOL-4: the tablet does not see the delivery', async ({ page }) => {
  await loginAs(page, 'office')
  const s = stockApi(page)
  const ticket = await s.completedPartita(await s.customer())
  await loginAs(page, 'tablet')
  await page.goto('/queue')
  const card = ticketCard(page, ticket)
  await expect(card).toBeVisible()
  await expect(card.locator('[data-test-subj="queue-action-collected"]')).toBeVisible()
  await expect(card.locator('[data-test-subj="delivery-open"]')).toHaveCount(0)
  // the page is now the tablet's session: the server refuses the delivery too
  expect((await s.client.get(`/queue-tickets/${ticket.id}/delivery/preview/`)).status()).toBe(403)
  expect((await s.client.post(`/queue-tickets/${ticket.id}/delivery/`, { payment_mode: 'cash' })).status()).toBe(403)
})

test('ADM2-5: a T0B partita delivered with 10 % molenda and 10 kg withdrawn keeps 24.01 kg in deposit; the card is collected', async ({ page }) => {
  await loginAs(page, 'admin')
  const s = stockApi(page)
  const tank = await s.createTank({ sianCode: 'S7' })
  const customer = await s.customer()
  const ticket = await s.completedPartita(customer, { tank })
  expect(ticket.batch).toMatchObject({ sian_mode: 't0b', storage_tank: { id: tank.id, sian_code: 'S7' } })

  await openDelivery(page, ticket)
  await expect(modal(page).locator('[data-test-subj="delivery-deposit-callout"]')).toContainText('S7')
  await choosePayment(page, 'oil')
  await expect(modal(page).locator('[data-test-subj="delivery-molenda-kg"]')).toContainText(kgPattern('3.78'))
  await modal(page).locator('[data-test-subj="delivery-withdraw-kg"]').fill('10')
  await expect(modal(page).locator('[data-test-subj="delivery-kept-kg"]')).toContainText(kgPattern('24.01'))
  const body = await confirmDelivery(page, ticket)
  expect(body.settlement).toMatchObject({ oil_returned_kg: '10.00', oil_kept_in_stock_kg: '24.01' })
  expect(body.movements.map((movement) => movement.kind)).toEqual(['molenda_unload', 'return_bulk', 'molenda_load'])
  expect(await s.ownerKg(tank, customer)).toBe('24.01')
  expect(await s.ownerKg(tank, null)).toBe('3.78')

  await openCollected(page)
  await expect(lane(page, 'collected').locator(`[data-ticket-id="${ticket.id}"] [data-test-subj="delivery-badge"]`)).toBeVisible()
})

// The domain review of wave E (docs/specs/amministrazione-revisione-ondata-e.md): the molenda goes
// into a tank by default (B1), the producer without a fascicolo confirms it with a structured
// reason (A1, A8: the fascicolo being set up at the CAA, with the day of the request), audited
// as compliance.override with kind molenda.
test('MOL-5: by default the molenda goes into a tank and a producer without fascicolo confirms it with the CAA reason', async ({ page }) => {
  await withStockPolicy({ molenda_tank_required: true }, async () => {
    await loginAs(page, 'office')
    const s = stockApi(page)
    const tank = await s.createTank({ name: 'Botte molenda F2MOL' })
    const ticket = await s.completedPartita(await s.customer())
    await openDelivery(page, ticket)
    await choosePayment(page, 'oil')
    await expect(modal(page).locator('[data-test-subj="delivery-error-molenda_tank_required"]')).toBeVisible()
    await expect(modal(page).locator('[data-test-subj="delivery-confirm"]')).toBeDisabled()
    await modal(page).locator('[data-test-subj="delivery-tank"]').selectOption(String(tank.id))
    await expect(modal(page).locator('[data-test-subj="delivery-confirm"]')).toBeEnabled()

    const sent = () => page.waitForResponse((response) => response.request().method() === 'POST'
      && response.url().endsWith(`/queue-tickets/${ticket.id}/delivery/`))
    let answer = sent()
    await modal(page).locator('[data-test-subj="delivery-confirm"]').click()
    const asked = await answer
    expect(asked.status()).toBe(409)
    expect((await asked.json()).warnings.find((warning) => warning.code === 'FASCICOLO_NO_SALE')).toMatchObject({
      reason_required: true, reason_codes: ['caa_pending', 'sian_verified', 'other'], policy: 'confirm' })
    const structured = modal(page).locator('[data-test-subj="delivery-confirm-structured-FASCICOLO_NO_SALE"]')
    await structured.locator('[data-test-subj="delivery-confirm-reason-FASCICOLO_NO_SALE-code-caa_pending"] input').check()
    const today = new Date()
    const pad = (value) => String(value).padStart(2, '0')
    const day = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
    await structured.locator('[data-test-subj="delivery-confirm-reason-FASCICOLO_NO_SALE-date"]').fill(day)
    answer = sent()
    await modal(page).locator('[data-test-subj="delivery-confirm"]').click()
    const done = await answer
    expect(done.status(), await done.text()).toBe(201)
    expect(done.request().postDataJSON().confirmations).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'FASCICOLO_NO_SALE', reason_code: 'caa_pending', reason_date: day }),
    ]))
    const body = await done.json()
    expect(body.movements.map((movement) => movement.kind)).toEqual(['molenda_load'])
    await expect(modal(page)).toHaveCount(0)

    const admin = await apiAs('admin')
    try {
      const events = await api(admin.request).getJson('/audit-events/?event_type=compliance.override&limit=50')
      const override = (events.results ?? events).find((event) => event.payload?.ticket_id === ticket.id)
      expect(override?.payload).toMatchObject({ kind: 'molenda', codes: ['FASCICOLO_NO_SALE'], reason_code: 'caa_pending', reason_date: day })
    } finally {
      await admin.dispose()
    }
  })
})
