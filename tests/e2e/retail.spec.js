const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { bottlingApi } = require('./helpers/bottling')
const { millDay } = require('./helpers/byproducts')

// WH-R, the counter sale with the cash register (docs/specs/parere-ondata-h.md §5): the office sells
// two bottles of a lot of the mill and copies the document the till printed, the stock goes down; a
// return with the restock off goes to quarantine; a void by the office is refused while the policy
// says administrators; the S0 draft of the week appears for the lot; bulk oil to a consumer is refused
// for good and the rules of the counter have no choice about it. The data come through the API
// as an administrator: the mill's own oil (an opening balance of the mill), a lot of 0.75 L bottles,
// an article and its price item in the list in force (deactivated after the spec), the policy
// restored after it. Every run uses its own register serial, so the documents never collide.

test.describe.configure({ mode: 'serial', timeout: 120_000 })

const unique = () => `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 10)}`
const SERIAL = `E2E${unique()}`
let numbers = 0
const nextNumber = () => {
  numbers += 1
  return `0001-${String(numbers).padStart(4, '0')}`
}
// the ISO week of today in the mill's zone, as the S0 period "aaaa-Wss"
function isoWeek(day) {
  const date = new Date(`${day}T12:00:00Z`)
  const weekday = (date.getUTCDay() + 6) % 7
  date.setUTCDate(date.getUTCDate() - weekday + 3)
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4))
  const week = 1 + Math.round(((date - firstThursday) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7)
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

async function ok(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

async function withAdmin(fn) {
  const admin = await apiAs('admin')
  try {
    return await fn(bottlingApi(admin.request))
  } finally {
    await admin.dispose()
  }
}

const state = { policy: null, item: null }

// A lot of the mill of `units` 0.75 L bottles, an article of the bottle priced 12.00 € (VAT 4 %).
async function counterLot(b, units = 20) {
  const tank = await b.createTank()
  await ok(await b.client.post('/stock/opening-balances/', {
    tank_id: tank.id, customer_id: null, kg: '500.00', category: 'evo', reason: 'Giacenza di avvio del frantoio per il collaudo del banco',
  }), 'opening balance of the mill')
  const format = await b.format('BOT075')
  const article = await ok(await b.client.post('/labels/articles/', { code: `R${unique()}`, name: `Olio del banco ${unique()}`, category: 'evo',
    format_id: format.id }), 'article')
  const { run } = await ok(await b.client.post('/finished-goods/lots/', {
    tank_id: tank.id, bulk_kg: '13.74', category: 'evo', lines: [{ format_id: format.id, units }],
  }), 'lot of the mill')
  const list = await b.client.getJson(`/price-lists/current/?date=${millDay()}`)
  const item = await ok(await b.client.post(`/price-lists/${list.id}/items/`, {
    kind: 'finished_product', code: `RT${unique()}`, name: article.name, unit: 'piece', price_member: '12.0000', price_non_member: '12.0000',
    vat_rate: '4.00', product_article: article.id,
  }), 'price item')
  state.item = { listId: list.id, itemId: item.id }
  return { run, article, format }
}

// A sale confirmed through the API of the office: the sale.
async function sold(office, { run, article }, units = 2) {
  const { sale } = await ok(await office.post('/api/v1/retail/sales/', { lines: [{ article_id: article.id, run_id: run.id, units }] }), 'draft')
  return (await ok(await office.post(`/api/v1/retail/sales/${sale.id}/confirm/`, { rt_serial: SERIAL, number: nextNumber() }), 'confirm')).sale
}

async function setPolicy(changes) {
  await withAdmin(async (b) => {
    if (state.policy === null) state.policy = await b.client.getJson('/admin-policy/retail/')
    await ok(await b.client.patch('/admin-policy/retail/', changes), 'retail policy')
  })
}

test.afterAll(async () => {
  await withAdmin(async (b) => {
    if (state.item) await b.client.patch(`/price-lists/${state.item.listId}/items/${state.item.itemId}/`, { is_active: false })
    if (state.policy) {
      const { retail_void_roles: roles, retail_return_restock: restock, retail_s0_period: period } = state.policy
      await ok(await b.client.patch('/admin-policy/retail/', { retail_void_roles: roles, retail_return_restock: restock, retail_s0_period: period }),
        'restore the policy')
    }
  })
})

let lot

test.beforeAll(async () => {
  await setPolicy({ retail_void_roles: 'admins', retail_return_restock: false, retail_s0_period: 'weekly' })
  lot = await withAdmin((b) => counterLot(b, 20))
})

test('WH-R-1: a sale of two bottles lowers the stock and records the document of the till', async ({ page }) => {
  const key = `${lot.article.id}-${lot.run.id}`
  await loginAs(page, 'office')
  await page.goto('/retail')
  await expect(page.locator('[data-test-subj="retail-tab-sale"]')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator(`[data-test-subj="retail-available-${key}"]`)).toHaveText('20')
  await page.locator(`[data-test-subj="retail-add-${key}"]`).click()
  await page.locator(`[data-test-subj="retail-cart-units-${key}"]`).fill('2')
  await expect(page.locator('[data-test-subj="retail-total"]')).toContainText(/24[,.]00/)
  await page.locator('[data-test-subj="retail-pay-cash"]').fill('10.00')
  await expect(page.locator('[data-test-subj="retail-pay-electronic"]')).toHaveValue('14.00')
  const drafted = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/retail/sales/'))
  await page.locator('[data-test-subj="retail-draft"]').click()
  expect((await drafted).status()).toBe(201)
  await expect(page.locator('[data-test-subj="retail-draft-panel"]')).toBeVisible()
  // the serial and the number side by side, their fields at one height: the number's help over it
  // takes two lines, the fields sit at the bottom of their cells
  const [serialBox, numberBox] = await Promise.all(['retail-rt-serial', 'retail-rt-number'].map((subj) => page.locator(`[data-test-subj="${subj}"]`).boundingBox()))
  expect(numberBox.x).toBeGreaterThan(serialBox.x + serialBox.width)
  expect(Math.abs(numberBox.y - serialBox.y), 'the two fields start at the same height').toBeLessThanOrEqual(1)
  const number = nextNumber()
  await page.locator('[data-test-subj="retail-rt-serial"]').fill(SERIAL)
  await page.locator('[data-test-subj="retail-rt-number"]').fill(number)
  await expect(page.locator('[data-test-subj="retail-rt-amount"]')).toHaveValue('24.00')
  const confirmed = page.waitForResponse((response) => /\/api\/v1\/retail\/sales\/\d+\/confirm\/$/.test(response.url()))
  await page.locator('[data-test-subj="retail-confirm"]').click()
  const answer = await confirmed
  expect(answer.status()).toBe(200)
  const { sale } = await answer.json()
  expect([sale.status, sale.fiscal_document.number, sale.fiscal_document.rt_serial, sale.amount_electronic]).toEqual(['confirmed', number, SERIAL, '14.00'])
  await expect(page.locator('[data-test-subj="retail-sale-done"]')).toContainText(number)
  // the stock of the lot went down by two
  await expect(page.locator(`[data-test-subj="retail-available-${key}"]`)).toHaveText('18')
  await page.locator('[data-test-subj="retail-tab-sales"]').click()
  await expect(page.locator(`[data-test-subj="retail-sale-document-number-${sale.id}"]`)).toHaveText(number)
  await expect(page.locator(`[data-test-subj="retail-sale-status-${sale.id}"]`)).toHaveText(/Confermata|Confirmed/)
})

test('WH-R-2: a return with the restock off goes to quarantine', async ({ page }) => {
  const office = await apiAs('office')
  let sale
  try {
    sale = await sold(office, lot, 2)
  } finally {
    await office.dispose()
  }
  await loginAs(page, 'admin')
  await page.goto('/retail?tab=sales')
  await page.locator(`[data-test-subj="retail-sale-return-${sale.id}"]`).click()
  const flyout = page.locator('[data-test-subj="retail-return-flyout"]')
  await expect(flyout).toBeVisible()
  await flyout.locator(`[data-test-subj="retail-return-units-${sale.lines[0].id}"]`).fill('1')
  await flyout.locator('[data-test-subj="retail-return-rt-serial"]').fill(SERIAL)
  await flyout.locator('[data-test-subj="retail-return-rt-number"]').fill(nextNumber())
  await flyout.locator('[data-test-subj="retail-return-reason"]').fill('Bottiglia restituita con il tappo difettoso')
  const returned = page.waitForResponse((response) => /\/api\/v1\/retail\/sales\/\d+\/return\/$/.test(response.url()))
  await flyout.locator('[data-test-subj="retail-return-save"]').click()
  expect((await returned).status()).toBe(201)
  await expect(page.locator('[data-test-subj="retail-sales-done-warnings-return_in_quarantine"]')).toBeVisible()
  await page.locator('[data-test-subj="retail-tab-close"]').click()
  await expect(page.locator(`[data-test-subj="retail-quarantine-units-${lot.run.id}-${lot.format.id}"]`)).toHaveText('1')
})

test('WH-R-3: a void by the office is refused while the policy says administrators', async ({ page }) => {
  const office = await apiAs('office')
  try {
    const sale = await sold(office, lot, 1)
    const refused = await office.post(`/api/v1/retail/sales/${sale.id}/void/`, { reason: 'Scontrino annullato al banco', rt_serial: SERIAL, number: nextNumber() })
    expect(refused.status()).toBe(403)
    await loginAs(page, 'office')
    await page.goto('/retail?tab=sales')
    await expect(page.locator(`[data-test-subj="retail-sale-row-${sale.id}"]`)).toBeVisible()
    await expect(page.locator(`[data-test-subj="retail-sale-void-${sale.id}"]`)).toHaveCount(0)
    await expect(page.locator(`[data-test-subj="retail-sale-return-${sale.id}"]`)).toHaveCount(0)
    const detail = await ok(await office.get(`/api/v1/retail/sales/${sale.id}/`), 'the sale')
    expect(detail.status).toBe('confirmed')
  } finally {
    await office.dispose()
  }
})

test('WH-R-4: the S0 draft of the week appears for the lot', async ({ page }) => {
  const period = isoWeek(millDay())
  await loginAs(page, 'office')
  await page.goto('/retail?tab=close')
  const rows = page.locator('[data-test-subj="retail-s0"] [data-test-subj^="retail-s0-row-"]')
  await expect(rows.filter({ hasText: period }).first()).toBeVisible()
  const office = await apiAs('office')
  try {
    const lines = (await ok(await office.get('/api/v1/retail/s0/?page_size=200'), 'S0 lines')).results
    const line = lines.find((row) => row.source_key === `retail:${lot.run.id}:${period}`)
    expect(line, `the S0 of lot ${lot.run.lot_code} in ${period}`).toBeTruthy()
    // 2 + 2 + 1 bottles of 0.75 L sold in the earlier tests: 3.75 L
    expect([line.code, line.oil_liters, line.status]).toEqual(['S0', '3.75', 'draft'])
    await expect(page.locator(`[data-test-subj="retail-s0-liters-${line.id}"]`)).toContainText(/3[,.]75/)
  } finally {
    await office.dispose()
  }
})

test('WH-R-5: bulk oil is never sold to a consumer and the rules of the counter offer no choice on it', async ({ page }) => {
  // Reg. UE 2022/2104 art. 4 par. 1: the final consumer gets packages of at most 5 L (domain review of wave H)
  const office = await apiAs('office')
  try {
    const tank = await withAdmin((b) => b.createTank())
    const refused = await office.post('/api/v1/retail/sales/', { lines: [{ tank_id: tank.id, units: 1 }] })
    expect(refused.status()).toBe(409)
    const body = await refused.json()
    expect(body.code).toBe('bulk_to_consumer_forbidden')
  } finally {
    await office.dispose()
  }
  await loginAs(page, 'admin')
  await page.goto('/admin_policies')
  await page.locator('[data-test-subj="admin-policies-tab-retail"]').click()
  const panel = page.locator('[data-test-subj="policy-retail-panel"]')
  await expect(panel.locator('[data-test-subj="policy-retail-retail_s0_period"]')).toBeVisible()
  await expect(panel.locator('[data-test-subj="policy-retail-retail_bulk_sale"]')).toHaveCount(0)
})

// measured until it holds (as responsive.spec.js): a layout switch can replace the element; the cart's
// buttons sit below the catalogue on a tablet, scrolled to first
test('WH-R-6: the document of a counter sale is voided and returned at the counter, never from the fiscal documents', async ({ page }) => {
  const office = await apiAs('office')
  let sale
  try {
    sale = await sold(office, lot, 1)
  } finally {
    await office.dispose()
  }
  const admin = await apiAs('admin')
  try {
    const refused = await admin.post('/api/v1/rt-documents/', { rt_document_kind: 'void', rt_serial: SERIAL, number: nextNumber(), issued_on: millDay(),
      amount_cash: sale.total_amount, rt_original_id: sale.fiscal_document.id })
    expect(refused.status(), await refused.text()).toBe(409)
    expect(await refused.json()).toMatchObject({ code: 'use_source_action', retail_sale_id: sale.id, action: 'void_retail_sale' })
  } finally {
    await admin.dispose()
  }
  await loginAs(page, 'admin')
  await page.goto('/einvoices')
  await page.locator('[data-test-subj="einvoice-rt-open"]').click()
  const rt = page.locator('[data-test-subj="einvoice-rt"]')
  await rt.locator('[data-test-subj="einvoice-rt-kind-void"]').click()
  await rt.locator('[data-test-subj="einvoice-rt-original"]').fill(sale.fiscal_document.number)
  const option = page.getByRole('listbox').getByRole('option', { name: new RegExp(`${sale.fiscal_document.number}.*${SERIAL}`) })
  await expect(option).toContainText(/vendita al banco|counter sale/)
  await expect(option).toHaveAttribute('data-combobox-disabled', 'true')
  await rt.locator('[data-test-subj="einvoice-rt-counter-open"]').click()
  await expect(page).toHaveURL(/\/retail\?tab=sales/)
  await expect(page.locator(`[data-test-subj="retail-sale-row-${sale.id}"]`)).toBeVisible()

  // the fiscal documents send its void to the counter too
  await page.goto('/credits')
  await page.locator('[data-test-subj="credits-tab-documents"]').click()
  await page.locator('[data-test-subj="fiscal-filter-search"]').fill(sale.fiscal_document.number)
  const row = page.locator(`[data-test-subj="fiscal-row-${sale.fiscal_document.id}"]`)
  // here only the void of a document recorded wrong; the fiscal cancellation is the counter's
  await row.locator('[data-test-subj="fiscal-void"]').click()
  await expect(page.locator('[data-test-subj="fiscal-void-kind-fiscal_cancellation"]')).toHaveCount(0)
  await expect(page.locator('[data-test-subj="fiscal-void-kind-entry_error"]')).toBeVisible()
  await page.locator('[data-test-subj="fiscal-void-cancel"]').click()
  await row.locator('[data-test-subj="fiscal-counter-void"]').click()
  await expect(page).toHaveURL(new RegExp(`/retail\\?tab=sales&date=${sale.fiscal_document.issued_on}`))
  await expect(page.locator(`[data-test-subj="retail-sale-row-${sale.id}"]`)).toBeVisible()
})

test('WH-R-7: a document of the register recorded without its payment split is shown on the day of the close', async ({ page }) => {
  const office = await apiAs('office')
  try {
    // a commercial document of the register entered among the fiscal documents, without cash, electronic and not collected
    await ok(await office.post('/api/v1/fiscal-documents/', { kind: 'commercial', number: nextNumber(), rt_serial: SERIAL, issued_on: millDay(), amount: '10.00' }),
      'a document without its split')
    const day = await ok(await office.get('/api/v1/retail/day/'), 'the counter day')
    expect(day.registers.find((row) => row.rt_serial === SERIAL)).toMatchObject({ unsplit: '10.00' })
  } finally {
    await office.dispose()
  }
  await loginAs(page, 'office')
  await page.goto('/retail?tab=close')
  await expect(page.locator(`[data-test-subj="retail-register-unsplit-${SERIAL}"]`)).toContainText(/10[,.]00/)
})

test('WH-R-8: the amount of a sale not collected is an open item of the reconciliation, which opens the sales of its day', async ({ page }) => {
  const office = await apiAs('office')
  let sale
  try {
    const { sale: draft } = await ok(await office.post('/api/v1/retail/sales/', {
      lines: [{ article_id: lot.article.id, run_id: lot.run.id, units: 1 }], amount_cash: '7.00', amount_not_collected: '5.00',
    }), 'draft with an amount not collected')
    sale = (await ok(await office.post(`/api/v1/retail/sales/${draft.id}/confirm/`, { rt_serial: SERIAL, number: nextNumber() }), 'confirm')).sale
    expect(sale.amount_not_collected).toBe('5.00')
  } finally {
    await office.dispose()
  }
  await loginAs(page, 'office')
  await page.goto('/reconciliation?tab=items')
  await page.locator('[data-test-subj="recon-filter-code"]').selectOption('RETAIL_NOT_COLLECTED')
  const item = page.locator('[data-test-subj^="recon-item-row-"]', { hasText: new RegExp(`no?\\. ${sale.id} (del|of)`) })
  await expect(item).toContainText(/(Vendita al banco non riscossa|Counter sale not collected)/)
  await expect(item).toContainText(/(non riscossi 5[,.]00|€5[,.]00 not collected)/)
  await expect(item).not.toContainText(/12[,.]00/)
  await item.locator('[data-test-subj="recon-action-open_retail_sale"]').click()
  await expect(page).toHaveURL(new RegExp(`/retail\\?tab=sales&date=${sale.sold_on}`))
  await expect(page.locator(`[data-test-subj="retail-sale-row-${sale.id}"]`)).toBeVisible()
})

async function expectTouchTarget(locator, what) {
  await locator.scrollIntoViewIfNeeded()
  await expect(locator, what).toBeInViewport()
  await expect.poll(async () => {
    const box = await locator.boundingBox()
    return box ? Math.min(box.height, box.width) : 0
  }, { message: `${what}: at least 48×48 px` }).toBeGreaterThanOrEqual(48)
}

test.describe('the counter on a tablet @tablet', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true })

  test('@tablet the tabs, the article to add and the booking are 48 px targets', async ({ page }) => {
    const key = `${lot.article.id}-${lot.run.id}`
    await loginAs(page, 'office')
    await page.goto('/retail')
    await expectTouchTarget(page.locator('[data-test-subj="retail-tab-sale"]'), 'the sale tab')
    const add = page.locator(`[data-test-subj="retail-add-${key}"]`)
    await expectTouchTarget(add, 'the article to add')
    await add.tap()
    await expectTouchTarget(page.locator('[data-test-subj="retail-draft"]'), 'the booking')
    await expectTouchTarget(page.locator('[data-test-subj="retail-pay-all-pos"]'), 'all by POS')
  })
})
