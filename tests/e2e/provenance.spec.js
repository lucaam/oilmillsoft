// F2, provenance on the weighing (docs/specs/fase-2-funzioni-competitor.md §4 F2): the flyout
// after a manual weighing, the provenance groups in the suggestions, the privacy of the public
// page and the BIO badge on the tablet's queue card. Customers F2PROVnn are created here; every
// partita and weighing a test makes is removed in `finally`.
const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { anonymousContext, api } = require('./helpers/fase2')
const { queueApi, ticketCard, openAddFlyout } = require('./helpers/queue')
const { WEIGHINGS_PAGE, deleteWeighings, openManualWeighing, pickCustomer, row } = require('./helpers/weighings')

test.describe.configure({ timeout: 90_000 })

const BARI = '072006'
const manualCreated = (page) => page.waitForResponse((response) => response.url().includes('/api/v1/weighings/manual/') && response.request().method() === 'POST')

// An administrator's API session for the set-up and the clean-up (the page may be another role).
async function withAdmin(fn) {
  const admin = await apiAs('admin')
  try {
    return await fn(api(admin.request), admin)
  } finally {
    await admin.dispose()
  }
}

async function json(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.json()
}

async function cultivarId(client, name) {
  const list = await client.getJson('/cultivars/?active=1')
  const cultivar = list.find((item) => item.name === name)
  expect(cultivar, `cultivar ${name}`).toBeTruthy()
  return cultivar.id
}

async function putProvenance(client, weighingId, body) {
  return json(await client.put(`/weighings/${weighingId}/provenance/`, {
    cultivar_id: null, harvest_date: null, harvest_method: '', is_organic: false, certification: '', certification_name: '', parcels: [],
    ...body,
  }), `PUT provenance ${weighingId}`)
}

async function cleanUp(tickets, weighings) {
  await withAdmin(async (_client, admin) => {
    const q = queueApi(admin.request)
    for (const ticket of tickets) await q.dispose(ticket)
    await deleteWeighings(admin.request, weighings)
  })
}

test.describe('Provenienza sulla pesata', () => {
  test('PROV-1: il mulettista crea una pesata manuale e indica Coratina, BIO e la particella Bari 12/345', async ({ page }) => {
    const created = []
    try {
      const customer = await withAdmin((client) => client.createCustomer('F2PROV'))
      await loginAs(page, 'forklift')
      await page.goto(WEIGHINGS_PAGE)
      const manual = await openManualWeighing(page)
      await pickCustomer(page, manual, customer.customer_number)
      await manual.locator('[data-test-subj="manual-weighing-gross"]').fill('300')
      const answered = manualCreated(page)
      await manual.locator('[data-test-subj="manual-weighing-submit"]').click()
      const response = await answered
      expect(response.status()).toBe(201)
      const weighing = await response.json()
      created.push(weighing.id)

      // the provenance flyout opens by itself after the manual weighing
      const flyout = page.locator('[data-test-subj="prov-flyout"]')
      await expect(flyout).toBeVisible()
      await flyout.locator('[data-test-subj="prov-cultivar"]').getByRole('combobox').fill('Coratina')
      await page.getByRole('listbox').getByRole('option', { name: /Coratina/ }).first().click()
      await flyout.locator('[data-test-subj="prov-organic"]').click()
      await flyout.locator('[data-test-subj="prov-parcel-add"]').click()
      await flyout.locator('[data-test-subj="prov-parcel-comune-0"]').getByRole('combobox').fill('Bari')
      await page.locator(`[data-test-subj="prov-comune-option-${BARI}"]`).click()
      await flyout.locator('[data-test-subj="prov-parcel-foglio-0"]').fill('12')
      await flyout.locator('[data-test-subj="prov-parcel-particella-0"]').fill('345')

      const saved = page.waitForResponse((r) => r.url().includes(`/weighings/${weighing.id}/provenance/`) && r.request().method() === 'PUT')
      await flyout.locator('[data-test-subj="prov-save"]').click()
      const put = await saved
      expect(put.status()).toBe(200)
      expect(put.request().headers()['if-match']).toBe(`"${weighing.version}"`)
      const body = await put.json()
      expect(body).toMatchObject({ cultivar: 'Coratina', is_organic: true })
      expect(body.parcels).toEqual([{ comune_code: BARI, comune_name: 'Bari', sezione: '', foglio: '12', particella: '345' }])
      await expect(flyout).toHaveCount(0)

      // the row's provenance action carries the badges, also after a reload
      await page.reload()
      const line = row(page, weighing.id)
      await expect(line).toBeVisible()
      // inline in the row when EUI shows its actions, else in the row's ⋯ menu
      let action = line.locator('[data-test-subj="prov-open"]')
      if ((await action.count()) === 0) {
        await line.locator('[data-test-subj="euiCollapsedItemActionsButton"]').click()
        action = page.getByRole('menuitem', { name: /Provenienza|Provenance/ })
      }
      await expect(action).toHaveCount(1)
      await expect(action.locator('[data-test-subj="prov-badge-organic"]')).toHaveText(/BIO|Organic/)
      await expect(action.locator('[data-test-subj="prov-badge-cultivar"]')).toHaveText('Coratina')

      // and opens the flyout again with what was saved
      await action.click()
      await expect(flyout).toBeVisible()
      await expect(flyout.locator('[data-test-subj="prov-parcel-particella-0"]')).toHaveValue('345')
      await expect(flyout.locator('[data-test-subj="prov-organic"]')).toHaveAttribute('aria-checked', 'true')
      await flyout.locator('[data-test-subj="prov-cancel"]').click()
      await expect(flyout).toHaveCount(0)
    } finally {
      await cleanUp([], created)
    }
  })

  test('PROV-2: una pesata BIO e una no dello stesso cliente danno due suggerimenti e "accoda" crea due partite', async ({ page }) => {
    const created = []
    const tickets = []
    try {
      const { customer, organic } = await withAdmin(async (client) => {
        const customer = await client.createCustomer('F2PROV')
        const organic = await client.createValidatedWeighing({ customer, grossKg: 200 })
        const conventional = await client.createValidatedWeighing({ customer, grossKg: 150 })
        created.push(organic.id, conventional.id)
        await putProvenance(client, organic.id, { is_organic: true, cultivar_id: await cultivarId(client, 'Coratina') })
        return { customer, organic }
      })

      await loginAs(page, 'office')
      await page.goto('/queue')
      const flyout = await openAddFlyout(page)
      const cards = flyout.locator('[data-test-subj="queue-suggestion-card"]').filter({ hasText: customer.customer_number })
      await expect(cards).toHaveCount(2)
      await expect(cards.filter({ has: page.locator('[data-test-subj="prov-badge-organic"]') })).toHaveCount(1)

      for (let i = 0; i < 2; i += 1) {
        const enqueued = page.waitForResponse((r) => r.url().includes('/queue-tickets/enqueue-weighings/') && r.request().method() === 'POST')
        await cards.first().locator('[data-test-subj="queue-suggestion-enqueue"]').click()
        const response = await enqueued
        expect(response.status(), await response.text()).toBe(201)
        const ticket = await response.json()
        tickets.push(ticket)
        expect(ticket.weighing_ids).toHaveLength(1)
      }
      await expect(cards).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(flyout).toHaveCount(0)
      expect(tickets[0].id).not.toBe(tickets[1].id)
      expect(tickets.flatMap((ticket) => ticket.weighing_ids).sort()).toEqual([...created].sort())
      const organicTicket = tickets.find((ticket) => ticket.weighing_ids.includes(organic.id))
      await expect(ticketCard(page, organicTicket).locator('[data-test-subj="prov-badge-organic"]')).toBeVisible()
    } finally {
      await cleanUp(tickets, created)
    }
  })

  test('PROV-3: la pagina pubblica del QR della pesata non mostra la particella', async ({ browser }) => {
    const created = []
    const anonymous = await anonymousContext(browser)
    try {
      const token = await withAdmin(async (client) => {
        const customer = await client.createCustomer('F2PROV')
        const weighing = await client.createValidatedWeighing({ customer, grossKg: 220 })
        created.push(weighing.id)
        await putProvenance(client, weighing.id, {
          is_organic: true, cultivar_id: await cultivarId(client, 'Coratina'),
          parcels: [{ comune_code: BARI, sezione: '', foglio: '12', particella: '345' }],
        })
        return client.reissuePublicToken(weighing)
      })

      const publicApi = await anonymous.request.get(`/api/v1/public/links/${token}/`)
      expect(publicApi.status()).toBe(200)
      const raw = await publicApi.text()
      expect(raw).not.toMatch(/particella|foglio|parcels/)
      expect(raw.replaceAll(token, '')).not.toContain('345')

      const page = await anonymous.newPage()
      await page.goto(`/public/weighing?t=${token}`)
      await expect(page.locator('[data-test-subj="public-weighing-unlock"]')).toBeVisible()
      const text = (await page.locator('body').innerText()).replaceAll(token, '')
      expect(text).not.toContain('345')
      expect(text).not.toMatch(/Particella|Foglio|Parcel/i)
    } finally {
      await anonymous.close()
      await cleanUp([], created)
    }
  })
})

test.describe('Provenienza in coda sul tablet @tablet', () => {
  test('@tablet PROV-4: il tablet vede il badge BIO sulla card della partita in coda', async ({ page }) => {
    const created = []
    const tickets = []
    try {
      await withAdmin(async (client) => {
        const customer = await client.createCustomer('F2PROV')
        const weighing = await client.createValidatedWeighing({ customer, grossKg: 180 })
        created.push(weighing.id)
        await putProvenance(client, weighing.id, { is_organic: true, certification: 'dop', certification_name: 'Terra di Bari' })
        tickets.push(await json(await client.post('/queue-tickets/enqueue-weighings/', { customer_id: customer.id, is_organic: true, certification: 'dop', certification_name: 'Terra di Bari' }), 'enqueue'))
      })

      await loginAs(page, 'tablet')
      await page.goto('/queue')
      const card = ticketCard(page, tickets[0])
      await expect(card).toBeVisible()
      await expect(card.locator('[data-test-subj="prov-badge-organic"]')).toHaveText(/BIO|Organic/)
      await expect(card.locator('[data-test-subj="prov-badge-cert"]')).toHaveText(/(DOP|PDO) Terra di Bari/)
    } finally {
      await cleanUp(tickets, created)
    }
  })
})
