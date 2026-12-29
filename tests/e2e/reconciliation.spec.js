const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')
const { amountPattern, creditsApi, millDay, withCreditsPolicy } = require('./helpers/credits')
const { showColumns } = require('./helpers/lists')

// WP-PAG+ADM-5 (docs/specs/amministrazione-sian-pacchetti.md §5.6, ADM5-1…ADM5-4): a payment
// recorded with "document to be issued" opens an item that linking the receipt resolves; no
// payment is saved without a document or a reason; closing an item is for the policy's roles
// (administrators by default); the view per partita with oil, due, paid, certified and the SIAN
// column (the registry of wave F, ADM-4). No rule ties the SIAN to the fiscal documents.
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

  test('ADM5-4: the partita of F2REC01 shows oil, due, paid and certified, and what the SIAN register has of it', async ({ page }) => {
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
    // wave F (ADM-4): the registry has the partita's T0A draft, with its kg and a link
    const sian = row.locator('[data-test-subj="recon-cell-sian"]')
    await expect(sian.locator('[data-test-subj="recon-sian-kg"]')).toContainText(/48(?:[.,]00)? kg/)
    await expect(sian.locator('[data-test-subj="recon-sian-status"]')).toHaveText(/^(Bozza|Draft)$/)
    await expect(row.locator('[data-test-subj="recon-sian-unavailable"]')).toHaveCount(0)
    // review C1, C2: the amount to certify of a pickup without delivery is its credit, gross
    await showColumns(page.locator('[data-test-subj="recon-partite-table"]'), ['amount_to_certify'])
    await expect(row.locator('[data-test-subj="recon-cell-to-certify"]')).toContainText(amountPattern(credit.amount_due))
    await expect(page.locator('[data-test-subj="recon-vat-note"]')).toContainText(/IVA inclusa|VAT included/)
  })

  // Review of wave E, C1 (amministrazione-revisione-ondata-e.md): the amount to certify is the
  // delivery's total, cash plus the molenda's value; the point opens at once with the grace at 0
  // (the policy is put back afterwards) and the partita's document closes it.
  test('D2-4: a partita paid with the molenda shows its amount to certify; its document closes MILLING_NOT_CERTIFIED', async ({ page }) => {
    await withCreditsPolicy({ milling_certification_grace_days: 0 }, async () => {
      await loginAs(page, 'office')
      const c = creditsApi(page)
      const customer = await c.client.createCustomer('F2REC')
      const ticket = await c.client.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 300, oilKg: '45.00' })
      const { settlement } = await c.deliverWithMolenda(ticket)
      expect(Number(settlement.amount_settled_in_oil)).toBeGreaterThan(0)
      const [item] = await itemsOf(c, customer, 'MILLING_NOT_CERTIFIED')
      expect(item, 'the point of the delivery').toBeTruthy()
      expect(item.details.oil_value).toBe(settlement.amount_settled_in_oil)

      await page.goto('/reconciliation')
      await page.locator('[data-test-subj="recon-filter-search"]').fill(customer.customer_number)
      const partita = page.locator(`[data-test-subj="recon-partita-row-${ticket.id}"]`)
      await expect(partita).toBeVisible()
      await showColumns(page.locator('[data-test-subj="recon-partite-table"]'), ['amount_to_certify'])
      await expect(partita.locator('[data-test-subj="recon-cell-to-certify"]')).toContainText(amountPattern(settlement.amount_total))
      await expect(partita.locator('[data-test-subj="recon-cell-oil-value"]')).toContainText(amountPattern(settlement.amount_settled_in_oil))
      await expect(partita.locator('[data-test-subj="recon-item-badge-MILLING_NOT_CERTIFIED"]')).toBeVisible()

      await page.goto('/reconciliation?tab=items')
      const row = page.locator(`[data-test-subj="recon-item-row-${item.id}"]`)
      await expect(row).toContainText(/Molitura non certificata|Milling not certified/)
      await row.locator('[data-test-subj="recon-action-link_partita_document"]').click()
      const flyout = page.locator('[data-test-subj="recon-partita-document-flyout"]')
      await expect(flyout.locator('[data-test-subj="recon-partita-link-amount"]')).toHaveValue(item.details.missing)
      await flyout.locator('[data-test-subj="recon-partita-number"]').fill(c.commercial().number)
      const created = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/fiscal-documents/'))
      await flyout.locator('[data-test-subj="recon-partita-save"]').click()
      expect((await created).status()).toBe(201)
      await expect(row).toHaveCount(0)
      expect(await itemsOf(c, customer, 'MILLING_NOT_CERTIFIED')).toEqual([])
    })
  })

  // Review C3: an "other" document of subtype "other" certifies nothing until an administrator
  // confirms it; the office sees why the point is open, the administrator confirms it.
  test('D2-5: an "other" document waits for the administrator; the confirmation closes its payment\'s point', async ({ page }) => {
    await loginAs(page, 'office')
    const c = creditsApi(page)
    const customer = await c.client.createCustomer('F2REC')
    await c.pay(customer, '18.00', {
      method: 'pos',
      fiscal_document: { kind: 'other', other_kind: 'other', notes: 'Ricevuta di un ente pubblico', number: `ALT-${Date.now() % 100000}`, issued_on: millDay() },
    })
    const [item] = await itemsOf(c, customer, 'PAYMENT_WITHOUT_DOCUMENT')
    expect(item).toMatchObject({ severity: 'high', details: { cause: 'document_unconfirmed', method: 'pos' } })

    await page.goto('/reconciliation?tab=items')
    const row = page.locator(`[data-test-subj="recon-item-row-${item.id}"]`)
    await expect(row).toContainText(/da confermare|to confirm/)
    await expect(row.locator('[data-test-subj="recon-action-confirm_document"]')).toHaveCount(0)
    await expect(row.locator(`[data-test-subj="recon-severity-${item.id}"]`)).toHaveAttribute('data-severity', 'high')

    await loginAs(page, 'admin')
    await page.goto('/reconciliation?tab=items')
    await row.locator('[data-test-subj="recon-action-confirm_document"]').click()
    const confirmed = page.waitForResponse((response) => response.url().endsWith(`/fiscal-documents/${item.payment.fiscal_document_id}/confirm/`))
    await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
    expect((await confirmed).status()).toBe(200)
    await expect(row).toHaveCount(0)
    expect(await itemsOf(c, customer, 'PAYMENT_WITHOUT_DOCUMENT')).toEqual([])
  })
})
