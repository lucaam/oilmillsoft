// The creation of a DOP lot from a certified tank (docs/piano-ripresa.md §6, Confezionamento).
//
// The existing spec products.spec.js WH-E-3 proves a non-certified tank hides the DOP origins
// (codes 12-14) from the origin selector.  This spec proves the complementary case:
//   WH-DOP-1 — a tank whose oil was bought with a DOP certification gets no origin selector at
//     all in MillLotFlyout (originField = false when certified); the resulting lot carries the
//     DOP origin code and certification; the liters produced are read from the API response.
//   WH-DOP-2 — a bulk_kg above the tank's balance is refused by the server with 409
//     negative_balance, and the flyout shows its error notice.
//
// Data setup is done here through the API (never in seeding.py, which is shared):
//   - a new tank (bottlingApi.createTank),
//   - a DOP oil purchase from a supplier (POST /purchases/oil-purchases/ with certification:'dop'),
//     which writes origin_keys = [(false,'dop','Terra di Bari')] on the TankMovement so that
//     tankCertification() in the UI returns { certification: 'dop', name: 'Terra di Bari' }.

const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { api } = require('./helpers/api')
const { bottlingApi } = require('./helpers/bottling')

test.describe.configure({ timeout: 120_000 })

// A day in the mill's time zone (Europe/Rome), formatted YYYY-MM-DD.
const millDay = (offset = 0) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' })
    .format(new Date(Date.now() + offset * 86_400_000))

async function ok(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

// A new mill tank holding `kg` of DOP-certified oil.  The purchase sets origin_keys on the
// TankMovement so the UI's tankCertification() sees { certification: 'dop', name: 'Terra di Bari' }.
async function dopMillTank(b, kg = '200.00') {
  const tank = await b.createTank()
  const supplier = await b.customer()
  const stamp = Date.now().toString().slice(-6)
  await ok(
    await b.client.post('/purchases/oil-purchases/', {
      source: 'supplier',
      supplier_id: supplier.id,
      tank_id: tank.id,
      kg,
      category: 'evo',
      certification: 'dop',
      certification_name: 'Terra di Bari',
      ddt_number: `DDT-DOP-${stamp}`,
      ddt_date: millDay(),
    }),
    `DOP purchase into tank ${tank.id}`,
  )
  return tank
}

test.describe('DOP lot', () => {
  test('WH-DOP-1: a DOP tank hides the origin selector; the lot has a DOP origin and certification', async ({ page }) => {
    // --- API setup ---
    const admin = await apiAs('admin')
    let tank
    try {
      tank = await dopMillTank(bottlingApi(admin.request), '200.00')
    } finally {
      await admin.dispose()
    }

    // --- UI ---
    await loginAs(page, 'office')
    await page.goto('/products?tab=stock')

    await test.step('open the mill lot flyout', async () => {
      await page.getByTestId('fg-lot-new').click()
      await expect(page.getByTestId('mill-lot-flyout')).toBeVisible()
    })

    await test.step('select the DOP tank: the origin selector must not appear', async () => {
      const flyout = page.getByTestId('mill-lot-flyout')
      // wait for the tank to arrive in the dropdown before selecting it
      await expect(flyout.locator(`[data-test-subj="mill-lot-tank"] option[value="${tank.id}"]`))
        .toBeAttached()
      await flyout.getByTestId('mill-lot-tank').selectOption(String(tank.id))
      // DOP tank: certified → originField = false → no origin selector rendered
      await expect(flyout.getByTestId('mill-lot-origin')).toHaveCount(0)
    })

    let lot
    await test.step('fill the form and save the lot', async () => {
      const flyout = page.getByTestId('mill-lot-flyout')
      await flyout.getByTestId('mill-lot-kg').fill('82.44')
      // BOT075: 0.75 L capacity × 120 units = 90.00 L
      await flyout.getByTestId('mill-lot-units-BOT075').fill('120')
      await expect(flyout.getByTestId('mill-lot-liters')).toContainText(/90[.,]00 L/)

      const sent = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          response.url().endsWith('/api/v1/finished-goods/lots/'),
      )
      await flyout.getByTestId('mill-lot-save').click()
      const answer = await sent
      expect(answer.status(), await answer.text()).toBe(201)

      const body = await answer.json()
      lot = body.lot_code
      // The lot has a DOP origin code (13 = "atto a divenire DOP/IGP" without an active C9,
      // 12 = certified DOP with an active C9).  Either is a DOP origin.
      expect(['12', '13', '14'], `origin_code ${body.run.origin_code}`).toContain(body.run.origin_code)
      expect(body.run.certification).toBe('dop')
      expect(body.run.certification_name).toBe('Terra di Bari')
      // 120 × BOT075 (0.75 L) = 90.00 L removed from the tank
      expect(body.run.liters_obtained).toBe('90.00')

      // no warnings → the flyout closes automatically
      await expect(page.getByTestId('mill-lot-flyout')).toHaveCount(0)
    })

    await test.step('the lot appears in the stock table with 120 of 120 bottles', async () => {
      await expect(page.getByTestId(`fg-lot-row-${lot}`)).toBeVisible()
      await expect(page.getByTestId(`fg-lot-stock-${lot}-BOT075`)).toContainText(/120 (di|of) 120/)
    })

    await test.step('the tank lost exactly the bulk_kg entered', async () => {
      // 200.00 kg bought − 82.44 kg bottled = 117.56 kg remaining in the tank (office can read it)
      const tankNow = await api(page).getJson(`/storage-tanks/${tank.id}/`)
      const millOwner = tankNow.owners.find((o) => o.customer_id === null)
      expect(millOwner, 'mill owner in tank').toBeTruthy()
      expect(millOwner.kg).toBe('117.56')
    })
  })

  test('WH-DOP-2: a bulk_kg above the tank balance is refused with a form error', async ({ page }) => {
    const admin = await apiAs('admin')
    let tank
    try {
      // only 50 kg in the tank
      tank = await dopMillTank(bottlingApi(admin.request), '50.00')
    } finally {
      await admin.dispose()
    }

    await loginAs(page, 'office')
    await page.goto('/products?tab=stock')

    await page.getByTestId('fg-lot-new').click()
    const flyout = page.getByTestId('mill-lot-flyout')
    await expect(flyout).toBeVisible()
    await expect(flyout.locator(`[data-test-subj="mill-lot-tank"] option[value="${tank.id}"]`))
      .toBeAttached()
    await flyout.getByTestId('mill-lot-tank').selectOption(String(tank.id))
    // DOP tank: no origin selector
    await expect(flyout.getByTestId('mill-lot-origin')).toHaveCount(0)

    // 55 kg > 50 kg available, density = 55/60 = 0.9167 kg/L (valid range 0.90-0.93, so no density
    // 400 from the server); the stock move fails with 409 stock_negative
    await flyout.getByTestId('mill-lot-kg').fill('55.00')
    await flyout.getByTestId('mill-lot-units-BOT075').fill('80')

    const refused = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith('/api/v1/finished-goods/lots/'),
    )
    await flyout.getByTestId('mill-lot-save').click()
    const answer = await refused
    expect(answer.status()).toBe(409)
    // the form shows the server's error under the flyout header
    await expect(flyout.getByTestId('mill-lot-error')).toBeVisible()
    // the flyout stays open so the user can correct the quantity
    await expect(flyout).toBeVisible()
  })
})
