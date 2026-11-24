const fs = require('fs')
const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { api } = require('./helpers/fase2')
const { queueApi, ticketCard, withAdminCapacity } = require('./helpers/queue')
const { deleteWeighings } = require('./helpers/weighings')

// F3 (docs/specs/fase-2-funzioni-competitor.md §4): the charges of a partita on the queue card
// and its lines in the revenue. The partita is made through the API for an F2LIST customer and
// dated yesterday (today's seeded revenue stays as it is), so the seed's "Listino E2E" prices
// it: milling per kg, a 5 L tin (LAT5) at 4.00 € a piece. Its charges stay closed: a partita
// with charge lines is never removed from the queue.

const millDay = (offset = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86_400_000))
const yesterdayAt9 = () => new Date(`${millDay(-1)}T09:00:00+01:00`).toISOString()
// "26.38" -> /26[.,]38/: the amount in either language
const amountPattern = (value) => new RegExp(String(value).replace('.', '[.,]'))
const cents = (value) => Math.round(Number(value) * 100)
const euros = (value) => (value / 100).toFixed(2)

test.describe.serial('Addebiti di partita', () => {
  test.describe.configure({ timeout: 120_000 })
  let customer = null
  let ticket = null
  let total = null

  test('LIST-3: the office adds 2 tins to a completed partita, sees the total and closes; after the reload they stay closed', async ({ page }) => {
    await loginAs(page, 'office')
    const client = api(page)
    customer = await client.createCustomer('F2LIST')
    ticket = await client.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 275, oilLiters: '41.25', occurredAt: yesterdayAt9() })
    const before = await client.getJson(`/queue-tickets/${ticket.id}/charges/`)
    expect(before.price_list?.name).toBe('Listino E2E')
    expect(before.lines.map((line) => line.kind)).toEqual(['milling'])
    total = euros(cents(before.total) + 800)

    await page.goto('/queue')
    const card = ticketCard(page, ticket)
    await card.locator('[data-test-subj="charges-open"]').click()
    const flyout = page.locator('[data-test-subj="charges-flyout"]')
    await expect(flyout.locator('[data-test-subj="charges-total"]')).toContainText(amountPattern(before.total))
    // review C2: by default the list's prices include VAT; the flyout says so and shows the VAT inside
    await expect(flyout.locator('[data-test-subj="charges-vat-mode"]')).toContainText(/IVA inclusa|VAT included/)
    await expect(flyout.locator('[data-test-subj="charges-vat-included"]')).toContainText(/di cui IVA|of which VAT/)
    await expect(flyout.locator('[data-test-subj="charges-total-gross"]')).toHaveCount(0)

    await flyout.locator('[data-test-subj="charges-item"] [data-test-subj="comboBoxSearchInput"]').fill('Latta')
    await page.locator('[data-test-subj="charges-item-option-LAT5"]').click()
    await flyout.locator('[data-test-subj="charges-qty"]').fill('2')
    const added = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/queue-tickets/${ticket.id}/charges/`))
    await flyout.locator('[data-test-subj="charges-add"]').click()
    expect((await added).status()).toBe(201)
    const tins = flyout.locator('[data-test-subj~="charges-line-manual"]')
    await expect(tins).toContainText('Latta da 5 L')
    await expect(tins).toContainText(/8[.,]00/)
    await expect(flyout.locator('[data-test-subj="charges-total"]')).toContainText(amountPattern(total))

    await flyout.locator('[data-test-subj="charges-close"]').click()
    const closed = page.waitForResponse((response) => response.url().endsWith(`/queue-tickets/${ticket.id}/charges/close/`))
    await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
    expect((await closed).status()).toBe(200)
    await expect(flyout.locator('[data-test-subj="charges-closed-callout"]')).toBeVisible()
    await expect(flyout.locator('[data-test-subj="charges-add"]')).toHaveCount(0)
    await expect(flyout.locator('[data-test-subj="charges-close"]')).toHaveCount(0)
    await expect(flyout.locator('[data-test-subj="charges-reopen"]')).toHaveCount(0) // ADMINS only

    await page.reload()
    await expect(card.locator('[data-test-subj="charges-open"]')).toContainText(/chiusi|closed/i)
    await card.locator('[data-test-subj="charges-open"]').click()
    await expect(flyout.locator('[data-test-subj="charges-closed-callout"]')).toBeVisible()
    await expect(flyout.locator('[data-test-subj="charges-add"]')).toHaveCount(0)
    await expect(flyout.locator('[data-test-subj="charges-total"]')).toContainText(amountPattern(total))
    const after = await client.getJson(`/queue-tickets/${ticket.id}/charges/`)
    expect(after).toMatchObject({ closed: true, total, total_gross: total, prices_include_vat: true })
    expect(after.lines.every((line) => line.vat_included === true && line.amount_gross === line.amount)).toBe(true)
    // closed: the API refuses new lines too
    const item = before.available_items.find((entry) => entry.code === 'LAT5')
    expect((await client.post(`/queue-tickets/${ticket.id}/charges/`, { item_id: item.id, quantity: '1' })).status()).toBe(409)
  })

  test('LIST-4: the revenue shows the tins under the customer, and its total includes them on screen and in the CSV', async ({ page }) => {
    expect(ticket, 'the partita of LIST-3').toBeTruthy()
    await loginAs(page, 'office')
    const yesterday = millDay(-1)
    await page.goto(`/revenue_today?date_from=${yesterday}&date_to=${yesterday}`)
    const row = page.locator(`[data-test-subj="revenue-row-${customer.customer_number}"]`)
    await expect(row).toContainText(amountPattern(total))

    const line = page.locator('[data-test-subj="revenue-partita-line"]', { hasText: 'Latta da 5 L' })
      .filter({ hasText: new RegExp(`(#|n\\. )${ticket.queue_number}(?!\\d)`) })
    await expect(line).toHaveCount(1)
    await expect(line).toContainText(/8[.,]00/)

    const download = page.waitForEvent('download')
    await page.locator('[data-test-subj="revenue-export"]').click()
    const csv = fs.readFileSync(await (await download).path(), 'utf8')
    const csvLine = csv.split(/\r?\n/).find((text) => text.startsWith(`${customer.customer_number};`))
    expect(csvLine, `CSV row of ${customer.customer_number}`).toBeTruthy()
    // the amount column is a number written with the decimal comma ("26,4" for 26.40)
    expect(cents(csvLine.split(';').at(-1).replace(',', '.'))).toBe(cents(total))
  })

  test('LIST-6: the repricing of a customer with closed charges is refused as a whole, and the page names the partita', async ({ page }) => {
    expect(ticket, 'the partita of LIST-3').toBeTruthy()
    await loginAs(page, 'admin')
    const client = api(page)
    const stored = await client.getJson(`/queue-tickets/${ticket.id}/`)
    // the all-or-nothing repricing comes with the backend fix of wave D (as has_charges)
    test.skip(!('has_charges' in stored), 'the backend has no all-or-nothing repricing yet')
    const yesterday = millDay(-1)
    const revenue = async () => (await client.getJson(`/revenue/customers/?date_from=${yesterday}&date_to=${yesterday}`))
      .customers.find((item) => item.customer_number === customer.customer_number)
    const before = await revenue()

    await page.goto(`/revenue_today?date_from=${yesterday}&date_to=${yesterday}`)
    await page.locator('[data-test-subj="data-table-search"]').fill(customer.customer_number)
    await page.locator(`[data-test-subj="revenue-row-${customer.customer_number}"] [data-test-subj="revenue-edit-price"]`).click()
    const modal = page.locator('[data-test-subj="revenue-price-modal"]')
    await modal.locator('[data-test-subj="revenue-price-input"]').fill('0.31')
    const patched = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith(`/api/v1/revenue/customers/${customer.id}/`))
    await modal.locator('[data-test-subj="revenue-price-save"]').click()
    const response = await patched
    expect(response.status()).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'charges_closed', queue_ticket_ids: [ticket.id], weighing_ids: stored.weighings })

    const blocked = modal.locator('[data-test-subj="revenue-price-blocked"]')
    await expect(blocked).toContainText(/addebiti chiusi|closed charges/)
    await expect(blocked.locator('[data-test-subj="revenue-price-blocked-partite"]')).toContainText(new RegExp(`(n\\.|no\\.) ${ticket.queue_number}(?!\\d)`))
    await expect(blocked.locator('[data-test-subj="revenue-price-blocked-weighings"]')).toContainText(String(stored.weighings[0]))
    // nothing repriced
    expect((await revenue()).amount_due).toBe(before.amount_due)
    await modal.locator('[data-test-subj="revenue-price-cancel"]').click()
    await expect(modal).toHaveCount(0)
  })
})

test.describe('Addebiti di una partita tornata in coda', () => {
  test.describe.configure({ timeout: 120_000 })

  test('LIST-5: a partita back in the queue with a manual line keeps its charges button (has_charges)', async ({ page }) => {
    await loginAs(page, 'office')
    const client = api(page)
    const q = queueApi(page)
    const owner = await client.createCustomer('F2LIST')
    const weighing = await client.createValidatedWeighing({ customer: owner, grossKg: 180, occurredAt: yesterdayAt9() })
    const enqueued = await client.post('/queue-tickets/enqueue-weighings/', { customer_id: owner.id })
    expect(enqueued.ok(), `enqueue ${owner.customer_number}`).toBeTruthy()
    const partita = await enqueued.json()
    let line = null
    try {
      // milling (a slot more than the partite milling now), a tin, then back in the queue
      const active = await client.getJson('/queue-tickets/?scope=active')
      const milling = (active.results ?? active).filter((item) => item.status === 'milling').length
      await withAdminCapacity(Math.max(2, milling + 1), () => q.setStatus(partita, 'milling'))
      const before = await client.getJson(`/queue-tickets/${partita.id}/charges/`)
      const tin = before.available_items.find((entry) => entry.code === 'LAT5')
      const added = await client.post(`/queue-tickets/${partita.id}/charges/`, { item_id: tin.id, quantity: '1' })
      expect(added.status()).toBe(201)
      line = (await added.json()).lines.find((entry) => entry.kind === 'manual' && entry.code === 'LAT5')
      expect(line?.id).toBeTruthy()
      await q.setStatus(partita, 'queued')

      const queued = await q.ticket(partita.id)
      expect(queued.status).toBe('queued')
      // the field comes with the backend fix of wave D (queue tickets serializer)
      test.skip(!('has_charges' in queued), 'the queue serializer does not send has_charges yet')
      expect(queued.has_charges).toBe(true)

      await page.goto('/queue')
      const card = ticketCard(page, partita)
      await expect(card).toBeVisible()
      await card.locator('[data-test-subj="charges-open"]').click()
      const flyout = page.locator('[data-test-subj="charges-flyout"]')
      await expect(flyout.locator('[data-test-subj~="charges-line-manual"]')).toContainText('Latta da 5 L')
    } finally {
      // the line first: a partita with charge lines is never removed from the queue
      if (line?.id) await client.delete(`/queue-tickets/${partita.id}/charges/${line.id}/`)
      await q.dispose(partita)
      const admin = await apiAs('admin') // a validated weighing is deleted by the administrators
      try {
        await deleteWeighings(admin.request, [weighing.id])
      } finally {
        await admin.dispose()
      }
    }
  })
})
