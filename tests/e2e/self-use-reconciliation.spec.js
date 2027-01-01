const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')

// Self-use, reconciliation and administrative rules: the three menu entries with their pages,
// by role (the pages themselves are covered by compliance.spec.js and reconciliation.spec.js).
// "Regole amministrative": one tab per policy section, each holding the panel of its package.
const SELF_USE = /^(Autoconsumo|Self-use)$/
const RECONCILIATION = /^(Riconciliazione|Reconciliation)$/
const ADMIN_POLICIES = /^(Regole amministrative|Administrative rules)$/
const DENIED = /Non hai permesso|You do not have permission/i
// the section and the panel its package mounts in the tab (the compliance tab also the thresholds)
const SECTIONS = [
  ['compliance', 'policy-compliance-panel'],
  ['stock', 'policy-stock'],
  ['credits', 'policy-credits'],
  ['notifications', 'policy-notify-panel'],
]

test.describe('Menu e accesso: autoconsumo, riconciliazione e regole amministrative', () => {
  test("l'amministratore vede autoconsumo, riconciliazione e regole amministrative nel menu e li apre", async ({ page }) => {
    await loginAs(page, 'admin')
    await page.goto('/dashboard')
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')

    await test.step('The three entries are in the menu', async () => {
      await expect(sidebar.getByRole('link', { name: SELF_USE })).toBeVisible()
      await expect(sidebar.getByRole('link', { name: RECONCILIATION })).toBeVisible()
      await expect(sidebar.getByRole('link', { name: ADMIN_POLICIES })).toBeVisible()
    })

    await test.step('Self-use and reconciliation open their pages', async () => {
      await sidebar.getByRole('link', { name: SELF_USE }).click()
      await expect(page).toHaveURL(/\/self_use$/)
      await expect(page.getByRole('heading', { name: SELF_USE, level: 1 })).toBeVisible()
      await expect(page.locator('[data-test-subj="selfuse-table"]')).toBeVisible()
      await sidebar.getByRole('link', { name: RECONCILIATION }).click()
      await expect(page).toHaveURL(/\/reconciliation$/)
      await expect(page.getByRole('heading', { name: RECONCILIATION, level: 1 })).toBeVisible()
      await expect(page.locator('[data-test-subj="recon-page"]')).toBeVisible()
    })

    await test.step('The administrative rules have one tab per policy section, with the panel of its package', async () => {
      await sidebar.getByRole('link', { name: ADMIN_POLICIES }).click()
      await expect(page).toHaveURL(/\/admin_policies$/)
      await expect(page.getByRole('heading', { name: ADMIN_POLICIES, level: 1 })).toBeVisible()
      await expect(page.locator('[data-test-subj="admin-policies-tab-compliance"]')).toHaveAttribute('aria-selected', 'true')
      for (const [index, [section, panel]] of SECTIONS.entries()) {
        if (index > 0) await page.locator(`[data-test-subj="admin-policies-tab-${section}"]`).click()
        await expect(page.locator(`[data-test-subj="admin-policies-tab-${section}"]`)).toHaveAttribute('aria-selected', 'true')
        const content = page.locator(`[data-test-subj="admin-policies-panel-${section}"]`)
        // loaded from GET /admin-policy/<section>/: the panel, not its loading or error state
        await expect(content.locator(`[data-test-subj="${panel}"]`)).toBeVisible()
        if (section === 'compliance') await expect(content.locator('[data-test-subj="thresholds-table"]')).toBeVisible()
      }
    })
  })

  test("l'ufficio vede autoconsumo e riconciliazione; le regole amministrative sono degli amministratori", async ({ page }) => {
    await loginAs(page, 'office')
    await page.goto('/dashboard')
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')
    await expect(sidebar.getByRole('link', { name: SELF_USE })).toBeVisible()
    await expect(sidebar.getByRole('link', { name: RECONCILIATION })).toBeVisible()
    await expect(sidebar.getByRole('link', { name: ADMIN_POLICIES })).toHaveCount(0)
    await page.goto('/admin_policies')
    await expect(page.locator('body')).toContainText(DENIED)
  })

  test('il tablet non vede le nuove voci e le pagine gli sono negate', async ({ page }) => {
    await loginAs(page, 'tablet')
    await page.goto('/queue')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/^(Coda|Queue)$/)
    await expect(page.getByRole('link', { name: SELF_USE })).toHaveCount(0)
    await expect(page.getByRole('link', { name: RECONCILIATION })).toHaveCount(0)
    await expect(page.getByRole('link', { name: ADMIN_POLICIES })).toHaveCount(0)
    for (const path of ['/self_use', '/reconciliation', '/admin_policies']) {
      await page.goto(path)
      await expect(page.locator('body')).toContainText(DENIED)
    }
  })
})
