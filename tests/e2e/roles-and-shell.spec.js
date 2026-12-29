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
    // J1 of fase-2-ux-offline.md §4.2; the undo stays in the header in both
    const undoButton = page.locator('[data-test-subj="undo-button"]')
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.goto('/#/dashboard')
    await expect(page.locator('[data-test-subj="shell-nav"]')).toBeVisible()
    await expect(page.getByRole('link', { name: /Dashboard/i })).toBeVisible()
    await expect(undoButton).toBeInViewport()

    await page.setViewportSize({ width: 430, height: 932 })
    await page.goto('/#/dashboard')
    await expect(page.getByRole('link', { name: /Dashboard/i })).toHaveCount(0)
    await expect(page.locator('[data-test-subj="app-sidebar"]')).toHaveCount(0)
    await expect(undoButton).toBeInViewport() // without opening the menu
    const burger = page.locator('[data-test-subj="shell-nav-toggle"]')
    await expect(burger).toHaveAccessibleName(/Open navigation|Apri navigazione/)
    await burger.click()
    await expect(page.getByRole('link', { name: /Dashboard/i })).toBeVisible()
    await expect(burger).toHaveAttribute('aria-expanded', 'true')
    await page.locator('[data-test-subj="shell-nav"]').getByRole('link', { name: /^Customers$|^Clienti$/ }).click()
    await expect(page).toHaveURL(/\/customers$/)
    await expect(burger).toHaveAttribute('aria-expanded', 'false') // the menu closes on navigation
  })

  // A5 of fase-2-ux-offline.md §4.2, one test per role: four users and four logins in a single
  // test ran out of the 30 s budget on a loaded machine. Each user is created through the API
  // (as the project's superuser) and logs in once through the UI.
  // Same matrix as apps/backend/oilmill/permissions.py and apps/web-ui/src/routes.jsx
  const ROLE_MATRIX = [
    { role: 'admin', visible: [/Stats/i, /Customers/i, /Weighings/i, /^Queue$/i, /Today's revenue/i, /Settings/i, /^Users$/i], hidden: [/Administration/i, /Debug/i], deniedRoute: '/#/admin' },
    { role: 'office', visible: [/Stats/i, /Customers/i, /^Queue$/i, /Today's revenue/i, /Public View/i, /Settings/i], hidden: [/Administration/i, /Debug/i, /^Users$/i], deniedRoute: '/#/users' },
    { role: 'tablet', visible: [/^Queue$/i, /Tablet View/i, /Public View/i, /Settings/i], hidden: [/Weighings/i, /Stats/i, /Administration/i], deniedRoute: '/#/weighings' },
    // the forklift's landing page (and the dashboard's redirect) is the fullscreen tablet view, whose
    // links sit in a closed key pad: the shell's navigation is read from a page with the shell
    { role: 'forklift', start: '/#/weighings', visible: [/Weighings/i, /Tablet View/i], hidden: [/^Queue$/i, /Stats/i, /Administration/i], deniedRoute: '/#/queue' },
  ]

  for (const account of ROLE_MATRIX) {
    test(`role matrix exposes the expected navigation and denies restricted pages: ${account.role}`, async ({ page }) => {
      const username = `role.${account.role}.${Date.now().toString().slice(-6)}`
      const password = 'Password123!'
      await createUser(page, {
        username,
        password,
        first_name: 'Role',
        last_name: account.role,
        email: `${username}@example.com`,
        role: account.role,
      })

      await login(page, username, password)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(account.start ?? '/#/dashboard')
      if (account.start) await expect(page).toHaveURL(new RegExp(`${account.start.slice(2)}$`))
      await expect(page.locator('[data-test-subj="shell-nav"]')).toBeVisible()
      await expectNavVisible(page, account.visible)
      await expectNavHidden(page, account.hidden)
      await page.goto(account.deniedRoute)
      await expect(page.locator('body')).toContainText(/Non hai permesso|You do not have permission/i)
    })
  }

  test('il mulettista dalla vista a schermo intero raggiunge le pesate ed esce', async ({ page }) => {
    // Audit H11: the forklift landing page (fullscreen) had no navigation and no logout.
    await loginAs(page, 'forklift')
    await page.goto('/')
    await expect(page).toHaveURL(/\/tablet_customers/)

    // the menu is a key pad of large tiles; the undo is in the header, outside the menu
    await expect(page.locator('[data-test-subj="undo-button"]')).toBeInViewport()
    await page.locator('[data-test-subj="fullscreen-nav-menu"]').click()
    const keypad = page.locator('[data-test-subj="fullscreen-nav-keypad"]')
    await expect(keypad).toBeVisible()
    await expect(keypad.locator('[data-test-subj="fullscreen-nav-queue"]')).toHaveCount(0) // not the forklift's
    await keypad.locator('[data-test-subj="fullscreen-nav-weighings"]').click()
    await expect(page).toHaveURL(/\/weighings/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pesate|Weighings/i)

    await page.goto('/tablet_customers')
    await page.locator('[data-test-subj="fullscreen-logout"]').click()
    await expect(page.locator('input[name="username"]')).toBeVisible()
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
