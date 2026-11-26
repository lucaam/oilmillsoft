const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')
const { millDay, pomaceApi, pomaceKg, restoreRules, saveRules } = require('./helpers/pomace')

// WG-S (docs/specs/parere-ondata-g.md §2; the orchestrator's decision: pomace, vegetation water and
// spreading are tabs of the by-products page). WGS-1: the administrator sets the pomace percentage
// declared to SIAN; a completed milling produces its theoretical pomace with no SIAN line (S-01).
// WGS-2: the office records an exit to a pomace plant with its counterparty: its G3 draft waits for
// the administrator, its DDT of the "cessione sansa" is issued and printed (S-02). WGS-3: a waste
// exit needs its FIR file and has no code; the inventory below the book makes a G6 (S-05, S-14).
// WGS-4: a vegetation water container, its opening balance and the waste exit that asks for the
// FIR. WGS-5: without a region the spreading is off; with the national rules a plot, a notice to
// the mayor (draft, PDF, sent) and a spreading refused by the rules (no plant cycle yet in the E2E
// stack: `limit_missing`). The rules and the mill's data are restored in afterAll. UI in either
// language, patterns for both.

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
      await expect(panel.locator('[data-test-subj="policy-pomace-saved"]')).toBeVisible()
    })

    await test.step('A milling of the day: its pomace in the book, no SIAN line', async () => {
      const before = await helper.summary()
      const ticket = await helper.milledPartita()
      const produced = pomaceKg(ticket.olives_kg, '40.00')
      const after = await helper.summary()
      expect(Number(after.mill_book_kg) - Number(before.mill_book_kg)).toBeCloseTo(Number(produced), 2)
      await page.goto('/byproducts?tab=pomace')
      await expect(page.locator('[data-test-subj="pomace-percent"]')).toContainText(/40[.,]00 %/)
      const listing = await helper.client.getJson('/pomace/movements/?kind=theoretical_production&page_size=5')
      const row = listing.results.find((item) => item.ticket?.id === ticket.id)
      expect(row.kg).toBe(produced)
      expect(row.sian).toBeNull()
      const tableRow = page.locator(`[data-test-subj="pomace-movement-row-${row.id}"]`)
      await expect(tableRow).toContainText(/Produzione teorica|Theoretical production/)
      await expect(tableRow).toContainText(/Nessuna riga|No line/)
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
    })
  })

  test('WGS-4: a vegetation water container, its opening balance and a waste exit that asks for the FIR', async ({ page }) => {
    await loginAs(page, 'office')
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
      await expect(panel.locator('[data-test-subj="policy-spreading-saved"]')).toBeVisible()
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
      await row.locator(`[data-test-subj="spreading-notice-send-${notice.id}"]`).click()
      const modal = page.locator('[data-test-subj="spreading-send-modal"]')
      await modal.locator('[data-test-subj="spreading-send-protocol"]').fill(`PG E2E ${stamp}`)
      await modal.locator('[data-test-subj="spreading-send-save"]').click()
      await expect(modal).toHaveCount(0)
      await expect(row.locator(`[data-test-subj="spreading-notice-status-${notice.id}"]`)).toContainText(/Inviata|Sent/)
    })

    await test.step('A spreading today is refused by the rules: the notice is too recent or the plant has no cycle yet', async () => {
      await page.locator('[data-test-subj="spreading-subtab-events"]').click()
      await page.locator('[data-test-subj="spreading-event-new"]').click()
      const modal = page.locator('[data-test-subj="spreading-event-modal"]')
      await modal.locator('[data-test-subj="spreading-event-parcel"]').selectOption(String(parcelId))
      await modal.locator('[data-test-subj="spreading-event-m3"]').fill('10')
      await modal.locator('[data-test-subj="spreading-event-container"]').selectOption('')
      const refused = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/spreading/events/'))
      await modal.locator('[data-test-subj="spreading-event-save"]').click()
      const answer = await refused
      expect(answer.status()).toBe(409)
      expect(['limit_missing', 'notice_too_recent']).toContain((await answer.json()).code)
      await expect(modal.locator('[data-test-subj="spreading-event-error"]')).toContainText(/limite|limit|giorni prima|days before/i)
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
})
