const { test, expect } = require('@playwright/test')
const { login, logout, createUser } = require('./authHelper')

async function expectNavVisible(page, labels) {
  for (const label of labels) {
    await expect(page.getByRole('button', { name: label })).toBeVisible()
  }
}

async function expectNavHidden(page, labels) {
  for (const label of labels) {
    await expect(page.getByRole('button', { name: label })).toHaveCount(0)
  }
}

test.describe('Roles and responsive shell', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test('desktop uses sidebar and mobile uses topbar burger menu', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.goto('/#/dashboard')
    await expect(page.locator('aside.app-sidebar')).toBeVisible()
    await expect(page.locator('header.app-topbar')).toHaveCount(0)

    await page.setViewportSize({ width: 430, height: 932 })
    await page.goto('/#/dashboard')
    await expect(page.locator('header.app-topbar')).toBeVisible()
    await expect(page.locator('aside.app-sidebar')).toHaveCount(0)
    await page.getByRole('button', { name: /toggle navigation menu/i }).click()
    await expect(page.getByRole('button', { name: /Dashboard/i })).toBeVisible()
  })

  test('role matrix exposes the expected navigation and denies restricted pages', async ({ page }) => {
    const suffix = Date.now().toString().slice(-6)
    const accounts = [
      { username: `role.admin.${suffix}`, password: 'Password123!', role: 'admin', visible: [/Customers/i, /Weighings/i, /Active Queue/i, /Settings/i], hidden: [/Administration|Debug|Users/i], deniedRoute: '/#/admin' },
      { username: `role.office.${suffix}`, password: 'Password123!', role: 'office', visible: [/Stats/i, /Customers/i, /Revenue Today/i], hidden: [/Settings|Administration|Debug|Users|Active Queue|Public View/i], deniedRoute: '/#/settings' },
      { username: `role.tablet.${suffix}`, password: 'Password123!', role: 'tablet', visible: [/Active Queue/i, /Tablet View/i, /Public View/i], hidden: [/Weighings|Stats|Settings|Administration/i], deniedRoute: '/#/weighings' },
      { username: `role.forklift.${suffix}`, password: 'Password123!', role: 'forklift', visible: [/Weighings/i, /Tablet View/i], hidden: [/Active Queue|Stats|Settings|Administration|Public View/i], deniedRoute: '/#/queue' },
    ]

    for (const account of accounts) {
      await createUser(page, {
        username: account.username,
        password: account.password,
        first_name: 'Role',
        last_name: account.role,
        email: `${account.username}@example.com`,
        role: account.role,
      })
    }

    for (const account of accounts) {
      await logout(page)
      await login(page, account.username, account.password)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto('/#/dashboard')
      await expectNavVisible(page, account.visible)
      await expectNavHidden(page, account.hidden)
      await page.goto(account.deniedRoute)
      await expect(page.locator('body')).toContainText(/Non hai permesso|You do not have permission/i)
    }
  })
})
