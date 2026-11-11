const { test, expect } = require('@playwright/test')
const { login, loginAs, logout, createUser } = require('./authHelper')

async function expectNavVisible(page, labels) {
  for (const label of labels) {
    await expect(page.getByRole('link', { name: label })).toBeVisible()
  }
}

async function expectNavHidden(page, labels) {
  for (const label of labels) {
    await expect(page.getByRole('link', { name: label })).toHaveCount(0)
  }
}

test.describe('Roles and responsive shell', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test('desktop uses sidebar and mobile uses topbar burger menu', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.goto('/#/dashboard')
    await expect(page.locator('nav.euiSideNav')).toBeVisible()
    await expect(page.getByRole('link', { name: /Dashboard/i })).toBeVisible()

    await page.setViewportSize({ width: 430, height: 932 })
    await page.goto('/#/dashboard')
    await expect(page.getByRole('link', { name: /Dashboard/i })).toHaveCount(0)
    await page.getByRole('button', { name: /open navigation/i }).click()
    await expect(page.getByRole('link', { name: /Dashboard/i })).toBeVisible()
  })

  test('role matrix exposes the expected navigation and denies restricted pages', async ({ page }) => {
    const suffix = Date.now().toString().slice(-6)
    const accounts = [
      { username: `role.admin.${suffix}`, password: 'Password123!', role: 'admin', visible: [/Customers/i, /Weighings/i, /Active Queue/i, /Settings/i, /^Users$/i], hidden: [/Administration/i, /Debug/i], deniedRoute: '/#/admin' },
      { username: `role.office.${suffix}`, password: 'Password123!', role: 'office', visible: [/Stats/i, /Customers/i, /Revenue Today/i, /Settings/i], hidden: [/Administration/i, /Debug/i, /^Users$/i, /Active Queue/i, /Public View/i], deniedRoute: '/#/queue' },
      { username: `role.tablet.${suffix}`, password: 'Password123!', role: 'tablet', visible: [/Active Queue/i, /Tablet View/i, /Public View/i], hidden: [/Weighings/i, /Stats/i, /Settings/i, /Administration/i], deniedRoute: '/#/weighings' },
      { username: `role.forklift.${suffix}`, password: 'Password123!', role: 'forklift', visible: [/Weighings/i, /Tablet View/i], hidden: [/Active Queue/i, /Stats/i, /Settings/i, /Administration/i, /Public View/i], deniedRoute: '/#/queue' },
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

  test('il mulettista dalla vista a schermo intero raggiunge le pesate ed esce', async ({ page }) => {
    // Audit H11: the forklift landing page (fullscreen) had no navigation and no logout.
    await loginAs(page, 'forklift')
    await page.goto('/')
    await expect(page).toHaveURL(/\/tablet_customers/)

    await page.locator('[data-test-subj="fullscreen-nav-menu"]').click()
    await page.locator('[data-test-subj="fullscreen-nav-weighings"]').click()
    await expect(page).toHaveURL(/\/weighings/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pesate|Weighings/i)

    await page.goto('/tablet_customers')
    await page.locator('[data-test-subj="fullscreen-logout"]').click()
    await expect(page.locator('input[name="username"]')).toBeVisible()
  })
})
