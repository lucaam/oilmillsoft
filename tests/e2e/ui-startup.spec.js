// The interface always starts (no white page): a saved preference the app does not know falls back
// to its default, and an error outside the pages shows the root error boundary instead of nothing.
const { test, expect } = require('@playwright/test')

test.describe("Avvio dell'interfaccia", () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('un tema salvato sconosciuto non lascia la pagina bianca: si apre il login, in chiaro', async ({ page }) => {
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    // a value the app never writes made EuiProvider throw outside every boundary
    await page.addInitScript(() => window.localStorage.setItem('oilmill-color-mode', 'system'))
    await page.goto('/')
    await expect(page.locator('[data-test-subj="login-username"]')).toBeVisible()
    await expect(page.locator('[data-test-subj="root-error-boundary"]')).toHaveCount(0)
    expect(await page.evaluate(() => window.localStorage.getItem('oilmill-color-mode'))).toBe('light')
    expect(errors).toEqual([])
  })
})
