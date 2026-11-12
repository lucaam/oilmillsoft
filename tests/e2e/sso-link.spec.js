const { test, expect } = require('@playwright/test')
const { SEED_USERS } = require('./authHelper')
const { authState, ssoLogin } = require('./helpers/sso')

// An SSO identity whose verified email belongs to an existing account is linked only with that
// account's password. Dex's link@oilmill.test (group oilmill-office) has the email of the local
// account e2e.link (seed_e2e, unlinked at every seed, with the seed's password). The tests run
// in this order: the cancel needs e2e.link still unlinked.
const LINK_PASSWORD = SEED_USERS.office.password // every seeded account has the E2E password

test.use({ storageState: { cookies: [], origins: [] } })

test.describe('SSO account link', () => {
  test('senza collegamenti in sospeso la pagina di collegamento riporta alla home', async ({ page }) => {
    const pending = await page.request.get('/api/v1/auth/oidc/pending-link/')
    expect(await pending.json()).toEqual({ pending: false })

    await page.goto('/confirm-oidc-link')
    await expect(page).toHaveURL(/\/(dashboard)?$/)
    await expect(page.locator('[data-test-subj="sso-link-confirm"]')).toHaveCount(0)
  })

  test('annullando il collegamento non si entra e non nasce nessun account', async ({ page }) => {
    await ssoLogin(page, 'link@oilmill.test')
    await expect(page).toHaveURL(/\/confirm-oidc-link$/)

    await page.locator('[data-test-subj="sso-link-cancel"]').click()

    await expect(page.locator('[data-test-subj="login-sso"]')).toBeVisible()
    expect((await authState(page)).authenticated).toBe(false)
    expect(await (await page.request.get('/api/v1/auth/oidc/pending-link/')).json()).toEqual({ pending: false })
  })

  test("un'email verificata di un account esistente si collega solo con la sua password", async ({ page, browser }) => {
    await test.step('the SSO login stops at the link page, logged out', async () => {
      await ssoLogin(page, 'link@oilmill.test')
      await expect(page).toHaveURL(/\/confirm-oidc-link$/)
      await expect(page.locator('[data-test-subj="sso-link-password"]')).toBeVisible()
      // nothing about the existing account before its password
      await expect(page.locator('body')).not.toContainText('e2e.link')
      await expect(page.locator('body')).not.toContainText('link@oilmill.test')
      expect((await authState(page)).authenticated).toBe(false)
    })

    await test.step('a wrong password is refused and the person stays logged out', async () => {
      await page.locator('[data-test-subj="sso-link-password"]').fill('not-the-password')
      await page.locator('[data-test-subj="sso-link-confirm"]').click()
      await expect(page.locator('[data-test-subj="sso-link-error"]')).toContainText(/Password non corretta|Wrong password/)
      expect((await authState(page)).authenticated).toBe(false)
    })

    await test.step('the right password links the account and logs it in, with the groups role', async () => {
      await page.locator('[data-test-subj="sso-link-password"]').fill(LINK_PASSWORD)
      await page.locator('[data-test-subj="sso-link-confirm"]').click()
      await expect(page).toHaveURL(/\/dashboard$/)
      expect((await authState(page)).user).toMatchObject({ username: 'e2e.link', role: 'office' })
    })

    await test.step('the link is stored: the next SSO login goes straight in', async () => {
      const context = await browser.newContext({ storageState: { cookies: [], origins: [] } })
      const other = await context.newPage()
      await ssoLogin(other, 'link@oilmill.test')
      await expect(other).toHaveURL(/\/dashboard$/)
      expect((await authState(other)).user).toMatchObject({ username: 'e2e.link' })
      await context.close()
    })
  })
})
