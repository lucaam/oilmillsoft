const { test, expect } = require('@playwright/test')
const { readFileSync } = require('node:fs')
const { apiAs, login, loginAs } = require('./authHelper')
const { REASON, kgPattern, millDay, sianApi } = require('./helpers/sian')

// ADM-4 (docs/specs/amministrazione-sian-pacchetti.md §9.6, ADM4-1…ADM4-5; domain opinion of
// wave F §2): every fact that goes in the SIAN register is a draft that an administrator
// reviews, checks and confirms (four eyes by policy) before the export; the provisional file is
// downloaded, marked as uploaded, its outcome imported line by line; a line sent is immutable
// and is corrected with a linked revision (the oil correction of ADM-1, or a cancellation); the
// dashboard counts the deadlines; the reconciliation points at the registry. Data of F2ADM4
// customers made through the API; the SIAN policy is restored after every change.

const STATUS = {
  draft: /^(Bozza|Draft)$/,
  awaiting: /Attende la seconda conferma|Awaiting second confirmation/,
  confirmed: /^(Confermata|Confirmed)$/,
  accepted: /^(Acquisita|Accepted)$/,
}
const registry = (query) => `/sian_registry?${new URLSearchParams(query)}`
const SAVE_DOCUMENT = 'Arrivato il DDT del cliente per la partita'

// every warning of the open confirmation acknowledged, then "Conferma"
async function acknowledgeAndConfirm(page) {
  const modal = page.locator('[data-test-subj="sian-confirm-modal"]')
  await expect(modal.locator('[data-test-subj="sian-confirm-summary"]')).toBeVisible()
  const boxes = modal.locator('[data-test-subj="sian-confirm-warnings"] input[type="checkbox"]')
  for (let index = 0; index < await boxes.count(); index += 1) await boxes.nth(index).check()
  const confirmed = page.waitForResponse((response) => response.url().endsWith('/api/v1/sian/operations/confirm/') && response.request().method() === 'POST')
  await modal.locator('[data-test-subj="sian-confirm-submit"]').click()
  return (await confirmed).json()
}

// a line exported, uploaded and accepted with its SIAN number, through the API
async function acceptedLine(adm4, line) {
  await adm4.confirm([line.id])
  const submission = await (await adm4.client.post('/sian/submissions/', { ids: [line.id] })).json()
  expect(submission.status).toBe('generated')
  expect((await adm4.client.post(`/sian/submissions/${submission.id}/uploaded/`, {})).ok()).toBeTruthy()
  const number = `2026/E2E${String(Date.now()).slice(-6)}`
  const outcome = await adm4.client.post(`/sian/submissions/${submission.id}/outcome/`, {
    lines: [{ operation_id: line.id, outcome: 'accepted', sian_operation_number: number }],
  })
  expect(outcome.ok(), await outcome.text()).toBeTruthy()
  return { submission, number }
}

test.describe.serial('Registro SIAN', () => {
  test.describe.configure({ timeout: 120_000 })

  test('ADM4-1: after a T0A milling the admin sees its draft due in the term, edits the document and checks it', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    const { ticket, line } = await adm4.milledT0A({ oilKg: '48.00' })
    const policy = await adm4.policy()
    expect(line.operation_date).toBe(millDay())
    expect(line.due_date).toBe(millDay(policy.sian_reg_days))
    expect(line.oil_kg).toBe('48.00')

    await page.goto(registry({ tab: 'drafts', ticket_id: ticket.id }))
    await expect(page.locator('[data-test-subj="sian-provisional-notice"]')).toContainText('S-AGE-ABAA-C3-11002')
    const row = page.locator(`[data-test-subj="sian-op-row-${line.id}"]`)
    await expect(row).toContainText('T0A')
    await expect(row.locator(`[data-test-subj="sian-oil-${line.id}"]`)).toContainText(kgPattern('48.00'))
    await expect(row.locator('[data-test-subj="sian-due-badge"]')).toHaveText(line.due_date)
    await expect(row.locator(`[data-test-subj="sian-status-${line.id}"]`)).toHaveText(STATUS.draft)

    await row.locator('[data-test-subj="sian-op-open"]').click()
    const flyout = page.locator('[data-test-subj="sian-op-flyout"]')
    await expect(flyout.locator('[data-test-subj="sian-op-oil-kg"]')).toContainText(kgPattern('48.00'))
    // the quantities come from the source: no input for them
    await expect(flyout.locator('[data-test-subj="sian-op-derived-help"]')).toBeVisible()
    await flyout.locator('[data-test-subj="sian-op-document-type"]').selectOption('customer_ddt')
    await flyout.locator('[data-test-subj="sian-op-document-number"]').fill(`DDT-${ticket.id}`)
    await flyout.locator('[data-test-subj="sian-op-reason"]').fill(SAVE_DOCUMENT)
    const saved = page.waitForResponse((response) => response.url().endsWith(`/api/v1/sian/operations/${line.id}/`) && response.request().method() === 'PATCH')
    await flyout.locator('[data-test-subj="sian-op-save"]').click()
    expect((await saved).status()).toBe(200)
    await expect(flyout.locator('[data-test-subj="sian-op-saved"]')).toBeVisible()

    await flyout.locator('[data-test-subj="sian-op-check"]').click()
    const checks = flyout.locator('[data-test-subj="sian-op-checks"]')
    await expect(checks.locator('[data-test-subj="sian-op-check-code_unverified"]')).toBeVisible()
    // no block: the customer has a CUAA and a fascicolo, the document is there
    await expect(checks.locator('[data-severity="block"]')).toHaveCount(0)
    await expect(checks.locator('[data-test-subj="sian-op-check-document_required"]')).toHaveCount(0)
    await flyout.locator('[data-test-subj="sian-op-close"]').click()
    await expect(row.locator(`[data-test-subj="sian-checks-${line.id}"]`)).toHaveAttribute('data-state', 'warn')
    const stored = await adm4.line(line.id)
    expect(stored).toMatchObject({ document_type: 'customer_ddt', document_number: `DDT-${ticket.id}`, oil_kg: '48.00' })
    expect(stored.history.map((event) => event.event_type)).toContain('sian.draft_edited')
  })

  test('ADM4-2: the admin selects two drafts and confirms them, acknowledging "code not verified"; they move to "Confermate"', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    const first = await adm4.milledT0A({ oilKg: '48.00' })
    const second = await adm4.milledT0A({ oilKg: '41.20', customer: first.customer })

    await page.goto(registry({ tab: 'drafts', customer_id: first.customer.id }))
    await expect(page.locator('[data-test-subj="sian-filter-customer-badge"]')).toBeVisible()
    for (const { line } of [first, second]) await page.locator(`[data-test-subj="checkboxSelectRow-${line.id}"]`).check()
    await page.locator('[data-test-subj="sian-confirm"]').click()
    const modal = page.locator('[data-test-subj="sian-confirm-modal"]')
    await expect(modal.locator('[data-test-subj="sian-confirm-ack-code_unverified"]')).toBeVisible()
    await expect(modal.locator('[data-test-subj="sian-confirm-warnings"]')).toContainText(/Codice non verificato|Code not verified/)
    await expect(modal.locator('[data-test-subj="sian-confirm-submit"]')).toBeDisabled()
    const answer = await acknowledgeAndConfirm(page)
    expect(answer.results.map((row) => row.outcome).sort()).toEqual(['confirmed', 'confirmed'])
    await expect(modal).toHaveCount(0)
    await expect(page.locator(`[data-test-subj="sian-op-row-${first.line.id}"]`)).toHaveCount(0)

    await page.locator('[data-test-subj="sian-tab-confirmed"]').click()
    await expect(page).toHaveURL(new RegExp(`tab=confirmed.*customer_id=${first.customer.id}|customer_id=${first.customer.id}.*tab=confirmed`))
    for (const { line } of [first, second]) {
      await expect(page.locator(`[data-test-subj="sian-status-${line.id}"]`)).toHaveText(STATUS.confirmed)
    }
    const stored = await adm4.line(first.line.id)
    expect(stored).toMatchObject({ status: 'confirmed', confirmed_by: 'e2e.admin' })
    expect(stored.registration_seq).toBeGreaterThan(0)
  })

  test('ADM4-2b: with four eyes the first confirmation waits for a second user; the same user is refused, another one confirms', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    await adm4.withPolicy({ sian_four_eyes: true }, async () => {
      const { ticket, line } = await adm4.milledT0A({ oilKg: '45.00' })
      const url = registry({ tab: 'drafts', ticket_id: ticket.id })
      await page.goto(url)
      await page.locator(`[data-test-subj="checkboxSelectRow-${line.id}"]`).check()
      await page.locator('[data-test-subj="sian-confirm"]').click()
      await expect(page.locator('[data-test-subj="sian-confirm-modal"] [data-test-subj="sian-confirm-summary"]')).toContainText(/quattro occhi|four eyes/)
      const first = await acknowledgeAndConfirm(page)
      expect(first.results[0].outcome).toBe('awaiting_second')
      await expect(page.locator(`[data-test-subj="sian-status-${line.id}"]`)).toHaveText(STATUS.awaiting)

      // the same user again: the second confirmation is someone else's
      await page.locator(`[data-test-subj="checkboxSelectRow-${line.id}"]`).check()
      await page.locator('[data-test-subj="sian-confirm"]').click()
      const modal = page.locator('[data-test-subj="sian-confirm-modal"]')
      await expect(modal.locator('[data-test-subj="sian-confirm-four-eyes"]')).toContainText(/un altro utente|another user/)
      await expect(modal.locator('[data-test-subj="sian-confirm-submit"]')).toBeDisabled()
      await modal.locator('[data-test-subj="sian-confirm-cancel"]').click()
      // and the API refuses it too
      const refused = await adm4.client.post('/sian/operations/confirm/', { ids: [line.id], acknowledge: ['code_unverified', 'establishment_code', 'document_required'] })
      expect(refused.status()).toBe(409)
      expect((await refused.json()).code).toBe('four_eyes_same_user')

      // the superuser gives the second confirmation
      await login(page)
      await page.goto(url)
      await page.locator(`[data-test-subj="sian-op-row-${line.id}"] [data-test-subj="sian-op-open"]`).click()
      await expect(page.locator('[data-test-subj="sian-op-awaiting"]')).toContainText('e2e.admin')
      await page.locator('[data-test-subj="sian-op-confirm"]').click()
      const second = await acknowledgeAndConfirm(page)
      expect(second.results[0].outcome).toBe('confirmed')
      await expect(page.locator('[data-test-subj="sian-op-flyout"] [data-test-subj="sian-op-notice"]')).toBeVisible()
      const stored = await adm4.line(line.id)
      expect(stored).toMatchObject({ status: 'confirmed', confirmed_by: 'e2e.admin', second_confirmed_by: 'admin' })
    })
  })

  test('ADM4-3: the admin generates the file, downloads the ZIP, marks it uploaded and imports the outcome line by line', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    const { customer, ticket, line } = await adm4.milledT0A({ oilKg: '48.00' })
    await adm4.confirm([line.id])

    await page.goto(registry({ tab: 'confirmed', ticket_id: ticket.id }))
    await page.locator(`[data-test-subj="checkboxSelectRow-${line.id}"]`).check()
    await page.locator('[data-test-subj="sian-export"]').click()
    const created = page.waitForResponse((response) => response.url().endsWith('/api/v1/sian/submissions/') && response.request().method() === 'POST')
    await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
    const submission = await (await created).json()
    expect(submission).toMatchObject({ status: 'generated', line_count: 1, official: false })
    await expect(page).toHaveURL(/tab=submissions/)
    const row = page.locator(`[data-test-subj="sian-submission-row-${submission.id}"]`)
    await expect(row.locator('[data-test-subj="sian-submission-provisional"]')).toBeVisible()

    const [download] = await Promise.all([page.waitForEvent('download'), row.locator('[data-test-subj="sian-submission-download"]').click()])
    const name = download.suggestedFilename()
    expect(name).toMatch(/^sian-.*\.zip$/)
    // the file name never carries personal data (§1.4)
    expect(name).not.toContain(customer.customer_number)
    expect(name).not.toContain('Collaudo')
    expect(readFileSync(await download.path()).subarray(0, 2).toString()).toBe('PK')

    await row.locator('[data-test-subj="sian-submission-uploaded"]').click()
    await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
    await expect(row.locator(`[data-test-subj="sian-submission-status-${submission.id}"]`)).toHaveText(/Caricato sul portale|Uploaded to the portal/)

    const number = `2026/E2E${String(Date.now()).slice(-6)}`
    await row.locator('[data-test-subj="sian-outcome-import"]').click()
    const modal = page.locator('[data-test-subj="sian-outcome-modal"]')
    const outcomeRow = modal.locator(`[data-test-subj="sian-outcome-row-${line.id}"]`)
    await outcomeRow.locator(`[data-test-subj="sian-outcome-row-${line.id}-outcome"]`).selectOption('accepted')
    await outcomeRow.locator(`[data-test-subj="sian-outcome-row-${line.id}-number"]`).fill(number)
    const imported = page.waitForResponse((response) => response.url().endsWith(`/api/v1/sian/submissions/${submission.id}/outcome/`))
    await modal.locator('[data-test-subj="sian-outcome-save"]').click()
    expect((await imported).status()).toBe(200)
    await expect(modal).toHaveCount(0)
    await expect(row.locator(`[data-test-subj="sian-submission-status-${submission.id}"]`)).toHaveText(/Esito importato|Outcome imported/)

    // the line shows its SIAN number and is no longer editable
    await page.goto(registry({ tab: 'sent', ticket_id: ticket.id, operation: line.id }))
    const flyout = page.locator('[data-test-subj="sian-op-flyout"]')
    await expect(flyout.locator('[data-test-subj="sian-op-sian-number"]')).toHaveText(number)
    await expect(flyout.locator('[data-test-subj="sian-op-immutable"]')).toBeVisible()
    await expect(flyout.locator('[data-test-subj="sian-op-edit"]')).toHaveCount(0)
    await expect(page.locator(`[data-test-subj="sian-op-row-${line.id}"] [data-test-subj="sian-number-${line.id}"]`)).toHaveText(number)
    const refused = await adm4.client.patch(`/sian/operations/${line.id}/`, { notes: 'Nota dopo invio', reason: REASON })
    expect(refused.status()).toBe(409)
    expect((await refused.json()).code).toBe('line_immutable')
  })

  test('ADM4-4: the oil correction of a partita already sent creates the linked revision in draft, with its reason', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    const { ticket, line } = await adm4.milledT0A({ oilKg: '48.00' })
    await acceptedLine(adm4, line)
    const reason = 'Rilettura del contatore della centrifuga'
    const correction = await adm4.correctOil(ticket, '48.50', reason)
    expect(correction.applied).toBe(true)

    const lines = await adm4.lines(`ticket_id=${ticket.id}&ordering=id`)
    const revision = lines.find((item) => item.revision === 1)
    expect(revision).toMatchObject({ corrects_id: line.id, status: 'draft', action: 'update', oil_kg: '48.50' })
    expect(revision.correction_reason).toContain(reason)
    expect(lines.find((item) => item.id === line.id)).toMatchObject({ status: 'accepted', oil_kg: '48.00' })

    await page.goto(registry({ tab: 'drafts', ticket_id: ticket.id }))
    const row = page.locator(`[data-test-subj="sian-op-row-${revision.id}"]`)
    await expect(row.locator(`[data-test-subj="sian-revision-${revision.id}"]`)).toBeVisible()
    await expect(row.locator(`[data-test-subj="sian-oil-${revision.id}"]`)).toContainText(kgPattern('48.50'))
    await row.locator('[data-test-subj="sian-op-open"]').click()
    const flyout = page.locator('[data-test-subj="sian-op-flyout"]')
    await expect(flyout.locator('[data-test-subj="sian-op-corrects"]')).toContainText(`#${line.id}`)
    await expect(flyout.locator('[data-test-subj="sian-op-correction-reason"]')).toContainText(reason)
    await expect(flyout.locator(`[data-test-subj="sian-op-revision-${line.id}"]`)).toBeVisible()
    await flyout.locator('[data-test-subj="sian-op-open-corrected"]').click()
    await expect(page).toHaveURL(new RegExp(`operation=${line.id}`))
    await expect(flyout.locator('[data-test-subj="sian-op-immutable"]')).toBeVisible()
    await expect(flyout.locator('[data-test-subj="sian-op-rettifica"]')).toHaveCount(0) // a revision is already open
  })

  test('ADM4-4b: a line sent is cancelled with a cancellation revision and a reason', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    const { ticket, line } = await adm4.milledT0A({ oilKg: '39.00' })
    await acceptedLine(adm4, line)

    await page.goto(registry({ tab: 'sent', ticket_id: ticket.id, operation: line.id }))
    const flyout = page.locator('[data-test-subj="sian-op-flyout"]')
    await flyout.locator('[data-test-subj="sian-op-rettifica"]').click()
    const modal = page.locator('[data-test-subj="sian-rettifica-modal"]')
    await modal.locator('label[for="sian-rettifica-cancel"]').click()
    await modal.locator('[data-test-subj="sian-rettifica-reason"]').fill('Molitura registrata due volte per errore')
    const created = page.waitForResponse((response) => response.url().endsWith(`/api/v1/sian/operations/${line.id}/rettifica/`))
    await modal.locator('[data-test-subj="sian-rettifica-confirm"]').click()
    const revision = await (await created).json()
    expect(revision).toMatchObject({ revision: 1, action: 'cancel', status: 'draft', corrects_id: line.id, oil_kg: '39.00' })
    await expect(page).toHaveURL(new RegExp(`operation=${revision.id}`))
    await expect(flyout.locator('[data-test-subj="sian-op-corrects"]')).toContainText(/Annullamento della riga|Cancellation of line/)
  })

  test('ADM4-5: the office dashboard counts the registrations due soon and opens the registry', async ({ page }) => {
    const admin = await apiAs('admin')
    try {
      const adm4 = sianApi(admin.request)
      await adm4.withPolicy({ sian_due_warning_days: 7 }, async () => {
        await adm4.milledT0A({ oilKg: '30.00' })
        const expected = await adm4.deadlines()
        expect(expected.due_soon).toBeGreaterThan(0)

        await loginAs(page, 'office')
        await page.goto('/dashboard')
        const panel = page.locator('[data-test-subj="sian-deadlines"]')
        await expect(panel.locator('[data-test-subj="sian-deadlines-due-soon"]')).toContainText(String(expected.due_soon))
        await expect(panel.locator('[data-test-subj="sian-deadlines-due-soon"]')).toContainText(/7/)
        await expect(panel.locator('[data-test-subj="sian-deadlines-overdue"]')).toContainText(String(expected.overdue))
        await panel.locator('[data-test-subj="sian-deadlines-open-due-soon"]').click()
        await expect(page).toHaveURL(/\/sian_registry\?tab=drafts/)
        await expect(page.locator('[data-test-subj="sian-page"]')).toBeVisible()
        // the office reviews, the confirmation is the administrators' (policy sian_confirm_roles)
        await expect(page.locator('[data-test-subj="sian-confirm-not-allowed"]')).toBeVisible()
      })
    } finally {
      await admin.dispose()
    }
  })

  test('ADM4-6: a milling without a registration in the reconciliation: the registry on its partita, then the manual entry closes it', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    const { customer, ticket, line } = await adm4.milledT0A({ oilKg: '48.00' })
    await adm4.discard(line.id)
    const [item] = (await adm4.items(customer)).filter((entry) => entry.code === 'MILLING_WITHOUT_SIAN')
    expect(item, 'the open item of the milling').toBeTruthy()
    expect(item.details).toMatchObject({ source_key: line.source_key, oil_kg: '48.00' })

    await page.goto('/reconciliation?tab=items')
    const row = page.locator(`[data-test-subj="recon-item-row-${item.id}"]`)
    await expect(row).toContainText(/Molitura senza registrazione SIAN|Milling without SIAN registration/)
    await row.locator('[data-test-subj="recon-action-open_sian_line"]').click()
    await expect(page).toHaveURL(new RegExp(`/sian_registry\\?tab=all&ticket_id=${ticket.id}`))
    await expect(page.locator(`[data-test-subj="sian-status-${line.id}"]`)).toHaveText(/Annullata|Cancelled/)

    await page.goto('/reconciliation?tab=items')
    await row.locator('[data-test-subj="recon-action-record_manual_sian"]').click()
    const modal = page.locator('[data-test-subj="sian-manual-modal"]')
    await expect(modal.locator('[data-test-subj="sian-manual-source-key"]')).toHaveValue(line.source_key)
    const number = `2026/MAN${String(Date.now()).slice(-6)}`
    await modal.locator('[data-test-subj="sian-manual-number"]').fill(number)
    await modal.locator('[data-test-subj="sian-manual-date"]').fill(millDay())
    await modal.locator('[data-test-subj="sian-manual-reason"]').fill('Registrata a mano sul portale durante il collaudo')
    const recorded = page.waitForResponse((response) => response.url().endsWith('/api/v1/sian/operations/manual/'))
    await modal.locator('[data-test-subj="sian-manual-save"]').click()
    expect((await recorded).status()).toBe(201)
    await expect(row).toHaveCount(0)
    expect((await adm4.items(customer)).filter((entry) => entry.code === 'MILLING_WITHOUT_SIAN')).toEqual([])

    // the partita's SIAN column: the registration accepted by hand
    await page.locator('[data-test-subj="recon-tab-partite"]').click()
    await page.locator('[data-test-subj="recon-filter-search"]').fill(customer.customer_number)
    const partita = page.locator(`[data-test-subj="recon-partita-row-${ticket.id}"] [data-test-subj="recon-cell-sian"]`)
    await expect(partita.locator('[data-test-subj="recon-sian-status"]')).toHaveText(STATUS.accepted)
    await expect(partita.locator('[data-test-subj="recon-sian-kg"]')).toContainText(kgPattern('48.00'))
  })
})
