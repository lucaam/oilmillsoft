const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')

test.describe('Preferenze notifiche', () => {
  test('aprire una pagina non sovrascrive le preferenze salvate sul server', async ({ page }) => {
    // Audit H3: the initial "all types" state was PATCHed before the server values were applied.
    await loginAs(page, 'office')
    const patches = []
    page.on('request', (request) => {
      if (request.method() === 'PATCH' && request.url().includes('/api/v1/me/')) patches.push(request.url())
    })

    await page.goto('/dashboard')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    expect(patches).toEqual([])
  })
})
