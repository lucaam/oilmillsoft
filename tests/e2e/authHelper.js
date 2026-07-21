const { expect } = require('@playwright/test')

async function login(page, username = 'admin', password = 'admin123') {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('input[name="username"]', { timeout: 15000 }).catch(() => null)

  const loginForm = page.locator('input[name="username"]')
  if (await loginForm.count() === 0) {
    return
  }

  await page.fill('input[name="username"]', username)
  await page.fill('input[name="password"]', password)

  await Promise.all([
    page.waitForResponse((resp) => resp.url().includes('/api/v1/auth/login/') && resp.status() === 200, { timeout: 15000 }),
    page.click('button[type="submit"]'),
  ])

  await page.waitForResponse((resp) => resp.url().includes('/api/v1/auth/state/') && resp.status() === 200).catch(() => null)

  await page.waitForFunction(
    () => !document.body.innerText.includes('OilMill Admin Panel'),
    { timeout: 15000 }
  ).catch(() => null)

  if (await page.locator('input[name="username"]').count() > 0) {
    await page.reload({ waitUntil: 'domcontentloaded' })
  }
}

module.exports = { login }
