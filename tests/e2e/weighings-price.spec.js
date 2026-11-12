const { test, expect } = require('@playwright/test')

test.describe('Prezzo delle pesate', () => {
  test('il prezzo al kg aggiorna il totale e resta salvato dopo il reload', async ({ page }) => {
    await page.goto('/weighings')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pesate|Weighings/i)

    // Seed weighing e2e-W5: Giuseppe D'Angelo, validated, 410 kg.
    const row = () => page.locator('[data-test-subj="weighing-row-e2e-W5"]')
    await expect(row()).toHaveCount(1)

    await row().locator('[data-test-subj="weighing-price"]').fill('0.25')
    await expect(row().locator('[data-test-subj="weighing-total"]')).toHaveValue('102.50')

    const saved = page.waitForResponse((resp) => /\/api\/v1\/weighings\/\d+\/$/.test(resp.url()) && resp.request().method() === 'PATCH')
    await row().locator('[data-test-subj="weighing-price-save"]').click()
    const response = await saved
    expect(response.status()).toBe(200)
    expect(response.request().postDataJSON().applied_price_per_kg).toBe('0.25') // euros as a string

    await page.reload()
    await expect(row().locator('[data-test-subj="weighing-price"]')).toHaveValue('0.25')
  })

  test('un totale digitato salva il prezzo al kg con 4 decimali, senza arrotondarlo ai centesimi', async ({ page }) => {
    // 55.35 EUR on 410 kg is 0.135 EUR/kg (13.50 EUR per quintal); with 2 decimals it was
    // saved as 0.14, i.e. 57.40 EUR.
    await page.goto('/weighings')
    const row = () => page.locator('[data-test-subj="weighing-row-e2e-W5"]')
    await expect(row()).toHaveCount(1)

    await row().locator('[data-test-subj="weighing-total"]').fill('55.35')
    await expect(row().locator('[data-test-subj="weighing-price"]')).toHaveValue('0.135')

    const saved = page.waitForResponse((resp) => /\/api\/v1\/weighings\/\d+\/$/.test(resp.url()) && resp.request().method() === 'PATCH')
    await row().locator('[data-test-subj="weighing-price-save"]').click()
    const response = await saved
    expect(response.status()).toBe(200)
    expect(response.request().postDataJSON().applied_price_per_kg).toBe('0.135')
    expect((await response.json()).applied_price_per_kg).toBe('0.1350')

    await page.reload()
    await expect(row().locator('[data-test-subj="weighing-price"]')).toHaveValue('0.135')
    await expect(row().locator('[data-test-subj="weighing-total"]')).toHaveValue('55.35')
  })

  test('l\'ufficio rigenera il link pubblico (QR) di una pesata', async ({ page }) => {
    // Security review: anyone can read the TV's QR tokens and burn a link's unlock attempts;
    // the office gives the customer a fresh link from here.
    const tokenOf = async () => (await (await page.request.get('/api/v1/public-queue/')).json()).queue.find((item) => item.queue_number === 1).public_token
    const before = await tokenOf()

    await page.goto('/weighings')
    const row = page.locator('[data-test-subj="weighing-row-e2e-W5"]')
    await row.locator('[data-test-subj="euiCollapsedItemActionsButton"]').click()
    await page.getByRole('menuitem', { name: /Rigenera link pubblico|Reissue public link/ }).click()
    await expect(page.locator('body')).toContainText(/Link pubblico rigenerato|Public link reissued/)

    const after = await tokenOf()
    expect(after).toBeTruthy()
    expect(after).not.toBe(before)
  })
})


test('la ricerca delle pesate interroga anche il server (non solo le ultime 50)', async ({ page }) => {
  await page.goto('/weighings')
  await expect(page.locator('[data-test-subj="weighing-row-e2e-W5"]')).toHaveCount(1)
  const searched = page.waitForRequest((request) => /\/api\/v1\/weighings\/\?search=Angelo/.test(request.url()))
  await page.locator('[data-test-subj="data-table-search"]').fill('Angelo')
  await page.locator('[data-test-subj="data-table-search"]').press('Enter')
  await searched
  await expect(page.locator('[data-test-subj="weighing-row-e2e-W5"]')).toHaveCount(1) // Giuseppe D'Angelo
})
