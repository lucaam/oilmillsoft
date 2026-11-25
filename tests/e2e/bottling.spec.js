const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { openEdit } = require('./helpers/customers')
const { MILL_DATA, amountPattern, bottlingApi } = require('./helpers/bottling')

// ADM-3 (docs/specs/amministrazione-sian-pacchetti.md §8.6, domain opinion amministrazione-
// parere-ondata-f.md §1): the bottling on request of a customer's deposit, the TL with its unique
// lot, the DDT that gives the whole lot back and closes the request, the density warning. F2ADM3
// customers, each with its own tank and 500.00 kg created through the API; the mill's legal data
// (the sender of the DDT) are set for the DDT test and restored after it.

test.describe.configure({ timeout: 120_000 })

const LOT = /L\d{2}-\d{4}/
const ORDER_FLYOUT = '[data-test-subj="bottling-order-flyout"]'

// An administrator's API session for the data of a test, disposed after it.
async function withAdmin(fn) {
  const admin = await apiAs('admin')
  try {
    return await fn(bottlingApi(admin.request))
  } finally {
    await admin.dispose()
  }
}

// The flyout of a request from the bottling page.
async function openOrder(page, order) {
  await page.goto('/bottling')
  const row = page.locator(`[data-test-subj="bottling-order-row-${order.id}"]`)
  await expect(row).toBeVisible()
  await row.locator('[data-test-subj="bottling-order-open"]').click()
  const flyout = page.locator(ORDER_FLYOUT)
  await expect(flyout).toBeVisible()
  return flyout
}

test('ADM3-1: the office creates from the deposit a request of 30 cans of 5 L and sees 150 L expected', async ({ page }) => {
  await withAdmin(async (b) => {
    const { customer, tank } = await b.deposit('500.00')
    await loginAs(page, 'office')
    await page.goto('/customers')
    const form = await openEdit(page, customer.customer_number)
    await form.locator('[data-test-subj="stock-tab"]').click()
    const panel = page.locator('[data-test-subj="stock-panel"]')
    await expect(panel.locator('[data-test-subj="stock-balance-total"]')).toContainText(amountPattern('500.00'))
    await panel.locator('[data-test-subj="bottling-request-from-stock"]').click()

    const request = page.locator('[data-test-subj="bottling-order-form"]')
    await expect(request).toBeVisible()
    await expect(request.locator('[data-test-subj="bottling-order-customer"]')).toHaveValue(customer.customer_number)
    await expect(request.locator('[data-test-subj="bottling-order-tank"]')).toHaveValue(String(tank.id))
    await request.locator('[data-test-subj="bottling-order-qty-LAT5"]').fill('30')
    await expect(request.locator('[data-test-subj="bottling-form-expected"]')).toContainText(/150[.,]00 L/)
    const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/bottling/orders/'))
    await request.locator('[data-test-subj="bottling-order-save"]').click()
    const answer = await sent
    expect(answer.status()).toBe(201)
    const { order } = await answer.json()
    expect((answer.request().headers()['idempotency-key'] || '').length).toBe(36)
    expect(order.expected_liters).toBe('150.00')
    await expect(request).toHaveCount(0)
    // a request moves no oil
    await expect(panel.locator('[data-test-subj="stock-balance-total"]')).toContainText(amountPattern('500.00'))

    // the request on the bottling page, with its 150 L
    const flyout = await openOrder(page, order)
    await expect(flyout.locator('[data-test-subj="bottling-order-line-LAT5"]')).toContainText('30')
    await expect(flyout.locator('[data-test-subj="bottling-expected-liters"]')).toContainText(/150[.,]00 L/)
    await expect(flyout.locator('[data-test-subj="bottling-order-status"]')).toHaveText(/^(Aperta|Open)$/)
  })
})

test('ADM3-2: the TL of 137.40 kg into 30 cans gets its lot and the deposit goes down by 137.40 kg', async ({ page }) => {
  await withAdmin(async (b) => {
    const { customer, tank } = await b.deposit('500.00')
    const order = await b.order(customer, [['LAT5', 30]])
    await loginAs(page, 'office')
    const flyout = await openOrder(page, order)
    await flyout.locator('[data-test-subj="bottling-run-new"]').click()

    const run = page.locator('[data-test-subj="bottling-run-flyout"]')
    await expect(run).toBeVisible()
    await expect(run.locator('[data-test-subj="bottling-run-units-LAT5"]')).toHaveValue('30')
    await expect(run.locator('[data-test-subj="bottling-run-tank"]')).toHaveValue(String(tank.id))
    await run.locator('[data-test-subj="bottling-run-kg"]').fill('137.40')
    await expect(run.locator('[data-test-subj="bottling-run-liters"]')).toContainText(/150[.,]00 L/)
    await expect(run.locator('[data-test-subj="bottling-run-density"]')).toContainText(/0[.,]9160/)
    await expect(run.locator('[data-test-subj="bottling-run-density-warning"]')).toHaveCount(0)
    const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/bottling/orders/${order.id}/runs/`))
    await run.locator('[data-test-subj="bottling-run-save"]').click()
    expect((await sent).status()).toBe(201)
    const lot = run.locator('[data-test-subj="bottling-run-lot"]')
    await expect(lot).toContainText(LOT)
    const lotCode = (await lot.textContent()).match(LOT)[0]
    await run.locator('[data-test-subj="bottling-run-done"]').click()

    // back in the request: its lot, with the 30 cans still to give back
    await expect(flyout.locator(`[data-test-subj="bottling-lot-row-${lotCode}"]`)).toBeVisible()
    await expect(flyout.locator(`[data-test-subj="bottling-lot-line-${lotCode}-LAT5"]`)).toContainText('30')
    expect(await b.statementBalance(customer)).toBe('362.60')

    // the deposit of the customer: 362.60 kg, the TL with its lot as the reference
    await page.goto('/customers')
    const form = await openEdit(page, customer.customer_number)
    await form.locator('[data-test-subj="stock-tab"]').click()
    const panel = page.locator('[data-test-subj="stock-panel"]')
    await expect(panel.locator('[data-test-subj="stock-balance-total"]')).toContainText(amountPattern('362.60'))
    await expect(panel.locator('[data-test-subj="stock-statement"]')).toContainText(lotCode)
  })
})

test('ADM3-3: the DDT of the whole lot closes the request and prints a PDF', async ({ page }) => {
  await withAdmin((b) => b.withMillData(async () => {
    const { customer, tank } = await b.deposit('500.00')
    const order = await b.order(customer, [['LAT5', 30]])
    const { lot_code: lotCode } = await b.run(order, tank, '137.40', [['LAT5', 30]])
    await loginAs(page, 'office')
    const flyout = await openOrder(page, order)
    await flyout.locator('[data-test-subj="ddt-new"]').click()

    const ddt = page.locator('[data-test-subj="ddt-flyout"]')
    await expect(ddt).toBeVisible()
    await expect(ddt.locator(`[data-test-subj="ddt-line-${lotCode}-LAT5"]`)).toHaveValue('30')
    await expect(ddt.locator('[data-test-subj="ddt-total"]')).toContainText(/150[.,]00 L/)
    const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/delivery-notes/'))
    await ddt.locator('[data-test-subj="ddt-issue"]').click()
    const answer = await sent
    expect(answer.status()).toBe(201)
    const { note, closed_order_ids: closed } = await answer.json()
    expect(closed).toEqual([order.id])
    expect(note.sender.name).toBe(MILL_DATA.legal_name)
    const issued = ddt.locator('[data-test-subj="ddt-issued"]')
    await expect(issued).toContainText(note.label)
    await expect(issued.locator('[data-test-subj="ddt-closed-orders"]')).toBeVisible()

    // "Stampa": the PDF of the DDT (two copies), never stored
    const printed = page.waitForResponse((response) => response.url().endsWith(`/api/v1/delivery-notes/${note.id}/pdf/`))
    const popup = page.waitForEvent('popup', { timeout: 10_000 }).catch(() => null)
    await issued.locator('[data-test-subj="ddt-print"]').click()
    const pdf = await printed
    expect(pdf.status()).toBe(200)
    expect(pdf.headers()['content-type']).toBe('application/pdf')
    expect(pdf.headers()['cache-control']).toBe('no-store')
    expect(pdf.headers()['x-ddt-number']).toBe(note.label)
    expect(pdf.headers()['x-ddt-print-count']).toBe('1')
    await (await popup)?.close()
    // the browser keeps the PDF it opened: its bytes, read again through the API (a second print)
    const again = await b.client.post(`/delivery-notes/${note.id}/pdf/`)
    expect(again.status()).toBe(200)
    expect(again.headers()['x-ddt-print-count']).toBe('2')
    expect((await again.body()).subarray(0, 4).toString()).toBe('%PDF')
    await ddt.locator('[data-test-subj="ddt-done"]').click()

    // the request is closed, its lot given back
    await expect(flyout.locator('[data-test-subj="bottling-order-status"]')).toHaveText(/^(Chiusa|Closed)$/)
    await expect(flyout.locator('[data-test-subj="bottling-returned-liters"]')).toContainText(/150[.,]00 L/)
    await expect(flyout.locator('[data-test-subj="ddt-new"]')).toHaveCount(0)

    // the DDT in its tab, issued, with its lot
    await page.goto('/bottling')
    await page.locator('[data-test-subj="bottling-tab-ddt"]').click()
    const row = page.locator(`[data-test-subj="ddt-row-${note.year}-${note.number}"]`)
    await expect(row).toContainText(lotCode)
    await expect(row).toContainText(/Emesso|Issued/)
  }))
})

test('ADM3-4: 141.00 kg for 30 cans of 5 L (0.9400) warns of the density before the save and is saved anyway', async ({ page }) => {
  await withAdmin(async (b) => {
    const { customer } = await b.deposit('500.00')
    const order = await b.order(customer, [['LAT5', 30]])
    await loginAs(page, 'office')
    const flyout = await openOrder(page, order)
    await flyout.locator('[data-test-subj="bottling-run-new"]').click()
    const run = page.locator('[data-test-subj="bottling-run-flyout"]')
    await expect(run.locator('[data-test-subj="bottling-run-units-LAT5"]')).toHaveValue('30')
    await run.locator('[data-test-subj="bottling-run-kg"]').fill('141.00')
    const warning = run.locator('[data-test-subj="bottling-run-density-warning"]')
    await expect(warning).toBeVisible()
    await expect(warning).toContainText(/0[.,]9400/)
    await run.locator('[data-test-subj="bottling-run-save"]').click()
    const lot = run.locator('[data-test-subj="bottling-run-lot"]')
    await expect(lot).toContainText(LOT)
    await expect(lot.locator('[data-test-subj="bottling-run-warning-density_out_of_range"]')).toBeVisible()
    expect(await b.statementBalance(customer)).toBe('359.00')
  })
})

test('ADM3-5: the administrator sees the mill data in the settings and the lot format in the rules', async ({ page }) => {
  await withAdmin((b) => b.withMillData(async () => {
    await loginAs(page, 'admin')
    await page.goto('/settings')
    const legal = page.locator('[data-test-subj="settings-legal"]')
    await expect(legal.locator('[data-test-subj="settings-legal-legal_name"]')).toHaveValue(MILL_DATA.legal_name)
    await expect(legal.locator('[data-test-subj="settings-legal-missing"]')).toHaveCount(0)
    await legal.locator('[data-test-subj="settings-legal-plant_address"]').fill('Contrada Lama 9, 70033 Corato (BA)')
    const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith('/api/v1/app-settings/'))
    await legal.locator('[data-test-subj="settings-legal-save"]').click()
    const answer = await saved
    expect(answer.status()).toBe(200)
    expect(answer.request().postDataJSON()).toEqual({ plant_address: 'Contrada Lama 9, 70033 Corato (BA)' })
    await expect(legal.locator('[data-test-subj="settings-legal-saved"]')).toBeVisible()

    // the bottling rules: the lot format with the year and the progressive, the next lot
    await page.goto('/admin_policies')
    await page.locator('[data-test-subj="admin-policies-tab-bottling"]').click()
    const panel = page.locator('[data-test-subj="policy-bottling"]')
    const format = panel.locator('[data-test-subj="policy-bottling-lot-format"]')
    await expect(format).toHaveValue('L{yy}-{nnnn}')
    await expect(panel.locator('[data-test-subj="policy-bottling-next-lot"]')).toContainText(LOT)
    await format.fill('L{nnnn}')
    await expect(panel.locator('[data-test-subj="policy-bottling-save"]')).toBeDisabled()
    await expect(panel).toContainText(/(anno|year) \(\{yy\}/)
    await format.fill('L{yy}-{nnnn}')
    await expect(panel.locator('[data-test-subj="policy-bottling-save"]')).toBeDisabled() // nothing changed
  }))
})

for (const role of ['tablet', 'forklift', 'viewer']) {
  test(`${role}: no bottling, no request from a deposit`, async ({ page }) => {
    await loginAs(page, role)
    await page.goto('/bottling')
    await expect(page.locator('[data-test-subj="bottling-page"]')).toHaveCount(0)
    await expect(page.locator('body')).toContainText(/Non hai permesso|You do not have permission/i)
  })
}
