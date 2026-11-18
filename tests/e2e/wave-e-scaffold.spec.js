const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')

// Wave E foundations (amministrazione-sian-pacchetti.md §2 E0): the three new menu entries with
// their placeholder pages, by role. "Regole amministrative" is complete: one tab per policy
// section, each holding the panel of its package (empty until the package fills it in).
const SELF_USE = /^(Autoconsumo|Self-use)$/
const RECONCILIATION = /^(Riconciliazione|Reconciliation)$/
const ADMIN_POLICIES = /^(Regole amministrative|Administrative rules)$/
const DENIED = /Non hai permesso|You do not have permission/i
const SECTIONS = ['compliance', 'stock', 'credits', 'notifications']

test.describe('Ondata E: fondamenta', () => {
  test("l'amministratore vede autoconsumo, riconciliazione e regole amministrative nel menu e li apre", async ({ page }) => {
    await loginAs(page, 'admin')
    await page.goto('/dashboard')
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')

    await test.step('The three entries are in the menu', async () => {
      await expect(sidebar.getByRole('link', { name: SELF_USE })).toBeVisible()
      await expect(sidebar.getByRole('link', { name: RECONCILIATION })).toBeVisible()
      await expect(sidebar.getByRole('link', { name: ADMIN_POLICIES })).toBeVisible()
    })

    await test.step('Self-use and reconciliation open their placeholder pages', async () => {
      await sidebar.getByRole('link', { name: SELF_USE }).click()
      await expect(page).toHaveURL(/\/self_use$/)
      await expect(page.getByRole('heading', { name: SELF_USE })).toBeVisible()
      await expect(page.locator('[data-test-subj="selfuse-placeholder"]')).toBeVisible()
      await sidebar.getByRole('link', { name: RECONCILIATION }).click()
      await expect(page).toHaveURL(/\/reconciliation$/)
      await expect(page.getByRole('heading', { name: RECONCILIATION })).toBeVisible()
      await expect(page.locator('[data-test-subj="recon-placeholder"]')).toBeVisible()
    })

    await test.step('The administrative rules have one tab per policy section', async () => {
      await sidebar.getByRole('link', { name: ADMIN_POLICIES }).click()
      await expect(page).toHaveURL(/\/admin_policies$/)
      await expect(page.getByRole('heading', { name: ADMIN_POLICIES, level: 1 })).toBeVisible()
      await expect(page.locator('[data-test-subj="admin-policies-tab-compliance"]')).toHaveAttribute('aria-selected', 'true')
      await expect(page.locator('[data-test-subj="admin-policies-panel-compliance"]')).toBeAttached()
      for (const section of SECTIONS.slice(1)) {
        await page.locator(`[data-test-subj="admin-policies-tab-${section}"]`).click()
        await expect(page.locator(`[data-test-subj="admin-policies-tab-${section}"]`)).toHaveAttribute('aria-selected', 'true')
        await expect(page.locator(`[data-test-subj="admin-policies-panel-${section}"]`)).toBeAttached()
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
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Coda Attiva|Active Queue/i)
    await expect(page.getByRole('link', { name: SELF_USE })).toHaveCount(0)
    await expect(page.getByRole('link', { name: RECONCILIATION })).toHaveCount(0)
    await expect(page.getByRole('link', { name: ADMIN_POLICIES })).toHaveCount(0)
    for (const path of ['/self_use', '/reconciliation', '/admin_policies']) {
      await page.goto(path)
      await expect(page.locator('body')).toContainText(DENIED)
    }
  })
})
