const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')
const { amountPattern, creditsApi, millDay } = require('./helpers/credits')

// WP-PAG+ADM-5 (docs/specs/amministrazione-sian-pacchetti.md §5.6, ADM5-1…ADM5-4): a payment
// recorded with "document to be issued" opens an item that linking the receipt resolves; no
// payment is saved without a document or a reason; closing an item is for the policy's roles
// (administrators by default); the view per partita with oil, due, paid, certified and the SIAN
// column unavailable until the register (wave F). No rule ties the SIAN to the fiscal documents.
// Data of F2REC customers made through the API; the policy is never changed here.

const REASON = 'Registratore guasto, scontrino da emettere domani'
const itemsOf = async (c, customer, code) => (await c.items(`customer_id=${customer.id}`)).results.filter((item) => item.code === code)

test.describe.serial('Riconciliazione', () => {
  test.describe.configure({ timeout: 120_000 })

  test('ADM5-1: 27,00 € in cash "to be issued" opens an item; linking the receipt closes it for good', async ({ page }) => {
    await loginAs(page, 'office')
    const c = creditsApi(page)
    const { customer } = await c.pickedUpPartita('F2REC', { grossKg: 300 })

    await page.goto('/credits')
    await page.locator('[data-test-subj="credits-filter-search"]').fill(customer.customer_number)
    await page.locator(`[data-test-subj="credits-row-${customer.id}"] [data-test-subj="credits-register-payment"]`).click()
    const flyout = page.locator('[data-test-subj="payment-flyout"]')
    await flyout.locator('[data-test-subj="payment-method"]').selectOption('cash')
    await flyout.locator('[data-test-subj="payment-amount"]').fill('27.00')
    await flyout.locator('[data-test-subj="payment-document-mode-pending"] label').click()
    await expect(flyout.locator('[data-test-subj="payment-document-pending-callout"]')).toContainText(/riconciliazione|reconciliation/i)
    await flyout.locator('[data-test-subj="payment-document-pending-reason"]').fill(REASON)
    await flyout.locator('[data-test-subj="payment-save"]').click()
    await expect(flyout).toHaveCount(0)
    const [item] = await itemsOf(c, customer, 'PAYMENT_WITHOUT_DOCUMENT')
    expect(item, 'the open item of the payment').toBeTruthy()

    await page.goto('/reconciliation?tab=items')
    const row = page.locator(`[data-test-subj="recon-item-row-${item.id}"]`)
    await expect(row).toContainText(/Incasso senza documento|Payment without document/)
    await row.locator('[data-test-subj="recon-action-link_document"]').click()
    const link = page.locator('[data-test-subj="recon-link-document-flyout"]')
    await link.locator('[data-test-subj="recon-link-number"]').fill(c.commercial().number)
    await link.locator('[data-test-subj="recon-link-date"]').fill(millDay())
    const linked = page.waitForResponse((response) => response.url().endsWith(`/payments/${item.payment.id}/fiscal-document/`))
    await link.locator('[data-test-subj="recon-link-save"]').click()
    expect((await linked).status()).toBe(200)
    await expect(row).toHaveCount(0)
    await page.reload()
    await expect(page.locator(`[data-test-subj="recon-item-row-${item.id}"]`)).toHaveCount(0)
    expect(await itemsOf(c, customer, 'PAYMENT_WITHOUT_DOCUMENT')).toEqual([])
  })

  test('ADM5-2: without a document or a reason the payment is not saved and the residual stays', async ({ page }) => {
    await loginAs(page, 'office')
    const c = creditsApi(page)
    const { customer, credit } = await c.pickedUpPartita('F2REC', { grossKg: 250 })
    await page.goto('/credits')
    await page.locator('[data-test-subj="credits-filter-search"]').fill(customer.customer_number)
    const row = page.locator(`[data-test-subj="credits-row-${customer.id}"]`)
    await row.locator('[data-test-subj="credits-register-payment"]').click()
    const flyout = page.locator('[data-test-subj="payment-flyout"]')
    await flyout.locator('[data-test-subj="payment-amount"]').fill('10.00')
    let posted = false
    page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith('/payments/')) posted = true })
    await flyout.locator('[data-test-subj="payment-save"]').click()
    await expect(flyout.locator('[data-test-subj="payment-document-required-error"]')).toBeVisible()
    await flyout.locator('[data-test-subj="payment-document-mode-pending"] label').click()
    await flyout.locator('[data-test-subj="payment-document-pending-reason"]').fill('breve')
    await flyout.locator('[data-test-subj="payment-save"]').click()
    await expect(flyout.locator('[data-test-subj="payment-document-required-error"]')).toBeVisible()
    expect(posted).toBe(false)

    await page.reload()
    await page.locator('[data-test-subj="credits-filter-search"]').fill(customer.customer_number)
    await expect(row.locator('[data-test-subj="credits-row-residual"]')).toContainText(amountPattern(credit.residual))
  })

  test('ADM5-3: the office does not see "Chiudi"; the administrator closes an unmatched document with a reason', async ({ page }) => {
    await loginAs(page, 'office')
    const c = creditsApi(page)
    const customer = await c.client.createCustomer('F2REC')
    const created = await c.client.post('/fiscal-documents/', {
      kind: 'invoice', number: `FT-E2E-${Date.now() % 100000}`, issued_on: millDay(-10), amount: '120.00', customer_id: customer.id,
    })
    expect(created.status()).toBe(201)
    const [item] = await itemsOf(c, customer, 'DOCUMENT_UNMATCHED')
    expect(item, 'the unmatched document').toBeTruthy()

    await page.goto('/reconciliation?tab=items')
    const row = page.locator(`[data-test-subj="recon-item-row-${item.id}"]`)
    await expect(row).toContainText(/Documento senza riscontro|Document without match/)
    await expect(row.locator('[data-test-subj="recon-action-link_credit"]')).toBeVisible()
    await expect(row.locator('[data-test-subj="recon-close"]')).toHaveCount(0)

    await loginAs(page, 'admin')
    await page.goto('/reconciliation?tab=items')
    await row.locator('[data-test-subj="recon-close"]').click()
    await page.locator('[data-test-subj="recon-close-reason"]').fill('Fattura di prova, annullata dal commercialista')
    const closed = page.waitForResponse((response) => response.url().endsWith(`/reconciliation/items/${item.id}/close/`))
    await page.locator('[data-test-subj="recon-close-confirm"]').click()
    expect((await closed).status()).toBe(200)
    await expect(row).toHaveCount(0)
    const all = (await c.items(`customer_id=${customer.id}&status=all`)).results.find((entry) => entry.id === item.id)
    expect(all).toMatchObject({ status: 'closed', close_reason: 'Fattura di prova, annullata dal commercialista' })
  })

  test('ADM5-4: the partita of F2REC01 shows oil, due, paid and certified; the SIAN waits for the register', async ({ page }) => {
    await loginAs(page, 'office')
    const c = creditsApi(page)
    const { customer, ticket, credit } = await c.pickedUpPartita('F2REC', { grossKg: 320, oilKg: '48.00' })
    await c.pay(customer, '20.00')
    const certified = '20.00'
    const paid = '20.00'

    await page.goto('/reconciliation')
    await page.locator('[data-test-subj="recon-filter-search"]').fill(customer.customer_number)
    const row = page.locator(`[data-test-subj="recon-partita-row-${ticket.id}"]`)
    await expect(row).toContainText(/48(?:[.,]00)? kg/)
    await expect(row.locator('[data-test-subj="recon-cell-due"]')).toContainText(amountPattern(credit.amount_due))
    await expect(row.locator('[data-test-subj="recon-cell-paid"]')).toContainText(amountPattern(paid))
    await expect(row.locator('[data-test-subj="recon-cell-certified"]')).toContainText(amountPattern(certified))
    await row.locator('[data-test-subj="recon-sian-unavailable"]').hover()
    await expect(page.getByRole('tooltip')).toContainText(/registro SIAN|SIAN register/)
  })
})
