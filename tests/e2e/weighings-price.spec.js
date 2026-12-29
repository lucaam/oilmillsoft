// Price of a weighing and its public link (docs/specs/fase-2-ux-offline.md §4.2 C4; WP6). The
// price editor is in the detail flyout (out of the table cell) and saves with If-Match. Seed
// weighing e2e-W5: Giuseppe D'Angelo, validated, 410 kg; its price is restored in `finally`.
const { test, expect } = require('@playwright/test')
const { apiAs } = require('./authHelper')
const { openRowMenu } = require('./helpers/lists')
const { WEIGHINGS_PAGE, patch, row, weighingByRef } = require('./helpers/weighings')

const pricePatch = (page) => page.waitForResponse((resp) => /\/api\/v1\/weighings\/\d+\/$/.test(resp.url()) && resp.request().method() === 'PATCH')

// The weighings of the week are many in a full run (purchases, cooperative, bookings): the seed's
// e2e-W5 is looked up through the list's search (its source_ref), never on the first page.
async function showW5(page) {
  await page.locator('[data-test-subj="data-table-search"]').fill('e2e-W5')
  await expect(row(page, 'e2e-W5')).toHaveCount(1)
}

async function openPrice(page) {
  await showW5(page)
  const line = row(page, 'e2e-W5')
  await expect(line).toHaveCount(1)
  await expect(line.locator('[data-test-subj="weighing-price"]')).toHaveCount(0) // not in the cell
  await line.locator('[data-test-subj="weighing-price-open"]').click()
  const detail = page.locator('[data-test-subj="weighing-detail-flyout"]')
  await expect(detail).toBeVisible()
  return detail
}

test.describe('Prezzo delle pesate', () => {
  let original
  test.beforeEach(async ({ page }) => {
    original = (await weighingByRef(page.request, 'e2e-W5')).applied_price_per_kg
  })
  test.afterEach(async ({ page }) => {
    const w5 = await weighingByRef(page.request, 'e2e-W5')
    if (w5.applied_price_per_kg !== original) {
      expect((await patch(page.request, `/weighings/${w5.id}/`, { applied_price_per_kg: original })).ok(), 'restore the price of e2e-W5').toBeTruthy()
    }
  })

  test('C4: il prezzo al kg aggiorna il totale, si salva con If-Match e resta dopo il reload', async ({ page }) => {
    const w5 = await weighingByRef(page.request, 'e2e-W5')
    await page.goto(WEIGHINGS_PAGE)
    const detail = await openPrice(page)

    await detail.locator('[data-test-subj="weighing-price"]').fill('0.25')
    await expect(detail.locator('[data-test-subj="weighing-total"]')).toHaveValue('102.50')

    const saved = pricePatch(page)
    await detail.locator('[data-test-subj="weighing-price-save"]').click()
    const response = await saved
    expect(response.status()).toBe(200)
    expect(response.request().postDataJSON().applied_price_per_kg).toBe('0.25') // euros as a string
    expect(response.request().headers()['if-match']).toBe(`"${w5.version}"`)
    expect((await response.json()).applied_price_per_kg).toBe('0.2500')

    await page.reload()
    await showW5(page)
    const again = await openPrice(page)
    await expect(again.locator('[data-test-subj="weighing-price"]')).toHaveValue('0.25')
    await expect(row(page, 'e2e-W5').locator('[data-test-subj="weighing-price-open"]')).toContainText('102.50')
  })

  test('C4: un totale digitato salva il prezzo al kg con 4 decimali, senza arrotondarlo ai centesimi', async ({ page }) => {
    // 55.35 EUR on 410 kg is 0.135 EUR/kg (13.50 EUR per quintal); with 2 decimals it was
    // saved as 0.14, i.e. 57.40 EUR.
    await page.goto(WEIGHINGS_PAGE)
    const detail = await openPrice(page)
    await detail.locator('[data-test-subj="weighing-total"]').fill('55.35')
    await expect(detail.locator('[data-test-subj="weighing-price"]')).toHaveValue('0.135')

    const saved = pricePatch(page)
    await detail.locator('[data-test-subj="weighing-price-save"]').click()
    const response = await saved
    expect(response.status()).toBe(200)
    expect(response.request().postDataJSON().applied_price_per_kg).toBe('0.135')
    expect((await response.json()).applied_price_per_kg).toBe('0.1350')

    await page.reload()
    await showW5(page)
    const again = await openPrice(page)
    await expect(again.locator('[data-test-subj="weighing-price"]')).toHaveValue('0.135')
    await expect(again.locator('[data-test-subj="weighing-total"]')).toHaveValue('55.35')
  })

  test('C4: un prezzo cambiato da un altro dispositivo non viene sovrascritto (412)', async ({ page }) => {
    await page.goto(WEIGHINGS_PAGE)
    const detail = await openPrice(page)
    const w5 = await weighingByRef(page.request, 'e2e-W5')
    // the operator is typing when another device changes the price
    await detail.locator('[data-test-subj="weighing-price"]').fill('0.40')
    const other = await apiAs('admin')
    try {
      expect((await other.patch(`/api/v1/weighings/${w5.id}/`, { applied_price_per_kg: '0.31' })).ok()).toBeTruthy()
    } finally {
      await other.dispose()
    }
    // the refresh (live, or the poll) has brought the new version once the row shows it: the typed
    // price is still there (the refresh used to replace it with the server's)
    await expect(row(page, 'e2e-W5').locator('[data-test-subj="weighing-price-open"]')).toContainText(/0[,.]31/)
    await expect(detail.locator('[data-test-subj="weighing-price"]')).toHaveValue('0.40')
    const refused = pricePatch(page)
    await detail.locator('[data-test-subj="weighing-price-save"]').click()
    expect((await refused).status()).toBe(412)
    // the message is the flyout's: it stays after the reload, when the editor starts again
    // from the server's price (the editor's own error used to vanish with that remount)
    const conflict = detail.locator('[data-test-subj="weighing-price-conflict"]')
    await expect(conflict).toContainText(/modificat|changed/i)
    await expect(detail.locator('[data-test-subj="weighing-price"]')).toHaveValue('0.31')
    await expect(conflict).toBeVisible()
    expect((await weighingByRef(page.request, 'e2e-W5')).applied_price_per_kg).toBe('0.3100')
    // a save from the server's price clears it
    await detail.locator('[data-test-subj="weighing-price"]').fill('0.32')
    const saved = pricePatch(page)
    await detail.locator('[data-test-subj="weighing-price-save"]').click()
    expect((await saved).status()).toBe(200)
    await expect(conflict).toHaveCount(0)
  })

  test('C4: l\'ufficio rigenera il link pubblico (QR) di una pesata', async ({ page }) => {
    // Security review: anyone can read the TV's QR tokens and burn a link's unlock attempts;
    // the office gives the customer a fresh link from here.
    // the weighing's own link (the TV's QR is the partita's, and does not change)
    const tokenOf = async () => (await weighingByRef(page.request, 'e2e-W5')).public_token
    const before = await tokenOf()

    await page.goto(WEIGHINGS_PAGE)
    await showW5(page)
    const line = row(page, 'e2e-W5')
    await openRowMenu(line)
    await page.getByRole('menuitem', { name: /Rigenera link pubblico|Reissue public link/ }).click()
    const confirm = page.locator('[data-test-subj="confirm-modal"]')
    await expect(confirm).toContainText(/il PIN viene cancellato|the PIN is deleted/)
    await confirm.locator('[data-test-subj="confirmModalConfirmButton"]').click()
    await expect(page.locator('body')).toContainText(/Link pubblico rigenerato|Public link reissued/)

    const after = await tokenOf()
    expect(after).toBeTruthy()
    expect(after).not.toBe(before)
  })
})

test('la ricerca delle pesate interroga anche il server (non solo le ultime caricate)', async ({ page }) => {
  await page.goto(WEIGHINGS_PAGE)
  const searched = page.waitForRequest((request) => /\/api\/v1\/weighings\/\?.*search=Angelo/.test(request.url()))
  await page.locator('[data-test-subj="data-table-search"]').fill('Angelo')
  await searched
  await expect(row(page, 'e2e-W5')).toHaveCount(1) // Giuseppe D'Angelo
  // the free text never goes in the address (personal data): only the table's own state
  expect(page.url()).not.toContain('Angelo')
})

test('il periodo si legge sul server e resta nell\'indirizzo', async ({ page }) => {
  // the default is today, asked on the server from today's midnight (not the seed's rows: a run
  // that crosses midnight has none today)
  const isToday = (response) => response.url().includes('/api/v1/weighings/?') && response.url().includes('occurred_after')
  const today = page.waitForResponse(isToday)
  await page.goto('/weighings')
  await today
  await expect(page.locator('[data-test-subj="weighings-period-today"]')).toHaveAttribute('aria-pressed', 'true')
  const search = page.locator('[data-test-subj="data-table-search"]')
  // the archived partita's weighing is 3 days old: not today (the oldest rows sort last, on a
  // later page: the search finds it or says there is nothing)
  await search.fill('W-arch')
  await expect(page.locator('[data-test-subj="data-table-no-results"]')).toBeVisible()
  await search.fill('')
  const isAll = (response) => response.url().includes('/api/v1/weighings/?') && !response.url().includes('occurred_after')
  const all = page.waitForResponse(isAll)
  await page.locator('[data-test-subj="weighings-period-all"]').click()
  // asked without occurred_after (not its body: the cleared search's debounced request can replace
  // this one, and the body of a replaced request is gone); the row below is the server's answer
  await all
  await expect(page).toHaveURL(/period=all/)
  await search.fill('W-arch')
  await expect(row(page, 'e2e-W-arch')).toHaveCount(1)

  // still "all" after the reload: the list is asked without occurred_after
  const again = page.waitForResponse(isAll)
  await page.reload()
  await again
  await expect(page.locator('[data-test-subj="weighings-period-all"]')).toHaveAttribute('aria-pressed', 'true')
})
