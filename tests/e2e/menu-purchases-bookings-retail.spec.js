const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')

// Wave H foundations (parere-ondata-h.md §0, with the orchestrator's decisions at the top): the five
// new menu entries with their placeholder pages, by role (WH-P, WH-C, WH-B, WH-E and WH-R fill them
// in), each in its menu section after the entry it relates to; the five new sections of "Regole amministrative",
// each holding the panel of its package (empty until the package fills it in). The plant section
// (WH-I, optional) stays hidden until WH-I. The pages are for the staff; the bookings for the
// tablet too; the forklift and the viewer are denied them all.
// each test loads five to seven pages afresh (the products and bookings pages read their data): the
// default 30 s was at its edge on a loaded machine
test.describe.configure({ timeout: 90_000 })

const ADMIN_POLICIES = /^(Regole amministrative|Administrative rules)$/
const DENIED = /Non hai permesso|You do not have permission/i
const PURCHASES = /^(Acquisti|Purchases)$/
const COOPERATIVE = /^(Soci|Members)$/
const BOOKINGS = /^(Prenotazioni|Bookings)$/
const PRODUCTS = /^(Prodotto finito|Finished products)$/
const RETAIL = /^(Banco|Counter)$/
// [menu label, path, placeholder, the entry it follows in its menu section]: one line each, as
// each package replaces its own placeholder with the root of its page
const PAGES = [
  // WH-P, WH-C, WH-E and WH-B filled their pages in (purchases.spec.js, cooperative.spec.js, products.spec.js,
  // bookings.spec.js): their roots
  [PURCHASES, '/purchases', 'purchases-page', /^(Autoconsumo|Self-use)$/],
  [COOPERATIVE, '/cooperative', 'cooperative-page', PURCHASES],
  [PRODUCTS, '/products', 'products-page', /^(Confezionamento|Bottling)$/],
  [BOOKINGS, '/bookings', 'bookings-page', /^(Coda|Queue)$/],
  // WH-R filled the counter in (retail.spec.js): its root, with the page title
  [RETAIL, '/retail', 'retail-page', /^(Fatture elettroniche|E-invoices)$/],
]
const BOOKINGS_PAGE = PAGES.find(([label]) => label === BOOKINGS)
const STAFF_ONLY_PAGES = PAGES.filter(([label]) => label !== BOOKINGS)
const EARLIER_SECTIONS = [
  'compliance', 'stock', 'credits', 'notifications', 'bottling', 'sian', 'byproducts', 'quality', 'spreading', 'einvoicing', 'haccp',
]
// [section, its tab's name]
const WAVE_H_SECTIONS = [
  ['own_account', /^(Conto proprio|Own account)$/],
  ['cooperative', /^(Cooperativa|Cooperative)$/],
  ['booking', /^(Prenotazioni|Bookings)$/],
  ['labels', /^(Etichette|Labels)$/],
  ['retail', /^(Banco|Counter)$/],
]
const TOUCH_TABLET = { viewport: { width: 1280, height: 800 }, hasTouch: true }

async function expectPlaceholder(page, path, placeholder, label) {
  await expect(page).toHaveURL(new RegExp(`${path}$`))
  await expect(page.locator(`[data-test-subj="${placeholder}"]`)).toBeVisible()
  await expect(page.locator(`[data-test-subj="${placeholder}"]`).getByRole('heading', { name: label })).toBeVisible()
  await expect(page.locator('body')).not.toContainText(DENIED)
}

async function expectDenied(page, path, placeholder) {
  await page.goto(path)
  await expect(page.locator('body')).toContainText(DENIED)
  await expect(page.locator(`[data-test-subj="${placeholder}"]`)).toHaveCount(0)
}

// measured until it holds (as responsive.spec.js): a layout switch can replace the element
async function expectTouchTarget(locator, what) {
  await expect(locator, what).toBeInViewport()
  await expect.poll(async () => {
    const box = await locator.boundingBox()
    return box ? Math.min(box.height, box.width) : 0
  }, { message: `${what}: at least 48×48 px` }).toBeGreaterThanOrEqual(48)
}

test.describe('Ondata H: fondamenta', () => {
  test("l'amministratore vede le cinque voci, ognuna al suo posto, e le cinque sezioni delle regole", async ({ page }) => {
    await loginAs(page, 'admin')
    await page.goto('/dashboard')
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')

    await test.step('The five entries are in the menu, each after the entry it relates to', async () => {
      for (const [label] of PAGES) await expect(sidebar.getByRole('link', { name: label })).toBeVisible()
      const names = (await sidebar.getByRole('link').allTextContents()).map((name) => name.trim())
      const at = (label) => names.findIndex((name) => label.test(name))
      for (const [label, , , previous] of PAGES) {
        expect(at(previous), `${previous} is in the menu`).toBeGreaterThanOrEqual(0)
        expect(at(label), `${label} right after ${previous}`).toBe(at(previous) + 1)
      }
    })

    await test.step('Each entry opens its placeholder page', async () => {
      for (const [label, path, placeholder] of PAGES) {
        await sidebar.getByRole('link', { name: label }).click()
        await expectPlaceholder(page, path, placeholder, label)
      }
    })

    await test.step('The administrative rules gain the five wave H sections, after the earlier ones', async () => {
      await sidebar.getByRole('link', { name: ADMIN_POLICIES }).click()
      await expect(page).toHaveURL(/\/admin_policies$/)
      await expect(page.getByRole('heading', { name: ADMIN_POLICIES, level: 1 })).toBeVisible()
      const tabs = page.locator('[data-test-subj^="admin-policies-tab-"]')
      await expect(tabs.first()).toBeVisible()
      const ids = await tabs.evaluateAll((items) => items.map((item) => item.getAttribute('data-test-subj').replace('admin-policies-tab-', '')))
      expect(ids).toEqual([...EARLIER_SECTIONS, ...WAVE_H_SECTIONS.map(([id]) => id)])
      // the plant section (WH-I, optional) is not there yet
      await expect(page.locator('[data-test-subj="admin-policies-tab-plant"]')).toHaveCount(0)
      for (const [section, name] of WAVE_H_SECTIONS) {
        const tab = page.locator(`[data-test-subj="admin-policies-tab-${section}"]`)
        await expect(tab).toHaveText(name)
        await tab.click()
        await expect(tab).toHaveAttribute('aria-selected', 'true')
        await expect(page.locator(`[data-test-subj="admin-policies-panel-${section}"]`)).toBeAttached()
        await expect(page.locator('[data-test-subj="admin-policies-panel-compliance"]')).toHaveCount(0)
      }
      // an earlier section still opens its own panel
      await page.locator('[data-test-subj="admin-policies-tab-haccp"]').click()
      await expect(page.locator('[data-test-subj="admin-policies-panel-haccp"] [data-test-subj="policy-haccp-save"]')).toBeVisible()
    })
  })

  test("l'ufficio vede e apre le cinque pagine; le regole amministrative non sono sue", async ({ page }) => {
    await loginAs(page, 'office')
    await page.goto('/dashboard')
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')
    await expect(page.locator('[data-test-subj="dashboard-metric-customers"]')).toBeVisible()
    for (const [label, path, placeholder] of PAGES) {
      await expect(sidebar.getByRole('link', { name: label })).toBeVisible()
      await page.goto(path)
      await expectPlaceholder(page, path, placeholder, label)
    }
    await page.goto('/dashboard')
    await expect(sidebar.getByRole('link', { name: ADMIN_POLICIES })).toHaveCount(0)
    await page.goto('/admin_policies')
    await expect(page.locator('body')).toContainText(DENIED)
    for (const [section] of WAVE_H_SECTIONS) await expect(page.locator(`[data-test-subj="admin-policies-tab-${section}"]`)).toHaveCount(0)
  })

  test('tablet: delle nuove voci solo le prenotazioni, le altre pagine gli sono negate', async ({ page }) => {
    await loginAs(page, 'tablet')
    await page.goto('/queue')
    await expect(page).toHaveURL(/\/queue$/)
    const [label, path, placeholder] = BOOKINGS_PAGE
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')
    await expect(sidebar.getByRole('link', { name: label })).toBeVisible()
    for (const [other] of STAFF_ONLY_PAGES) await expect(page.getByRole('link', { name: other })).toHaveCount(0)
    await sidebar.getByRole('link', { name: label }).click()
    await expectPlaceholder(page, path, placeholder, label)
    for (const [, otherPath, otherPlaceholder] of STAFF_ONLY_PAGES) await expectDenied(page, otherPath, otherPlaceholder)
    await expectDenied(page, '/admin_policies', 'admin-policies-tab-own_account')
  })

  for (const [role, start] of [['forklift', '/tablet_customers'], ['viewer', '/settings']]) {
    test(`${role}: nessuna delle nuove voci, e le pagine gli sono negate`, async ({ page }) => {
      await loginAs(page, role)
      await page.goto(start)
      await expect(page).toHaveURL(new RegExp(`${start}$`))
      for (const [label] of PAGES) await expect(page.getByRole('link', { name: label })).toHaveCount(0)
      for (const [, path, placeholder] of PAGES) await expectDenied(page, path, placeholder)
    })
  }
})

test.describe('Ondata H: prenotazioni sul tablet @tablet', () => {
  test.use(TOUCH_TABLET)

  test('@tablet la voce delle prenotazioni è un bersaglio da 48 px e apre la sua pagina', async ({ page }) => {
    await loginAs(page, 'tablet')
    await page.goto('/queue')
    await expect(page).toHaveURL(/\/queue$/)
    await page.locator('[data-test-subj="shell-sidebar-toggle"]').tap()
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')
    await expect(sidebar).toBeVisible()
    const entry = sidebar.locator('[data-test-subj="shell-nav-item-bookings"]')
    await expectTouchTarget(entry, 'bookings entry')
    for (const id of ['purchases', 'cooperative', 'products', 'retail']) {
      await expect(page.locator(`[data-test-subj="shell-nav-item-${id}"]`)).toHaveCount(0)
    }
    await entry.tap()
    const [label, path, placeholder] = BOOKINGS_PAGE
    await expectPlaceholder(page, path, placeholder, label)
  })
})
