const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')

// Wave F foundations (amministrazione-sian-pacchetti.md §2 F0): the three new menu entries with
// their placeholder pages, by role (ADM-3, ADM-4 and ADM-6 fill them in), and the two new
// sections of "Regole amministrative", each holding the panel of its package (empty until the
// package fills it in). The pages are for the staff; the tablet, the forklift and the viewer
// are denied them.
const BOTTLING = /^(Confezionamento|Bottling)$/
const SIAN_REGISTRY = /^(Registro SIAN|SIAN registry)$/
const BYPRODUCTS = /^(Sottoprodotti|By-products)$/
const ADMIN_POLICIES = /^(Regole amministrative|Administrative rules)$/
const DENIED = /Non hai permesso|You do not have permission/i
// [menu label, path, page]; ADM-3, ADM-4 and ADM-6 filled their pages in (bottling, sian, byproducts specs)
const PAGES = [
  [BOTTLING, '/bottling', 'bottling-page'],
  [SIAN_REGISTRY, '/sian_registry', 'sian-page'], // ADM-4 filled it in: its page (sian.spec.js)
  [BYPRODUCTS, '/byproducts', 'byprod-page'], // ADM-6 filled it in: its page (byproducts.spec.js)
]
const WAVE_E_SECTIONS = ['compliance', 'stock', 'credits', 'notifications']
const WAVE_F_SECTIONS = ['bottling', 'sian', 'byproducts']

test.describe('Ondata F: fondamenta', () => {
  test("l'amministratore vede confezionamento, registro SIAN e sottoprodotti nel menu e li apre", async ({ page }) => {
    await loginAs(page, 'admin')
    await page.goto('/dashboard')
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')

    await test.step('The three entries are in the menu', async () => {
      for (const [label] of PAGES) await expect(sidebar.getByRole('link', { name: label })).toBeVisible()
    })

    await test.step('Each entry opens its placeholder page', async () => {
      for (const [label, path, placeholder] of PAGES) {
        await sidebar.getByRole('link', { name: label }).click()
        await expect(page).toHaveURL(new RegExp(`${path}$`))
        await expect(page.locator(`[data-test-subj="${placeholder}"]`)).toBeVisible()
        await expect(page.locator(`[data-test-subj="${placeholder}"]`).getByRole('heading', { name: label })).toBeVisible()
      }
    })

    await test.step('The administrative rules gain the bottling and SIAN sections, after the wave E ones', async () => {
      await sidebar.getByRole('link', { name: ADMIN_POLICIES }).click()
      await expect(page).toHaveURL(/\/admin_policies$/)
      await expect(page.getByRole('heading', { name: ADMIN_POLICIES, level: 1 })).toBeVisible()
      const tabs = page.locator('[data-test-subj^="admin-policies-tab-"]')
      await expect(tabs.first()).toBeVisible()
      const ids = await tabs.evaluateAll((items) => items.map((item) => item.getAttribute('data-test-subj').replace('admin-policies-tab-', '')))
      // the later waves add theirs after these (wave G: wave-g-scaffold.spec.js)
      expect(ids.slice(0, WAVE_E_SECTIONS.length + WAVE_F_SECTIONS.length)).toEqual([...WAVE_E_SECTIONS, ...WAVE_F_SECTIONS])
      for (const section of WAVE_F_SECTIONS) {
        await page.locator(`[data-test-subj="admin-policies-tab-${section}"]`).click()
        await expect(page.locator(`[data-test-subj="admin-policies-tab-${section}"]`)).toHaveAttribute('aria-selected', 'true')
        await expect(page.locator(`[data-test-subj="admin-policies-panel-${section}"]`)).toBeAttached()
        await expect(page.locator('[data-test-subj="admin-policies-panel-compliance"]')).toHaveCount(0)
      }
    })
  })

  test("l'ufficio vede e apre le tre pagine; la dashboard resta com'era", async ({ page }) => {
    await loginAs(page, 'office')
    await page.goto('/dashboard')
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')
    // the SIAN deadlines slot is mounted for the staff: the dashboard still loads its numbers
    await expect(page.locator('[data-test-subj="dashboard-metric-customers"]')).toBeVisible()
    await expect(page.locator('[data-test-subj="dashboard-period-total"]')).toBeVisible()
    await expect(page.locator('[data-test-subj="dashboard-error"]')).toHaveCount(0)
    for (const [label, path, placeholder] of PAGES) {
      await expect(sidebar.getByRole('link', { name: label })).toBeVisible()
      await page.goto(path)
      await expect(page.locator(`[data-test-subj="${placeholder}"]`)).toBeVisible()
      await expect(page.locator('body')).not.toContainText(DENIED)
    }
  })

  for (const [role, start] of [['tablet', '/queue'], ['forklift', '/tablet_customers'], ['viewer', '/settings']]) {
    test(`${role}: nessuna delle nuove voci, e le pagine gli sono negate`, async ({ page }) => {
      await loginAs(page, role)
      await page.goto(start)
      await expect(page).toHaveURL(new RegExp(`${start}$`))
      for (const [label] of PAGES) await expect(page.getByRole('link', { name: label })).toHaveCount(0)
      for (const [, path, placeholder] of PAGES) {
        await page.goto(path)
        await expect(page.locator('body')).toContainText(DENIED)
        await expect(page.locator(`[data-test-subj="${placeholder}"]`)).toHaveCount(0)
      }
    })
  }
})
