const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { api } = require('./helpers/fase2')

// F3 (docs/specs/fase-2-funzioni-competitor.md §4): the services price list. The admin creates
// a list valid from yesterday (milling per quintal with a minimum): the weighings validated
// after it take its price per kg. The list is global state: it is deleted in afterAll, and
// the seed's "Listino E2E" is in force again.

const LIST_NAME = 'Listino F3 E2E'
const millDay = (offset = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86_400_000))
// a weighing of yesterday at 9:00 in the mill: on the new list's first day
const yesterdayAt9 = () => new Date(`${millDay(-1)}T09:00:00+01:00`).toISOString()

async function deleteTestLists() {
  const admin = await apiAs('admin')
  try {
    const client = api(admin.request)
    for (const entry of await client.getJson('/price-lists/')) {
      if (entry.name === LIST_NAME) {
        const response = await client.delete(`/price-lists/${entry.id}/`)
        expect([204, 404], `delete ${entry.name}: ${await response.text()}`).toContain(response.status())
      }
    }
  } finally {
    await admin.dispose()
  }
}

test.describe.serial('Listino servizi', () => {
  test.describe.configure({ timeout: 90_000 })
  test.beforeAll(deleteTestLists)
  test.afterAll(deleteTestLists)

  test('LIST-1: the admin creates a list per quintal with a minimum; the office reads it without edits and its PATCH is 403', async ({ page }) => {
    await loginAs(page, 'admin')
    await page.goto('/price_list')
    // review C2: the list says whether its prices include VAT (the policy's default: included) and the default rate
    await expect(page.locator('[data-test-subj="price-vat-callout"]')).toContainText(/IVA inclusa|VAT included/)
    await expect(page.locator('[data-test-subj="price-vat-callout"]')).toContainText(/4\s%/)
    // the seed's list is there, in force
    await expect(page.locator('[data-test-subj="price-item-row-MOL"]')).toBeVisible()

    await page.locator('[data-test-subj="price-list-new"]').click()
    const form = page.locator('[data-test-subj="price-list-form"]')
    await form.locator('[data-test-subj="price-list-form-name"]').fill(LIST_NAME)
    await form.locator('[data-test-subj="price-list-form-valid-from"]').fill(millDay(-1))
    await form.locator('[data-test-subj="price-list-form-save"]').click()
    await expect(form).toHaveCount(0)
    await expect(page.locator('[data-test-subj="price-list-select"]')).toContainText(LIST_NAME)
    await expect(page.locator('[data-test-subj="price-list-current"]')).toBeVisible()

    await page.locator('[data-test-subj="price-item-new"]').click()
    const flyout = page.locator('[data-test-subj="price-item-flyout"]')
    await flyout.locator('[data-test-subj="price-item-kind"]').selectOption('milling')
    await flyout.locator('[data-test-subj="price-item-code"]').fill('MOLQ')
    await flyout.locator('[data-test-subj="price-item-name"]').fill('Molitura a quintale')
    await flyout.locator('[data-test-subj="price-item-unit"]').selectOption('quintal')
    await flyout.locator('[data-test-subj="price-item-price-member"]').fill('13.50')
    await flyout.locator('[data-test-subj="price-item-price-non-member"]').fill('15')
    await flyout.locator('[data-test-subj="price-item-min-qty"]').fill('2')
    await flyout.locator('[data-test-subj="price-item-vat-rate"]').fill('10')
    const saved = page.waitForResponse((response) => response.request().method() === 'POST' && /\/price-lists\/\d+\/items\/$/.test(response.url()))
    await flyout.locator('[data-test-subj="price-item-save"]').click()
    expect((await saved).status()).toBe(201)
    await expect(flyout).toHaveCount(0)

    const row = page.locator('[data-test-subj="price-item-row-MOLQ"]')
    await expect(row).toContainText(/13[.,]50/)
    await expect(row).toContainText(/15[.,]00/)
    await expect(row).toContainText(/2 (q\.li|q)\b/)
    await expect(row.locator('[data-test-subj="price-item-vat"]')).toHaveText('10 %')

    // the office: the same list, no edit controls, and the API refuses the PATCH
    await loginAs(page, 'office')
    await page.goto('/price_list')
    await expect(page.locator('[data-test-subj="price-list-select"]')).toContainText(LIST_NAME)
    await expect(row).toBeVisible()
    await expect(page.locator('[data-test-subj="price-list-read-only"]')).toBeVisible()
    for (const subject of ['price-list-new', 'price-list-copy', 'price-list-delete', 'price-item-new', 'price-item-edit', 'price-molenda-save']) {
      await expect(page.locator(`[data-test-subj="${subject}"]`)).toHaveCount(0)
    }
    const office = api(page)
    const current = await office.getJson(`/price-lists/current/?date=${millDay(-1)}`)
    expect(current.name).toBe(LIST_NAME)
    const refused = await office.patch(`/price-lists/${current.id}/`, { name: 'Office' })
    expect(refused.status()).toBe(403)
    const item = current.items.find((entry) => entry.code === 'MOLQ')
    expect(item.vat_rate).toBe('10.00')
    expect((await office.patch(`/price-lists/${current.id}/items/${item.id}/`, { vat_rate: '4' })).status()).toBe(403)
    expect((await office.patch(`/price-lists/${current.id}/items/${item.id}/`, { price_member: '1' })).status()).toBe(403)
  })

  test('LIST-2: a weighing validated after the list takes its price, from €/q.le to €/kg', async ({ page }) => {
    await loginAs(page, 'admin')
    const client = api(page)
    const current = await client.getJson(`/price-lists/current/?date=${millDay(-1)}`)
    expect(current.name, 'the list of LIST-1').toBe(LIST_NAME)

    const nonMember = await client.createCustomer('F2LIST')
    const member = await client.createCustomer('F2LIST', { is_member: true })
    const occurredAt = yesterdayAt9()
    const nonMemberWeighing = await client.createValidatedWeighing({ customer: nonMember, grossKg: 210, occurredAt })
    const memberWeighing = await client.createValidatedWeighing({ customer: member, grossKg: 210, occurredAt })
    expect((await client.getJson(`/weighings/${nonMemberWeighing.id}/`)).applied_price_per_kg).toBe('0.1500')
    expect((await client.getJson(`/weighings/${memberWeighing.id}/`)).applied_price_per_kg).toBe('0.1350')
  })
})
