const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')
const { NOTE, amountPattern, byproductsApi, nextCode, restoreByproducts } = require('./helpers/byproducts')

// ADM-6 (docs/specs/amministrazione-sian-pacchetti.md §10.6, domain opinion of wave F §3): the
// pit in bags. ADM6-1: the admin creates the article and its "Sottoprodotto" item in the price
// list in force, with its own VAT rate; the office records a production of 50 bags and sees the
// stock. ADM6-2: the office sells 10 bags in cash with the commercial document: the stock becomes
// 40 and the sale shows 40,00 €. ADM6-3: a sale with "Documento da emettere" is an open item
// "Vendita senza documento" in Riconciliazione → Punti aperti, resolved by linking the document
// there. ADM6-4: an article not verified asks the office a confirmation (the policy confirm), is
// refused under the policy block, and the admin voids a sale (the bags come back).
// The articles have unique codes (the stack may keep an earlier run's); the price items are
// deactivated and the policy restored in afterAll. UI in English, patterns for both languages.

const fillCommercial = async (scope, number) => {
  await scope.locator('[data-test-subj="payment-document-mode-commercial"] label').click()
  await scope.locator('[data-test-subj="payment-document-number"]').fill(number)
}
const documentNumber = () => `E2E-NOC-${Date.now() % 1000000}`

test.describe.serial('Sottoprodotti: nocciolino', () => {
  test.describe.configure({ timeout: 120_000 })
  let product = null // the article of ADM6-1, sold in ADM6-2 and ADM6-3

  test.afterAll(restoreByproducts)

  test('ADM6-1: the admin creates the article and its price list item; the office produces 50 bags', async ({ page }) => {
    await loginAs(page, 'admin')
    const helper = byproductsApi(page)
    const list = await helper.currentList()
    const code = nextCode()

    await test.step('The article, classified with its note', async () => {
      await page.goto('/byproducts?tab=products')
      await page.locator('[data-test-subj="byprod-product-new"]').click()
      const flyout = page.locator('[data-test-subj="byprod-product-flyout"]')
      await expect(flyout.locator('[data-test-subj="byprod-product-scope-note"]')).toContainText(/acque di vegetazione|vegetation water/)
      await expect(flyout.locator('[data-test-subj="byprod-unverified-callout"]')).toContainText(/184-bis/)
      await flyout.locator('[data-test-subj="byprod-product-code"]').fill(code)
      await flyout.locator('[data-test-subj="byprod-product-name"]').fill('Nocciolino sacco 20 kg')
      await flyout.locator('[data-test-subj="byprod-product-weight"]').fill('20')
      await flyout.locator('[data-test-subj="byprod-classify"]').selectOption('by_product')
      await expect(flyout.locator('[data-test-subj="byprod-product-save"]')).toBeDisabled() // the note first
      await flyout.locator('[data-test-subj="byprod-classify-note"]').fill(NOTE)
      await flyout.locator('[data-test-subj="byprod-product-save"]').click()
      await expect(flyout).toHaveCount(0)
      await expect(page.locator(`[data-test-subj="byprod-product-row-${code}"]`)).toContainText(/Sottoprodotto verificato|Verified by-product/)
      product = (await helper.client.getJson('/byproducts/')).find((row) => row.code === code)
      expect(product.classification).toBe('by_product')
    })

    await test.step('Its item "Sottoprodotto" in the list in force, with its own VAT rate', async () => {
      await page.goto('/price_list')
      await expect(page.locator('[data-test-subj="price-item-row-MOL"]')).toBeVisible()
      await page.locator('[data-test-subj="price-item-new"]').click()
      const flyout = page.locator('[data-test-subj="price-item-flyout"]')
      await flyout.locator('[data-test-subj="price-item-kind"]').selectOption('by_product')
      await flyout.locator('[data-test-subj="price-item-byproduct"]').selectOption(String(product.id))
      await expect(flyout.locator('[data-test-subj="price-item-unit"]')).toHaveValue('piece')
      await flyout.locator('[data-test-subj="price-item-code"]').fill(code)
      await flyout.locator('[data-test-subj="price-item-name"]').fill('Nocciolino sacco 20 kg')
      await flyout.locator('[data-test-subj="price-item-price-member"]').fill('3.5')
      await flyout.locator('[data-test-subj="price-item-price-non-member"]').fill('4')
      await expect(flyout.locator('[data-test-subj="price-item-save"]')).toBeDisabled() // the rate is required
      await flyout.locator('[data-test-subj="price-item-vat-rate"]').fill('22')
      const saved = page.waitForResponse((response) => response.request().method() === 'POST' && /\/items\/$/.test(response.url()))
      await flyout.locator('[data-test-subj="price-item-save"]').click()
      const answer = await saved
      expect(answer.status()).toBe(201)
      helper.remember(list, await answer.json())
      await expect(flyout).toHaveCount(0)
      await expect(page.locator(`[data-test-subj="price-item-row-${code}"]`)).toContainText(/Sottoprodotto|By-product/)
      await expect(page.locator(`[data-test-subj="price-item-row-${code}"]`)).toContainText('22 %')
    })

    await test.step('The office records a production of 50 bags and sees 50 bags, 1000 kg', async () => {
      await loginAs(page, 'office')
      await page.goto('/byproducts')
      const card = page.locator(`[data-test-subj="byprod-stock-card-${code}"]`)
      await expect(card.locator(`[data-test-subj="byprod-stock-${code}"]`)).toContainText(/0 (sacchi|bags)/)
      await expect(card.locator('[data-test-subj="byprod-adjust"]')).toHaveCount(0) // stock.adjust: the admins by default
      await card.locator('[data-test-subj="byprod-production"]').click()
      const modal = page.locator('[data-test-subj="byprod-movement-modal"]')
      await modal.locator('[data-test-subj="byprod-movement-units"]').fill('50')
      await modal.locator('[data-test-subj="byprod-movement-save"]').click()
      await expect(modal).toHaveCount(0)
      await expect(card.locator(`[data-test-subj="byprod-stock-${code}"]`)).toContainText(/50 (sacchi|bags)/)
      await expect(card.locator(`[data-test-subj="byprod-stock-kg-${code}"]`)).toContainText(/1[.,]?000 kg/)
      await page.locator('[data-test-subj="byprod-movements-product"]').selectOption(String(product.id))
      await expect(page.locator('[data-test-subj="byprod-movements"]')).toContainText('+50')
    })
  })

  test('ADM6-2: the office sells 10 bags in cash with the commercial document', async ({ page }) => {
    test.skip(!product, 'ADM6-1 made the article')
    await loginAs(page, 'office')
    const helper = byproductsApi(page)
    await page.goto('/byproducts?tab=sales')
    await page.locator('[data-test-subj="byprod-sale-add"]').click()
    const flyout = page.locator('[data-test-subj="byprod-sale-new"]')
    await flyout.locator('[data-test-subj="byprod-sale-product"]').selectOption(String(product.id))
    await flyout.locator('[data-test-subj="byprod-sale-units"]').fill('10')
    // a passer-by: the non-member price, 10 × 4,0000 VAT included
    await expect(flyout.locator('[data-test-subj="byprod-sale-total"]')).toContainText(amountPattern('40.00'))
    await expect(flyout.locator('[data-test-subj="byprod-sale-price"]')).toContainText(/22% (inclusa|included)/)
    await flyout.locator('[data-test-subj="byprod-sale-method"]').selectOption('cash')
    await fillCommercial(flyout, documentNumber())
    const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/byproducts/sales/'))
    await flyout.locator('[data-test-subj="byprod-sale-save"]').click()
    const answer = await saved
    expect(answer.status()).toBe(201)
    const sale = await answer.json()
    await expect(flyout).toHaveCount(0)
    const row = page.locator(`[data-test-subj="byprod-sale-row-${sale.id}"]`)
    await expect(row.locator('[data-test-subj="byprod-sale-amount"]')).toContainText(amountPattern('40.00'))
    await expect(row.locator('[data-test-subj="byprod-sale-document"]')).toBeVisible()
    await expect(row).toContainText(/Cliente di passaggio|Passer-by/)
    expect(sale.lines[0]).toMatchObject({ units: 10, vat_rate: '22.00', vat_included: true, amount_gross: '40.00' })

    await page.locator('[data-test-subj="byprod-tab-stock"]').click()
    await expect(page.locator(`[data-test-subj="byprod-stock-${product.code}"]`)).toContainText(/40 (sacchi|bags)/)
    expect((await helper.product(product)).stock_kg).toBe('800.00')
  })

  test('ADM6-3: a sale with the document to be issued is an open item of the reconciliation', async ({ page }) => {
    test.skip(!product, 'ADM6-1 made the article')
    await loginAs(page, 'office')
    const helper = byproductsApi(page)
    const customer = await helper.client.createCustomer('F2ADM6')

    await page.goto('/byproducts?tab=sales')
    await page.locator('[data-test-subj="byprod-sale-add"]').click()
    const flyout = page.locator('[data-test-subj="byprod-sale-new"]')
    await flyout.locator('[data-test-subj="byprod-sale-customer"]').getByRole('combobox').fill(customer.customer_number)
    await page.getByRole('listbox').getByRole('option', { name: new RegExp(customer.customer_number) }).click()
    await flyout.locator('[data-test-subj="byprod-sale-product"]').selectOption(String(product.id))
    await flyout.locator('[data-test-subj="byprod-sale-units"]').fill('5')
    await expect(flyout.locator('[data-test-subj="byprod-sale-total"]')).toContainText(amountPattern('20.00'))
    await flyout.locator('[data-test-subj="byprod-sale-method"]').selectOption('pos')
    await flyout.locator('[data-test-subj="payment-document-mode-pending"] label').click()
    await expect(flyout.locator('[data-test-subj="payment-document-pending-callout"]')).toBeVisible()
    await flyout.locator('[data-test-subj="payment-document-pending-reason"]').fill('Registratore guasto, documento domani')
    const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/byproducts/sales/'))
    await flyout.locator('[data-test-subj="byprod-sale-save"]').click()
    const sale = await (await saved).json()
    await expect(flyout).toHaveCount(0)
    await expect(page.locator(`[data-test-subj="byprod-sale-row-${sale.id}"] [data-test-subj="byprod-sale-document-pending"]`)).toBeVisible()

    await page.goto('/reconciliation?tab=items')
    await page.locator('[data-test-subj="recon-filter-code"]').selectOption('SALE_WITHOUT_DOCUMENT')
    const [item] = await helper.saleItems(sale)
    expect(item, `the item of sale ${sale.id}`).toBeTruthy()
    const row = page.locator(`[data-test-subj="recon-item-row-${item.id}"]`)
    await expect(row).toContainText(/Vendita senza documento|Sale without document/)
    await expect(row).toContainText(amountPattern('20.00'))
    await expect(row).toContainText(customer.customer_number)

    // the document issued later, linked from the reconciliation: the item resolves
    await row.locator('[data-test-subj="recon-action-link_document"]').click()
    const linking = page.locator('[data-test-subj="byprod-sale-document-flyout"]')
    await fillCommercial(linking, documentNumber())
    await linking.locator('[data-test-subj="byprod-sale-document-save"]').click()
    await expect(linking).toHaveCount(0)
    await expect(row).toHaveCount(0)
    expect(await helper.saleItems(sale)).toEqual([])
  })

  test('ADM6-4: an article not verified asks a confirmation, is blocked by the policy; the admin voids a sale', async ({ page }) => {
    await loginAs(page, 'admin')
    const helper = byproductsApi(page)
    const unverified = await helper.createProduct({ classification: 'unverified' })
    await helper.priceItem(unverified)
    await helper.produce(unverified, 20)

    await loginAs(page, 'office')
    await page.goto('/byproducts')
    await expect(page.locator('[data-test-subj="byprod-unverified-callout"]')).toContainText(unverified.code)
    await page.locator('[data-test-subj="byprod-tab-sales"]').click()
    await page.locator('[data-test-subj="byprod-sale-add"]').click()
    const flyout = page.locator('[data-test-subj="byprod-sale-new"]')
    await flyout.locator('[data-test-subj="byprod-sale-product"]').selectOption(String(unverified.id))
    await expect(flyout.locator('[data-test-subj="byprod-unverified-callout"]')).toBeVisible()
    await flyout.locator('[data-test-subj="byprod-sale-units"]').fill('2')
    await expect(flyout.locator('[data-test-subj="byprod-sale-total"]')).toContainText(amountPattern('8.00'))
    await flyout.locator('[data-test-subj="byprod-sale-method"]').selectOption('pos')
    await fillCommercial(flyout, documentNumber())
    await flyout.locator('[data-test-subj="byprod-sale-save"]').click()
    const callout = flyout.locator('[data-test-subj="byprod-sale-confirm-callout"]')
    await expect(callout).toContainText(new RegExp(`${unverified.code}.*(verificato|verified)`))
    const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/byproducts/sales/'))
    await callout.locator('[data-test-subj="byprod-sale-confirm"]').click()
    const answer = await saved
    expect(answer.status()).toBe(201)
    const sale = await answer.json()
    await expect(flyout).toHaveCount(0)

    // the policy block: no confirmation lets it through
    await helper.setUnverifiedPolicy('block')
    const refused = await helper.client.post('/byproducts/sales/', {
      lines: [{ product_id: unverified.id, units: 1 }], method: 'pos', document_pending_reason: 'E2E: documento da emettere',
      acknowledge: ['byproduct_unverified'],
    })
    expect(refused.status()).toBe(409)
    expect((await refused.json()).code).toBe('product_unverified')
    await helper.restorePolicy()

    // the void is the admins': the bags come back
    await expect(page.locator(`[data-test-subj="byprod-sale-row-${sale.id}"] [data-test-subj="byprod-sale-void"]`)).toHaveCount(0)
    await loginAs(page, 'admin')
    await page.goto('/byproducts?tab=sales')
    await page.locator(`[data-test-subj="byprod-sale-row-${sale.id}"] [data-test-subj="byprod-sale-void"]`).click()
    const modal = page.locator('[data-test-subj="byprod-void-modal"]')
    await modal.locator('[data-test-subj="byprod-void-reason"]').fill('Venduto per errore')
    await modal.locator('[data-test-subj="byprod-void-confirm"]').click()
    await expect(modal).toHaveCount(0)
    await expect(page.locator(`[data-test-subj="byprod-sale-row-${sale.id}"] [data-test-subj="byprod-sale-voided"]`)).toBeVisible()
    expect((await helper.product(unverified)).stock_units).toBe(20)
  })
})
