const { test, expect } = require('@playwright/test')

test.describe('Pesata manuale', () => {
  test('la tara automatica conta i cassoni dal lordo e il netto salvato è corretto', async ({ page }) => {
    await page.goto('/weighings')
    await page.locator('[data-test-subj="manual-weighing-open"]').click()
    const flyout = page.getByRole('dialog', { name: 'Inserimento pesata manuale' })

    await flyout.getByRole('combobox').first().fill('Rossi')
    // option names include search-highlight markers, so match on the customer code
    await page.getByRole('listbox').getByRole('option', { name: /C0001/ }).click()
    await flyout.getByLabel('Peso lordo').fill('400')

    // 400 kg with the default 150 kg per crate -> 3 crates x 5.5 kg (audit H10: the UI sent box_count=1)
    await expect(flyout.getByLabel('Tara calcolata')).toHaveValue('16.500')

    const created = page.waitForResponse((resp) => resp.url().includes('/api/v1/weighings/manual/') && resp.request().method() === 'POST')
    await flyout.getByRole('button', { name: 'Registra pesata' }).click()
    const response = await created
    expect(response.status()).toBe(201)
    const body = await response.json()
    expect(Number(body.tare_kg)).toBeCloseTo(16.5)
    expect(Number(body.net_kg)).toBeCloseTo(383.5)
  })
})
