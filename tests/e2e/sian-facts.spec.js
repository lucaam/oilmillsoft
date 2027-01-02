const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')
const { millDay, sianApi } = require('./helpers/sian')

// «Fatti senza riga» (docs/specs/sian-fatti-senza-riga.md §5, criteria 3, 4 and 6): the facts of
// the system with no line to record from. From the page's «Registra a mano» the fact is chosen by a
// search, never by typing its key; from the list a fact is recorded by hand or drafted, and leaves
// it. Partite of F2ADM4 customers made through the API; the SIAN policy is restored after a change.

const registry = (query) => `/sian_registry?${new URLSearchParams(query)}`
const REASON = 'Registrata a mano sul portale durante il collaudo'
const sianNumber = (prefix) => `2026/${prefix}${String(Date.now()).slice(-6)}`
const manualPosted = (page) => page.waitForResponse((response) => response.url().endsWith('/api/v1/sian/operations/manual/') && response.request().method() === 'POST')
const factsOf = async (adm4, customer) => (await adm4.client.getJson(`/sian/facts-without-line/?q=${encodeURIComponent(customer.customer_number)}&page_size=200`)).results
const inWords = (batchId) => new RegExp(`^(Molitura|Milling) #${batchId} \\(T0A\\)`)

async function fillManual(modal, number) {
  await modal.locator('[data-test-subj="sian-manual-number"]').fill(number)
  await modal.locator('[data-test-subj="sian-manual-date"]').fill(millDay())
  await modal.locator('[data-test-subj="sian-manual-reason"]').fill(REASON)
}

// a milling whose draft was discarded: «Riga scartata», recorded by hand and never drafted again
async function discardedFact(adm4) {
  const { customer, ticket, line } = await adm4.milledT0A({ oilKg: '44.00' })
  await adm4.discard(line.id)
  return { customer, ticket, key: line.source_key, batchId: ticket.batch.id }
}

// a milling that never had a line: completed while the register started the day after, then the
// start back as it was
async function factWithoutLine(adm4) {
  const customer = await adm4.customer()
  const ticket = await adm4.withPolicy({ sian_registry_start_date: millDay(1) }, () => adm4.client.createCompletedPartita({
    customerNumber: customer.customer_number, grossKg: 400, oilKg: '42.00',
  }))
  expect(await adm4.lines(`ticket_id=${ticket.id}`), `no line for partita ${ticket.id}`).toEqual([])
  return { customer, ticket, key: `batch:${ticket.batch.id}:T0A`, batchId: ticket.batch.id }
}

test.describe.serial('Registro SIAN: fatti senza riga', () => {
  test.describe.configure({ timeout: 120_000 })

  test('SFL-1 (criterion 6): from the page\'s «Registra a mano» the admin finds a fact by a search, never typing its key, and registers it', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    const { customer, key, batchId } = await discardedFact(adm4)
    const number = sianNumber('FSR')

    await page.goto(registry({ tab: 'drafts' }))
    await page.locator('[data-test-subj="sian-manual-open"]').click()
    const modal = page.locator('[data-test-subj="sian-manual-modal"]')
    await modal.locator('[data-test-subj="sian-manual-mode-fact"]').click()
    const field = modal.locator('[data-test-subj="sian-manual-source-key"]')
    await expect(field).toHaveAttribute('role', 'combobox')
    const searched = page.waitForResponse((response) => response.url().includes('/api/v1/sian/facts-without-line/?')
      && new URL(response.url()).searchParams.get('q') === customer.customer_number)
    await field.fill(customer.customer_number)
    expect((await searched).status()).toBe(200)
    const option = page.getByRole('option', { name: inWords(batchId) })
    await expect(option).toContainText(customer.customer_number)
    await expect(option).toContainText(/Riga scartata|Line discarded/)
    await option.click()
    // the fact in words in the field; its key only goes with the request
    await expect(field).toHaveValue(inWords(batchId))
    await expect(field).not.toHaveValue(/batch:/)
    await fillManual(modal, number)
    const posted = manualPosted(page)
    await modal.locator('[data-test-subj="sian-manual-save"]').click()
    const recorded = await posted
    expect(recorded.status(), await recorded.text()).toBe(201)
    expect(recorded.request().postDataJSON()).toEqual({ source_key: key, sian_operation_number: number, operation_date: millDay(), reason: REASON })
    const line = await recorded.json()
    expect(line).toMatchObject({ source_key: key, status: 'accepted', manual_entry: true, sian_operation_number: number })
    await expect(modal).toHaveCount(0)
    await expect(page.locator('[data-test-subj="sian-op-flyout"] [data-test-subj="sian-op-sian-number"]')).toHaveText(number)
    expect((await factsOf(adm4, customer)).map((item) => item.source_key)).not.toContain(key)
  })

  test('SFL-2 (criterion 3): «Registrata a mano» from «Fatti senza riga» records the fact, which leaves the list; its activity keeps the reason', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    const { customer, key, batchId } = await discardedFact(adm4)
    const number = sianNumber('FSV')

    await page.goto(registry({ tab: 'facts' }))
    await expect(page.locator('[data-test-subj="sian-tab-facts"]')).toHaveAttribute('aria-selected', 'true')
    await page.locator('[data-test-subj="sian-facts-search"]').fill(customer.customer_number)
    const row = page.locator(`[data-test-subj="sian-facts-row-${key}"]`)
    await expect(row.locator(`[data-test-subj="sian-facts-text-${key}"]`)).toHaveText(inWords(batchId))
    await expect(row.locator(`[data-test-subj="sian-facts-reason-${key}"]`)).toHaveText(/Riga scartata|Line discarded/)
    await expect(row).toContainText(customer.customer_number)
    // a discarded fact is recorded by hand, never drafted again
    await expect(row.locator('[data-test-subj="sian-facts-rebuild"]')).toHaveCount(0)
    await row.locator('[data-test-subj="sian-facts-manual"]').click()
    const modal = page.locator('[data-test-subj="sian-manual-modal"]')
    await expect(modal.locator('[data-test-subj="sian-manual-source"]')).toHaveValue(inWords(batchId))
    await expect(modal.locator('[data-test-subj="sian-manual-source-key"]')).toHaveCount(0)
    await fillManual(modal, number)
    const posted = manualPosted(page)
    await modal.locator('[data-test-subj="sian-manual-save"]').click()
    const recorded = await posted
    expect(recorded.status(), await recorded.text()).toBe(201)
    expect(recorded.request().postDataJSON()).toMatchObject({ source_key: key, sian_operation_number: number })
    const line = await recorded.json()
    expect(line).toMatchObject({ status: 'accepted', manual_entry: true, sian_operation_number: number })
    await expect(modal).toHaveCount(0)
    await expect(page.locator('[data-test-subj="toast"]').filter({ hasText: /Registrazione manuale salvata|Manual registration saved/ })).toBeVisible()
    await expect(row).toHaveCount(0)
    const stored = await adm4.line(line.id)
    expect(stored.history.find((event) => event.event_type === 'sian.manual_recorded')).toMatchObject({ reason: REASON, actor: 'e2e.admin' })
  })

  test('SFL-3 (criterion 4): «Crea la bozza» makes the one draft of a fact that never had a line, which leaves the list', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    const { customer, ticket, key, batchId } = await factWithoutLine(adm4)
    try {
      await page.goto(registry({ tab: 'facts' }))
      await page.locator('[data-test-subj="sian-facts-search"]').fill(customer.customer_number)
      const row = page.locator(`[data-test-subj="sian-facts-row-${key}"]`)
      await expect(row.locator(`[data-test-subj="sian-facts-text-${key}"]`)).toHaveText(inWords(batchId))
      await expect(row.locator(`[data-test-subj="sian-facts-reason-${key}"]`)).toHaveText(/Nessuna riga|No line/)
      const rebuilt = page.waitForResponse((response) => response.url().endsWith('/api/v1/sian/operations/rebuild/') && response.request().method() === 'POST')
      await row.locator('[data-test-subj="sian-facts-rebuild"]').click()
      const answer = await rebuilt
      expect(answer.status(), await answer.text()).toBe(202)
      expect(answer.request().postDataJSON()).toEqual({ source_key: key })
      const counts = await answer.json()
      expect(counts).toMatchObject({ created: 1, existing: 0, skipped: 0 })
      const [draftId] = counts.operation_ids
      await expect(page.locator('[data-test-subj="toast"]').filter({ hasText: /Bozza creata per|Draft created for/ })).toBeVisible()
      await expect(row).toHaveCount(0)
      expect((await adm4.lines(`ticket_id=${ticket.id}`)).map((item) => [item.id, item.source_key, item.code?.code, item.status]))
        .toEqual([[draftId, key, 'T0A', 'draft']])
      // among the lines to review, and a second draft of the fact makes nothing
      await page.goto(registry({ tab: 'drafts', ticket_id: ticket.id }))
      await expect(page.locator(`[data-test-subj="sian-status-${draftId}"]`)).toHaveText(/^(Bozza|Draft)$/)
      const again = await adm4.client.post('/sian/operations/rebuild/', { source_key: key })
      expect(await again.json()).toMatchObject({ created: 0, existing: 1 })
    } finally {
      // whatever failed on the way: no draft of this partita is left to the other tests
      for (const line of await adm4.lines(`ticket_id=${ticket.id}&status=draft`)) await adm4.discard(line.id)
    }
  })
})
