// F5, the customer portal reached from the receipt's QR (docs/specs/fase-2-funzioni-competitor.md
// §4 F5, amministrazione-sian-pacchetti.md §6.6): PORT-1…PORT-6, in anonymous contexts (a
// customer's phone). The data come from an administrator's API session: customers F2PORTnn,
// completed partite (they keep their oil, so they stay), weighings without a partita deleted in
// afterAll. PORT-2's delivery and PORT-6 use the delivery and the deposit of F6+ADM-2 (same
// wave).
const { test, expect } = require('@playwright/test')
const { anonymousContext, api } = require('./helpers/fase2')
const { deleteWeighings } = require('./helpers/weighings')
const { deliver, enterPin, moveToDeposit, openPortal, portalUrl, seededTank, withAdmin, wrongPin } = require('./helpers/portal')

test.describe.configure({ mode: 'serial', timeout: 90_000 })

const BARI = '072006'
const PARCEL = { comune_code: BARI, sezione: '', foglio: '41', particella: '7351' }
const both = (value) => new RegExp(String(value).replace('.', '[.,]'))

// A completed partita of a new F2PORT customer (275 kg, 37.79 kg of oil, the E2E molenda
// fixture), with the PIN of its weighing's customer copy.
async function completedPartita(client) {
  const customer = await client.createCustomer('F2PORT')
  const ticket = await client.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 275, oilKg: '37.79' })
  const weighingId = ticket.weighings[0]
  const { pin, token } = await client.printReceipt(weighingId)
  return { customer, ticket, weighingId, pin, token }
}

// The masked name of the public pages (public_payloads.mask_customer_name): the initials of the
// first and the last word, "Fase Collaudo A" -> "F*** A***".
function masked(customer) {
  const words = (customer.full_name || `${customer.first_name} ${customer.last_name}`).trim().split(/\s+/)
  return `${words[0][0]}*** ${words.at(-1)[0]}***`
}

// The text of the page without the link's token (random characters could match anything).
async function pageText(page, token) {
  return (await page.locator('body').innerText()).replaceAll(token, '')
}

test.describe('Portale cliente dal QR', () => {
  const removable = []
  let partita = null // PORT-1, 2, 4, 5 and the delivery of PORT-2
  let locked = null // PORT-3

  test.beforeAll(async () => {
    await withAdmin(async (client) => {
      partita = await completedPartita(client)
      const cultivars = await client.getJson('/cultivars/?active=1')
      const coratina = cultivars.find((item) => item.name === 'Coratina')
      const provenance = await client.put(`/weighings/${partita.weighingId}/provenance/`, {
        cultivar_id: coratina?.id ?? null, harvest_date: null, harvest_method: '', is_organic: true,
        certification: '', certification_name: '', parcels: [PARCEL],
      })
      expect(provenance.ok(), `provenance: HTTP ${provenance.status()} ${await provenance.text()}`).toBeTruthy()

      const customer = await client.createCustomer('F2PORT')
      const weighing = await client.createValidatedWeighing({ customer, grossKg: 180 })
      removable.push(weighing.id)
      const printed = await client.printReceipt(weighing)
      locked = { customer, weighing, pin: printed.pin, token: printed.token }
    })
  })

  test.afterAll(async () => {
    await withAdmin((client) => deleteWeighings(client.request, removable))
  })

  test('PORT-1: senza PIN la vista mascherata; un PIN errato dà errore; il PIN giusto mostra stato e pesate, senza nome completo né particella', async ({ browser }) => {
    const context = await anonymousContext(browser)
    try {
      const page = await context.newPage()
      await page.goto(portalUrl(partita.token))
      await expect(page.locator('body')).toContainText(/Scheda pubblica della pesata|Public weighing sheet/)
      await expect(page.locator('body')).toContainText(masked(partita.customer))
      await expect(page.locator('[data-test-subj="portal-view"]')).toHaveCount(0)

      const wrong = await enterPin(page, wrongPin(partita.pin))
      expect(wrong.status()).toBe(403)
      await expect(page.locator('[data-test-subj="portal-error"]')).toContainText(/PIN non corretto|Wrong PIN/)
      await expect(page.locator('[data-test-subj="portal-view"]')).toHaveCount(0)

      const right = await enterPin(page, partita.pin)
      expect(right.status()).toBe(200)
      expect(right.headers()['cache-control']).toContain('no-store')
      await expect(page.locator('[data-test-subj="portal-view"]')).toBeVisible()
      await expect(page.locator('[data-test-subj="portal-title"]')).toContainText(String(partita.ticket.queue_number))
      await expect(page.locator('[data-test-subj="portal-step-completed"]')).toHaveAttribute('data-step-status', 'current')
      await expect(page.locator('[data-test-subj="portal-weighing-row"]')).toHaveCount(1)
      await expect(page.locator('[data-test-subj="portal-weighing-row"]')).toContainText('Coratina')
      await expect(page.locator('[data-test-subj="portal-customer"]')).toContainText(`${partita.customer.customer_number} – ${masked(partita.customer)}`)

      const text = await pageText(page, partita.token)
      expect(text).not.toContain(`${partita.customer.first_name} ${partita.customer.last_name}`)
      expect(text).not.toContain(partita.customer.last_name)
      expect(text).not.toContain(PARCEL.particella)
      expect(text).not.toMatch(/Particella|Foglio|Parcel/i)
      // the key stays in this tab only
      const stored = await page.evaluate(() => ({ session: Object.keys(sessionStorage), local: JSON.stringify(localStorage) }))
      expect(stored.session).toContain(`oilmill-portal:${partita.token}`)
      expect(stored.local).not.toContain('portal')
    } finally {
      await context.close()
    }
  })

  test('PORT-2: dopo la molitura con olio in kg il portale mostra kg, litri e resa', async ({ browser }) => {
    const ticket = await withAdmin((client) => client.getJson(`/queue-tickets/${partita.ticket.id}/`))
    const context = await anonymousContext(browser)
    try {
      const page = await context.newPage()
      await openPortal(page, partita.token, partita.pin)
      await expect(page.locator('[data-test-subj="portal-oil-kg"]')).toContainText(both('37.79 kg'))
      // up to 2 decimals, without trailing zeros, as the page formats them
      await expect(page.locator('[data-test-subj="portal-oil-liters"]')).toContainText(both(`${Number(ticket.batch.oil_liters)} L`))
      await expect(page.locator('[data-test-subj="portal-oil-yield"]')).toContainText(both(`${ticket.batch.yield_percent}%`))
      await expect(page.locator('[data-test-subj="portal-charges"]')).toBeVisible()
      // review C2/D2: gross amounts, and whether the price list's prices include VAT (by default yes)
      await expect(page.locator('[data-test-subj="portal-charges-total"]')).toContainText(/IVA inclusa|VAT included/)
      await expect(page.locator('[data-test-subj="portal-vat-note"]')).toContainText(/includono l'IVA|include VAT/)
      await expect(page.locator('[data-test-subj="portal-delivery"]')).toHaveCount(0)
    } finally {
      await context.close()
    }
  })

  test('PORT-4: "Scarica la ricevuta" restituisce un PDF', async ({ browser }) => {
    const context = await anonymousContext(browser)
    try {
      const page = await context.newPage()
      await openPortal(page, partita.token, partita.pin)
      const answered = page.waitForResponse((response) => response.url().includes('/portal/receipt/'))
      const popup = page.waitForEvent('popup', { timeout: 10_000 }).catch(() => null)
      await page.locator('[data-test-subj="portal-receipt"]').click()
      const response = await answered
      expect(response.status()).toBe(200)
      expect(response.headers()['content-type']).toContain('application/pdf')
      expect(response.headers()['cache-control']).toContain('no-store')
      expect(response.headers()['content-disposition']).toMatch(/^attachment; filename="ricevuta-\d{4}-\d{2}-\d+\.pdf"$/)
      await (await popup)?.close()
      // the bytes, asked again with the tab's key (the browser hands the first answer to the PDF)
      const key = await page.evaluate((token) => sessionStorage.getItem(`oilmill-portal:${token}`), partita.token)
      const again = await context.request.get(new URL(response.url()).pathname, { headers: { 'X-Portal-Key': key } })
      expect(again.status()).toBe(200)
      expect((await again.body()).subarray(0, 4).toString()).toBe('%PDF')
      await expect(page.locator('[data-test-subj="portal-error"]')).toHaveCount(0)
    } finally {
      await context.close()
    }
  })

  test('PORT-5: dopo una ristampa la sessione chiede il nuovo PIN e il vecchio viene rifiutato', async ({ browser }) => {
    const context = await anonymousContext(browser)
    try {
      const page = await context.newPage()
      await openPortal(page, partita.token, partita.pin)

      const oldPin = partita.pin
      const reprint = await withAdmin((client) => client.printReceipt(partita.weighingId))
      expect(reprint.token).toBe(partita.token) // the QR stays, the PIN changes
      partita.pin = reprint.pin

      await page.reload()
      await expect(page.locator('[data-test-subj="portal-session-ended"]')).toBeVisible()
      await expect(page.locator('[data-test-subj="portal-view"]')).toHaveCount(0)
      if (oldPin !== reprint.pin) { // one chance in a million to draw the same PIN
        const refused = await enterPin(page, oldPin)
        expect(refused.status()).toBe(403)
        await expect(page.locator('[data-test-subj="portal-error"]')).toContainText(/PIN non corretto|Wrong PIN/)
      }
      const accepted = await enterPin(page, reprint.pin)
      expect(accepted.status()).toBe(200)
      await expect(page.locator('[data-test-subj="portal-view"]')).toBeVisible()

      await page.locator('[data-test-subj="portal-logout"]').click()
      await expect(page.locator('[data-test-subj="portal-pin"]')).toBeVisible()
      expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('oilmill-portal:')))).toEqual([])
    } finally {
      await context.close()
    }
  })

  test('PORT-2: dopo la consegna con molenda il portale mostra la molenda e l\'olio restituito', async ({ browser }) => {
    // the molenda of a T0A partita goes into a tank of the mill (review B1: required by default)
    const delivery = await withAdmin(async (client) => deliver(client, partita.ticket.id, { payment_mode: 'oil', tank_id: (await seededTank(client, 'S2')).id }))
    expect(delivery.settlement.ticket_id, 'the delivery of the partita').toBe(partita.ticket.id)
    const context = await anonymousContext(browser)
    try {
      const page = await context.newPage()
      await openPortal(page, partita.token, partita.pin)
      const section = page.locator('[data-test-subj="portal-delivery"]')
      await expect(section).toBeVisible()
      await expect(section).toContainText(both('3.78 kg'))
      await expect(section).toContainText(both('34.01 kg'))
      await expect(page.locator('[data-test-subj="portal-destination"]')).toHaveText(/Restituito|Returned/)
      await expect(page.locator('[data-test-subj="portal-kept-kg"]')).toHaveCount(0)
      await expect(page.locator('[data-test-subj="portal-step-collected"]')).toHaveAttribute('data-step-status', 'complete')
    } finally {
      await context.close()
    }
  })

  test('PORT-3: dopo 5 PIN errati compare il blocco e anche il PIN giusto viene rifiutato; l\'ufficio lo sa', async ({ browser, page: office }) => {
    // the office (the superuser's session of the project) watches: the lockout is a staff event
    // (portal.locked) with a link to the weighings, and a count of the notification panel
    const staff = api(office)
    const before = (await staff.getJson('/me/')).notification_preferences
    expect((await staff.patch('/me/', { notification_preferences: [...new Set([...before, 'portal.locked'])] })).ok()).toBeTruthy()
    const context = await anonymousContext(browser)
    try {
      await office.goto('/dashboard')
      await expect(office.getByRole('heading', { level: 1 })).toBeVisible()
      const page = await context.newPage()
      await page.goto(portalUrl(locked.token))
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const answer = await enterPin(page, wrongPin(locked.pin))
        expect(answer.status()).toBe(403)
        expect((await answer.json()).attempts_left).toBe(5 - attempt)
      }
      await expect(page.locator('[data-test-subj="portal-error"]')).toContainText(/bloccato per un'ora|locked for an hour/)

      const right = await enterPin(page, locked.pin)
      expect(right.status()).toBe(429)
      await expect(page.locator('[data-test-subj="portal-error"]')).toContainText(/Troppi tentativi|Too many attempts/)
      await expect(page.locator('[data-test-subj="portal-error"]')).toHaveAttribute('data-code', 'pin_locked')
      await expect(page.locator('[data-test-subj="portal-view"]')).toHaveCount(0)

      const toast = office.locator('[data-test-subj="toast"]', { hasText: /Link di una ricevuta bloccato|Receipt link locked/ })
      await expect(toast).toBeVisible({ timeout: 15_000 })
      await expect(toast).not.toContainText(locked.customer.customer_number) // ids only, never who
      await toast.click()
      await expect(office).toHaveURL(/\/weighings(\?|$)/)
      // yesterday's weighing, which the list of today does not have: the page reads it by id and
      // lists its customer's weighings over every period, the row highlighted
      const lockedRow = office.locator(`[data-weighing-id="${locked.weighing.id}"]`)
      await expect(lockedRow).toHaveAttribute('data-highlighted', 'true', { timeout: 15_000 })
      await expect(office.locator('[data-test-subj="weighings-period-all"]')).toHaveAttribute('aria-pressed', 'true')
      await expect(office.getByRole('textbox', { name: /Cerca per cliente o numero|Search by customer or number/ })).toHaveValue(locked.customer.customer_number)
      // at least this link (other specs lock and reissue links of their own meanwhile)
      expect((await staff.getJson('/staff-alerts/summary/')).locked_links).toBeGreaterThanOrEqual(1)
    } finally {
      await context.close()
      expect((await staff.patch('/me/', { notification_preferences: before })).ok(), 'restore the preferences').toBeTruthy()
    }
  })

  test('PORT-6: una partita T0B consegnata con 24,01 kg in deposito mostra "In deposito" e 24,01 kg, senza residui né botti', async ({ browser }) => {
    const deposit = await withAdmin(async (client) => {
      const created = await completedPartita(client)
      const tank = await seededTank(client, 'S1')
      const moved = await moveToDeposit(client, created.ticket, tank)
      expect(moved.sian_mode, 'the oil is in deposit').toBe('t0b')
      // 37.79 kg, molenda 10 % (3.78 kg), 10.00 kg withdrawn: 24.01 kg stay in S1
      await deliver(client, created.ticket.id, { payment_mode: 'oil', withdraw_kg: '10.00' })
      return { ...created, tank }
    })

    const context = await anonymousContext(browser)
    try {
      const page = await context.newPage()
      await openPortal(page, deposit.token, deposit.pin)
      await expect(page.locator('[data-test-subj="portal-destination"]')).toHaveText(/In deposito|In deposit/)
      await expect(page.locator('[data-test-subj="portal-kept-kg"]')).toContainText(both('24.01 kg'))
      const text = await pageText(page, deposit.token)
      for (const value of [deposit.tank.code, deposit.tank.name, 'S1']) expect(text).not.toContain(value)
      expect(text).not.toMatch(/Residuo|Residual|Credito|Credit|Incass|Payment/i)
    } finally {
      await context.close()
    }
  })
})

test.describe('Portale cliente sul telefono @phone', () => {
  const removable = []

  test.afterAll(async () => {
    await withAdmin((client) => deleteWeighings(client.request, removable))
  })

  test('@phone PORT-1: dal telefono il PIN si inserisce con il tastierino numerico e apre il portale', async ({ browser }) => {
    const printed = await withAdmin(async (client) => {
      const customer = await client.createCustomer('F2PORT')
      const weighing = await client.createValidatedWeighing({ customer, grossKg: 150 })
      removable.push(weighing.id)
      return client.printReceipt(weighing)
    })
    const context = await anonymousContext(browser)
    try {
      const page = await context.newPage()
      await page.goto(portalUrl(printed.token))
      await expect(page.locator('[data-test-subj="portal-pin"]')).toHaveAttribute('inputmode', 'numeric')
      await openPortal(page, printed.token, printed.pin)
      await expect(page.locator('[data-test-subj="portal-step-weighed"]')).toHaveAttribute('data-step-status', 'complete')
      await expect(page.locator('[data-test-subj="portal-weighing-row"]')).toHaveCount(1)
      await expect(page.locator('[data-test-subj="portal-receipt"]')).toBeVisible()
    } finally {
      await context.close()
    }
  })
})
