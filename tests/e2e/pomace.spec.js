const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { api } = require('./helpers/fase2')
const { millDay, pomaceApi, pomaceKg, restoreRules, saveRules } = require('./helpers/pomace')
const { sianApi } = require('./helpers/sian')

// WG-S (docs/specs/parere-ondata-g.md §2; the orchestrator's decision: pomace, vegetation water and
// spreading are tabs of the by-products page). WGS-1: the administrator sets the pomace percentage
// declared to SIAN; a completed milling produces its theoretical pomace with no SIAN line (S-01).
// WGS-2: the office records an exit to a pomace plant with its counterparty: its G3 draft waits for
// the administrator, its DDT of the "cessione sansa" is issued and printed (S-02); a G9 reuse
// without a counterparty has its DDT to the mill's own site (fix round, S-8). WGS-3: a waste exit
// needs its FIR file and has no code; the inventory below the book makes a G6 (S-05, S-14). WGS-4:
// a vegetation water container, its opening balance (the administrator's) and the waste exit that
// asks for the FIR.
// WGS-5: without a region the spreading is off; with the national rules a plot, a notice to the
// mayor (draft, PDF, sent without the technical report only once confirmed: S-3), a mayor's
// ordinance that suspends the comune for the day (a spreading refused `spreading_suspended`, the
// administrator revokes it: S-5) and a spreading with the declarations of the day (S-4) refused
// by the rules (no plant cycle yet in the E2E stack: `limit_missing`; else the notice of a later
// year: `notice_missing`, S-1). WGS-7: the office reverses its measure of a milling's water until
// the milling's SIAN line is confirmed (403 milling_sian_confirmed), then the administrator. The
// rules and the mill's data are restored in afterAll. UI in either language, patterns for both.

const PDF = { name: 'documento.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 E2E\n%%EOF\n') }

test.describe.serial('Sottoprodotti: sansa, acque di vegetazione e spandimento', () => {
  test.describe.configure({ timeout: 120_000 })
  let exitId = null

  test.beforeAll(saveRules)
  test.afterAll(restoreRules)

  test('WGS-1: the percentage declared to SIAN, and a milling produces its theoretical pomace', async ({ page }) => {
    await loginAs(page, 'admin')
    const helper = pomaceApi(page)

    await test.step('The administrator sets 40 % and the mill as the owner', async () => {
      await page.goto('/admin_policies')
      await page.locator('[data-test-subj="admin-policies-tab-byproducts"]').click()
      const panel = page.locator('[data-test-subj="policy-pomace-panel"]')
      await panel.locator('[data-test-subj="policy-pomace-sian_pomace_percent"]').fill('40')
      await panel.getByLabel(/^(frantoio|the mill)$/).check()
      const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith('/admin-policy/byproducts/'))
      await panel.locator('[data-test-subj="policy-pomace-save"]').click()
      expect((await saved).status()).toBe(200)
      await expect(page.locator('[data-test-subj="policy-pomace-saved"]')).toBeVisible() // a toast
    })

    let ticket = null
    await test.step('A milling of the day: its pomace in the book, no SIAN line', async () => {
      const before = await helper.summary()
      ticket = await helper.milledPartita()
      const produced = pomaceKg(ticket.olives_kg, '40.00')
      const after = await helper.summary()
      expect(Number(after.mill_book_kg) - Number(before.mill_book_kg)).toBeCloseTo(Number(produced), 2)
      await page.goto('/byproducts?tab=pomace')
      await expect(page.locator('[data-test-subj="pomace-percent"]')).toContainText(/40[.,]00\s%/)
      const listing = await helper.client.getJson('/pomace/movements/?kind=theoretical_production&page_size=5')
      const row = listing.results.find((item) => item.ticket?.id === ticket.id)
      expect(row.kg).toBe(produced)
      expect(row.sian).toBeNull()
      const tableRow = page.locator(`[data-test-subj="pomace-movement-row-${row.id}"]`)
      await expect(tableRow).toContainText(/Produzione teorica|Theoretical production/)
      await expect(tableRow).toContainText(/Nessuna riga|No line/)
    })

    await test.step('Who keeps the pomace of the partita: the customer, then the rule again', async () => {
      const row = page.locator(`[data-test-subj="pomace-partita-row-${ticket.id}"]`)
      const owner = row.locator(`[data-test-subj="pomace-partita-owner-${ticket.id}"]`)
      await expect(owner).toContainText(/Frantoio|Mill/)
      const choose = async (choice, expected) => {
        await row.locator(`[data-test-subj="pomace-partita-owner-edit-${ticket.id}"]`).click()
        const modal = page.locator('[data-test-subj="pomace-partita-owner-modal"]')
        await modal.locator(`[data-test-subj="pomace-partita-owner-choice-${choice}"] input`).check()
        const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith(`/pomace/partite/${ticket.id}/`))
        await modal.locator('[data-test-subj="confirmModalConfirmButton"]').click()
        expect((await saved).status()).toBe(200)
        await expect(modal).toHaveCount(0)
        await expect(owner).toContainText(expected)
      }
      await choose('customer', /Cliente|Customer/)
      expect((await helper.client.getJson(`/pomace/partite/${ticket.id}/`)).customer_keeps).toBe(true)
      await choose('policy', /Frantoio|Mill/)
      expect((await helper.client.getJson(`/pomace/partite/${ticket.id}/`)).customer_keeps_pomace).toBeNull()
    })
  })

  test('WGS-2: an exit to the pomace plant, its G3 draft and its DDT', async ({ page }) => {
    await loginAs(page, 'office')
    const helper = pomaceApi(page)
    const company = await helper.company()
    await page.goto('/byproducts?tab=pomace')

    await test.step('The office records 100 kg to the pomace plant with the company', async () => {
      await page.locator('[data-test-subj="pomace-exit-new"]').click()
      const flyout = page.locator('[data-test-subj="pomace-exit-flyout"]')
      await flyout.locator('[data-test-subj="pomace-exit-destination"]').selectOption('pomace_plant')
      await expect(flyout).toContainText(/G3/)
      await flyout.locator('[data-test-subj="pomace-exit-kg"]').fill('100')
      await expect(flyout.locator('[data-test-subj="pomace-exit-save"]')).toBeDisabled() // the counterparty of a G3
      await flyout.locator('[data-test-subj="pomace-exit-counterparty"]').getByRole('combobox').fill(company.customer_number)
      await page.getByRole('listbox').getByRole('option', { name: new RegExp(company.customer_number) }).click()
      const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/pomace/exits/'))
      await flyout.locator('[data-test-subj="pomace-exit-save"]').click()
      const answer = await saved
      expect(answer.status()).toBe(201)
      const movement = await answer.json()
      exitId = movement.id
      expect(movement).toMatchObject({ kg: '100.00', code: 'G3', sian: { code: 'G3', status: 'draft' } })
      await expect(flyout).toHaveCount(0)
      const row = page.locator(`[data-test-subj="pomace-movement-row-${exitId}"]`)
      await expect(row.locator(`[data-test-subj="pomace-sian-${exitId}"]`)).toContainText(/G3 · (bozza|draft)/)
      await expect(row.locator(`[data-test-subj="pomace-kg-${exitId}"]`)).toContainText(/[-−]100 kg/) // the kg out, signed
    })

    await test.step('Its DDT of the pomace, issued and printed', async () => {
      const row = page.locator(`[data-test-subj="pomace-movement-row-${exitId}"]`)
      await row.locator(`[data-test-subj="pomace-ddt-${exitId}"]`).click()
      const modal = page.locator('[data-test-subj="pomace-ddt-form-modal"]')
      await expect(modal).toContainText(/Sansificio/)
      const issued = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/pomace/movements/${exitId}/ddt/`))
      await modal.locator('[data-test-subj="pomace-ddt-form-save"]').click()
      const answer = await issued
      expect(answer.status()).toBe(201)
      const { note } = await answer.json()
      expect(note).toMatchObject({ kind: 'pomace', reason: 'Vendita sansa vergine di oliva', total_kg: '100.00' })
      await expect(modal).toHaveCount(0)
      await expect(row.locator(`[data-test-subj="pomace-ddt-label-${exitId}"]`)).toContainText(note.label)
      const printed = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/delivery-notes/${note.id}/pdf/`))
      await row.locator(`[data-test-subj="pomace-ddt-print-${exitId}"]`).click()
      const pdf = await printed
      expect(pdf.status()).toBe(200)
      expect(pdf.headers()['content-type']).toContain('application/pdf')
      // the draft takes the DDT as its document; it is never sent from here
      const current = await helper.movement(exitId)
      expect(current.sian.status).toBe('draft')
      const line = await helper.client.getJson(`/sian/operations/${current.sian.id}/`)
      expect(line).toMatchObject({ pomace_kg: '100.00', oil_kg: null, document_type: 'ddt', document_number: note.label })
    })

    await test.step('A G9 reuse without a counterparty: its DDT goes to the mill\'s own site (S-8)', async () => {
      await page.locator('[data-test-subj="pomace-exit-new"]').click()
      const flyout = page.locator('[data-test-subj="pomace-exit-flyout"]')
      await flyout.locator('[data-test-subj="pomace-exit-destination"]').selectOption('own_reuse')
      await flyout.locator('[data-test-subj="pomace-exit-kg"]').fill('50')
      const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/pomace/exits/'))
      await flyout.locator('[data-test-subj="pomace-exit-save"]').click()
      const reuse = await (await saved).json()
      expect(reuse).toMatchObject({ kg: '50.00', code: 'G9', counterparty: null, ddt_allowed: true })
      await expect(flyout).toHaveCount(0)
      const row = page.locator(`[data-test-subj="pomace-movement-row-${reuse.id}"]`)
      await row.locator(`[data-test-subj="pomace-ddt-${reuse.id}"]`).click()
      const modal = page.locator('[data-test-subj="pomace-ddt-form-modal"]')
      await expect(modal.locator('[data-test-subj="pomace-ddt-form-to"]')).toContainText(/sede propria|own site/i)
      await modal.locator('[data-test-subj="pomace-ddt-form-notes"]').fill('Destinazione: stabilimento di Andria')
      const issued = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/pomace/movements/${reuse.id}/ddt/`))
      await modal.locator('[data-test-subj="pomace-ddt-form-save"]').click()
      const answer = await issued
      expect(answer.status()).toBe(201)
      const { note } = await answer.json()
      expect(note).toMatchObject({ kind: 'pomace', customer: null, recipient: { own_site: true, customer_number: null } })
      await expect(modal).toHaveCount(0)
      await expect(row.locator(`[data-test-subj="pomace-ddt-label-${reuse.id}"]`)).toContainText(note.label)
    })
  })

  test('WGS-3: a waste exit needs its FIR file; the inventory below the book makes a G6', async ({ page }) => {
    await loginAs(page, 'office')
    const helper = pomaceApi(page)
    await page.goto('/byproducts?tab=pomace')

    await test.step('A waste: EER, FIR number and the FIR file; no code until the administrator chooses it', async () => {
      await page.locator('[data-test-subj="pomace-exit-new"]').click()
      const flyout = page.locator('[data-test-subj="pomace-exit-flyout"]')
      await flyout.locator('[data-test-subj="pomace-exit-destination"]').selectOption('waste')
      await flyout.locator('[data-test-subj="pomace-exit-kg"]').fill('20')
      await flyout.locator('[data-test-subj="pomace-exit-eer"]').fill('020301')
      await flyout.locator('[data-test-subj="pomace-exit-fir-number"]').fill(`FIR-E2E-${Date.now() % 100000}`)
      await expect(flyout.locator('[data-test-subj="pomace-exit-save"]')).toBeDisabled()
      await flyout.locator('input[type="file"]').setInputFiles(PDF)
      const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/pomace/exits/'))
      await flyout.locator('[data-test-subj="pomace-exit-save"]').click()
      const movement = await (await saved).json()
      expect(movement).toMatchObject({ destination: 'waste', has_fir: true, code: null, sian: { code: null, needs_code: true } })
      await expect(flyout).toHaveCount(0)
      await expect(page.locator(`[data-test-subj="pomace-sian-${movement.id}"]`)).toContainText(/Codice da scegliere|Code to choose/)
      // the FIR uploaded comes back from the protected archive, as a download
      const download = page.waitForEvent('download')
      await page.locator(`[data-test-subj="pomace-fir-download-${movement.id}"]`).click()
      expect((await download).suggestedFilename()).toMatch(/\.pdf$/i)
    })

    await test.step('The count 10 kg below the book: a G6 of 10 kg', async () => {
      const preview = await helper.client.getJson(`/pomace/inventories/preview/?counted_on=${millDay()}`)
      const physical = (Number(preview.theoretical_kg) - 10).toFixed(2)
      await page.locator('[data-test-subj="pomace-inventory-new"]').click()
      const modal = page.locator('[data-test-subj="pomace-inventory-modal"]')
      await expect(modal.locator('[data-test-subj="pomace-inventory-book"]')).toContainText(/kg/)
      await modal.locator('[data-test-subj="pomace-inventory-physical"]').fill(physical)
      await expect(modal.locator('[data-test-subj="pomace-inventory-preview"]')).toContainText(/G6/)
      await modal.locator('input[type="file"]').setInputFiles(PDF)
      const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/pomace/inventories/'))
      await modal.locator('[data-test-subj="pomace-inventory-save"]').click()
      const inventory = await (await saved).json()
      expect(inventory).toMatchObject({ difference_kg: '-10.00', code: 'G6', has_report: true, sian: { code: 'G6', status: 'draft' } })
      await expect(modal).toHaveCount(0)
      await expect(page.locator(`[data-test-subj="pomace-inventory-difference-${inventory.id}"]`)).toContainText(/G6/)
      // the reversal is the administrators' (stock_adjustment_roles)
      await expect(page.locator(`[data-test-subj="pomace-inventory-void-${inventory.id}"]`)).toHaveCount(0)
      const download = page.waitForEvent('download')
      await page.locator(`[data-test-subj="pomace-inventory-report-download-${inventory.id}"]`).click()
      expect((await download).suggestedFilename()).toMatch(/\.pdf$/i)
    })
  })

  test('WGS-4: a vegetation water container, its opening balance and a waste exit that asks for the FIR', async ({ page }) => {
    // an opening balance is the stock adjusters' (stock_adjustment_roles: the administrators by default)
    await loginAs(page, 'admin')
    const code = `V${Date.now() % 1000000}`
    await page.goto('/byproducts?tab=vegetation_water')

    await test.step('The container, the default of the millings', async () => {
      await page.locator('[data-test-subj="vegwater-container-new"]').click()
      const modal = page.locator('[data-test-subj="vegwater-container-modal"]')
      await modal.locator('[data-test-subj="vegwater-container-code"]').fill(code)
      await modal.locator('[data-test-subj="vegwater-container-name"]').fill('Vasca E2E')
      await modal.locator('[data-test-subj="vegwater-container-volume_m3"]').fill('50')
      await modal.locator('[data-test-subj="vegwater-container-comune_code"]').fill('072006')
      await modal.locator('[data-test-subj="vegwater-container-is_default"]').check()
      await modal.locator('[data-test-subj="vegwater-container-save"]').click()
      await expect(modal).toHaveCount(0)
      await expect(page.locator(`[data-test-subj="vegwater-container-${code}"]`)).toContainText(/Vasca E2E/)
    })

    await test.step('Its opening balance of 10 m³: the age starts today', async () => {
      await page.locator('[data-test-subj="vegwater-movement-new"]').click()
      const modal = page.locator('[data-test-subj="vegwater-movement-modal"]')
      // the new container is the default: the modal starts on it
      await expect(modal.locator('[data-test-subj="vegwater-movement-container"] option:checked')).toContainText(code)
      await modal.locator('[data-test-subj="vegwater-movement-kind"]').selectOption('opening_balance')
      await modal.locator('[data-test-subj="vegwater-movement-m3"]').fill('10')
      await expect(modal.locator('[data-test-subj="vegwater-movement-save"]')).toBeDisabled() // the reason
      await modal.locator('[data-test-subj="vegwater-movement-reason"]').fill('Giacenza alla messa in servizio')
      await modal.locator('[data-test-subj="vegwater-movement-save"]').click()
      await expect(modal).toHaveCount(0)
      await expect(page.locator(`[data-test-subj="vegwater-stock-${code}"]`)).toContainText(/10[.,]000 m³/)
      await expect(page.locator(`[data-test-subj="vegwater-age-${code}"]`)).toHaveAttribute('data-state', 'ok')
    })

    await test.step('A waste exit is saved only with EER, FIR number and FIR', async () => {
      await page.locator('[data-test-subj="vegwater-movement-new"]').click()
      const modal = page.locator('[data-test-subj="vegwater-movement-modal"]')
      await expect(modal.locator('[data-test-subj="vegwater-movement-container"] option:checked')).toContainText(code)
      await modal.locator('[data-test-subj="vegwater-movement-kind"]').selectOption('waste_exit')
      await modal.locator('[data-test-subj="vegwater-movement-m3"]').fill('4')
      await modal.locator('[data-test-subj="vegwater-movement-eer"]').fill('020399')
      await modal.locator('[data-test-subj="vegwater-movement-fir-number"]').fill('FIR-AV-1')
      await expect(modal.locator('[data-test-subj="vegwater-movement-save"]')).toBeDisabled()
      await modal.locator('input[type="file"]').setInputFiles(PDF)
      await modal.locator('[data-test-subj="vegwater-movement-save"]').click()
      await expect(modal).toHaveCount(0)
      await expect(page.locator(`[data-test-subj="vegwater-stock-${code}"]`)).toContainText(/6[.,]000 m³/)
    })
  })

  test('WGS-5: the spreading, off without a region, then a plot, a notice and a spreading refused by the rules', async ({ page }) => {
    test.setTimeout(240_000) // the ordinance and the administrator's revocation as well
    const stamp = Date.now() % 100000
    await loginAs(page, 'office')
    await page.goto('/byproducts?tab=spreading')
    await expect(page.locator('[data-test-subj="spreading-off"]')).toBeVisible()

    await test.step('The administrator chooses the national rules', async () => {
      await loginAs(page, 'admin')
      await page.goto('/admin_policies')
      await page.locator('[data-test-subj="admin-policies-tab-spreading"]').click()
      const panel = page.locator('[data-test-subj="policy-spreading-panel"]')
      await expect(panel.locator('[data-test-subj="policy-spreading-rule-set-national"]')).toBeVisible()
      await panel.locator('[data-test-subj="policy-spreading-spreading_region"]').selectOption('national')
      await panel.locator('[data-test-subj="policy-spreading-save"]').click()
      await expect(page.locator('[data-test-subj="policy-spreading-saved"]')).toBeVisible() // a toast
    })

    await loginAs(page, 'office')
    await page.goto('/byproducts?tab=spreading')
    await expect(page.locator('[data-test-subj="spreading-rule-set"]')).toContainText('L. 574/1996')

    let parcelId = null
    await test.step('A plot of 2 hectares without exclusions', async () => {
      await page.locator('[data-test-subj="spreading-parcel-new"]').click()
      const flyout = page.locator('[data-test-subj="spreading-parcel-flyout"]')
      await flyout.locator('[data-test-subj="spreading-parcel-comune_code"]').fill('072006')
      await flyout.locator('[data-test-subj="spreading-parcel-sheet"]').fill(`E${stamp}`)
      await flyout.locator('[data-test-subj="spreading-parcel-parcel"]').fill('1')
      await flyout.locator('[data-test-subj="spreading-parcel-area_ha"]').fill('2')
      await flyout.locator('[data-test-subj="spreading-parcel-holder_text"]').fill('Azienda agricola E2E')
      const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/spreading/parcels/'))
      await flyout.locator('[data-test-subj="spreading-parcel-save"]').click()
      const parcel = await (await saved).json()
      parcelId = parcel.id
      expect(parcel).toMatchObject({ area_ha: '2.0000', is_excluded: false })
      await expect(flyout).toHaveCount(0)
      await expect(page.locator('[data-test-subj="spreading-parcels"]')).toContainText(`E${stamp}/1`)
    })

    await test.step('The notice to the mayor: a draft, its PDF, then sent', async () => {
      await page.locator('[data-test-subj="spreading-subtab-notices"]').click()
      await page.locator('[data-test-subj="spreading-notice-new"]').click()
      const flyout = page.locator('[data-test-subj="spreading-notice-flyout"]')
      await flyout.locator('[data-test-subj="spreading-notice-comune"]').selectOption('072006')
      await flyout.locator('[data-test-subj="spreading-notice-recipient"]').fill('Sindaco del Comune di Bari')
      await flyout.locator('[data-test-subj="spreading-notice-from"]').fill(millDay(40))
      await flyout.locator('[data-test-subj="spreading-notice-to"]').fill(millDay(120))
      await flyout.locator('[data-test-subj="spreading-notice-plot-parcel-0"]').selectOption(String(parcelId))
      await flyout.locator('[data-test-subj="spreading-notice-plot-m3-0"]').fill('100')
      const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/spreading/notices/'))
      await flyout.locator('[data-test-subj="spreading-notice-save"]').click()
      const notice = await (await saved).json()
      expect(notice).toMatchObject({ status: 'draft', form: expect.stringMatching(/^AV(1|S)$/), comune_code: '072006' })
      await expect(flyout).toHaveCount(0)
      const row = page.locator(`[data-test-subj="spreading-notice-${notice.id}"]`)
      const printed = page.waitForResponse((response) => response.url().endsWith(`/spreading/notices/${notice.id}/pdf/`))
      await row.locator(`[data-test-subj="spreading-notice-pdf-${notice.id}"]`).click()
      const pdf = await printed
      expect([pdf.status(), pdf.headers()['content-type']]).toEqual([200, 'application/pdf'])
      // no technical report attached: art. 3 wants it with every notice, the sending asks to confirm (S-3)
      await expect(row.locator(`[data-test-subj="spreading-notice-report-missing-${notice.id}"]`)).toBeVisible()
      await row.locator(`[data-test-subj="spreading-notice-send-${notice.id}"]`).click()
      const modal = page.locator('[data-test-subj="spreading-send-modal"]')
      await modal.locator('[data-test-subj="spreading-send-protocol"]').fill(`PG E2E ${stamp}`)
      await expect(modal.locator('[data-test-subj="spreading-send-report-missing"]')).toBeVisible()
      await expect(modal.locator('[data-test-subj="spreading-send-save"]')).toBeDisabled()
      await modal.locator('[data-test-subj="spreading-send-confirm-report"]').check()
      const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/spreading/notices/${notice.id}/send/`))
      await modal.locator('[data-test-subj="spreading-send-save"]').click()
      expect(JSON.parse((await sent).request().postData())).toMatchObject({ acknowledge: ['technical_report_missing'] })
      await expect(modal).toHaveCount(0)
      await expect(row.locator(`[data-test-subj="spreading-notice-status-${notice.id}"]`)).toContainText(/Inviata|Sent/)
    })

    // the event form: the plot, 10 m³, no container and the two declarations of the day (S-4)
    const fillEvent = async (modal) => {
      await modal.locator('[data-test-subj="spreading-event-parcel"]').selectOption(String(parcelId))
      await modal.locator('[data-test-subj="spreading-event-m3"]').fill('10')
      await modal.locator('[data-test-subj="spreading-event-container"]').selectOption('')
      await expect(modal.locator('[data-test-subj="spreading-event-save"]')).toBeDisabled()
      await modal.locator('[data-test-subj="spreading-event-declared_no_vegetable_crops"]').check()
      await modal.locator('[data-test-subj="spreading-event-declared_soil_suitable"]').check()
    }

    let ordinanceId = null
    await test.step('The mayor suspends the spreading in the comune: a spreading is refused by the ordinance (S-5)', async () => {
      await page.locator('[data-test-subj="spreading-subtab-ordinances"]').click()
      await page.locator('[data-test-subj="spreading-ordinance-new"]').click()
      const modal = page.locator('[data-test-subj="spreading-ordinance-modal"]')
      await modal.locator('[data-test-subj="spreading-ordinance-comune_code"]').selectOption('072006')
      await modal.locator('[data-test-subj="spreading-ordinance-reference"]').fill(`Ord. E2E ${stamp}`)
      await modal.locator('[data-test-subj="spreading-ordinance-valid_to"]').fill(millDay(0)) // today only, whatever happens next
      await expect(modal.locator('[data-test-subj="spreading-ordinance-save"]')).toBeDisabled() // neither a suspension nor a limit
      await modal.locator('[data-test-subj="spreading-ordinance-suspended"]').check()
      const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/spreading/ordinances/'))
      await modal.locator('[data-test-subj="spreading-ordinance-save"]').click()
      const ordinance = await (await saved).json()
      ordinanceId = ordinance.id
      expect(ordinance).toMatchObject({ comune_code: '072006', suspended: true, valid_to: millDay(0) })
      await expect(modal).toHaveCount(0)
      await expect(page.locator('[data-test-subj="spreading-ordinances-in-force"]')).toContainText(`Ord. E2E ${stamp}`)
      await expect(page.locator(`[data-test-subj="spreading-ordinance-revoke-${ordinanceId}"]`)).toHaveCount(0) // the office does not revoke

      await page.locator('[data-test-subj="spreading-subtab-events"]').click()
      await page.locator('[data-test-subj="spreading-event-new"]').click()
      const event = page.locator('[data-test-subj="spreading-event-modal"]')
      await fillEvent(event)
      const refused = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/spreading/events/'))
      await event.locator('[data-test-subj="spreading-event-save"]').click()
      const answer = await refused
      expect([answer.status(), (await answer.json()).code]).toEqual([409, 'spreading_suspended'])
      await expect(event.locator('[data-test-subj="spreading-event-error"]')).toContainText(/sospeso|suspended/i)
      await event.locator('[data-test-subj="spreading-event-cancel"]').click()
    })

    await test.step('The administrator revokes the ordinance', async () => {
      await loginAs(page, 'admin')
      await page.goto('/byproducts?tab=spreading')
      await page.locator('[data-test-subj="spreading-subtab-ordinances"]').click()
      await page.locator(`[data-test-subj="spreading-ordinance-revoke-${ordinanceId}"]`).click()
      const modal = page.locator('[data-test-subj="spreading-revoke-modal"]')
      await modal.locator('[data-test-subj="spreading-revoke-reason"]').fill('Ordinanza registrata per la prova E2E')
      const revoked = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/spreading/ordinances/${ordinanceId}/revoke/`))
      await modal.locator('[data-test-subj="spreading-revoke-confirm"]').click()
      expect((await revoked).status()).toBe(200)
      await expect(page.locator('[data-test-subj="spreading-ordinances-in-force"]')).toHaveCount(0)
      await loginAs(page, 'office')
      await page.goto('/byproducts?tab=spreading')
    })

    await test.step('A spreading today is refused by the rules: the plant has no cycle yet, or the notice is of a later year', async () => {
      await page.locator('[data-test-subj="spreading-subtab-events"]').click()
      await page.locator('[data-test-subj="spreading-event-new"]').click()
      const modal = page.locator('[data-test-subj="spreading-event-modal"]')
      await fillEvent(modal)
      const refused = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/spreading/events/'))
      await modal.locator('[data-test-subj="spreading-event-save"]').click()
      const answer = await refused
      expect(answer.status()).toBe(409)
      // the notice's year starts with its period, in 40 days (S-1): never the fallback to it
      expect(['limit_missing', 'notice_missing']).toContain((await answer.json()).code)
      await expect(modal.locator('[data-test-subj="spreading-event-error"]')).toContainText(/limite|limit|anno di spandimento|spreading year/i)
      await modal.locator('[data-test-subj="spreading-event-cancel"]').click()
      await expect(modal).toHaveCount(0)
    })
  })

  test('WGS-6: the viewer is denied the tabs of the pomace', async ({ page }) => {
    await loginAs(page, 'viewer')
    for (const tab of ['pomace', 'vegetation_water', 'spreading']) {
      await page.goto(`/byproducts?tab=${tab}`)
      await expect(page.locator('body')).toContainText(/Non hai permesso|You do not have permission/i)
      await expect(page.locator('[data-test-subj="pomace-tab"], [data-test-subj="vegwater-tab"], [data-test-subj="spreading-tab"]')).toHaveCount(0)
    }
  })

  test('WGS-7: the office reverses its water measure until the SIAN confirms the milling, then the administrator', async ({ page }) => {
    // two millings measured by the office: the SIAN line of the second one confirmed by the administrator
    const admin = await apiAs('admin')
    let open = null
    let settled = null
    try {
      const adm4 = sianApi(admin.request)
      open = (await adm4.milledT0A()).ticket
      const second = await adm4.milledT0A()
      settled = second.ticket
      await adm4.confirm([second.line.id])
    } finally {
      await admin.dispose()
    }
    await loginAs(page, 'office')
    const office = api(page)
    const container = await office.post('/vegetation-water/containers/', { code: `M${Date.now() % 1000000}`, name: 'Vasca misure E2E', volume_m3: '50.000',
      is_default: false, is_active: true })
    expect(container.status()).toBe(201)
    const containerId = (await container.json()).id
    const measure = async (ticket) => {
      const answer = await office.post('/vegetation-water/movements/', { container_id: containerId, kind: 'production', m3: '1.250', milling_batch_id: ticket.batch.id })
      expect(answer.status(), await answer.text()).toBe(201)
      return answer.json()
    }
    const openMeasure = await measure(open)
    const settledMeasure = await measure(settled)
    expect([openMeasure.milling_sian_confirmed, settledMeasure.milling_sian_confirmed]).toEqual([false, true])

    await page.goto('/byproducts?tab=vegetation_water')
    await test.step('The measure of the milling confirmed at the SIAN offers no reversal to the office', async () => {
      await expect(page.locator(`[data-test-subj="vegwater-movement-row-${settledMeasure.id}"]`)).toBeVisible()
      await expect(page.locator(`[data-test-subj="vegwater-reverse-${settledMeasure.id}"]`)).toHaveCount(0)
      const refused = await office.post(`/vegetation-water/movements/${settledMeasure.id}/reverse/`, { reason: 'Misura letta sulla vasca sbagliata' })
      expect(refused.status()).toBe(403)
      expect(await refused.json()).toMatchObject({ code: 'milling_sian_confirmed', movement_id: settledMeasure.id, milling_batch_id: settled.batch.id })
    })

    await test.step('The office reverses the other measure with a reason', async () => {
      const row = page.locator(`[data-test-subj="vegwater-movement-row-${openMeasure.id}"]`)
      await row.locator(`[data-test-subj="vegwater-reverse-${openMeasure.id}"]`).click()
      const modal = page.locator('[data-test-subj="vegwater-reverse-modal"]')
      await modal.locator('[data-test-subj="vegwater-reverse-reason"]').fill('Misura letta sulla vasca sbagliata')
      const reversed = page.waitForResponse((response) => response.request().method() === 'POST'
        && response.url().endsWith(`/vegetation-water/movements/${openMeasure.id}/reverse/`))
      await modal.locator('[data-test-subj="vegwater-reverse-confirm"]').click()
      expect((await reversed).status()).toBe(201)
      await expect(modal).toHaveCount(0)
      await expect(row).toContainText(/Stornato|Reversed/)
      await expect(row.locator(`[data-test-subj="vegwater-reverse-${openMeasure.id}"]`)).toHaveCount(0)
    })

    await test.step('Its milling is offered again to be measured, the other one is not', async () => {
      await page.locator('[data-test-subj="vegwater-movement-new"]').click()
      const modal = page.locator('[data-test-subj="vegwater-movement-modal"]')
      await modal.locator('[data-test-subj="vegwater-movement-kind"]').selectOption('production')
      const millings = modal.locator('[data-test-subj="vegwater-movement-milling"]')
      await expect(millings.locator(`option[value="${open.batch.id}"]`)).toHaveCount(1)
      await expect(millings.locator(`option[value="${settled.batch.id}"]`)).toHaveCount(0)
      await modal.locator('[data-test-subj="vegwater-movement-cancel"]').click()
      await expect(modal).toHaveCount(0)
    })

    await test.step('The administrator still reverses the confirmed one', async () => {
      await loginAs(page, 'admin')
      await page.goto('/byproducts?tab=vegetation_water')
      await expect(page.locator(`[data-test-subj="vegwater-reverse-${settledMeasure.id}"]`)).toBeVisible()
      const reversed = await api(page).post(`/vegetation-water/movements/${settledMeasure.id}/reverse/`, { reason: 'Misura letta sulla vasca sbagliata' })
      expect(reversed.status()).toBe(201)
    })
  })
})
