const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')

// Wave G foundations (parere-ondata-g.md §0, with the orchestrator's decisions at the top): the
// three new menu entries with their placeholder pages, by role (WG-Q, WG-F and WG-H fill them
// in); the pomace, the vegetation water and the spreading as tabs of the by-products page, next
// to the pit (WG-S); the four new sections of "Regole amministrative", each holding the panel of
// its package (empty until the package fills it in). The pages are for the staff; the tablet,
// the forklift and the viewer are denied them.
const QUALITY = /^(Qualità|Quality)$/
const EINVOICES = /^(Fatture elettroniche|E-invoices)$/
const HACCP = /^HACCP$/
const BYPRODUCTS = /^(Sottoprodotti|By-products)$/
const ADMIN_POLICIES = /^(Regole amministrative|Administrative rules)$/
const DENIED = /Non hai permesso|You do not have permission/i
// [menu label, path, placeholder] (WG-H filled the HACCP page in and WG-F the e-invoices: their
// roots, haccp-page and einvoice-page, with their titles; haccp.spec.js and einvoices.spec.js
// cover them)
const PAGES = [
  [QUALITY, '/quality', 'quality-placeholder'],
  [EINVOICES, '/einvoices', 'einvoice-page'],
  [HACCP, '/haccp', 'haccp-page'],
]
// [tab id, its name, its content] of the by-products page, after the pit's tabs (WG-S fills them:
// the pomace register, the vegetation water, the spreading, off while no region is set)
const PIT_TABS = ['stock', 'sales', 'products', 'report']
const BYPRODUCT_TABS = [
  ['pomace', /^(Sansa|Pomace)$/, 'pomace-tab'],
  ['vegetation_water', /^(Acque di vegetazione|Vegetation water)$/, 'vegwater-tab'],
  ['spreading', /^(Spandimento|Spreading)$/, 'spreading-off'],
]
const EARLIER_SECTIONS = ['compliance', 'stock', 'credits', 'notifications', 'bottling', 'sian', 'byproducts']
const WAVE_G_SECTIONS = ['quality', 'spreading', 'einvoicing', 'haccp']

async function openByProductTabs(page) {
  await page.goto('/byproducts')
  await expect(page.locator('[data-test-subj="byprod-page"]')).toBeVisible()
  const tabs = page.locator('[data-test-subj^="byprod-tab-"]')
  await expect(tabs.first()).toBeVisible()
  const ids = await tabs.evaluateAll((items) => items.map((item) => item.getAttribute('data-test-subj').replace('byprod-tab-', '')))
  expect(ids).toEqual([...PIT_TABS, ...BYPRODUCT_TABS.map(([id]) => id)])
  for (const [id, name, placeholder] of BYPRODUCT_TABS) {
    const tab = page.locator(`[data-test-subj="byprod-tab-${id}"]`)
    await expect(tab).toHaveText(name)
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await expect(page).toHaveURL(new RegExp(`/byproducts\\?tab=${id}$`))
    await expect(page.locator(`[data-test-subj="${placeholder}"]`)).toBeVisible()
    // the pit's stock is not this tab's, nor its loading or error
    await expect(page.locator('[data-test-subj="byprod-load-error"]')).toHaveCount(0)
  }
  // back to the pit: its own tab, as before
  await page.locator('[data-test-subj="byprod-tab-stock"]').click()
  await expect(page.locator('[data-test-subj="byprod-tab-stock"]')).toHaveAttribute('aria-selected', 'true')
  for (const [, , placeholder] of BYPRODUCT_TABS) await expect(page.locator(`[data-test-subj="${placeholder}"]`)).toHaveCount(0)
}

test.describe('Ondata G: fondamenta', () => {
  test("l'amministratore vede qualità, fatture elettroniche e HACCP nel menu e li apre", async ({ page }) => {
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

    await test.step('The by-products page has pomace, vegetation water and spreading after the pit', async () => {
      await expect(sidebar.getByRole('link', { name: BYPRODUCTS })).toBeVisible()
      await openByProductTabs(page)
    })

    await test.step('The administrative rules gain the four wave G sections, after the earlier ones', async () => {
      await sidebar.getByRole('link', { name: ADMIN_POLICIES }).click()
      await expect(page).toHaveURL(/\/admin_policies$/)
      await expect(page.getByRole('heading', { name: ADMIN_POLICIES, level: 1 })).toBeVisible()
      const tabs = page.locator('[data-test-subj^="admin-policies-tab-"]')
      await expect(tabs).toHaveCount(EARLIER_SECTIONS.length + WAVE_G_SECTIONS.length)
      const ids = await tabs.evaluateAll((items) => items.map((item) => item.getAttribute('data-test-subj').replace('admin-policies-tab-', '')))
      expect(ids).toEqual([...EARLIER_SECTIONS, ...WAVE_G_SECTIONS])
      await expect(page.locator('[data-test-subj="admin-policies-tab-quality"]')).toHaveText(/^(Qualità|Quality)$/)
      await expect(page.locator('[data-test-subj="admin-policies-tab-einvoicing"]')).toHaveText(/^(Fatturazione elettronica|E-invoicing)$/)
      for (const section of WAVE_G_SECTIONS) {
        await page.locator(`[data-test-subj="admin-policies-tab-${section}"]`).click()
        await expect(page.locator(`[data-test-subj="admin-policies-tab-${section}"]`)).toHaveAttribute('aria-selected', 'true')
        await expect(page.locator(`[data-test-subj="admin-policies-panel-${section}"]`)).toBeAttached()
        await expect(page.locator('[data-test-subj="admin-policies-panel-compliance"]')).toHaveCount(0)
      }
      // the by-products section keeps the pit's policy, the pomace panel after it is still empty
      await page.locator('[data-test-subj="admin-policies-tab-byproducts"]').click()
      await expect(page.locator('[data-test-subj="admin-policies-panel-byproducts"] [data-test-subj="policy-byprod-save"]')).toBeVisible()
    })
  })

  test("l'ufficio vede e apre le tre pagine e le schede dei sottoprodotti", async ({ page }) => {
    await loginAs(page, 'office')
    await page.goto('/dashboard')
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')
    await expect(page.locator('[data-test-subj="dashboard-metric-customers"]')).toBeVisible()
    for (const [label, path, placeholder] of PAGES) {
      await expect(sidebar.getByRole('link', { name: label })).toBeVisible()
      await page.goto(path)
      await expect(page.locator(`[data-test-subj="${placeholder}"]`)).toBeVisible()
      await expect(page.locator('body')).not.toContainText(DENIED)
    }
    await openByProductTabs(page)
    // the administrative rules stay the administrators'
    await expect(sidebar.getByRole('link', { name: ADMIN_POLICIES })).toHaveCount(0)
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
      for (const [id, , placeholder] of BYPRODUCT_TABS) {
        await page.goto(`/byproducts?tab=${id}`)
        await expect(page.locator('body')).toContainText(DENIED)
        await expect(page.locator(`[data-test-subj="${placeholder}"]`)).toHaveCount(0)
      }
    })
  }
})
