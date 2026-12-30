const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { api } = require('./helpers/fase2')
const { EVO_AT_LIMIT, millDay, qualityApi } = require('./helpers/quality')
const { sianApi } = require('./helpers/sian')
const { stockApi } = require('./helpers/stock')

// WG-Q, the quality of the oil (docs/specs/parere-ondata-g.md §1; acceptance criteria Q-01, Q-08,
// Q-10, Q-16, Q-18):
// - the administrator says the extraction system of the line L1 (the owner's question) and the
//   mill's cold declaration; a milling read below 27 °C is eligible and its T0A draft gets
//   "estratto a freddo";
// - the office records a laboratory, a panel, a sample of the oil of a T0B tank and its analysis
//   (the proposal of table A shown while typing), attaches the test report (downloaded with
//   no-store), classifies the oil resting on that analysis (the T10 cites the report) and prints
//   the tank's sign again once the classification made it outdated.
// The line and the policy are given back at the end, whatever happens.
test.describe.configure({ timeout: 180_000 })

const POLICY_TAB = '[data-test-subj="admin-policies-tab-quality"]'
const SECOND_LINE = 'LQ2'

test.describe.serial('Qualità', () => {
  test('Q-10: linea a centrifuga e dichiarazione a freddo, una molitura sotto i 27 °C è idonea e la T0A riceve «estratto a freddo»', async ({ page }) => {
    const admin = await apiAs('admin')
    const q = qualityApi(admin.request)
    const line = await q.line('L1')
    const policy = await q.policy()
    try {
      await loginAs(page, 'admin')

      await test.step('The administrator sets the extraction system of L1', async () => {
        await page.goto('/quality?tab=lines')
        const row = page.locator('[data-test-subj="quality-line-row-L1"]')
        await row.locator('[data-test-subj="quality-line-edit-L1"]').click()
        const flyout = page.locator('[data-test-subj="quality-line-flyout"]')
        await flyout.locator('[data-test-subj="quality-line-system"]').selectOption('centrifuge_2ph')
        const saved = page.waitForResponse((response) => response.url().endsWith(`/api/v1/processing-lines/${line.id}/`) && response.request().method() === 'PATCH')
        await flyout.locator('[data-test-subj="quality-line-save"]').click()
        expect((await saved).status()).toBe(200)
        await expect(flyout).toHaveCount(0)
        await expect(row.locator('[data-test-subj="quality-line-system-L1"]')).toHaveText(/Centrifuga a due fasi|Two-phase centrifuge/)
        await expect(row.locator('[data-test-subj="quality-line-warning-L1-extraction_system_unset"]')).toHaveCount(0)
      })

      await test.step('The administrator records the cold declaration in the quality rules', async () => {
        await page.goto('/admin_policies')
        await page.locator(POLICY_TAB).click()
        const panel = page.locator('[data-test-subj="policy-quality"]')
        await panel.locator('[data-test-subj="policy-quality-cold-declaration-submitted-on"]').fill(millDay())
        await panel.locator('[data-test-subj="policy-quality-cold-declaration-ref"]').fill('DICH-E2E-1')
        const saved = page.waitForResponse((response) => response.url().endsWith('/api/v1/admin-policy/quality/') && response.request().method() === 'PATCH')
        await panel.locator('[data-test-subj="policy-quality-save"]').click()
        const answer = await saved
        expect(answer.status()).toBe(200)
        expect(answer.request().postDataJSON()).toEqual({ cold_declaration_submitted_on: millDay(), cold_declaration_ref: 'DICH-E2E-1' })
        await expect(page.locator('[data-test-subj="policy-quality-saved"]')).toBeVisible()
      })

      const adm4 = sianApi(admin.request)
      const stock = stockApi(admin.request)
      const customer = await adm4.customer()
      const milling = await stock.millingPartita(customer)
      const ticket = await q.client.getJson(`/queue-tickets/${milling.id}/`)
      const batchId = ticket.batch.id

      await test.step('A reading of 24.0 °C during the milling, by hand', async () => {
        await page.goto('/quality?tab=millings')
        await page.locator(`[data-test-subj="quality-milling-open-${batchId}"]`).click()
        const flyout = page.locator('[data-test-subj="quality-milling-flyout"]')
        await expect(flyout.locator('[data-test-subj="quality-milling-status"]')).toHaveText(/Non valutata|Not evaluated/)
        await flyout.locator('[data-test-subj="quality-reading-point"]').selectOption('malaxer_paste')
        await flyout.locator('[data-test-subj="quality-reading-celsius"]').fill('24,0')
        const recorded = page.waitForResponse((response) => response.url().endsWith('/api/v1/quality/temperature-readings/') && response.request().method() === 'POST')
        await flyout.locator('[data-test-subj="quality-reading-save"]').click()
        const answer = await recorded
        expect(answer.status()).toBe(201)
        expect(answer.request().headers()['idempotency-key']).toBeTruthy()
        const { reading } = await answer.json()
        expect(reading).toMatchObject({ celsius: '24.0', source: 'manual', milling_batch_id: batchId, point: 'malaxer_paste' })
        await expect(flyout.locator(`[data-test-subj="quality-reading-celsius-${reading.id}"]`)).toHaveText(/24[.,]0\s?°C/)
        await page.keyboard.press('Escape')
      })

      await test.step('Completed: eligible, and the T0A draft carries the cold extraction', async () => {
        const completed = await stock.client.post(`/queue-tickets/${ticket.id}/set-status/`, { status: 'completed', oil_liters: '41.25', destination: 't0a' })
        expect(completed.ok(), await completed.text()).toBeTruthy()
        const evaluated = await q.milling(batchId)
        expect(evaluated).toMatchObject({ cold_status: 'eligible', cold_max_c: '24.0', allowed_flags: { cold_extraction: true, first_cold_pressing: false } })
        await page.goto('/quality?tab=millings')
        await page.locator('[data-test-subj="quality-millings-status"]').selectOption('eligible')
        await expect(page.locator(`[data-test-subj="quality-milling-status-${batchId}"]`)).toHaveText(/Idonea|Eligible/)
        const lines = await adm4.lines(`ticket_id=${ticket.id}`)
        expect(lines.map((item) => [item.code?.code, item.status, item.cold_extraction, item.first_cold_pressing])).toEqual([['T0A', 'draft', true, false]])
      })
    } finally {
      await q.client.patch('/admin-policy/quality/', {
        cold_declaration_submitted_on: policy.cold_declaration_submitted_on, cold_declaration_ref: policy.cold_declaration_ref,
        cold_declaration_withdrawn_on: policy.cold_declaration_withdrawn_on,
      })
      await q.client.patch(`/processing-lines/${line.id}/`, { extraction_system: line.extraction_system })
      await admin.dispose()
    }
  })

  // with a second active line the server cannot tell the line of a milling started without one
  // (400 line_required): the form asks it, among the active lines
  test('Q-10b: con due linee attive, la lettura di una molitura senza linea indica la linea', async ({ page }) => {
    const admin = await apiAs('admin')
    const client = api(admin.request)
    const expectOk = async (response, what) => {
      expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
      return response.json()
    }
    let second = (await client.getJson('/processing-lines/')).find((item) => item.code === SECOND_LINE)
    let ticket = null
    try {
      if (!second) {
        second = await expectOk(await client.post('/processing-lines/', { code: SECOND_LINE, name: 'Seconda linea E2E', extraction_system: 'centrifuge_3ph' }),
          'create the second line')
      } else if (!second.is_active) {
        second = await expectOk(await client.patch(`/processing-lines/${second.id}/`, { is_active: true }), 'turn the second line on')
      }
      const stock = stockApi(admin.request)
      ticket = await stock.millingPartita(await sianApi(admin.request).customer())
      const batchId = (await client.getJson(`/queue-tickets/${ticket.id}/`)).batch.id
      expect((await client.getJson(`/quality/millings/${batchId}/`)).line).toBeNull()

      await loginAs(page, 'office')
      await page.goto('/quality?tab=millings')
      await page.locator(`[data-test-subj="quality-milling-open-${batchId}"]`).click()
      const flyout = page.locator('[data-test-subj="quality-milling-flyout"]')
      const lineField = flyout.locator('[data-test-subj="quality-reading-line"]')
      await expect(lineField.locator(`option[value="${second.id}"]`)).toHaveCount(1)
      await flyout.locator('[data-test-subj="quality-reading-celsius"]').fill('23,5')
      await expect(flyout.locator('[data-test-subj="quality-reading-save"]')).toBeDisabled()
      await lineField.selectOption(String(second.id))
      const recorded = page.waitForResponse((response) => response.url().endsWith('/api/v1/quality/temperature-readings/') && response.request().method() === 'POST')
      await flyout.locator('[data-test-subj="quality-reading-save"]').click()
      const answer = await recorded
      expect(answer.status()).toBe(201)
      expect(answer.request().postDataJSON()).toMatchObject({ milling_batch_id: batchId, line_id: second.id, celsius: '23.5' })
      const { reading } = await answer.json()
      expect(reading).toMatchObject({ line: { id: second.id, code: SECOND_LINE }, milling_batch_id: batchId })
      await expect(flyout.locator(`[data-test-subj="quality-reading-celsius-${reading.id}"]`)).toHaveText(/23[.,]5\s?°C/)
    } finally {
      if (ticket) await client.post(`/queue-tickets/${ticket.id}/set-status/`, { status: 'completed', oil_liters: '41.25', destination: 't0a' })
      if (second?.is_active) await client.patch(`/processing-lines/${second.id}/`, { is_active: false })
      await admin.dispose()
    }
  })

  test('Q-08/Q-16/Q-18: campione, analisi e rapporto di prova, classificazione con l\'analisi e cartello ristampato', async ({ page }) => {
    const admin = await apiAs('admin')
    const client = api(admin.request)
    page.on('popup', (popup) => popup.close().catch(() => {}))
    try {
      const { customer, tank } = await sianApi(admin.request).pendingT0B()
      await loginAs(page, 'office')
      const unique = Date.now().toString().slice(-6)
      const labName = `Laboratorio Q ${unique}`
      const panelName = `Panel Q ${unique}`
      const reportNumber = `RdP-${unique}`

      await test.step('A laboratory and a panel', async () => {
        await page.goto('/quality?tab=registries')
        await page.locator('[data-test-subj="quality-laboratory-new"]').click()
        const lab = page.locator('[data-test-subj="quality-laboratory-flyout"]')
        await lab.locator('[data-test-subj="quality-laboratory-name"]').fill(labName)
        await lab.locator('[data-test-subj="quality-laboratory-accreditation-body"]').fill('ACCREDIA')
        await lab.locator('[data-test-subj="quality-laboratory-accreditation-number"]').fill(`${unique}L`)
        const labSaved = page.waitForResponse((response) => response.url().endsWith('/api/v1/quality/laboratories/') && response.request().method() === 'POST')
        await lab.locator('[data-test-subj="quality-laboratory-save"]').click()
        const labBody = await (await labSaved).json()
        expect(labBody).toMatchObject({ name: labName, state: 'accredited' })
        await expect(page.locator(`[data-test-subj="quality-laboratory-state-${labBody.id}"]`)).toHaveText(/Accreditato|Accredited/)
        await page.locator('[data-test-subj="quality-panel-new"]').click()
        const panel = page.locator('[data-test-subj="quality-panel-flyout"]')
        await panel.locator('[data-test-subj="quality-panel-name"]').fill(panelName)
        await panel.locator('[data-test-subj="quality-panel-recognition-ref"]').fill('Elenco MASAF n. 7')
        await panel.locator('[data-test-subj="quality-panel-save"]').click()
        await expect(page.locator('[data-test-subj="quality-panels-table"]')).toContainText(panelName)
      })

      let sample
      await test.step('A sample of the customer\'s oil in the tank, sent to the laboratory', async () => {
        await page.locator('[data-test-subj="quality-tab-samples"]').click()
        await page.locator('[data-test-subj="quality-sample-new"]').click()
        const flyout = page.locator('[data-test-subj="quality-sample-flyout"]')
        await flyout.locator('[data-test-subj="quality-sample-tank"]').selectOption(String(tank.id))
        await flyout.locator('[data-test-subj="quality-sample-owner"]').selectOption(String(customer.id))
        await flyout.locator('[data-test-subj="quality-sample-laboratory"]').selectOption({ label: labName })
        await flyout.locator('[data-test-subj="quality-sample-sent"]').fill(millDay())
        await flyout.locator('[data-test-subj="quality-sample-seals"]').fill('S-1, S-2')
        const created = page.waitForResponse((response) => response.url().endsWith('/api/v1/quality/samples/') && response.request().method() === 'POST')
        await flyout.locator('[data-test-subj="quality-sample-save"]').click()
        const answer = await created
        expect(answer.status()).toBe(201)
        sample = await answer.json()
        expect(sample).toMatchObject({ subject: 'tank', tank: { id: tank.id }, owner: { id: customer.id }, purpose: 'classification',
          method: 'EN ISO 5555', seal_numbers: 'S-1, S-2', sent_to_lab_on: millDay() })
        expect(sample.code).toMatch(/^C\d{2}-\d{4}$/)
        await expect(page.locator(`[data-test-subj="quality-sample-row-${sample.code}"]`)).toBeVisible()
      })

      let analysis
      await test.step('Its analysis: table A proposes extra vergine while typing (Q-01)', async () => {
        await page.locator('[data-test-subj="quality-tab-analyses"]').click()
        await page.locator('[data-test-subj="quality-analysis-new"]').click()
        const flyout = page.locator('[data-test-subj="quality-analysis-flyout"]')
        await flyout.locator('[data-test-subj="quality-analysis-sample"]').selectOption(String(sample.id))
        await flyout.locator('[data-test-subj="quality-analysis-number"]').fill(reportNumber)
        await flyout.locator('[data-test-subj="quality-analysis-panel"]').selectOption({ label: panelName })
        for (const [field, value] of Object.entries(EVO_AT_LIMIT)) {
          if (field === 'k_ext_wavelength') continue
          await flyout.locator(`[data-test-subj="quality-analysis-${field.replaceAll('_', '-')}"]`).fill(value.replace('.', ','))
        }
        await expect(flyout.locator('[data-test-subj="quality-analysis-proposal"]')).toContainText(/Extra vergine|Extra virgin/)
        // one value out of range: the proposal follows and explains it (Q-02)
        await flyout.locator('[data-test-subj="quality-analysis-free-acidity"]').fill('0,81')
        await expect(flyout.locator('[data-test-subj="quality-analysis-out-free_acidity-evo"]')).toBeVisible()
        await expect(flyout.locator('[data-test-subj="quality-analysis-proposal"]')).toContainText(/Vergine|Virgin/)
        await flyout.locator('[data-test-subj="quality-analysis-free-acidity"]').fill('0,80')
        await expect(flyout.locator('[data-test-subj="quality-analysis-out-free_acidity-evo"]')).toHaveCount(0)
        const created = page.waitForResponse((response) => response.url().endsWith('/api/v1/quality/analyses/') && response.request().method() === 'POST')
        await flyout.locator('[data-test-subj="quality-analysis-save"]').click()
        const answer = await created
        expect(answer.status()).toBe(201)
        analysis = (await answer.json()).analysis
        expect(analysis).toMatchObject({ report_number: reportNumber, proposed_category: 'evo', free_acidity: '0.80', delta_k: '0.010',
          ethyl_esters: '35', k_ext_wavelength: '270' })
        await expect(page.locator(`[data-test-subj="quality-analysis-proposed-${analysis.id}"]`)).toHaveText(/Extra vergine|Extra virgin/)
      })

      await test.step('The test report attached, downloaded by the office with no-store (Q-18)', async () => {
        await page.locator(`[data-test-subj="quality-analysis-attach-${analysis.id}"]`).click()
        const modal = page.locator('[data-test-subj="quality-analysis-certificate-modal"]')
        await modal.locator('[data-test-subj="quality-analysis-file"]').setInputFiles({
          name: 'rapporto.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 rapporto di prova E2E'),
        })
        const uploaded = page.waitForResponse((response) => response.url().endsWith(`/api/v1/quality/analyses/${analysis.id}/certificate/`)
          && response.request().method() === 'POST')
        await modal.locator('[data-test-subj="quality-analysis-certificate-confirm"]').click()
        expect((await uploaded).status()).toBe(201)
        await expect(modal).toHaveCount(0)
        const downloaded = page.waitForResponse((response) => response.url().endsWith(`/api/v1/quality/analyses/${analysis.id}/certificate/`)
          && response.request().method() === 'GET')
        await page.locator(`[data-test-subj="quality-analysis-certificate-${analysis.id}"]`).click()
        const file = await downloaded
        expect(file.status()).toBe(200)
        expect(file.headers()['cache-control']).toBe('no-store')
        expect(file.headers()['content-disposition']).toMatch(/^attachment/)
        expect(await file.text()).toBe('%PDF-1.4 rapporto di prova E2E')
      })

      await test.step('The classification rests on the analysis: the T10 cites the test report (Q-08)', async () => {
        await page.goto(`/sian_registry?tab=classifications&tank_id=${tank.id}`)
        await page.locator('[data-test-subj="sian-classify-open"]').click()
        const flyout = page.locator('[data-test-subj="sian-classify-flyout"]')
        await expect(flyout.locator('[data-test-subj="sian-classify-tank"]')).toHaveValue(String(tank.id))
        await flyout.locator('[data-test-subj="sian-classify-owner"]').selectOption(String(customer.id))
        await flyout.locator('[data-test-subj="sian-classify-category-to"]').selectOption('evo')
        await flyout.locator('[data-test-subj="sian-classify-analysis-id"]').selectOption(String(analysis.id))
        await expect(flyout.locator('[data-test-subj="sian-classify-analysis-above"]')).toHaveCount(0)
        await flyout.locator('[data-test-subj="sian-classify-reason"]').fill('Classificazione dal rapporto di prova del laboratorio')
        const created = page.waitForResponse((response) => response.url().endsWith('/api/v1/sian/classifications/') && response.request().method() === 'POST')
        await flyout.locator('[data-test-subj="sian-classify-save"]').click()
        const answer = await created
        expect(answer.status()).toBe(201)
        expect(answer.request().postDataJSON()).toMatchObject({ analysis_id: analysis.id, category_to: 'evo', customer_id: customer.id })
        const classification = await answer.json()
        expect(classification).toMatchObject({ category_to: 'evo', analysis: { id: analysis.id, report_number: reportNumber }, operation: { code: 'T10' } })
        const t10 = await sianApi(admin.request).line(classification.operation.id)
        expect(t10).toMatchObject({ document_type: 'lab_report', document_number: reportNumber, document_date: millDay() })
        expect(t10.notes).toContain(`Rapporto di prova n. ${reportNumber}`)
      })

      await test.step('The sign of the tank is outdated, printed again it is up to date (Q-16)', async () => {
        await page.goto('/quality')
        await page.locator('[data-test-subj="quality-tanks-tank"]').selectOption(String(tank.id))
        const row = page.locator(`[data-test-subj="quality-tank-row-${tank.code}"]`)
        await expect(row.locator(`[data-test-subj="quality-tank-category-${tank.id}-0"]`)).toHaveText(/Extra vergine|Extra virgin/)
        await expect(row.locator(`[data-test-subj="quality-tank-stage-${tank.id}-0"]`)).toHaveText(/Classificato|Classified/)
        await expect(row.locator(`[data-test-subj="quality-tank-sign-state-${tank.id}"]`)).toHaveText(/Da aggiornare|To update/)
        const printed = page.waitForResponse((response) => response.url().endsWith(`/api/v1/quality/tanks/${tank.id}/sign/`) && response.request().method() === 'POST')
        await row.locator(`[data-test-subj="quality-tank-sign-${tank.id}"]`).click()
        const answer = await printed
        expect(answer.status()).toBe(200)
        expect(answer.headers()['content-type']).toBe('application/pdf')
        expect(answer.headers()['cache-control']).toBe('no-store')
        await expect(row.locator(`[data-test-subj="quality-tank-sign-state-${tank.id}"]`)).toHaveText(/Aggiornato|Up to date/)
        const view = await client.getJson(`/quality/tanks/${tank.id}/`)
        expect(view.sign.outdated).toBe(false)
        expect(view.sign.printed.owners).toEqual([expect.objectContaining({ customer_number: customer.customer_number, category: 'evo' })])
        // the audit names nobody
        const events = await client.getJson('/audit-events/?event_type=quality.sign_printed&limit=20')
        const mine = events.find((event) => event.payload?.tank_id === tank.id)
        expect(mine).toBeTruthy()
        expect(JSON.stringify(mine.payload)).not.toContain(customer.full_name ?? '§')
      })
    } finally {
      await admin.dispose()
    }
  })

  test('Q-2/Q-3/Q-7: le nuove regole della qualità; una classificazione senza un parametro chimico chiede una conferma con un motivo', async ({ page }) => {
    const admin = await apiAs('admin')
    const q = qualityApi(admin.request)
    const policy = await q.policy()
    try {
      await test.step('The administrator sets the points that count and the representativeness in the quality rules', async () => {
        await loginAs(page, 'admin')
        await page.goto('/admin_policies')
        const report = page.waitForResponse((response) => response.url().endsWith('/api/v1/quality/retention/'))
        await page.locator(POLICY_TAB).click()
        expect((await report).status()).toBe(200)
        // what is past the retention years, counts only: some documents or none
        const retention = page.locator('[data-test-subj="policy-quality-retention"]')
        await expect(retention.locator('[data-test-subj="policy-quality-retention-cutoff"]')).toContainText(String(policy.quality_document_retention_years))
        await expect(retention.locator('[data-test-subj="policy-quality-retention-counts"], [data-test-subj="policy-quality-retention-none"]')).toHaveCount(1)
        const panel = page.locator('[data-test-subj="policy-quality"]')
        await expect(panel.locator('[data-test-subj="policy-quality-analysis-parameters-required"]')).toHaveValue(policy.analysis_parameters_required)
        await panel.locator('[data-test-subj="policy-quality-analysis-representativeness"]').selectOption('block')
        const points = panel.locator('[data-test-subj="policy-quality-cold-temperature-points"]')
        await points.getByLabel(/Pasta in gramola|Paste in the malaxer/).check()
        await points.getByLabel(/Ingresso decanter|Decanter inlet/).check()
        const saved = page.waitForResponse((response) => response.url().endsWith('/api/v1/admin-policy/quality/') && response.request().method() === 'PATCH')
        // read again after the save: the years may have changed
        const reread = page.waitForResponse((response) => response.url().endsWith('/api/v1/quality/retention/'))
        await panel.locator('[data-test-subj="policy-quality-save"]').click()
        const answer = await saved
        expect(answer.status()).toBe(200)
        expect(answer.request().postDataJSON()).toEqual({ analysis_representativeness: 'block',
          cold_temperature_points: ['malaxer_paste', 'decanter_inlet'] })
        expect(await answer.json()).toMatchObject({ analysis_representativeness: 'block', cold_temperature_points: ['malaxer_paste', 'decanter_inlet'] })
        await expect(page.locator('[data-test-subj="policy-quality-saved"]')).toBeVisible()
        expect((await reread).status()).toBe(200)
      })

      await test.step('An analysis without the ethyl esters: extra vergine with a confirmation and its reason (Q-2)', async () => {
        const { customer, tank } = await sianApi(admin.request).pendingT0B()
        const { ethyl_esters: _faee, ...values } = EVO_AT_LIMIT
        const { analysis } = await q.analysisOf({ tank, customer, values })
        expect(analysis).toMatchObject({ proposed_category: 'virgin', proposal_reasons: ['parameter_missing'] })
        await loginAs(page, 'office')
        await page.goto(`/sian_registry?tab=classifications&tank_id=${tank.id}`)
        await page.locator('[data-test-subj="sian-classify-open"]').click()
        const flyout = page.locator('[data-test-subj="sian-classify-flyout"]')
        await flyout.locator('[data-test-subj="sian-classify-owner"]').selectOption(String(customer.id))
        await flyout.locator('[data-test-subj="sian-classify-category-to"]').selectOption('evo')
        await flyout.locator('[data-test-subj="sian-classify-analysis-id"]').selectOption(String(analysis.id))
        await expect(flyout.locator('[data-test-subj="sian-classify-analysis-parameters"]')).toBeVisible()
        await expect(flyout.locator('[data-test-subj="sian-classify-analysis-above"]')).toHaveCount(0)
        await flyout.locator('[data-test-subj="sian-classify-reason"]').fill('Classificazione dal rapporto di prova del laboratorio')
        const asked = page.waitForResponse((response) => response.url().endsWith('/api/v1/sian/classifications/') && response.request().method() === 'POST')
        await flyout.locator('[data-test-subj="sian-classify-save"]').click()
        const refusal = await asked
        expect(refusal.status()).toBe(409)
        const body = await refusal.json()
        expect(body.code).toBe('confirmation_required')
        expect(body.warnings).toEqual([expect.objectContaining({ code: 'parameter_missing', reason_required: true, parameters: ['ethyl_esters'] })])
        const confirmation = flyout.locator('[data-test-subj="sian-classify-confirmation"]')
        await confirmation.locator('[data-test-subj="sian-classify-ack-parameter_missing"]').check()
        await confirmation.locator('[data-test-subj="sian-classify-override-reason"]').fill('Esteri etilici richiesti al laboratorio, in arrivo')
        const created = page.waitForResponse((response) => response.url().endsWith('/api/v1/sian/classifications/') && response.request().method() === 'POST')
        await flyout.locator('[data-test-subj="sian-classify-save"]').click()
        const answer = await created
        expect(answer.status()).toBe(201)
        expect(answer.request().postDataJSON()).toMatchObject({ analysis_id: analysis.id, acknowledge: ['parameter_missing'],
          override_reason: 'Esteri etilici richiesti al laboratorio, in arrivo' })
        expect(await answer.json()).toMatchObject({ category_to: 'evo', analysis: { id: analysis.id } })
        await expect(flyout).toHaveCount(0)
      })
    } finally {
      await q.client.patch('/admin-policy/quality/', {
        analysis_parameters_required: policy.analysis_parameters_required, analysis_representativeness: policy.analysis_representativeness,
        cold_temperature_points: policy.cold_temperature_points,
      })
      await admin.dispose()
    }
  })
})
