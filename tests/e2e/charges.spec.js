const fs = require('fs')
const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')
const { api } = require('./helpers/fase2')
const { ticketCard } = require('./helpers/queue')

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
    await expect(flyout).toContainText(/IVA esclusa|VAT excluded/)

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
    expect(after).toMatchObject({ closed: true, total })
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
})
