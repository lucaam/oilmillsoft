const { test, expect } = require('@playwright/test')

// SSO is switched off in this installation (OILMILL_OIDC_ENABLED=false): the link
// confirmation page must not strand the user on an error, but send them home.
test('con SSO spento la pagina di collegamento SSO riporta alla home', async ({ page }) => {
  const pending = await page.request.get('/api/v1/auth/oidc/pending-link/')
  expect(pending.status()).toBe(404)

  await page.goto('/confirm-oidc-link')
  await expect(page).toHaveURL(/\/(dashboard)?$/)
  await expect(page.locator('[data-test-subj="sso-link-confirm"]')).toHaveCount(0)
})
