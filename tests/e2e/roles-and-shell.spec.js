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
    const burger = page.locator('[data-test-subj="shell-nav-toggle"]')
    await expect(burger).toHaveAccessibleName(/Open navigation|Apri navigazione/)
    await burger.click()
    await expect(page.getByRole('link', { name: /Dashboard/i })).toBeVisible()
    await expect(burger).toHaveAttribute('aria-expanded', 'true')
  })

  test('role matrix exposes the expected navigation and denies restricted pages', async ({ page }) => {
    const suffix = Date.now().toString().slice(-6)
    // Same matrix as apps/backend/oilmill/permissions.py and apps/web-ui/src/routes.jsx
    const accounts = [
      { username: `role.admin.${suffix}`, password: 'Password123!', role: 'admin', visible: [/Stats/i, /Customers/i, /Weighings/i, /Active Queue/i, /Revenue Today/i, /Settings/i, /^Users$/i], hidden: [/Administration/i, /Debug/i], deniedRoute: '/#/admin' },
      { username: `role.office.${suffix}`, password: 'Password123!', role: 'office', visible: [/Stats/i, /Customers/i, /Active Queue/i, /Revenue Today/i, /Public View/i, /Settings/i], hidden: [/Administration/i, /Debug/i, /^Users$/i], deniedRoute: '/#/users' },
      { username: `role.tablet.${suffix}`, password: 'Password123!', role: 'tablet', visible: [/Active Queue/i, /Tablet View/i, /Public View/i, /Settings/i], hidden: [/Weighings/i, /Stats/i, /Administration/i], deniedRoute: '/#/weighings' },
      { username: `role.forklift.${suffix}`, password: 'Password123!', role: 'forklift', visible: [/Weighings/i, /Tablet View/i], hidden: [/Active Queue/i, /Stats/i, /Administration/i], deniedRoute: '/#/queue' },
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

  test('la vista tablet dei clienti carica davvero i clienti, anche oltre la prima pagina', async ({ page }) => {
    // Security review A3: fetchAll added the API base twice (/api/v1/api/v1/customers/ = 404),
    // so the forklift landing page was empty while the spec only checked its title.
    await loginAs(page, 'forklift')
    await page.goto('/tablet_customers')
    await page.locator('[data-test-subj="tablet-customers-search"]').fill('C0035') // the 35th customer
    await expect(page.locator('tbody tr').filter({ hasText: 'C0035' })).toHaveCount(1)
    await expect(page.locator('tbody tr').filter({ hasText: 'Cliente E2E 35' })).toHaveCount(1)
  })

  test('un utente disattivato non riesce più ad accedere', async ({ page }) => {
    // Audit S4: UserProfile.is_active was never enforced.
    const suffix = Date.now().toString().slice(-6)
    const username = `disabled.${suffix}`
    const created = await createUser(page, { username, password: 'Password123!', first_name: 'Dis', last_name: 'Abled', email: `${username}@example.com`, role: 'office' })

    const csrf = (await page.context().cookies()).find((cookie) => cookie.name === 'csrftoken')?.value
    const disable = await page.request.patch(`/api/v1/users/${created.id}/update-role/`, {
      data: { is_active: false },
      headers: csrf ? { 'X-CSRFToken': csrf } : {},
    })
    expect(disable.ok()).toBeTruthy()

    await logout(page)
    await page.locator('input[name="username"]').fill(username)
    await page.locator('input[name="password"]').fill('Password123!')
    const attempt = page.waitForResponse((resp) => resp.url().includes('/api/v1/auth/login/'))
    await page.locator('button[type="submit"]').click()
    expect((await attempt).status()).not.toBe(200)
    await expect(page.locator('input[name="username"]')).toBeVisible()
  })
})
