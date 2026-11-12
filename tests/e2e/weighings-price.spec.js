const { test, expect } = require('@playwright/test')

test.describe('Prezzo delle pesate', () => {
  test('il prezzo al kg aggiorna il totale e resta salvato dopo il reload', async ({ page }) => {
    await page.goto('/weighings')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pesate|Weighings/i)

    // Seed weighing e2e-W5: Giuseppe D'Angelo, validated, 410 kg.
    const row = () => page.locator('[data-test-subj="weighing-row-e2e-W5"]')
    await expect(row()).toHaveCount(1)

    await row().getByRole('spinbutton', { name: 'Prezzo al kg' }).fill('0.25')
    await expect(row().getByRole('spinbutton', { name: 'Totale' })).toHaveValue('102.50')

    const saved = page.waitForResponse((resp) => /\/api\/v1\/weighings\/\d+\/$/.test(resp.url()) && resp.request().method() === 'PATCH')
    await row().getByRole('button', { name: 'Salva' }).click()
    expect((await saved).status()).toBe(200)

    await page.reload()
    await expect(row().getByRole('spinbutton', { name: 'Prezzo al kg' })).toHaveValue('0.25')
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
