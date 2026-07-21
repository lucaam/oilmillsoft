const { test, expect } = require('@playwright/test')
const { login } = require('./authHelper')

test.describe('Public Access And Layout', () => {
  test('public routes are accessible without login and login page hides notifications', async ({ page }) => {
    await page.goto('/public/unlock?ticket_id=4')
    await expect(page.locator('body')).toContainText(/Sblocco nome pubblico|Unlock/i)
    await expect(page.getByRole('button', { name: /Notifiche|Notifications/i })).toHaveCount(0)

    await page.goto('/#/public_queue')
    await expect(page.locator('body')).toContainText(/Avanzamento molitura|queue/i)
    await expect(page.getByRole('button', { name: /Notifiche|Notifications/i })).toHaveCount(0)

    await page.goto('/')
    await expect(page.locator('body')).toContainText(/Accedi con le tue credenziali|login/i)
    await expect(page.getByRole('button', { name: /Notifiche|Notifications/i })).toHaveCount(0)
  })

  test('settings page can scroll vertically', async ({ page }) => {
    await login(page)
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible()

    const scrollData = await page.evaluate(() => {
      const main = document.querySelector('main')
      const before = main.scrollTop
      main.scrollTop = 500
      return {
        before,
        after: main.scrollTop,
        clientHeight: main.clientHeight,
        scrollHeight: main.scrollHeight,
      }
    })

    expect(scrollData.scrollHeight).toBeGreaterThan(scrollData.clientHeight)
    expect(scrollData.after).toBeGreaterThan(scrollData.before)
  })
})