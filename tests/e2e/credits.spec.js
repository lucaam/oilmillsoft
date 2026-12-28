const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')
const { amountPattern, creditsApi } = require('./helpers/credits')
const { openEdit } = require('./helpers/customers')
const { openCollected, ticketCard } = require('./helpers/queue')

// WP-PAG+ADM-5 (docs/specs/amministrazione-sian-pacchetti.md §5.6, PAG-1…PAG-4 of
// fase-2-pagamenti-e-limiti.md §4.2): open credits, payments with their commercial document, the
// cash limit, the credit badge of the weighings and the pickup with an open balance. Data of F2PAG
// customers made through the API (partite dated yesterday, picked up without delivery: the
// provisional credit is the charges' total). Every payment carries a commercial document.

const residualCell = (row) => row.locator('[data-test-subj="credits-row-residual"]')
const cents = (value) => Math.round(Number(value) * 100)
const euros = (value) => (value / 100).toFixed(2)
const FIRST = 2000 // the first payment of PAG-1, in cents

async function fillCommercial(flyout, number) {
  await flyout.locator('[data-test-subj="payment-document-mode-commercial"] label').click()
  await flyout.locator('[data-test-subj="payment-document-number"]').fill(number)
}

test.describe.serial('Crediti aperti e incassi', () => {
  test.describe.configure({ timeout: 120_000 })
  let overdue = null // { customer, ticket, credit } of PAG-1/PAG-3

  test('PAG-1: the office filters the overdue credits and pays one in two POS payments', async ({ page }) => {
    await loginAs(page, 'office')
    const c = creditsApi(page)
    overdue = await c.pickedUpPartita('F2PAG', { grossKg: 400 })
    await c.makeOverdue(overdue.credit)
    const total = overdue.credit.residual
    expect(cents(total)).toBeGreaterThan(FIRST)

    await page.goto('/credits')
    await page.locator('[data-test-subj="credits-filter-status"]').selectOption('overdue')
    await page.locator('[data-test-subj="credits-filter-search"]').fill(overdue.customer.customer_number)
    const row = page.locator(`[data-test-subj="credits-row-${overdue.customer.id}"]`)
    await expect(residualCell(row)).toContainText(amountPattern(total))
    await expect(row).toContainText(/Scaduto da|Overdue/)

    // 20.00 by card, with the commercial document of the register
    await row.locator('[data-test-subj="credits-register-payment"]').click()
    const flyout = page.locator('[data-test-subj="payment-flyout"]')
    await expect(flyout.locator('[data-test-subj="payment-residual"]')).toContainText(amountPattern(total))
    await flyout.locator('[data-test-subj="payment-method"]').selectOption('pos')
    await flyout.locator('[data-test-subj="payment-amount"]').fill(euros(FIRST))
    await fillCommercial(flyout, c.commercial().number)
    const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/payments/'))
    await flyout.locator('[data-test-subj="payment-save"]').click()
    expect((await saved).status()).toBe(201)
    await expect(flyout).toHaveCount(0)
    const left = euros(cents(total) - FIRST)
    await expect(residualCell(row)).toContainText(amountPattern(left))

    // the rest: the row leaves the open credits
    await row.locator('[data-test-subj="credits-register-payment"]').click()
    await expect(flyout.locator('[data-test-subj="payment-amount"]')).toHaveValue(left)
    await flyout.locator('[data-test-subj="payment-method"]').selectOption('pos')
    await fillCommercial(flyout, c.commercial().number)
    await flyout.locator('[data-test-subj="payment-save"]').click()
    await expect(flyout).toHaveCount(0)
    await expect(row).toHaveCount(0)
    const account = await c.account(overdue.customer)
    expect(account.totals.residual).toBe('0.00')
    expect(account.payments.every((payment) => payment.has_document)).toBe(true)
  })

  test('PAG-2: 5000 € in cash are refused and the residual does not change', async ({ page }) => {
    await loginAs(page, 'office')
    const c = creditsApi(page)
    const { customer, credit } = await c.pickedUpPartita('F2PAG', { grossKg: 250 })
    await page.goto('/credits')
    await page.locator('[data-test-subj="credits-filter-search"]').fill(customer.customer_number)
    const row = page.locator(`[data-test-subj="credits-row-${customer.id}"]`)
    await row.locator('[data-test-subj="credits-register-payment"]').click()
    const flyout = page.locator('[data-test-subj="payment-flyout"]')
    await flyout.locator('[data-test-subj="payment-method"]').selectOption('cash')
    await flyout.locator('[data-test-subj="payment-amount"]').fill('5000.00')
    await fillCommercial(flyout, c.commercial().number)
    await flyout.locator('[data-test-subj="payment-save"]').click()
    await expect(flyout.locator('[data-test-subj="payment-cash-limit-error"]')).toContainText(/5[.,]?000/)

    await page.reload()
    await page.locator('[data-test-subj="credits-filter-search"]').fill(customer.customer_number)
    await expect(residualCell(row)).toContainText(amountPattern(credit.residual))
    expect((await c.account(customer)).payments).toEqual([])
  })

  test('PAG-3: the overdue customer has the badge on the weighings; the forklift does not see it', async ({ page }) => {
    await loginAs(page, 'office')
    const c = creditsApi(page)
    const late = await c.pickedUpPartita('F2PAG', { grossKg: 200 })
    await c.makeOverdue(late.credit)
    const weighingRow = () => page.locator('tr', { hasText: late.customer.customer_number })

    await page.goto('/weighings?period=week')
    await page.locator('[data-test-subj="data-table-search"]').fill(late.customer.customer_number)
    await expect(weighingRow().first()).toBeVisible()
    await expect(weighingRow().first().locator('[data-test-subj="weighing-credit-badge"]')).toContainText(/Scaduto|Overdue/)

    await loginAs(page, 'forklift')
    await page.goto('/weighings?period=week')
    await page.locator('[data-test-subj="data-table-search"]').fill(late.customer.customer_number)
    await expect(weighingRow().first()).toBeVisible()
    await expect(page.locator('[data-test-subj="weighing-credit-badge"]')).toHaveCount(0)
  })

  test('PAG-4: at the pickup the office confirms the open balance with the amount, the tablet sees no amount', async ({ page }) => {
    await loginAs(page, 'office')
    const c = creditsApi(page)
    const customer = await c.client.createCustomer('F2PAG')
    const ticket = await c.client.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 300, oilKg: '45.00' })
    const charges = await c.client.getJson(`/queue-tickets/${ticket.id}/charges/`)
    expect(cents(charges.total)).toBeGreaterThan(0)

    await page.goto('/queue')
    const card = ticketCard(page, ticket)
    await card.locator('[data-test-subj="queue-action-collected"]').click()
    const modal = page.locator('[data-test-subj="pickup-open-balance-modal"]')
    await expect(modal.locator('[data-test-subj="pickup-open-balance-amount"]')).toContainText(amountPattern(charges.total))
    const moved = page.waitForResponse((response) => response.url().endsWith(`/queue-tickets/${ticket.id}/set-status/`))
    await modal.locator('[data-test-subj="confirmModalConfirmButton"]').click()
    expect((await moved).status()).toBe(200)
    await expect(modal).toHaveCount(0)
    expect((await c.creditOf(customer, ticket)).residual).toBe(charges.total)

    // the tablet: a second partita of the same customer, picked up from the tablet
    const second = await c.client.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 250, oilKg: '37.00' })
    await loginAs(page, 'tablet')
    await page.goto('/queue')
    const tabletCard = ticketCard(page, second)
    await tabletCard.locator('[data-test-subj="queue-action-collected"]').click()
    const callout = page.locator('[data-test-subj="pickup-open-balance-callout"]')
    await expect(callout).toContainText(/ufficio|office/i)
    await expect(callout).not.toContainText(/€|\d+[.,]\d\d/)
    await expect(page.locator('[data-test-subj="pickup-open-balance-modal"]')).toHaveCount(0)
    await openCollected(page)
    await expect(ticketCard(page, second)).toBeVisible()
  })
})

// Review of wave E, package D2 (docs/specs/amministrazione-revisione-ondata-e.md): no payment in
// oil (B2), gross amounts (C2), the void with its fiscal counterpart (C4), the objection to the
// reminders (D1). Data of F2PAG customers made through the API.
test.describe.serial('Crediti: revisione fiscale', () => {
  test.describe.configure({ timeout: 120_000 })

  test('D2-1: the payment flyout offers no payment in oil and says the amounts include VAT', async ({ page }) => {
    await loginAs(page, 'office')
    const c = creditsApi(page)
    const { customer } = await c.pickedUpPartita('F2PAG', { grossKg: 200 })
    await page.goto('/credits')
    await page.locator('[data-test-subj="credits-filter-search"]').fill(customer.customer_number)
    await page.locator(`[data-test-subj="credits-row-${customer.id}"] [data-test-subj="credits-register-payment"]`).click()
    const flyout = page.locator('[data-test-subj="payment-flyout"]')
    // the select is rendered after the click (evaluateAll does not wait): five methods, no oil
    const options = flyout.locator('[data-test-subj="payment-method"] option')
    await expect(options).toHaveCount(5)
    expect(await options.evaluateAll((items) => items.map((option) => option.value))).toEqual(['cash', 'pos', 'bank_transfer', 'cheque', 'other'])
    await expect(flyout.locator('[data-test-subj="payment-vat-note"]')).toContainText(/IVA inclusa|VAT included/)
    await expect(flyout.locator('[data-test-subj="payment-oil-kg"]')).toHaveCount(0)
    // and the API refuses it
    const refused = await c.client.post('/payments/', { customer_id: customer.id, amount: '10.00', method: 'oil', oil_kg: '1.00', oil_value_per_kg: '10.00' })
    expect(refused.status()).toBe(409)
    expect((await refused.json()).code).toBe('payment_method_disabled')
  })

  test('D2-2: the administrator voids a payment as a fiscal cancellation with its corrective document', async ({ page }) => {
    await loginAs(page, 'office')
    const c = creditsApi(page)
    const { customer, credit } = await c.pickedUpPartita('F2PAG', { grossKg: 220 })
    const payment = await c.pay(customer, '15.00', { method: 'pos', allocations: [{ credit_id: credit.id, amount: '15.00' }] })

    await loginAs(page, 'admin')
    await page.goto('/credits')
    await page.locator('[data-test-subj="credits-filter-search"]').fill(customer.customer_number)
    await page.locator(`[data-test-subj="credits-row-expand-${customer.id}"]`).click()
    await page.locator(`[data-test-subj="credits-account-void-${payment.id}"]`).click()
    const modal = page.locator('[data-test-subj="credits-void-modal"]')
    await modal.locator('[data-test-subj="credits-void-reason"]').fill('Reso al cliente')
    await modal.locator('[data-test-subj="credits-void-confirm"]').click()
    await expect(modal.locator('[data-test-subj="credits-void-error"]')).toBeVisible() // the kind is chosen, never assumed
    await modal.locator('[data-test-subj="credits-void-kind-fiscal_cancellation"] label').click()
    await modal.locator('[data-test-subj="credits-void-confirm"]').click()
    await expect(modal.locator('[data-test-subj="credits-void-error"]')).toContainText(/rettificativo|corrective/)
    await modal.locator('[data-test-subj="credits-void-corrective-number"]').fill('RESO-0001')
    const voided = page.waitForResponse((response) => response.url().endsWith(`/payments/${payment.id}/void/`))
    await modal.locator('[data-test-subj="credits-void-confirm"]').click()
    expect((await voided).status()).toBe(200)
    await expect(modal).toHaveCount(0)
    await expect(page.locator(`[data-test-subj="credits-account-payment-${payment.id}"]`)).toContainText('RESO-0001')
    const stored = (await c.account(customer)).payments.find((item) => item.id === payment.id)
    expect(stored).toMatchObject({ void_kind: 'fiscal_cancellation', corrective_number: 'RESO-0001' })
  })

  test('D2-3: a customer who objects to the reminders gets none; the office records it in the customer page', async ({ page }) => {
    await loginAs(page, 'office')
    const c = creditsApi(page)
    const { customer, credit } = await c.pickedUpPartita('F2PAG', { grossKg: 240 })
    await c.makeOverdue(credit)

    await page.goto('/customers')
    const form = await openEdit(page, customer.customer_number)
    // the subject is on the checkbox's wrapper, the input inside
    const optOut = form.locator('[data-test-subj="reminders-opt-out-switch"] input')
    await expect(optOut).not.toBeChecked()
    const saved = page.waitForResponse((response) => response.url().endsWith(`/customers/${customer.id}/reminders-opt-out/`))
    await optOut.click()
    expect((await saved).status()).toBe(200)
    await expect(optOut).toBeChecked()
    await expect(form.locator('[data-test-subj="reminders-opt-out-updated"]')).not.toContainText(/Mai modificata|Never changed/)

    const refused = await c.client.post('/credits/remind/', { credit_ids: [credit.id], channels: ['email'] })
    expect(refused.status()).toBe(409)
    expect((await refused.json()).code).toBe('reminders_opt_out')
    // put back: the next specs of the same customer prefix start clean
    expect((await c.client.put(`/customers/${customer.id}/reminders-opt-out/`, { reminders_opt_out: false })).status()).toBe(200)
  })
})
