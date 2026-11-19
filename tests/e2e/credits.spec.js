const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')
const { amountPattern, creditsApi } = require('./helpers/credits')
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
