const { test, expect } = require('@playwright/test')

// The rows of fields: a label on two lines does not lower its field below the others of the row,
// and a long choice is not cut (the manual's screenshots, December 2026).
const subj = (page, value) => page.locator(`[data-test-subj="${value}"]`)
const topsOf = (page, subjects) => Promise.all(subjects.map((value) => subj(page, value).evaluate((field) => Math.round(field.getBoundingClientRect().top))))

test.describe('Righe dei moduli', () => {
  test('il documento commerciale tiene i tre importi su una riga, «Pagamento elettronico» compreso', async ({ page }) => {
    await page.goto('/einvoices')
    await subj(page, 'einvoice-rt-open').click()
    await expect(subj(page, 'einvoice-rt-electronic')).toBeVisible()
    const tops = await topsOf(page, ['einvoice-rt-cash', 'einvoice-rt-electronic', 'einvoice-rt-not-collected'])
    expect(new Set(tops).size, `the amounts' tops: ${tops.join(', ')}`).toBe(1)
  })

  test("l'analisi allinea i parametri di una riga anche con un nome su due righe", async ({ page }) => {
    await page.goto('/quality?tab=analyses')
    await subj(page, 'quality-analysis-new').click()
    await expect(subj(page, 'quality-analysis-waxes-c40-c46')).toBeVisible()
    // «Cere C40+C42+C44+C46 (mg/kg)» and its neighbour in the grid
    const tops = await topsOf(page, ['quality-analysis-waxes-c40-c46', 'quality-analysis-polyphenols'])
    expect(tops[0], `the row's tops: ${tops.join(', ')}`).toBe(tops[1])
  })

  test("la vendita di sottoprodotti dà all'articolo tutta la riga", async ({ page }) => {
    await page.goto('/byproducts?tab=sales')
    await subj(page, 'byprod-sale-add').click()
    const article = subj(page, 'byprod-sale-product')
    await expect(article).toBeVisible()
    // its name is long («NOC25 · Nocciolino in sacchi da 25 kg»): half the row cut it
    const { select, body } = await article.evaluate((field) => ({
      select: field.getBoundingClientRect().width,
      body: field.closest('.mantine-Drawer-body').clientWidth,
    }))
    expect(select, `the article ${select} px in a body of ${body} px`).toBeGreaterThan(body * 0.8)
  })
})
