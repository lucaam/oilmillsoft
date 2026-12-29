const { test, expect } = require('@playwright/test')
const { customerByNumber, loginAs } = require('./authHelper')
const { expectNoHorizontalScroll } = require('./helpers/lists')

// The tablet customers view (forklift landing page): J3 of the catalog
// (docs/specs/fase-2-ux-offline.md §4.2) and the "Nuova pesata" link to WP6's manual weighing.
test.describe('Vista tablet dei clienti', () => {
  test('la vista tablet dei clienti carica davvero i clienti, anche oltre la prima pagina', async ({ page }) => {
    // Security review A3: fetchAll added the API base twice (/api/v1/api/v1/customers/ = 404),
    // so the forklift landing page was empty while the spec only checked its title.
    await loginAs(page, 'forklift')
    await page.goto('/tablet_customers')
    await page.locator('[data-test-subj="tablet-customers-search"]').fill('C0035') // the 35th customer
    await expect(page.locator('tbody tr').filter({ hasText: 'C0035' })).toHaveCount(1)
    await expect(page.locator('tbody tr').filter({ hasText: 'Cliente E2E 35' })).toHaveCount(1)
  })

  test('la ricerca è per nome o numero; codice fiscale e telefoni non arrivano al mulettista', async ({ page }) => {
    await loginAs(page, 'forklift')
    await page.goto('/tablet_customers')
    await expect(page.locator('[data-test-subj="tablet-customers-row-C0001"]')).toBeVisible()
    await expect(page.locator('main')).not.toContainText('RSSMRA80A01H501U')
    await expect(page.locator('main')).not.toContainText('+393331234567')
    // minimisation (GDPR art. 5 c. 1 lett. c): the forklift's answer has neither the tax code nor the phones
    const answer = await (await page.request.get('/api/v1/customers/?search=C0001')).json()
    const row = (answer.results ?? answer).find((item) => item.customer_number === 'C0001')
    expect(row).toBeTruthy()
    for (const field of ['tax_code', 'vat_number', 'phone', 'mobile', 'email', 'birth_date']) expect(row).not.toHaveProperty(field)
    // and a tax code finds nobody
    await page.locator('[data-test-subj="tablet-customers-search"]').fill('RSSMRA80A01H501U')
    await expect(page.locator('[data-test-subj="tablet-customers-row-C0001"]')).toHaveCount(0)
    await page.locator('[data-test-subj="tablet-customers-search"]').fill('Rossi')
    await expect(page.locator('[data-test-subj="tablet-customers-row-C0001"]')).toBeVisible()
  })

  test('@phone J3: le righe sono card con "Nuova pesata", che apre la pesata manuale del cliente', async ({ page }) => {
    await loginAs(page, 'forklift')
    const customer = await customerByNumber(page.request, 'C0051')
    await page.goto('/tablet_customers')
    await page.locator('[data-test-subj="tablet-customers-search"]').fill('C0051')
    const card = page.locator('[data-test-subj="tablet-customers-row-C0051"]')
    await expect(card).toBeVisible()
    await expect(page.locator('[data-test-subj="data-table"] .euiTableHeaderMobile')).toBeVisible()
    const action = card.locator('[data-test-subj="tablet-customers-new-weighing"]')
    await expect(action).toBeVisible()
    // full width in the card, and a touch target
    const [button, row] = [await action.boundingBox(), await card.boundingBox()]
    expect(button.width).toBeGreaterThan(row.width * 0.8)
    expect(button.height).toBeGreaterThanOrEqual(40)
    await expectNoHorizontalScroll(page)

    await action.tap()
    await expect(page).toHaveURL(new RegExp(`/weighings\\?new=1&customer_id=${customer.id}(&|$)`))
  })
})
