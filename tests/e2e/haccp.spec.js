const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { api } = require('./helpers/fase2')
const { bottlingApi } = require('./helpers/bottling')

// WG-H, light HACCP (docs/specs/parere-ondata-g.md §4): the administrator switches a register on
// with its frequency and the storage room's thresholds, and is asked before switching an
// obligation off; the office records a KO water analysis and opens the pre-filled
// non-conformity (H-01), which closes only with its corrective action (H-02); the non-conformity
// of a lot shows the DDT of its recipients (H-04); a training certificate is the administrators'
// (personal data), the office sees its count only, and an expired one reaches the office's
// summary (H-03); the millings' temperatures are read only. Each test makes its own data (a
// stamp in the texts); entries, non-conformities and documents are never deleted, only voided.

test.describe.configure({ timeout: 120_000 })

const stamp = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`
const dayOffset = (days) => new Date(Date.now() + days * 24 * 3600 * 1000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' })

async function withAdmin(fn) {
  const admin = await apiAs('admin')
  try {
    return await fn(api(admin.request), admin.request)
  } finally {
    await admin.dispose()
  }
}

async function registerByCode(client, code) {
  const registers = await client.getJson('/haccp/registers/')
  const register = registers.find((row) => row.code === code)
  expect(register, `register ${code}`).toBeTruthy()
  return register
}

// The register's panel on the HACCP page, opened from its row
async function openRegister(page, code) {
  await page.goto('/haccp?tab=registers')
  const row = page.locator(`[data-test-subj="haccp-register-row-${code}"]`)
  await expect(row).toBeVisible()
  await row.locator(`[data-test-subj="haccp-register-open-${code}"]`).click()
  const panel = page.locator(`[data-test-subj="haccp-register-${code}"]`)
  await expect(panel).toBeVisible()
  return panel
}

test.describe('HACCP leggero', () => {
  test("l'amministratore attiva un registro di buona prassi, ne fissa frequenza e soglie, e conferma prima di spegnere un obbligo", async ({ page }) => {
    // the cleaning register starts off for this test (a good practice: no confirmation)
    await withAdmin(async (client) => {
      const cleaning = await registerByCode(client, 'cleaning')
      expect((await client.patch(`/haccp/registers/${cleaning.id}/`, { is_active: false, expected_frequency_days: null })).ok()).toBeTruthy()
    })
    await loginAs(page, 'admin')
    await page.goto('/admin_policies')
    await page.locator('[data-test-subj="admin-policies-tab-haccp"]').click()
    const panel = page.locator('[data-test-subj="admin-policies-panel-haccp"]')
    await expect(panel.locator('[data-test-subj="policy-haccp-panel"]')).toBeVisible()
    await expect(panel.locator('[data-test-subj="policy-haccp-retention-years"]')).toHaveValue(/\d+/)
    await expect(panel.locator('[data-test-subj="policy-haccp-retention-counts"]')).toBeVisible()

    await test.step('The storage room thresholds: the minimum below the maximum', async () => {
      await panel.locator('[data-test-subj="policy-haccp-storage-min"]').fill('25')
      await panel.locator('[data-test-subj="policy-haccp-storage-max"]').fill('20')
      await panel.locator('[data-test-subj="policy-haccp-save"]').click()
      await expect(panel.locator('[data-test-subj="policy-haccp-save-error"]')).toBeVisible()
      await expect(panel).toContainText(/La minima deve essere sotto la massima/)
      await panel.locator('[data-test-subj="policy-haccp-storage-min"]').fill('12,5')
      const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith('/api/v1/admin-policy/haccp/'))
      await panel.locator('[data-test-subj="policy-haccp-save"]').click()
      expect((await saved).status()).toBe(200)
      await expect(page.locator('[data-test-subj="policy-haccp-saved"]')).toBeVisible() // a toast
      await expect(panel.locator('[data-test-subj="policy-haccp-storage-min"]')).toHaveValue('12.5')
      await expect(panel.locator('[data-test-subj="policy-haccp-storage-max"]')).toHaveValue('20.0')
    })

    await test.step('Cleaning switched on, every 7 days', async () => {
      const row = panel.locator('[data-test-subj="policy-haccp-register-cleaning"]')
      await row.locator('[data-test-subj="policy-haccp-register-active-cleaning"]').click()
      await row.locator('[data-test-subj="policy-haccp-register-frequency-cleaning"]').fill('7')
      const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && /\/api\/v1\/haccp\/registers\/\d+\/$/.test(response.url()))
      await row.locator('[data-test-subj="policy-haccp-register-save-cleaning"]').click()
      expect((await saved).status()).toBe(200)
      await expect(row.locator('[data-test-subj="policy-haccp-register-save-cleaning"]')).toBeDisabled()
      const cleaning = await registerByCode(api(page), 'cleaning')
      expect([cleaning.is_active, cleaning.expected_frequency_days]).toEqual([true, 7])
    })

    await test.step('Switching the pest control off asks first; cancelled, it stays on', async () => {
      const row = panel.locator('[data-test-subj="policy-haccp-register-pest_control"]')
      await row.locator('[data-test-subj="policy-haccp-register-active-pest_control"]').click()
      const refused = page.waitForResponse((response) => response.request().method() === 'PATCH' && /\/api\/v1\/haccp\/registers\/\d+\/$/.test(response.url()))
      await row.locator('[data-test-subj="policy-haccp-register-save-pest_control"]').click()
      expect((await refused).status()).toBe(409)
      const modal = page.locator('[data-test-subj="policy-haccp-confirm-modal"]')
      await expect(modal).toContainText(/Lotta agli infestanti/)
      await modal.locator('[data-test-subj="policy-haccp-confirm-cancel"]').click()
      await expect(modal).toHaveCount(0)
      expect((await registerByCode(api(page), 'pest_control')).is_active).toBe(true)
    })

    await test.step('The HACCP page shows the register active with its frequency', async () => {
      await page.goto('/haccp')
      const row = page.locator('[data-test-subj="haccp-register-row-cleaning"]')
      await expect(row.locator('[data-test-subj="haccp-register-active"]')).toHaveText(/^(Attivo|Active)$/)
      await expect(row).toContainText(/Ogni 7 giorni|Every 7 days/)
    })
  })

  test("H-01 e H-02: l'ufficio registra un'analisi dell'acqua non conforme, apre la non conformità precompilata e la chiude solo con l'azione correttiva", async ({ page }) => {
    const mark = stamp()
    const point = `Rubinetto E2E ${mark}`
    await loginAs(page, 'office')
    const panel = await openRegister(page, 'drinking_water')

    await test.step('The entry: laboratory, source and outcome KO', async () => {
      await panel.locator('[data-test-subj="haccp-entry-new"]').click()
      const flyout = page.locator('[data-test-subj="haccp-entry-flyout"]')
      await expect(flyout).toBeVisible()
      await flyout.locator('[data-test-subj="haccp-entry-area"]').fill(point)
      await flyout.locator('[data-test-subj="haccp-entry-field-laboratory"]').fill(`Laboratorio ${mark}`)
      await flyout.locator('[data-test-subj="haccp-entry-field-source"]').selectOption('well')
      await flyout.locator('[data-test-subj="haccp-entry-outcome"]').selectOption('ko')
      const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/haccp/entries/'))
      await flyout.locator('[data-test-subj="haccp-entry-save"]').click()
      const answer = await sent
      expect(answer.status()).toBe(201)
      const entry = await answer.json()
      expect(entry.warnings).toEqual(['ko_without_nc'])
      expect(entry.nc_proposal.entry_ids).toEqual([entry.id])
      await expect(flyout).toHaveCount(0)
      await expect(panel.locator(`[data-test-subj="haccp-entry-row-${entry.id}"]`)).toContainText(`Laboratorio ${mark}`)
      await expect(panel.locator(`[data-test-subj="haccp-entry-row-${entry.id}"] [data-test-subj="haccp-entry-ko-badge"]`)).toBeVisible()
    })

    let nc
    await test.step('The warning offers the non-conformity, filled in from the entry', async () => {
      const warning = page.locator('[data-test-subj="haccp-entry-ko-warning"]')
      await expect(warning).toBeVisible()
      await warning.locator('[data-test-subj="haccp-entry-open-nc"]').click()
      const flyout = page.locator('[data-test-subj="haccp-nc-flyout"]')
      await expect(flyout.locator('[data-test-subj="haccp-nc-description"]')).toHaveValue(new RegExp(point))
      await expect(flyout.locator('[data-test-subj="haccp-nc-proposal"]')).toBeVisible()
      await flyout.locator('[data-test-subj="haccp-nc-immediate"]').fill('Acqua di rete per il lavaggio fino al nuovo esito')
      const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/haccp/non-conformities/'))
      await flyout.locator('[data-test-subj="haccp-nc-save"]').click()
      const answer = await sent
      expect(answer.status()).toBe(201)
      nc = await answer.json()
      expect(nc.entries.length).toBe(1)
      await expect(flyout).toHaveCount(0)
      await expect(page.locator('[data-test-subj="haccp-entry-ko-warning"]')).toHaveCount(0)
    })

    await test.step('H-02: without a corrective action it does not close', async () => {
      await page.locator('[data-test-subj="haccp-tab-non_conformities"]').click()
      await expect(page).toHaveURL(/\/haccp\?tab=non_conformities$/)
      const row = page.locator(`[data-test-subj="haccp-nc-row-${nc.id}"]`)
      await expect(row.locator('[data-test-subj="haccp-nc-label"]')).toHaveText(`${nc.number}/${nc.year}`)
      await row.locator('[data-test-subj="haccp-nc-open"]').click()
      const flyout = page.locator('[data-test-subj="haccp-nc-flyout"]')
      await expect(flyout.locator('[data-test-subj="haccp-nc-status"]')).toHaveText(/^(Aperta|Open)$/)
      const refused = page.waitForResponse((response) => response.url().endsWith(`/api/v1/haccp/non-conformities/${nc.id}/close/`))
      await flyout.locator('[data-test-subj="haccp-nc-close"]').click()
      const answer = await refused
      expect(answer.status()).toBe(400)
      expect((await answer.json()).code).toBe('corrective_action_required')
      await expect(flyout.locator('[data-test-subj="haccp-nc-error"]')).toContainText(/azione correttiva|corrective action/)
      await expect(flyout.locator('[data-test-subj="haccp-nc-status"]')).toHaveText(/^(Aperta|Open)$/)
    })

    await test.step('With it, it closes; then it is verified once', async () => {
      const flyout = page.locator('[data-test-subj="haccp-nc-flyout"]')
      await flyout.locator('[data-test-subj="haccp-nc-corrective"]').fill(`Pozzo sanificato e nuova analisi ${mark}`)
      await flyout.locator('[data-test-subj="haccp-nc-close"]').click()
      await expect(flyout.locator('[data-test-subj="haccp-nc-status"]')).toHaveText(/^(Chiusa|Closed)$/)
      await expect(flyout.locator('[data-test-subj="haccp-nc-corrective"]')).toHaveAttribute('readonly', '')
      await flyout.locator('[data-test-subj="haccp-nc-verification"]').fill('Nuova analisi conforme')
      await flyout.locator('[data-test-subj="haccp-nc-verify"]').click()
      await expect(flyout.locator('[data-test-subj="haccp-nc-verified"]')).toBeVisible()
      await flyout.locator('[data-test-subj="haccp-nc-cancel"]').click()
      await page.locator('[data-test-subj="haccp-nc-filter-closed"]').click()
      await expect(page.locator(`[data-test-subj="haccp-nc-row-${nc.id}"] [data-test-subj="haccp-nc-row-status"]`)).toHaveText(/^(Chiusa|Closed)$/)
    })

    await test.step('An entry is voided with its reason, never edited', async () => {
      const again = await openRegister(page, 'drinking_water')
      await again.locator('[data-test-subj="haccp-entry-new"]').click()
      const flyout = page.locator('[data-test-subj="haccp-entry-flyout"]')
      await flyout.locator('[data-test-subj="haccp-entry-field-laboratory"]').fill(`Doppione ${mark}`)
      await flyout.locator('[data-test-subj="haccp-entry-outcome"]').selectOption('ok')
      const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/haccp/entries/'))
      await flyout.locator('[data-test-subj="haccp-entry-save"]').click()
      const entry = await (await sent).json()
      const row = again.locator(`[data-test-subj="haccp-entry-row-${entry.id}"]`)
      await row.locator('[data-test-subj="haccp-entry-void"]').click()
      const modal = page.locator('[data-test-subj="haccp-void-modal"]')
      await modal.locator('[data-test-subj="haccp-void-reason"]').fill('Registrato due volte')
      await modal.locator('[data-test-subj="haccp-void-confirm"]').click()
      await expect(modal).toHaveCount(0)
      await expect(row).toHaveCount(0)
      await again.locator('[data-test-subj="haccp-entries-include-voided"]').click()
      await expect(row.locator('[data-test-subj="haccp-entry-voided"]')).toBeVisible()
    })
  })

  test('H-04: la non conformità di un lotto mostra i DDT dei destinatari', async ({ page }) => {
    const { run, note, customer } = await withAdmin(async (client, request) => {
      const b = bottlingApi(request)
      return b.withMillData(async () => {
        const deposit = await b.deposit('500.00')
        const order = await b.order(deposit.customer, [['LAT5', 30]])
        const { run: lot } = await b.run(order, deposit.tank, '137.40', [['LAT5', 30]])
        const format = await b.format('LAT5')
        const issued = await client.post('/delivery-notes/', {
          customer_id: deposit.customer.id, lines: [{ kind: 'packaged', run_id: lot.id, format_id: format.id, units: 30 }],
        })
        expect(issued.status()).toBe(201)
        return { run: lot, note: (await issued.json()).note, customer: deposit.customer }
      })
    })
    await loginAs(page, 'office')
    await page.goto('/haccp?tab=non_conformities')
    await page.locator('[data-test-subj="haccp-nc-new"]').click()
    const flyout = page.locator('[data-test-subj="haccp-nc-flyout"]')
    await flyout.locator('[data-test-subj="haccp-nc-description"]').fill(`Difetto di odore sul lotto ${run.lot_code}`)
    const lots = flyout.locator('[data-test-subj="haccp-nc-lots"]')
    await lots.locator('[data-test-subj="haccp-nc-lots-search"]').fill(run.lot_code)
    // the option's name carries the highlight of the search: matched by its text
    await page.getByRole('option').filter({ hasText: run.lot_code }).first().click()
    await expect(lots).toContainText(run.lot_code)
    const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/haccp/non-conformities/'))
    await flyout.locator('[data-test-subj="haccp-nc-save"]').click()
    const answer = await sent
    expect(answer.status()).toBe(201)
    const nc = await answer.json()
    expect(nc.lots.map((lot) => lot.lot_code)).toEqual([run.lot_code])
    await expect(flyout.locator('[data-test-subj="haccp-nc-title"]')).toContainText(`${nc.number}/${nc.year}`)
    const trace = flyout.locator(`[data-test-subj="haccp-nc-trace-${run.lot_code}"]`)
    const ddt = trace.locator(`[data-test-subj="haccp-nc-ddt-${note.id}"]`)
    await expect(ddt).toContainText(`${note.number}/${note.year}`)
    await expect(ddt).toContainText(customer.customer_number)
    await expect(ddt).toContainText(/150[.,]00 L/)
  })

  test("H-03: l'attestato di formazione è degli amministratori; l'ufficio ne vede il conteggio, e scaduto entra nel riepilogo", async ({ page, browser }) => {
    const person = `Persona E2E ${stamp()}`
    await loginAs(page, 'admin')
    await page.goto('/haccp?tab=documents')

    await test.step('The administrator records an expired certificate', async () => {
      const section = page.locator('[data-test-subj="haccp-training-section"]')
      await section.locator('[data-test-subj="haccp-training-new"]').click()
      const flyout = page.locator('[data-test-subj="haccp-document-flyout"]')
      await expect(flyout.locator('[data-test-subj="haccp-training-notice"]')).toBeVisible()
      await flyout.locator('[data-test-subj="haccp-document-person-name"]').fill(person)
      await flyout.locator('[data-test-subj="haccp-document-course"]').fill('Alimentarista HACCP')
      await flyout.locator('[data-test-subj="haccp-document-hours"]').fill('8')
      await flyout.locator('[data-test-subj="haccp-document-valid-from"]').fill(dayOffset(-400))
      await flyout.locator('[data-test-subj="haccp-document-valid-to"]').fill(dayOffset(-1))
      const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/haccp/training/'))
      await flyout.locator('[data-test-subj="haccp-document-save"]').click()
      const answer = await sent
      expect(answer.status()).toBe(201)
      const certificate = await answer.json()
      const row = section.locator(`[data-test-subj="haccp-training-row-${certificate.id}"]`)
      await expect(row).toContainText(person)
      await expect(row.locator('[data-test-subj="haccp-document-status"]')).toHaveText(/^(Scaduto|Expired)$/)
    })

    await test.step('The office sees the counts, never the name, and cannot read the certificates', async () => {
      const office = await browser.newPage()
      try {
        await loginAs(office, 'office')
        await office.goto('/haccp?tab=documents')
        const restricted = office.locator('[data-test-subj="haccp-training-restricted"]')
        await expect(restricted).toBeVisible()
        await expect(restricted.locator('[data-test-subj="haccp-training-counts"]')).toContainText(/scadut|expired/)
        await expect(office.locator('[data-test-subj="haccp-training-table"]')).toHaveCount(0)
        await expect(office.locator('body')).not.toContainText(person)
        expect((await api(office).get('/haccp/training/')).status()).toBe(403)
        const summary = await api(office).getJson('/staff-alerts/summary/')
        expect(summary.haccp_documents).toBeGreaterThanOrEqual(1)
        expect(JSON.stringify(summary)).not.toContain(person)
      } finally {
        await office.close()
      }
    })
  })

  test("l'ufficio registra una dichiarazione MOCA in scadenza e la annulla con il motivo; le temperature sono in sola lettura", async ({ page }) => {
    const supplier = `Inox E2E ${stamp()}`
    await loginAs(page, 'office')
    await page.goto('/haccp?tab=documents')
    await page.locator('[data-test-subj="haccp-document-new"]').click()
    const flyout = page.locator('[data-test-subj="haccp-document-flyout"]')
    await flyout.locator('[data-test-subj="haccp-document-kind"]').selectOption('moca_declaration')
    await flyout.locator('[data-test-subj="haccp-document-title"]').fill('Dichiarazione di conformità delle tubazioni')
    await flyout.locator('[data-test-subj="haccp-document-save"]').click()
    await expect(flyout).toContainText(/Obbligatorio|Required/)
    await flyout.locator('[data-test-subj="haccp-document-supplier"]').fill(supplier)
    await flyout.locator('[data-test-subj="haccp-document-material"]').fill('Acciaio AISI 304')
    await flyout.locator('[data-test-subj="haccp-document-valid-to"]').fill(dayOffset(10))
    const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/haccp/documents/'))
    await flyout.locator('[data-test-subj="haccp-document-save"]').click()
    const document = await (await sent).json()
    const row = page.locator(`[data-test-subj="haccp-document-row-${document.id}"]`)
    await expect(row).toContainText(supplier)
    await expect(row.locator('[data-test-subj="haccp-document-status"]')).toHaveText(/Scade tra 10 giorni|Expires in 10 days/)

    await row.locator('[data-test-subj="haccp-document-void"]').click()
    const modal = page.locator('[data-test-subj="haccp-void-modal"]')
    await modal.locator('[data-test-subj="haccp-void-reason"]').fill('Sostituita dalla nuova dichiarazione')
    await modal.locator('[data-test-subj="haccp-void-confirm"]').click()
    await expect(row).toHaveCount(0)
    await page.locator('[data-test-subj="haccp-documents-include-voided"]').click()
    await expect(row.locator('[data-test-subj="haccp-document-status"]')).toHaveText(/^(Annullato|Voided)$/)

    await page.locator('[data-test-subj="haccp-tab-temperatures"]').click()
    await expect(page.locator('[data-test-subj="haccp-temperatures-table"]')).toBeVisible()
    await expect(page.locator('[data-test-subj="haccp-cold-limit"]')).toContainText(/27/)
    await expect(page.locator('[data-test-subj="haccp-room-table"]')).toBeVisible()
    expect((await api(page).post('/haccp/temperatures/', { celsius: '20.0' })).status()).toBe(405)
  })

  test('H-1: un documento sostituito resta «sostituito», non annullato; H-2: le modifiche di una non conformità restano nello storico', async ({ page }) => {
    const mark = stamp()
    await loginAs(page, 'office')
    const client = api(page)
    const created = await client.post('/haccp/documents/', { kind: 'moca_declaration', title: `Dichiarazione guarnizioni ${mark}`,
      supplier: `Guarnizioni E2E ${mark}`, material: 'EPDM', valid_to: dayOffset(20) })
    expect(created.status()).toBe(201)
    const old = await created.json()

    await test.step('The newer declaration supersedes the older one', async () => {
      await page.goto('/haccp?tab=documents')
      await expect(page.locator(`[data-test-subj="haccp-document-row-${old.id}"]`)).toBeVisible()
      await page.locator('[data-test-subj="haccp-document-new"]').click()
      const flyout = page.locator('[data-test-subj="haccp-document-flyout"]')
      await flyout.locator('[data-test-subj="haccp-document-kind"]').selectOption('moca_declaration')
      await flyout.locator('[data-test-subj="haccp-document-title"]').fill(`Dichiarazione guarnizioni 2027 ${mark}`)
      await flyout.locator('[data-test-subj="haccp-document-supplier"]').fill(`Guarnizioni E2E ${mark}`)
      await flyout.locator('[data-test-subj="haccp-document-material"]').fill('EPDM')
      await flyout.locator('[data-test-subj="haccp-document-supersedes"]').selectOption(String(old.id))
      const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/haccp/documents/'))
      await flyout.locator('[data-test-subj="haccp-document-save"]').click()
      const answer = await sent
      expect(answer.status()).toBe(201)
      expect(answer.request().postDataJSON()).toMatchObject({ supersedes_id: old.id })
      const newer = await answer.json()
      expect(newer.supersedes_ids).toEqual([old.id])
      await expect(page.locator(`[data-test-subj="haccp-document-row-${newer.id}"]`)).toBeVisible()
      // no longer in force: out of the list, in the history as superseded (never voided)
      const row = page.locator(`[data-test-subj="haccp-document-row-${old.id}"]`)
      await expect(row).toHaveCount(0)
      await page.locator('[data-test-subj="haccp-documents-include-voided"]').click()
      await expect(row.locator('[data-test-subj="haccp-document-status"]')).toHaveText(/^(Sostituito|Superseded)$/)
      await expect(row.locator('[data-test-subj="haccp-document-superseded-by"]')).toContainText(String(newer.id))
      const stored = (await (await client.get('/haccp/documents/?include_voided=true&include_superseded=true')).json()).results
        .find((item) => item.id === old.id)
      expect(stored).toMatchObject({ status: 'superseded', superseded_by_id: newer.id, voided_at: null, void_reason: '' })
    })

    await test.step('The edits of a non-conformity keep the versions of its texts', async () => {
      const opened = await client.post('/haccp/non-conformities/', { description: `Guarnizione del decanter usurata ${mark}` })
      expect(opened.status()).toBe(201)
      const nc = await opened.json()
      await page.goto('/haccp?tab=non_conformities')
      const row = page.locator(`[data-test-subj="haccp-nc-row-${nc.id}"]`)
      await row.locator('[data-test-subj="haccp-nc-open"]').click()
      const flyout = page.locator('[data-test-subj="haccp-nc-flyout"]')
      await expect(flyout.locator('[data-test-subj="haccp-nc-history"]')).toHaveCount(0) // never edited
      await flyout.locator('[data-test-subj="haccp-nc-cause"]').fill(`Usura per ore di lavoro ${mark}`)
      const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith(`/api/v1/haccp/non-conformities/${nc.id}/`))
      await flyout.locator('[data-test-subj="haccp-nc-save"]').click()
      const answer = await saved
      expect(answer.status()).toBe(200)
      expect((await answer.json()).history.map((version) => [version.version, version.event, version.changed_fields])).toEqual([
        [1, 'opened', ['description']], [2, 'updated', ['cause']]])
      // the flyout stays open with the saved non-conformity: its history now has two versions
      const history = flyout.locator('[data-test-subj="haccp-nc-history"]')
      await expect(history).toContainText(/Storico delle versioni \(2\)|Version history \(2\)/)
      await history.getByRole('button', { name: /Storico delle versioni|Version history/ }).click()
      await expect(history.locator('[data-test-subj="haccp-nc-version-2"]')).toContainText(`Usura per ore di lavoro ${mark}`)
      await expect(history.locator('[data-test-subj="haccp-nc-version-1"]')).not.toContainText('Usura per ore di lavoro')
      await expect(history).not.toContainText('e2e.office')
    })
  })
})
