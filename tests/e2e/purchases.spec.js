const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { bottlingApi } = require('./helpers/bottling')
const { api } = require('./helpers/fase2')
const { queueApi, ticketCard, withAdminCapacity } = require('./helpers/queue')
const { pickCustomer } = require('./helpers/weighings')

// WH-P, the own account (docs/specs/parere-ondata-h.md §1): an own weighing becomes an olive intake,
// an own partita (no customer) and a milling into a tank of the mill, with its B3 draft in the SIAN
// registry; an intake is confirmed, valued and approved, a supplier payment is allocated to it and its
// payable is settled; a bulk sale of the mill's oil gets its DDT; a bulk sale of oil awaiting
// classification is refused. The data come through the API (suppliers and buyers F2WHPnn, the mill's
// own tanks WP<time>, the opening balances of the mill as an administrator: policy
// stock_adjustment_roles); the mill's legal data (the DDT's sender) are set for the DDT test and
// restored after it. Movements, intakes, partite and DDT are immutable: the spec leaves them on its
// own customers and tanks.

test.describe.configure({ timeout: 150_000 })

const PREFIX = 'F2WHP'
const REASON = 'Confermato con il fornitore al telefono'
const unique = () => `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 10)}`
// "2026-11-29" of the mill (Europe/Rome), `offset` days from today
const millDay = (offset = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86_400_000))
// a CUAA of 11 digits nobody else has (the format only is checked)
const uniqueCuaa = () => `9${String(Date.now()).slice(-8)}${String(Math.floor(Math.random() * 100)).padStart(2, '0')}`

async function ok(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

// An administrator's API client for the data of a test (contracts and opening balances are theirs).
async function withAdmin(fn) {
  const admin = await apiAs('admin')
  try {
    return await fn(api(admin.request), admin)
  } finally {
    await admin.dispose()
  }
}

// A supplier F2WHPnn, with its CUAA and the fascicolo of the campaign when `fascicolo`.
async function supplier(client, { fascicolo = true } = {}) {
  const customer = await client.createCustomer(PREFIX)
  if (fascicolo) {
    await ok(await client.patch(`/customers/${customer.id}/compliance/`, { cuaa: uniqueCuaa(), fascicolo_status: 'present' }),
      `compliance profile of ${customer.customer_number}`)
  }
  return customer
}

// A tank of the mill (code WP<time>), with `kg` of the mill's own oil in `category` ("" in attesa).
async function millTank(client, { kg = null, category = '' } = {}) {
  const code = `WP${unique()}`
  const tank = await ok(await client.post('/storage-tanks/', { code, name: 'Botte del frantoio E2E', capacity_liters: '5000', sian_code: '', status: 'available' }),
    `create tank ${code}`)
  if (kg) {
    await ok(await client.post('/stock/opening-balances/', {
      tank_id: tank.id, customer_id: null, kg, ...(category ? { category } : {}), reason: 'Giacenza di avvio del frantoio per il collaudo',
    }), `opening balance of the mill in ${code}`)
  }
  return tank
}

// A manual weighing of `customer` a few minutes ago, not validated yet.
async function manualWeighing(client, customer, grossKg) {
  return ok(await client.post('/weighings/manual/', {
    customer_id: customer.id, occurred_at: new Date(Date.now() - 5 * 60_000).toISOString(), gross_kg: String(grossKg), movement_type: 1,
  }), 'manual weighing')
}

// An own weighing of `customer`, validated through the API: its intake.
async function ownIntake(client, customer, grossKg) {
  const weighing = await manualWeighing(client, customer, grossKg)
  await ok(await client.post(`/purchases/weighings/${weighing.id}/account/`, { account: 'own' }), `own account of weighing ${weighing.id}`)
  await ok(await client.post(`/weighings/${weighing.id}/validate/`), `validate weighing ${weighing.id}`)
  const intake = (await client.getJson(`/purchases/intakes/?supplier_id=${customer.id}`)).results.find((row) => row.weighing_id === weighing.id)
  expect(intake, `the intake of weighing ${weighing.id}`).toBeTruthy()
  return { weighing, intake }
}

test('WHP-1: an own weighing becomes an intake, an own partita and a milling into a tank of the mill, with its B3 draft', async ({ page }) => {
  // a supplier with its fascicolo, a tank of the mill, a delivery of the supplier not validated yet
  const { seller, tank, own } = await withAdmin(async (client) => {
    const seller = await supplier(client)
    return { seller, tank: await millTank(client), own: await manualWeighing(client, seller, 600) }
  })

  await test.step('The office makes the weighing its own on the weighing flyout, then validates it', async () => {
    await loginAs(page, 'office')
    await page.goto('/weighings?period=week')
    await page.locator('[data-test-subj="data-table-search"]').first().fill(seller.customer_number)
    const row = page.locator(`[data-weighing-id="${own.id}"]`)
    await expect(row).toBeVisible()
    await row.locator('[data-test-subj="weighing-open-details"]').click()
    const detail = page.locator('[data-test-subj="weighing-detail-flyout"]')
    await expect(detail.locator('[data-test-subj="weighing-account-badge"]')).toHaveAttribute('data-account', 'third_party')
    await detail.locator('[data-test-subj="weighing-account-own"]').click()
    const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/purchases/weighings/${own.id}/account/`))
    await detail.locator('[data-test-subj="weighing-account-save"]').click()
    const answer = await saved
    expect(answer.status()).toBe(200)
    expect(await answer.json()).toMatchObject({ id: own.id, account: 'own' })
    await expect(detail.locator('[data-test-subj="weighing-account-badge"]')).toHaveAttribute('data-account', 'own')
    const validated = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/weighings/${own.id}/validate/`))
    await detail.locator('[data-test-subj="weighing-detail-validate"]').click()
    expect((await validated).status()).toBe(200)
    await expect(detail.locator('[data-test-subj="weighing-account-locked"]')).toBeVisible()
  })

  const intake = (await (await page.request.get(`/api/v1/purchases/intakes/?supplier_id=${seller.id}`)).json()).results.find((row) => row.weighing_id === own.id)
  expect(intake, 'the validation recorded the intake').toBeTruthy()
  expect([intake.kind, intake.price_status, intake.sian_key]).toEqual(['purchase', 'open', `intake:${intake.id}`])

  let partita = null
  await test.step('The free intake becomes an own partita, without a customer', async () => {
    await page.goto('/purchases?tab=partite')
    await expect(page.locator(`[data-test-subj="own-free-row-${intake.id}"]`)).toBeVisible()
    await page.locator(`[data-test-subj="checkboxSelectRow-${intake.id}"]`).check()
    const created = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/purchases/partite/'))
    await page.locator('[data-test-subj="own-partita-create"]').click()
    const answer = await created
    expect(answer.status()).toBe(201)
    partita = await answer.json()
    expect(partita).toMatchObject({ account: 'own', status: 'queued', weighing_ids: [own.id] })
    expect(answer.request().postDataJSON()).toEqual({ intake_ids: [intake.id] })
    await expect(page.locator(`[data-test-subj="own-partita-row-${partita.id}"]`)).toBeVisible()
    await expect(page.locator(`[data-test-subj="own-free-row-${intake.id}"]`)).toHaveCount(0)
  })

  const office = await apiAs('office')
  try {
    // the milling starts through the API (the seed keeps a partita milling: one more slot for it)
    const q = queueApi(office)
    const milling = (await q.active()).filter((item) => item.status === 'milling').length
    await withAdminCapacity(milling + 1, () => q.setStatus(partita, 'milling'))

    await test.step('The board shows "Conto proprio" and completes the milling into the tank of the mill', async () => {
      await page.goto('/queue')
      const card = ticketCard(page, partita)
      await expect(card.locator('[data-test-subj="queue-card-own"]')).toHaveText(/Conto proprio|Own account/)
      await card.locator('[data-test-subj="queue-action-completed"]').click()
      const dialog = page.locator('[data-test-subj="queue-complete-dialog"]')
      await expect(dialog).toBeVisible()
      await expect(dialog).toContainText(/Conto proprio|Own account/)
      await expect(dialog.locator('[data-test-subj="stock-destination"]')).toHaveCount(0)
      await dialog.locator('[data-test-subj="oil-unit-kg"]').click()
      await dialog.locator('[data-test-subj="queue-batch-kg"]').fill('90')
      await dialog.locator('[data-test-subj="own-destination-tank"]').click()
      await page.locator(`[data-test-subj="own-destination-tank-option-${tank.code}"]`).click()
      const sent = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith(`/queue-tickets/${partita.id}/set-status/`))
      await dialog.locator('[data-test-subj="queue-complete-submit"]').click()
      expect((await sent).postDataJSON()).toMatchObject({ status: 'completed', oil_kg: '90', destination: 'own', tank_id: tank.id })
      await expect(dialog).toHaveCount(0)
      await expect(card.locator('[data-test-subj="queue-card-own-tank"]')).toContainText(tank.code)
      // none of the customer's actions on the mill's own partita
      for (const subject of ['charges-open', 'delivery-open', 'stock-destination-badge', 'queue-notify-email']) {
        await expect(card.locator(`[data-test-subj="${subject}"]`), subject).toHaveCount(0)
      }
    })

    await test.step('The B3 draft of the own milling is in the SIAN registry', async () => {
      const lines = (await (await office.get(`/api/v1/sian/operations/?ticket_id=${partita.id}`)).json()).results
      const b3 = lines.find((line) => line.code?.code === 'B3')
      expect(b3, `the B3 of partita ${partita.id}: ${JSON.stringify(lines.map((line) => line.code?.code))}`).toBeTruthy()
      expect([b3.status, b3.oil_kg, b3.tank?.id, b3.customer]).toEqual(['draft', '90.00', tank.id, null])
      expect(lines.some((line) => ['T0A', 'T0B'].includes(line.code?.code))).toBe(false)
      await page.goto(`/sian_registry?ticket_id=${partita.id}`)
      await expect(page.locator(`[data-test-subj="sian-op-row-${b3.id}"]`)).toBeVisible()
      await expect(page.locator(`[data-test-subj="sian-code-${b3.id}"]`)).toContainText('B3')
      await expect(page.locator(`[data-test-subj="sian-status-${b3.id}"]`)).toHaveAttribute('data-status', 'draft')
    })
  } finally {
    // off the board: an own partita leaves as collected (its oil stays in the mill's tank)
    const status = partita ? await queueApi(office).ticketStatus(partita.id) : null
    if (status === 'completed') await queueApi(office).setStatus(partita, 'collected')
    await office.dispose()
  }
})

test('WHP-2: an intake is confirmed, valued and approved; a supplier payment settles its payable', async ({ page }) => {
  // a supplier without a fascicolo: its intake asks the confirmation of FASCICOLO_REQUIRED
  const { seller, intake } = await withAdmin(async (client) => {
    const seller = await supplier(client, { fascicolo: false })
    await ok(await client.post('/purchases/contracts/', {
      counterparty_id: seller.id, subject: 'olives', price_mode: 'per_kg_olives', start_date: millDay(-30), end_date: millDay(340),
      signed_on: millDay(-30), prices: [{ unit_price: '0.8000' }],
    }), 'the olive contract')
    return { seller, ...(await ownIntake(client, seller, 500)) }
  })
  expect(intake.pending_confirmations.map((warning) => warning.code)).toEqual(['FASCICOLO_REQUIRED'])

  await test.step('The office confirms the warning with a reason and values the intake by its contract', async () => {
    await loginAs(page, 'office')
    await page.goto('/purchases?tab=intakes')
    await page.locator(`[data-test-subj="intake-open-${intake.id}"]`).click()
    const flyout = page.locator('[data-test-subj="intake-flyout"]')
    await expect(flyout.locator('[data-test-subj="intake-pending-FASCICOLO_REQUIRED"]')).toBeVisible()
    await flyout.locator('[data-test-subj="intake-confirm-reason"]').fill(REASON)
    const confirmed = page.waitForResponse((response) => response.url().endsWith(`/purchases/intakes/${intake.id}/confirm/`))
    await flyout.locator('[data-test-subj="intake-confirm"]').click()
    expect((await confirmed).status()).toBe(200)
    await expect(flyout.locator('[data-test-subj="intake-pending"]')).toHaveCount(0)
    const priced = page.waitForResponse((response) => response.url().endsWith(`/purchases/intakes/${intake.id}/price/`))
    await flyout.locator('[data-test-subj="intake-price"]').click()
    const answer = await priced
    expect(answer.status()).toBe(200)
    const valued = await answer.json()
    expect([valued.price_status, valued.price_mode, valued.unit_price]).toEqual(['priced', 'per_kg_olives', '0.8000'])
    await expect(flyout.locator('[data-test-subj="intake-price-status"]')).toHaveAttribute('data-status', 'priced')
    // the approval is the administrators'
    await expect(flyout.locator('[data-test-subj="intake-approve"]')).toHaveCount(0)
  })

  let amount = null
  await test.step('An administrator approves the valuation', async () => {
    await loginAs(page, 'admin')
    await page.goto('/purchases?tab=intakes')
    await page.locator(`[data-test-subj="intake-open-${intake.id}"]`).click()
    const flyout = page.locator('[data-test-subj="intake-flyout"]')
    const approved = page.waitForResponse((response) => response.url().endsWith(`/purchases/intakes/${intake.id}/approve/`))
    await flyout.locator('[data-test-subj="intake-approve"]').click()
    const answer = await approved
    expect(answer.status()).toBe(200)
    const body = await answer.json()
    expect(body.price_status).toBe('approved')
    expect(body.payable).toMatchObject({ kind: 'intake', id: intake.id, residual: body.amount })
    amount = body.amount
    await expect(flyout.locator('[data-test-subj="intake-price-status"]')).toHaveAttribute('data-status', 'approved')
  })

  await test.step('The office pays the supplier: the payment is allocated and the payable is settled', async () => {
    await loginAs(page, 'office')
    await page.goto('/purchases?tab=payments')
    await expect(page.locator(`[data-test-subj="payable-row-intake-${intake.id}"]`)).toBeVisible()
    await page.locator('[data-test-subj="payment-new"]').click()
    const flyout = page.locator('[data-test-subj="payment-flyout"]')
    await pickCustomer(page, flyout, seller.customer_number, { picker: 'payment-supplier' })
    await expect(flyout.locator(`[data-test-subj="payment-payable-intake-${intake.id}"]`)).toBeVisible()
    await flyout.locator('[data-test-subj="payment-amount"]').fill(amount)
    await flyout.locator('[data-test-subj="payment-method"]').selectOption('bank_transfer')
    const recorded = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/supplier-payments/'))
    await flyout.locator('[data-test-subj="payment-save"]').click()
    const answer = await recorded
    expect(answer.status()).toBe(201)
    const payment = await answer.json()
    expect(payment.allocations).toEqual([expect.objectContaining({ intake_id: intake.id, amount })])
    expect(payment.allocated).toBe(amount)
    await expect(flyout).toHaveCount(0)
    await expect(page.locator(`[data-test-subj="payment-row-${payment.id}"]`)).toBeVisible()
    // WH-C fix round (code review A2): the allocation is named by its own kind
    await expect(page.locator(`[data-test-subj="payment-row-${payment.id}"]`)).toContainText(new RegExp(`(assunzione|intake) #${intake.id}`))
    await expect(page.locator(`[data-test-subj="payable-row-intake-${intake.id}"]`)).toHaveCount(0)
    await page.locator('[data-test-subj="payables-include-settled"]').check()
    await expect(page.locator(`[data-test-subj="payable-row-intake-${intake.id}"]`)).toHaveAttribute('data-state', 'settled')
    // code review M2: the office's payables never list a member's settlement (they are the administrators')
    const payables = await (await page.request.get('/api/v1/supplier-payments/payables/?include_settled=true')).json()
    expect(payables.results.filter((row) => row.kind === 'member_settlement')).toEqual([])
    await expect(page.locator('[data-test-subj^="payable-row-member_settlement-"]')).toHaveCount(0)
  })
})

test('WHP-3: a bulk sale of the mill\'s oil gets its DDT', async ({ page }) => {
  const admin = await apiAs('admin')
  try {
    await bottlingApi(admin.request).withMillData(async () => {
      const client = api(admin.request)
      const tank = await millTank(client, { kg: '500.00', category: 'evo' })
      // bulk oil goes to a business only (Reg. UE 2022/2104 art. 4): a buyer with a VAT number, an oil operator
      const buyer = await client.createCustomer(PREFIX, { full_name: 'Oleificio Collaudo srl', vat_number: '01234567897', is_oil_operator: true })
      await loginAs(page, 'office')
      await page.goto('/purchases?tab=sales')
      await page.locator('[data-test-subj="bulk-sale-new"]').click()
      const flyout = page.locator('[data-test-subj="bulk-sale-flyout"]')
      await pickCustomer(page, flyout, buyer.customer_number, { picker: 'bulk-sale-buyer' })
      await expect(flyout.locator(`[data-test-subj="bulk-sale-line-0-tank"] option[value="${tank.id}"]`)).toBeAttached()
      await flyout.locator('[data-test-subj="bulk-sale-line-0-tank"]').selectOption(String(tank.id))
      await flyout.locator('[data-test-subj="bulk-sale-line-0-kg"]').fill('100')
      await flyout.locator('[data-test-subj="bulk-sale-line-0-price"]').fill('6,5')
      await flyout.locator('[data-test-subj="bulk-sale-line-0-vat"]').fill('4')
      const recorded = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/purchases/bulk-sales/'))
      await flyout.locator('[data-test-subj="bulk-sale-save"]').click()
      const answer = await recorded
      expect(answer.status(), await answer.text()).toBe(201)
      const sale = await answer.json()
      expect(sale.lines).toEqual([expect.objectContaining({ tank_id: tank.id, kg: '100.00', category: 'evo', amount: '650.00', vat_rate: '4.00' })])
      expect([sale.taxable_amount, sale.vat_amount, sale.total_amount]).toEqual(['650.00', '26.00', '676.00'])
      // the e-invoice it suggests (policy bulk_sale_invoice_mode, "ask" by default)
      await expect(page.locator('[data-test-subj="bulk-sale-suggestion"]')).toBeVisible()
      await expect(page.locator('[data-test-subj="bulk-sale-suggestion-type"]')).toContainText(/TD01|TD24/)

      const row = page.locator(`[data-test-subj="bulk-sale-row-${sale.id}"]`)
      await row.locator(`[data-test-subj="bulk-sale-ddt-${sale.id}"]`).click()
      const modal = page.locator('[data-test-subj="bulk-sale-ddt-modal"]')
      await expect(modal).toBeVisible()
      const issued = page.waitForResponse((response) => response.url().endsWith(`/purchases/bulk-sales/${sale.id}/delivery-note/`))
      await modal.locator('[data-test-subj="bulk-sale-ddt-confirm"]').click()
      const ddt = await issued
      expect(ddt.status(), await ddt.text()).toBe(201)
      const withNote = await ddt.json()
      expect(withNote.delivery_note).toMatchObject({ status: 'issued' })
      await expect(modal).toHaveCount(0)
      await expect(row.locator('[data-test-subj="bulk-sale-ddt-badge"]')).toContainText(`${withNote.delivery_note.number}/${withNote.delivery_note.year}`)
      await expect(row.locator(`[data-test-subj="bulk-sale-print-${sale.id}"]`)).toBeVisible()
      // a sale in an issued DDT is not voided here (the DDT is voided first, among the delivery notes)
      await expect(row.locator(`[data-test-subj="bulk-sale-void-${sale.id}"]`)).toHaveCount(0)
    })
  } finally {
    await admin.dispose()
  }
})

test('WHP-4: a bulk sale of oil awaiting classification is refused', async ({ page }) => {
  const { tank, buyer } = await withAdmin(async (client) => ({
    tank: await millTank(client, { kg: '300.00' }),
    // a business buyer, so the sale reaches the rule on the oil awaiting classification
    buyer: await client.createCustomer(PREFIX, { full_name: 'Oleificio Collaudo srl', vat_number: '01234567897', is_oil_operator: true }),
  }))
  await loginAs(page, 'office')
  await page.goto('/purchases?tab=sales')
  await page.locator('[data-test-subj="bulk-sale-new"]').click()
  const flyout = page.locator('[data-test-subj="bulk-sale-flyout"]')
  await pickCustomer(page, flyout, buyer.customer_number, { picker: 'bulk-sale-buyer' })
  await expect(flyout.locator(`[data-test-subj="bulk-sale-line-0-tank"] option[value="${tank.id}"]`)).toBeAttached()
  await flyout.locator('[data-test-subj="bulk-sale-line-0-tank"]').selectOption(String(tank.id))
  await flyout.locator('[data-test-subj="bulk-sale-line-0-kg"]').fill('50')
  await flyout.locator('[data-test-subj="bulk-sale-line-0-price"]').fill('5')
  await flyout.locator('[data-test-subj="bulk-sale-line-0-vat"]').fill('4')
  const refused = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/purchases/bulk-sales/'))
  await flyout.locator('[data-test-subj="bulk-sale-save"]').click()
  const answer = await refused
  expect(answer.status()).toBe(409)
  expect(await answer.json()).toMatchObject({ code: 'category_unclassified_sale', tank_id: tank.id })
  await expect(flyout.locator('[data-test-subj="bulk-sale-error"]')).toContainText(/in attesa di classificazione|awaiting classification/)
  await expect(flyout).toBeVisible()
  // nothing left the tank
  const office = await apiAs('office')
  try {
    const sales = (await (await office.get(`/api/v1/purchases/bulk-sales/?buyer_id=${buyer.id}`)).json()).results
    expect(sales).toEqual([])
  } finally {
    await office.dispose()
  }
})

// H-fix (security): a file of the protected archive is always saved to disk with the server's name,
// never opened in a tab of the app. A blob: URL has the app's origin, and the archive takes as `.xml`
// anything that opens with "<": an "XML" that is really XHTML with a script would run in the office
// user's session if it were opened there. The payload only sets a marker on the window it runs in.
test('WHP-5: a supplier\'s document and a signed contract are downloaded, never opened in a tab, an XHTML "XML" too', async ({ page }) => {
  const marker = `oilmillArchiveRan${unique()}`
  const xhtml = Buffer.from(`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><script>window.${marker} = true</script></body></html>`)
  const { document, contract } = await withAdmin(async (client) => {
    const seller = await supplier(client)
    const document = await ok(await client.post('/purchases/documents/', undefined, {
      multipart: {
        supplier_id: String(seller.id), document_type: 'TD01', number: `E2E-${unique()}`, issued_on: millDay(-1),
        taxable_amount: '100.00', vat_amount: '0.00', total_amount: '100.00',
        file: { name: 'fattura-fornitore-e2e.xml', mimeType: 'application/xml', buffer: xhtml },
      },
    }), 'the supplier\'s document with its file')
    const contract = await ok(await client.post('/purchases/contracts/', {
      counterparty_id: seller.id, subject: 'olives', price_mode: 'per_kg_olives', start_date: millDay(-30), end_date: millDay(340),
      signed_on: millDay(-30), prices: [{ unit_price: '0.8000' }],
    }), 'the olive contract')
    await ok(await client.post(`/purchases/contracts/${contract.id}/signed-file/`, undefined, {
      multipart: { file: { name: 'contratto-firmato-e2e.xml', mimeType: 'application/xml', buffer: xhtml } },
    }), 'the signed file of the contract')
    return { document, contract }
  })

  // a tab opened by the app, or a navigation of this one to the file, would show up here
  const popups = []
  page.context().on('page', (opened) => popups.push(opened.url()))
  const ran = () => page.evaluate((name) => Boolean(window[name]), marker)

  await test.step('The office downloads the supplier\'s document with its name', async () => {
    await loginAs(page, 'office')
    await page.goto('/purchases?tab=documents')
    // the documents of the earlier runs push it past the first page: looked up by its number
    await page.locator('[data-test-subj="document-table"] [data-test-subj="data-table-search"]').fill(document.number)
    const button = page.locator(`[data-test-subj="document-download-${document.id}"]`)
    await expect(button).toBeVisible()
    const download = page.waitForEvent('download')
    const served = page.waitForResponse((response) => response.url().endsWith(`/purchases/documents/${document.id}/file/`))
    await button.click()
    const answer = await served
    expect(answer.status()).toBe(200)
    expect(answer.headers()['content-disposition']).toMatch(/^attachment/)
    expect((await download).suggestedFilename()).toBe('fattura-fornitore-e2e.xml')
    await expect(button).toBeEnabled()
    expect(popups).toEqual([])
    await expect(page).toHaveURL(/\/purchases\?tab=documents/)
    expect(await ran()).toBe(false)
  })

  await test.step('An administrator downloads the signed contract with its name', async () => {
    await loginAs(page, 'admin')
    await page.goto('/purchases?tab=contracts')
    await page.locator('[data-test-subj="contract-table"] [data-test-subj="data-table-search"]').fill(contract.number_text)
    await page.locator(`[data-test-subj="contract-open-${contract.id}"]`).click()
    const flyout = page.locator('[data-test-subj="contract-flyout"]')
    const download = page.waitForEvent('download')
    await flyout.locator('[data-test-subj="contract-file-download"]').click()
    expect((await download).suggestedFilename()).toBe('contratto-firmato-e2e.xml')
    await expect(flyout.locator('[data-test-subj="contract-file-error"]')).toHaveCount(0)
    expect(popups).toEqual([])
    expect(await ran()).toBe(false)
  })
})

test('WHP-6: a contract shorter than twelve months asks the legal length, then keeps its conventional end', async ({ page }) => {
  // the domain fix of wave H (B-6, D.Lgs. 198/2021 art. 3 c. 4): a confirmation, never a 400; by law it lasts twelve months
  const seller = await withAdmin((client) => supplier(client))
  const start = millDay()
  const end = millDay(90)
  await loginAs(page, 'admin')
  await page.goto('/purchases?tab=contracts')
  await page.locator('[data-test-subj="contract-new"]').click()
  const flyout = page.locator('[data-test-subj="contract-flyout"]')
  await expect(flyout).toBeVisible()
  await pickCustomer(page, flyout, seller.customer_number, { picker: 'contract-counterparty' })
  await flyout.locator('[data-test-subj="contract-start_date"]').fill(start)
  await flyout.locator('[data-test-subj="contract-end_date"]').fill(end)
  await flyout.locator('[data-test-subj="contract-first_price"]').fill('0,8')
  const asked = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/purchases/contracts/'))
  await flyout.locator('[data-test-subj="contract-save"]').click()
  const refused = await asked
  expect(refused.status()).toBe(409)
  const body = await refused.json()
  expect(body.code).toBe('confirmation_required')
  expect(body.warnings[0]).toMatchObject({ code: 'contract_duration_below_minimum', minimum_months: 12, confirm: true })
  const confirm = flyout.locator('[data-test-subj="contract-duration-confirm"]')
  await expect(confirm).toBeVisible()
  await expect(confirm.locator('[data-test-subj="contract-duration-conventional-end"]')).toContainText(/12 (mesi|months)/)
  const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/purchases/contracts/'))
  await confirm.locator('[data-test-subj="contract-confirm-duration"]').click()
  const answer = await saved
  expect(answer.status(), await answer.text()).toBe(201)
  const contract = await answer.json()
  expect([contract.end_date, contract.conventional_end_date]).toEqual([end, body.warnings[0].conventional_end_date])
  await expect(flyout).toHaveCount(0)
  await expect(page.locator(`[data-test-subj="contract-row-${contract.id}"]`)).toContainText(contract.number_text)
})

test('WHP-7: an administrator revokes the approval of an intake with a reason: it is valued again and can be voided', async ({ page }) => {
  const { intake } = await withAdmin(async (client) => {
    const seller = await supplier(client)
    await ok(await client.post('/purchases/contracts/', {
      counterparty_id: seller.id, subject: 'olives', price_mode: 'per_kg_olives', start_date: millDay(-30), end_date: millDay(340),
      signed_on: millDay(-30), prices: [{ unit_price: '0.8000' }],
    }), 'the olive contract')
    const { intake: recorded } = await ownIntake(client, seller, 400)
    await ok(await client.post(`/purchases/intakes/${recorded.id}/price/`, {}), 'value the intake')
    const approved = await ok(await client.post(`/purchases/intakes/${recorded.id}/approve/`, {}), 'approve the valuation')
    expect(approved.price_status).toBe('approved')
    return { intake: approved }
  })

  // the approval is the administrators': the office does not see the revocation
  await loginAs(page, 'office')
  await page.goto('/purchases?tab=intakes')
  await page.locator(`[data-test-subj="intake-open-${intake.id}"]`).click()
  await expect(page.locator('[data-test-subj="intake-flyout"] [data-test-subj="intake-price-status"]')).toHaveAttribute('data-status', 'approved')
  await expect(page.locator('[data-test-subj="intake-flyout"] [data-test-subj="intake-revoke"]')).toHaveCount(0)

  await loginAs(page, 'admin')
  await page.goto('/purchases?tab=intakes')
  await page.locator(`[data-test-subj="intake-open-${intake.id}"]`).click()
  const flyout = page.locator('[data-test-subj="intake-flyout"]')
  await expect(flyout.locator('[data-test-subj="intake-void"]')).toHaveCount(0)
  await flyout.locator('[data-test-subj="intake-revoke"]').click()
  const modal = page.locator('[data-test-subj="intake-revoke-modal"]')
  await modal.locator('[data-test-subj="intake-revoke-reason"]').fill('Prezzo concordato di nuovo con il fornitore')
  const revoked = page.waitForResponse((response) => response.url().endsWith(`/api/v1/purchases/intakes/${intake.id}/revoke-approval/`))
  await modal.locator('[data-test-subj="intake-revoke-confirm"]').click()
  const answer = await revoked
  expect(answer.status(), await answer.text()).toBe(200)
  expect((await answer.json()).price_status).toBe('priced')
  await expect(modal).toHaveCount(0)
  await expect(page.locator('[data-test-subj="toast"][data-toast-color="green"]').filter({ hasText: `#${intake.id}` })).toBeVisible()
  await expect(flyout.locator('[data-test-subj="intake-price-status"]')).toHaveAttribute('data-status', 'priced')
  await expect(flyout.locator('[data-test-subj="intake-revoke"]')).toHaveCount(0)
  await expect(flyout.locator('[data-test-subj="intake-approve"]')).toBeVisible()
  await expect(flyout.locator('[data-test-subj="intake-void"]')).toBeVisible()

  const events = await api(page).getJson('/audit-events/?event_type=purchase.intake_approval_revoked&limit=50')
  expect(events.find((event) => event.payload?.intake_id === intake.id)?.payload)
    .toMatchObject({ intake_id: intake.id, reason: 'Prezzo concordato di nuovo con il fornitore' })
})
