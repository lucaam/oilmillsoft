const { test, expect, request: playwrightRequest } = require('@playwright/test')
const { readFileSync } = require('node:fs')
const { ADMIN, apiAs, apiLogin, login, loginAs } = require('./authHelper')
const { REASON, dayPattern, kgPattern, millDay, sianApi } = require('./helpers/sian')
const { qualityApi } = require('./helpers/quality')
const { stockApi } = require('./helpers/stock')
const { api } = require('./helpers/api')
const { ticketCard } = require('./helpers/queue')

// ADM-4 (docs/specs/amministrazione-sian-pacchetti.md §9.6, ADM4-1…ADM4-5): every fact that
// goes in the SIAN register is a draft that an administrator
// reviews, checks and confirms (four eyes by policy) before the export; the provisional file is
// downloaded, marked as uploaded, its outcome imported line by line; a line sent is immutable
// and is corrected with a linked revision (the oil correction of ADM-1, or a cancellation); the
// dashboard counts the deadlines; the reconciliation points at the registry; the office
// classifies the oil "in attesa" of a tank (T10). Data of F2ADM4 customers made through the
// API; the SIAN policy is restored after every change.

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

// The seeded superuser in a request context of its own: only a superuser turns the four eyes off again.
async function superuserRequest() {
  const context = await playwrightRequest.newContext({ storageState: { cookies: [], origins: [] } })
  try {
    await apiLogin(context, ADMIN.username, ADMIN.password)
  } catch (error) {
    await context.dispose()
    throw error
  }
  return context
}

// the SIAN number, the day and the reason of an entry by hand in its modal
async function fillManual(modal, { number, day = millDay(), reason = 'Registrata a mano sul portale durante il collaudo' }) {
  await modal.locator('[data-test-subj="sian-manual-number"]').fill(number)
  await modal.locator('[data-test-subj="sian-manual-date"]').fill(day)
  await modal.locator('[data-test-subj="sian-manual-reason"]').fill(reason)
}
const manualPosted = (page) => page.waitForResponse((response) => response.url().endsWith('/api/v1/sian/operations/manual/') && response.request().method() === 'POST')
// a day as the UI shows it, inside a longer text
const dayInText = (iso) => new RegExp(dayPattern(iso).source.slice(1, -1))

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
    await expect(page.locator('[data-test-subj="sian-provisional-notice"]')).toContainText(/formato provvisorio|provisional format/)
    const row = page.locator(`[data-test-subj="sian-op-row-${line.id}"]`)
    await expect(row).toContainText('T0A')
    await expect(row.locator(`[data-test-subj="sian-oil-${line.id}"]`)).toContainText(kgPattern('48.00'))
    await expect(row.locator('[data-test-subj="sian-due-badge"]')).toHaveText(new RegExp(`^(Nei termini|In time) ${dayPattern(line.due_date).source.slice(1)}`))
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
    // the superuser turns the four eyes on and off again: an administrator cannot turn them off
    const superuser = await superuserRequest()
    try {
      await loginAs(page, 'admin')
      const adm4 = sianApi(page)
      await sianApi(superuser).withPolicy({ sian_four_eyes: true }, async () => {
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
    } finally {
      await superuser.dispose()
    }
  })

  test('ADM4-2c: with four eyes an entry by hand waits for another user with its number and day; its author is refused, the superuser accepts it', async ({ page }) => {
    const superuser = await superuserRequest()
    try {
      // an administrator turns the four eyes on but not off: the superuser does both
      await sianApi(superuser).withPolicy({ sian_four_eyes: true }, async () => {
        await loginAs(page, 'admin')
        const adm4 = sianApi(page)
        const { ticket, line } = await adm4.milledT0A({ oilKg: '46.00' })
        const number = `2026/4E${String(Date.now()).slice(-6)}`
        // the portal's date, another day of the fact's (from the weighing of the day before to the milling)
        const { date_bounds: bounds } = await adm4.line(line.id)
        const day = bounds.find((item) => item !== line.operation_date)
        expect(day, `a day of ${JSON.stringify(bounds)} other than the fact's ${line.operation_date}`).toBeTruthy()
        await page.goto(registry({ tab: 'drafts', ticket_id: ticket.id, operation: line.id }))
        const flyout = page.locator('[data-test-subj="sian-op-flyout"]')
        await flyout.locator('[data-test-subj="sian-op-manual"]').click()
        const modal = page.locator('[data-test-subj="sian-manual-modal"]')
        await expect(modal.locator('[data-test-subj="sian-manual-four-eyes"]')).toContainText(/altro utente|another user/)
        await fillManual(modal, { number, day })
        const posted = manualPosted(page)
        await modal.locator('[data-test-subj="sian-manual-save"]').click()
        const recorded = await posted
        expect(recorded.status()).toBe(201)
        expect(await recorded.json()).toMatchObject({
          id: line.id, status: 'awaiting_second', manual_entry: false, sian_operation_number: '', confirmed_by: 'e2e.admin', second_confirmed_by: null,
          operation_date: line.operation_date, manual_pending: { sian_operation_number: number, operation_date: day },
        })
        await expect(modal).toHaveCount(0)
        // waiting, never said registered
        await expect(flyout.locator('[data-test-subj="sian-op-notice"]')).toContainText(/Registrazione a mano in attesa|Entry by hand waiting/)
        await expect(flyout.locator('[data-test-subj="sian-op-awaiting"]')).toContainText(number)
        await expect(flyout.locator('[data-test-subj="sian-op-manual-pending"]')).toContainText(number)
        await expect(flyout.locator('[data-test-subj="sian-op-manual-pending"]')).toContainText(dayInText(day))
        await expect(flyout.locator('[data-test-subj="sian-op-sian-number"]')).toHaveText('—')
        await flyout.locator('[data-test-subj="sian-op-close"]').click()
        const row = page.locator(`[data-test-subj="sian-op-row-${line.id}"]`)
        await expect(row.locator(`[data-test-subj="sian-status-${line.id}"]`)).toHaveText(STATUS.awaiting)
        await expect(row.locator(`[data-test-subj="sian-manual-pending-${line.id}"]`)).toContainText(number)

        // its author cannot close it: the modal says so, the API refuses it
        await row.locator(`[data-test-subj="checkboxSelectRow-${line.id}"]`).check()
        await page.locator('[data-test-subj="sian-confirm"]').click()
        const confirmModal = page.locator('[data-test-subj="sian-confirm-modal"]')
        await expect(confirmModal.locator('[data-test-subj="sian-confirm-four-eyes"]')).toContainText(/un altro utente|another user/)
        await expect(confirmModal.locator('[data-test-subj="sian-confirm-submit"]')).toBeDisabled()
        await confirmModal.locator('[data-test-subj="sian-confirm-cancel"]').click()
        const refused = await adm4.client.post('/sian/operations/confirm/', { ids: [line.id] })
        expect(refused.status()).toBe(409)
        expect(await refused.json()).toMatchObject({ code: 'four_eyes_same_user', results: [{ id: line.id, outcome: 'four_eyes_same_user' }] })

        // the superuser's confirmation accepts it with the number and the day of the entry
        await login(page)
        await page.goto(registry({ tab: 'drafts', ticket_id: ticket.id, operation: line.id }))
        await expect(flyout.locator('[data-test-subj="sian-op-awaiting"]')).toContainText('e2e.admin')
        await flyout.locator('[data-test-subj="sian-op-confirm"]').click()
        const answer = await acknowledgeAndConfirm(page)
        expect(answer.results).toEqual([expect.objectContaining({ id: line.id, outcome: 'accepted', status: 'accepted' })])
        expect(answer.counts).toMatchObject({ accepted: 1, confirmed: 0, awaiting_second: 0 })
        await expect(confirmModal).toHaveCount(0)
        await expect(flyout.locator('[data-test-subj="sian-op-notice"]')).toContainText(/Registrazione a mano accettata|Entry by hand accepted/)
        await expect(flyout.locator(`[data-test-subj="sian-status-${line.id}"]`)).toHaveText(STATUS.accepted)
        await expect(flyout.locator('[data-test-subj="sian-op-sian-number"]')).toHaveText(number)
        await expect(flyout.locator('[data-test-subj="sian-op-manual-pending"]')).toHaveCount(0)
        const stored = await adm4.line(line.id)
        await expect(flyout.locator('[data-test-subj="sian-op-operation-date"]')).toHaveText(dayPattern(day))
        expect(stored).toMatchObject({ status: 'accepted', manual_entry: true, sian_operation_number: number, operation_date: day,
          confirmed_by: 'e2e.admin', second_confirmed_by: 'admin', manual_pending: null })
      })
    } finally {
      await superuser.dispose()
    }
  })

  test('ADM4-2d: an entry by hand past its term asks to acknowledge the deadline and the reason of the delay, then is registered', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    expect((await adm4.policy()).sian_four_eyes, 'the four eyes of ADM4-2c are off again').toBe(false)
    const number = `2026/LATE${String(Date.now()).slice(-6)}`
    const day = millDay(-30)
    const delay = 'Portale SIAN non raggiungibile per tre giorni'
    await page.goto(registry({ tab: 'drafts' }))
    await page.locator('[data-test-subj="sian-manual-open"]').click()
    const modal = page.locator('[data-test-subj="sian-manual-modal"]')
    await modal.locator('[data-test-subj="sian-manual-code"]').selectOption('Z')
    await modal.locator('[data-test-subj="sian-manual-kg"]').fill('12,5')
    await modal.locator('[data-test-subj="sian-manual-notes"]').fill('Rettifica inventariale concordata durante il collaudo')
    await fillManual(modal, { number, day })
    const asked = manualPosted(page)
    await modal.locator('[data-test-subj="sian-manual-save"]').click()
    const question = await asked
    expect(question.status()).toBe(409)
    const refusal = await question.json()
    expect(refusal).toMatchObject({ code: 'confirmation_required', warnings: [{ code: 'deadline', passed: false, reason_codes: ['sian_malfunction', 'other'] }] })
    expect(refusal.warnings[0].days_late).toBeGreaterThan(0)

    const confirmation = modal.locator('[data-test-subj="sian-manual-confirmation"]')
    await expect(confirmation).toBeFocused()
    await expect(confirmation.locator('[data-test-subj="sian-manual-warnings"]')).toContainText(/Termine di registrazione|Registration deadline/)
    await expect(modal.locator('[data-test-subj="sian-manual-save"]')).toBeDisabled()
    await confirmation.locator('[data-test-subj="sian-manual-ack-deadline"]').check()
    await confirmation.locator('[data-test-subj="sian-manual-deadline-code"]').selectOption('sian_malfunction')
    const text = confirmation.locator('[data-test-subj="sian-manual-deadline-text"]')
    await expect(text).toHaveAccessibleDescription(/Non inserire dati personali|Do not enter personal data/)
    await text.fill(delay)
    const posted = manualPosted(page)
    await modal.locator('[data-test-subj="sian-manual-save"]').click()
    const recorded = await posted
    expect(recorded.status()).toBe(201)
    expect(recorded.request().postDataJSON()).toMatchObject({ code: 'Z', operation_date: day, acknowledge: ['deadline'],
      deadline_reason: { code: 'sian_malfunction', text: delay } })
    const line = await recorded.json()
    expect(line).toMatchObject({ status: 'accepted', manual_entry: true, sian_operation_number: number, operation_date: day, manual_pending: null })
    await expect(modal).toHaveCount(0)
    await expect(page.locator('[data-test-subj="toast"]').filter({ hasText: /Registrazione manuale salvata|Manual registration saved/ })).toBeVisible()
    const flyout = page.locator('[data-test-subj="sian-op-flyout"]')
    await expect(flyout.locator(`[data-test-subj="sian-status-${line.id}"]`)).toHaveText(STATUS.accepted)
    await expect(flyout.locator('[data-test-subj="sian-op-sian-number"]')).toHaveText(number)
    expect((await adm4.line(line.id)).history.map((event) => event.event_type)).toContain('sian.manual_recorded')
  })

  test('ADM4-2e: with the deadline a block and four eyes, a late entry by hand waits for the superuser, who accepts it with the deadline as a warning', async ({ page }) => {
    const superuser = await superuserRequest()
    try {
      const rules = sianApi(superuser)
      const { sian_check_policies: checksBefore } = await rules.policy()
      // the operation is on the portal already: its deadline asks the reason of the delay, it never refuses the entry
      await rules.withPolicy({ sian_four_eyes: true, sian_check_policies: { ...checksBefore, deadline: 'block' } }, async () => {
        await loginAs(page, 'admin')
        const adm4 = sianApi(page)
        const number = `2026/LB${String(Date.now()).slice(-6)}`
        const delay = 'Portale SIAN non raggiungibile per tre giorni'
        await page.goto(registry({ tab: 'drafts' }))
        await page.locator('[data-test-subj="sian-manual-open"]').click()
        const modal = page.locator('[data-test-subj="sian-manual-modal"]')
        await expect(modal.locator('[data-test-subj="sian-manual-four-eyes"]')).toBeVisible()
        await modal.locator('[data-test-subj="sian-manual-code"]').selectOption('Z')
        await modal.locator('[data-test-subj="sian-manual-kg"]').fill('7,5')
        await modal.locator('[data-test-subj="sian-manual-notes"]').fill('Rettifica inventariale concordata durante il collaudo')
        await fillManual(modal, { number, day: millDay(-30) })
        const asked = manualPosted(page)
        await modal.locator('[data-test-subj="sian-manual-save"]').click()
        const question = await asked
        expect(question.status()).toBe(409)
        expect(await question.json()).toMatchObject({ code: 'confirmation_required', warnings: [{ code: 'deadline', severity: 'warn' }] })
        const confirmation = modal.locator('[data-test-subj="sian-manual-confirmation"]')
        await confirmation.locator('[data-test-subj="sian-manual-ack-deadline"]').check()
        await confirmation.locator('[data-test-subj="sian-manual-deadline-code"]').selectOption('other')
        await confirmation.locator('[data-test-subj="sian-manual-deadline-text"]').fill(delay)
        const posted = manualPosted(page)
        await modal.locator('[data-test-subj="sian-manual-save"]').click()
        const recorded = await posted
        expect(recorded.status()).toBe(201)
        const line = await recorded.json()
        expect(line).toMatchObject({ status: 'awaiting_second', manual_entry: false, confirmed_by: 'e2e.admin',
          manual_pending: { sian_operation_number: number, operation_date: millDay(-30) } })
        await expect(page.locator('[data-test-subj="toast"]').filter({ hasText: /Registrazione a mano in attesa|Entry by hand waiting/ })).toBeVisible()

        // the superuser's review: the deadline a warning to acknowledge with its reason, never a block
        await login(page)
        await page.goto(registry({ tab: 'drafts', operation: line.id }))
        const flyout = page.locator('[data-test-subj="sian-op-flyout"]')
        await expect(flyout.locator('[data-test-subj="sian-op-awaiting"]')).toContainText('e2e.admin')
        await flyout.locator('[data-test-subj="sian-op-confirm"]').click()
        const confirmModal = page.locator('[data-test-subj="sian-confirm-modal"]')
        await expect(confirmModal.locator('[data-test-subj="sian-confirm-summary"]')).toBeVisible()
        await expect(confirmModal.locator('[data-test-subj="sian-confirm-blocked"]')).toHaveCount(0)
        await expect(confirmModal.locator('[data-test-subj="sian-confirm-ack-deadline"]')).toBeVisible()
        const boxes = confirmModal.locator('[data-test-subj="sian-confirm-warnings"] input[type="checkbox"]')
        for (let index = 0; index < await boxes.count(); index += 1) await boxes.nth(index).check()
        await confirmModal.locator('[data-test-subj="sian-confirm-deadline-code"]').selectOption('other')
        await confirmModal.locator('[data-test-subj="sian-confirm-deadline-text"]').fill(delay)
        const confirmed = page.waitForResponse((response) => response.url().endsWith('/api/v1/sian/operations/confirm/') && response.request().method() === 'POST')
        await confirmModal.locator('[data-test-subj="sian-confirm-submit"]').click()
        const answer = await (await confirmed).json()
        expect(answer.results).toEqual([expect.objectContaining({ id: line.id, outcome: 'accepted', status: 'accepted' })])
        await expect(confirmModal).toHaveCount(0)
        await expect(flyout.locator(`[data-test-subj="sian-status-${line.id}"]`)).toHaveText(STATUS.accepted)
        await expect(flyout.locator('[data-test-subj="sian-op-sian-number"]')).toHaveText(number)
        expect(await adm4.line(line.id)).toMatchObject({ status: 'accepted', manual_entry: true, sian_operation_number: number,
          operation_date: millDay(-30), confirmed_by: 'e2e.admin', second_confirmed_by: 'admin' })
      })
    } finally {
      await superuser.dispose()
    }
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

  test('ADM4-3b: an oil correction waiting for its second approval keeps a confirmed line from the export, and the registry points at the queue', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    const { ticket, line } = await adm4.milledT0A({ oilKg: '48.00' })
    await adm4.confirm([line.id])
    // 25 % above the measure: beyond the four eyes of the correction
    const requested = await adm4.correctOil(ticket, '60.00')
    expect(requested.applied).toBe(false)
    try {
      await page.goto(registry({ tab: 'confirmed', ticket_id: ticket.id }))
      await page.locator(`[data-test-subj="checkboxSelectRow-${line.id}"]`).check()
      await page.locator('[data-test-subj="sian-export"]').click()
      const refused = page.waitForResponse((response) => response.url().endsWith('/api/v1/sian/submissions/') && response.request().method() === 'POST')
      await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
      const answer = await refused
      expect(answer.status()).toBe(409)
      const body = await answer.json()
      expect(body.code).toBe('export_check_failed')
      expect(body.failures.find((item) => item.id === line.id).checks.map((check) => check.code)).toContain('pending_correction')
      const failure = page.locator(`[data-test-subj="sian-export-failures"] [data-test-subj="sian-export-failure-${line.id}"]`)
      await expect(failure.locator('[data-test-subj="sian-export-check-pending_correction"]')).toContainText(/Correzioni dell'olio della partita|Oil corrections of the partita/)
      expect((await adm4.line(line.id)).status).toBe('confirmed')
      // where the correction is approved: the partita's card on the queue
      await failure.locator('[data-test-subj="sian-open-queue"]').click()
      await expect(page).toHaveURL(/\/queue$/)
      await expect(ticketCard(page, ticket).locator('[data-test-subj="oilcorr-badge-pending"]')).toBeVisible()
    } finally {
      await adm4.client.post(`/oil-corrections/${requested.correction.id}/cancel/`, {})
    }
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

  test('ADM4-4c: a corrected milling shows the oil measured on its line, and «misurato ≠ registrato» beyond the tolerance of the SIAN rules', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    await adm4.withPolicy({ sian_measured_tolerance_percent: '5.00' }, async () => {
      const { ticket } = await adm4.milledT0A({ oilKg: '48.00' })
      // 1.04 % above the measure: applied at once
      expect((await adm4.correctOil(ticket, '48.50')).applied).toBe(true)
      const [line] = await adm4.lines(`ticket_id=${ticket.id}&heads=true`)
      expect(line).toMatchObject({ status: 'draft', oil_kg: '48.50', measured: { oil_kg: '48.00', deviation_kg: '0.50', deviation_percent: '1.04', beyond_tolerance: false } })

      await page.goto(registry({ tab: 'drafts', ticket_id: ticket.id }))
      const row = page.locator(`[data-test-subj="sian-op-row-${line.id}"]`)
      await expect(row.locator(`[data-test-subj="sian-oil-${line.id}"]`)).toContainText(kgPattern('48.50'))
      await expect(row.locator(`[data-test-subj="sian-measured-${line.id}"]`)).toHaveCount(0)

      // the administrator lowers the tolerance under this correction
      await page.goto('/admin_policies?tab=sian')
      await page.locator('[data-test-subj="policy-sian-measured-tolerance"]').fill('0,5')
      const saved = page.waitForResponse((response) => response.url().endsWith('/api/v1/admin-policy/sian/') && response.request().method() === 'PATCH')
      await page.locator('[data-test-subj="policy-sian-save"]').click()
      expect((await saved).status()).toBe(200)
      expect((await adm4.policy()).sian_measured_tolerance_percent).toBe('0.50')

      await page.goto(registry({ tab: 'drafts', ticket_id: ticket.id }))
      await expect(row.locator(`[data-test-subj="sian-measured-${line.id}"]`)).toBeVisible()
      await row.locator('[data-test-subj="sian-op-open"]').click()
      const flyout = page.locator('[data-test-subj="sian-op-flyout"]')
      await expect(flyout.locator('[data-test-subj="sian-op-measured"]')).toContainText(kgPattern('48.00'))
      await flyout.locator('[data-test-subj="sian-op-detail-toggle"]').click()
      await expect(flyout.locator(`[data-test-subj="sian-measured-${line.id}"]`)).toBeVisible()
    })
  })

  test('ADM4-4b: a line sent whose fact is still there takes only an update; once the milling moves to a tank its cancellation is born by itself', async ({ page }) => {
    await loginAs(page, 'admin')
    const adm4 = sianApi(page)
    const { ticket, line } = await adm4.milledT0A({ oilKg: '39.00' })
    await acceptedLine(adm4, line)
    const sent = await adm4.line(line.id)
    expect(sent).toMatchObject({ source_present: true, rettifica_actions: ['update'] })

    // the revision the line takes now: the update (a cancellation of a fact still there is undone by the next sync)
    await page.goto(registry({ tab: 'sent', ticket_id: ticket.id, operation: line.id }))
    const flyout = page.locator('[data-test-subj="sian-op-flyout"]')
    await flyout.locator('[data-test-subj="sian-op-rettifica"]').click()
    const modal = page.locator('[data-test-subj="sian-rettifica-modal"]')
    await expect(modal.locator('[data-test-subj="sian-rettifica-action-update"]')).toBeVisible()
    await expect(modal.locator('[data-test-subj="sian-rettifica-action-cancel"]')).toHaveCount(0)
    await expect(modal.locator('[data-test-subj="sian-rettifica-source-present"]')).toContainText(/storna il fatto alla sorgente|reverse the fact at its source/)
    await modal.locator('[data-test-subj="sian-rettifica-cancel"]').click()
    await expect(modal).toHaveCount(0)
    const refused = await adm4.client.post(`/sian/operations/${line.id}/rettifica/`, { reason: 'Molitura registrata due volte per errore', action: 'cancel' })
    expect(refused.status()).toBe(409)
    expect((await refused.json()).code).toBe('source_present')

    // the fact changes at its source: the oil goes into a tank, the T0A sent is cancelled by the hooks
    const tank = await stockApi(page).createTank({ sianCode: `S${Date.now().toString().slice(-6)}`, name: 'Botte F2ADM4' })
    await adm4.changeDestination(ticket, { sian_mode: 't0b', tank_id: tank.id })
    const lines = await adm4.lines(`ticket_id=${ticket.id}&ordering=id`)
    const cancellation = lines.find((item) => item.source_key === line.source_key && item.revision === 1)
    expect(cancellation).toMatchObject({ action: 'cancel', status: 'draft', corrects_id: line.id, oil_kg: '39.00' })
    expect(lines.map((item) => [item.code?.code, item.action, item.status])).toContainEqual(['T0B', 'insert', 'draft'])

    await page.goto(registry({ tab: 'drafts', ticket_id: ticket.id }))
    const row = page.locator(`[data-test-subj="sian-op-row-${cancellation.id}"]`)
    await expect(row.locator(`[data-test-subj="sian-revision-${cancellation.id}"]`)).toBeVisible()
    await row.locator('[data-test-subj="sian-op-open"]').click()
    await expect(page).toHaveURL(new RegExp(`operation=${cancellation.id}`))
    await expect(flyout.locator('[data-test-subj="sian-op-corrects"]')).toContainText(/Annullamento della riga|Cancellation of line/)
    await expect(flyout.locator('[data-test-subj="sian-op-corrects"]')).toContainText(`#${line.id}`)
    // the line sent has no revision left to take: its cancellation is open
    await flyout.locator('[data-test-subj="sian-op-open-corrected"]').click()
    await expect(page).toHaveURL(new RegExp(`operation=${line.id}`))
    await expect(flyout.locator('[data-test-subj="sian-op-immutable"]')).toBeVisible()
    await expect(flyout.locator('[data-test-subj="sian-op-rettifica"]')).toHaveCount(0)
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
        // the registry lists what the panel counts: the server's ?due_state=soon
        const listed = page.waitForResponse((response) => response.url().includes('/api/v1/sian/operations/?') && response.url().includes('due_state=soon'))
        await panel.locator('[data-test-subj="sian-deadlines-open-due-soon"]').click()
        await expect(page).toHaveURL(/\/sian_registry\?tab=all&due=soon/)
        expect((await (await listed).json()).count).toBe(expected.due_soon)
        await expect(page.locator('[data-test-subj="sian-page"]')).toBeVisible()
        await expect(page.locator('[data-test-subj="sian-filter-due"]')).toHaveValue('soon')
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
    // the address carries the partita's id; the filter names it by its number and campaign
    await expect(page.locator('[data-test-subj="sian-filter-ticket"]')).toHaveText(new RegExp(`^Partita (n\\. |#)${ticket.queue_number} \\([^)]+\\)$`))

    await page.goto('/reconciliation?tab=items')
    await row.locator('[data-test-subj="recon-action-record_manual_sian"]').click()
    const modal = page.locator('[data-test-subj="sian-manual-modal"]')
    // the fact in words, read-only («Molitura #24 · T0A»); the key goes with the request
    const [, batchId, mode] = line.source_key.split(':')
    await expect(modal.locator('[data-test-subj="sian-manual-source"]')).toHaveValue(new RegExp(`^(Molitura|Milling) #${batchId} · ${mode}$`))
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

  test('ADM4-7: the office classifies the oil of a T0B "in attesa" as extra vergine from the tank: the T10 draft follows', async ({ page }) => {
    const admin = await apiAs('admin')
    try {
      const { customer, tank, line: t0b } = await sianApi(admin.request).pendingT0B()
      // the extra vergine rests on an analysis of that oil (quality.spec.js)
      const { analysis } = await qualityApi(admin.request).analysisOf({ tank, customer })
      await loginAs(page, 'office')
      const adm4 = sianApi(page)

      // from the tank's flyout to its classifications in the registry
      await page.goto('/tanks')
      // the full run makes more tanks than a page: find this one by its code
      await page.locator('[data-test-subj="tanks-table"] [data-test-subj="data-table-search"]').fill(tank.code)
      await page.locator(`[data-test-subj="tanks-row-${tank.code}"] [data-test-subj="tanks-detail-open"]`).click()
      await page.locator(`[data-test-subj="tanks-detail-${tank.code}"] [data-test-subj="sian-tank-classifications"]`).click()
      await expect(page).toHaveURL(new RegExp(`/sian_registry\\?tab=classifications&tank_id=${tank.id}`))
      await expect(page.locator('[data-test-subj="sian-classifications-empty"]')).toBeVisible()

      await page.locator('[data-test-subj="sian-classify-open"]').click()
      const flyout = page.locator('[data-test-subj="sian-classify-flyout"]')
      await expect(flyout.locator('[data-test-subj="sian-classify-tank"]')).toHaveValue(String(tank.id))
      await flyout.locator('[data-test-subj="sian-classify-owner"]').selectOption(String(customer.id))
      await flyout.locator('[data-test-subj="sian-classify-category-to"]').selectOption('evo')
      await flyout.locator('[data-test-subj="sian-classify-analysis-id"]').selectOption(String(analysis.id))
      await flyout.locator('[data-test-subj="sian-classify-reason"]').fill('Analisi chimico-fisica e panel test del collaudo')
      const created = page.waitForResponse((response) => response.url().endsWith('/api/v1/sian/classifications/') && response.request().method() === 'POST')
      await flyout.locator('[data-test-subj="sian-classify-save"]').click()
      const response = await created
      expect(response.status()).toBe(201)
      expect(response.request().headers()['idempotency-key']).toBeTruthy()
      const classification = await response.json()
      expect(classification).toMatchObject({ kind: 'classification', category_from: 'pending', category_to: 'evo', kg: t0b.oil_kg, is_mill: false,
        analysis: { id: analysis.id },
        operation: { code: 'T10', status: 'draft' } })
      await expect(flyout).toHaveCount(0)

      const row = page.locator(`[data-test-subj="sian-classification-row-${classification.id}"]`)
      await expect(row.locator(`[data-test-subj="sian-classification-kind-${classification.id}"]`)).toHaveText(/Classificazione|Classification/)
      await expect(row.locator(`[data-test-subj="sian-classification-line-${classification.id}"]`)).toContainText('T10')
      // the office classifies; reversing is the administrators'
      await expect(row.locator(`[data-test-subj="sian-classification-reverse-${classification.id}"]`)).toHaveCount(0)
      await row.locator(`[data-test-subj="sian-classification-line-${classification.id}"]`).click()
      const line = page.locator('[data-test-subj="sian-op-flyout"]')
      await expect(line.locator('[data-test-subj="sian-op-source"]')).toContainText(new RegExp(`(Classificazione|Classification) #${classification.id}`))
      await line.locator('[data-test-subj="sian-op-detail-toggle"]').click()
      await expect(line.locator('[data-test-subj="sian-op-category-end-value"]')).toBeVisible()

      const t10 = await adm4.line(classification.operation.id)
      expect(t10).toMatchObject({ status: 'draft', category: 'pending', category_end: 'evo', oil_kg: t0b.oil_kg, source_key: `classification:${classification.id}`,
        source: { kind: 'classification', classification_id: classification.id, tank_id: tank.id } })
      expect(t10.code.code).toBe('T10')
      expect(t10.customer.id).toBe(customer.id)
      expect((await adm4.classifications(`tank_id=${tank.id}`)).map((item) => item.id)).toEqual([classification.id])
    } finally {
      await admin.dispose()
    }
  })
})

test('ADM4-7b: the draft of a T0B keeps its oil "in attesa" without the analysis and points at the classifications of its tank', async ({ page }) => {
  const admin = await apiAs('admin')
  try {
    const adm4 = sianApi(admin.request)
    const { tank, line } = await adm4.pendingT0B()
    // the default rules of the quality: extra vergine and vergine only with the analysis
    const refused = await adm4.client.patch(`/sian/operations/${line.id}/`, { category: 'evo', reason: REASON })
    expect(refused.status()).toBe(409)
    expect(await refused.json()).toMatchObject({ code: 'category_requires_classification', field: 'category' })

    await loginAs(page, 'office')
    await page.goto(registry({ tab: 'drafts', operation: line.id }))
    const flyout = page.locator('[data-test-subj="sian-op-flyout"]')
    const category = flyout.locator('[data-test-subj="sian-op-category"]')
    await expect(category).toHaveValue('pending')
    await expect(category.locator('option[value="evo"]')).toHaveCount(0)
    await expect(category.locator('option[value="virgin"]')).toHaveCount(0)
    await flyout.locator('[data-test-subj="sian-op-category-classify"]').click()
    await expect(page).toHaveURL(new RegExp(`/sian_registry\\?tab=classifications&tank_id=${tank.id}$`))
    await expect(page.locator('[data-test-subj="sian-classify-open"]')).toBeVisible()
  } finally {
    await admin.dispose()
  }
})

test('HFD-1: the office records the certification of the mill\'s DOP oil, a C9 of origin 12 in the registry', async ({ page }) => {
  // A-2 (guida SIAN v6 p. 70, §11.2): the C9 is a fact with its certificate, its line a draft
  test.setTimeout(120_000)
  const admin = await apiAs('admin')
  let tank
  try {
    const request = admin.request
    const post = async (path, body, what) => {
      const response = await api(request).post(path, body)
      expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
      return response.json()
    }
    const stamp = `${Date.now()}`.slice(-6)
    tank = await post('/storage-tanks/', { code: `DOP${stamp}`, name: 'Botte DOP del collaudo', capacity_liters: '5000', sian_code: `IT-DOP${stamp}`,
      status: 'available' }, 'tank')
    const seller = await api(request).createCustomer('F2HFD')
    await post('/purchases/oil-purchases/', { source: 'supplier', supplier_id: seller.id, tank_id: tank.id, kg: '300.00', category: 'evo',
      certification: 'dop', certification_name: 'Terra di Bari', ddt_number: `DDT ${stamp}`, ddt_date: millDay() }, 'DOP oil bought')
  } finally {
    await admin.dispose()
  }
  await loginAs(page, 'office')
  await page.goto(registry({ tab: 'certifications' }))
  await expect(page.locator('[data-test-subj="sian-tab-certifications"]')).toHaveAttribute('aria-selected', 'true')
  await page.locator('[data-test-subj="sian-certify-open"]').click()
  const flyout = page.locator('[data-test-subj="sian-certify-flyout"]')
  await expect(flyout.locator(`[data-test-subj="sian-certify-tank"] option[value="${tank.id}"]`)).toBeAttached()
  await flyout.locator('[data-test-subj="sian-certify-tank"]').selectOption(String(tank.id))
  await flyout.locator('[data-test-subj="sian-certify-kg"]').fill('300,00')
  await flyout.locator('[data-test-subj="sian-certify-certificate_number"]').fill('CERT-E2E-1')
  await flyout.locator('[data-test-subj="sian-certify-certificate_date"]').fill(millDay())
  await flyout.locator('[data-test-subj="sian-certify-certifying_body"]').fill('Organismo di controllo del collaudo')
  const recorded = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/sian/certifications/'))
  await flyout.locator('[data-test-subj="sian-certify-save"]').click()
  const answer = await recorded
  expect(answer.status(), await answer.text()).toBe(201)
  const item = await answer.json()
  expect(item).toMatchObject({ kg: '300.00', certification: 'dop', certification_name: 'Terra di Bari', in_force: true,
    operation: { code: 'C9', status: 'draft' } })
  await expect(flyout).toHaveCount(0)
  const row = page.locator(`[data-test-subj="sian-certification-row-${item.id}"]`)
  await expect(row.locator(`[data-test-subj="sian-certification-in-force-${item.id}"]`)).toHaveText(/In vigore|In force/)
  // its C9 line: origin 12 (DOP/IGP) with the denomination, the certificate as its document
  await row.locator(`[data-test-subj="sian-certification-line-${item.id}"]`).click()
  const line = page.locator('[data-test-subj="sian-op-flyout"]')
  await expect(line).toBeVisible()
  const office = await apiAs('office')
  try {
    const detail = await (await office.get(`/api/v1/sian/operations/${item.operation.id}/`)).json()
    expect(detail).toMatchObject({ code: expect.objectContaining({ code: 'C9' }), origin_code: '12', origin_specific: 'Terra di Bari', document_type: 'certificate',
      document_number: 'CERT-E2E-1' })
  } finally {
    await office.dispose()
  }
})

// A line's card on a phone is its «Apri»: a tap on its text or Enter opens it, its checkbox only
// selects it (the tap goes through the text to the card's button; jsdom cannot tell).
test('ADM4-8 @phone: a draft\'s card opens on a tap on its text or on Enter, and its checkbox only selects it', async ({ page }) => {
  await loginAs(page, 'admin')
  const adm4 = sianApi(page)
  const { ticket, line } = await adm4.milledT0A({ oilKg: '48.00' })
  try {
    await page.goto(registry({ tab: 'drafts', ticket_id: ticket.id }))
    const card = page.locator(`[data-test-subj="data-table-cards"] [data-test-subj="sian-op-row-${line.id}"]`)
    const flyout = page.locator('[data-test-subj="sian-op-flyout"]')
    const checkbox = card.locator(`[data-test-subj="checkboxSelectRow-${line.id}"]`)
    const tapOn = async (locator) => {
      const box = await locator.boundingBox()
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    }
    const close = async () => {
      await flyout.locator('[data-test-subj="drawer-close"]').tap()
      await expect(flyout).toHaveCount(0)
    }

    await tapOn(checkbox)
    await expect(checkbox).toBeChecked()
    await expect(flyout).toHaveCount(0)

    await tapOn(card.locator(`[data-test-subj="sian-oil-${line.id}"]`))
    await expect(flyout).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`operation=${line.id}`))
    await close()

    await tapOn(card.getByText(/F2ADM4/).first())
    await expect(flyout).toBeVisible()
    await close()

    // from its checkbox, one step back with the keyboard: the card, then Enter
    await checkbox.focus()
    await page.keyboard.press('Shift+Tab')
    await expect(card.locator('[data-test-subj="sian-op-open"]')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(flyout).toBeVisible()
  } finally {
    await adm4.discard(line.id)
  }
})
