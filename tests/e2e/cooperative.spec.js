const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { api } = require('./helpers/fase2')
const { dismissToasts } = require('./helpers/lists')
const { pickCustomer } = require('./helpers/weighings')

// WH-C, the cooperative (docs/specs/parere-ondata-h.md §2): with the cooperative mode off the page says
// so; the administrator turns it on in the administrative rules, admits a member with the board's
// resolution and records its shares; a member's contribution (a weighing of the member validated by the
// office: the default of the campaign makes it the cooperative's) is valued by the campaign's plan, an
// advance above advance_max_ratio of the estimate asks a confirmation and is not recorded, an advance
// within it is paid, the plan approved gives the balance, which is paid too.
// The steps share the campaign's single plan, so they run in order. Customers are WHCnn. The payments go
// with member_invoice_mode=member_issues (the invoice on the member's behalf needs the compensation rate
// of the olives, not seeded: the backend tests cover it). At the end the cooperative is switched off
// again: with it on, the seeded members' weighings would become contributions in the other specs.
test.describe.configure({ mode: 'serial', timeout: 90_000 })

const POLICY = '/api/v1/admin-policy/cooperative/'
const DEFAULTS = { cooperative_mode: 'off', member_invoice_mode: 'cooperative_issues', share_nominal_value: null }
const DENIED = /Non hai permesso|You do not have permission/i
// The amount of the API ("1029.00", below 10.000) as the page shows it: "1029,00 €" in Italian (no grouping below
// 10.000, a no-break space before €), "€1,029.00" in English (lib/format.js, en-GB)
function euroText(value) {
  const [whole, cents] = String(value).split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return new RegExp(`${whole},${cents}\\s€|€\\s?${grouped}\\.${cents}`)
}

async function setPolicy(changes) {
  const admin = await apiAs('admin')
  try {
    const response = await admin.patch(POLICY, changes)
    expect(response.ok(), `PATCH ${POLICY}: ${response.status()} ${await response.text()}`).toBeTruthy()
  } finally {
    await admin.dispose()
  }
}

const state = {}

test.afterAll(async () => {
  await setPolicy(DEFAULTS)
})

test.describe('WH-C: cooperativa', () => {
  test('con le funzioni spente la pagina lo dice, e i dati dei soci sono degli amministratori', async ({ page }) => {
    await setPolicy(DEFAULTS)
    await loginAs(page, 'office')
    await page.goto('/cooperative')
    const root = page.locator('[data-test-subj="cooperative-page"]')
    await expect(root.getByRole('heading', { name: /^(Soci|Members)$/, level: 1 })).toBeVisible()
    await expect(page.locator('[data-test-subj="cooperative-off"]')).toBeVisible()
    await expect(page.locator('[data-test-subj="cooperative-off-policy"]')).toHaveCount(0)
    await expect(page.locator('[data-test-subj^="cooperative-tab-"]')).toHaveCount(0)
    // the members' book is the ADMINS', also to read
    const office = await apiAs('office')
    try {
      expect((await office.get('/api/v1/cooperative/members/')).status()).toBe(403)
    } finally {
      await office.dispose()
    }
    await loginAs(page, 'tablet')
    await page.goto('/cooperative')
    await expect(page.locator('body')).toContainText(DENIED)

    await loginAs(page, 'admin')
    await page.goto('/cooperative')
    await expect(page.locator('[data-test-subj="cooperative-off"]')).toBeVisible()
    await expect(page.locator('[data-test-subj="cooperative-off-policy"]')).toBeVisible()
  })

  test("l'amministratore accende la cooperativa, ammette un socio con la delibera e ne registra le quote", async ({ page }) => {
    const admin = await apiAs('admin')
    let customer
    try {
      customer = await api(admin.request).createCustomer('WHC')
    } finally {
      await admin.dispose()
    }
    state.customer = customer
    await loginAs(page, 'admin')

    await test.step('The rules: the cooperative on, a nominal value of the share', async () => {
      await page.goto('/admin_policies')
      await page.locator('[data-test-subj="admin-policies-tab-cooperative"]').click()
      const panel = page.locator('[data-test-subj="admin-policies-panel-cooperative"]')
      await panel.locator('[data-test-subj="policy-cooperative-cooperative_mode"]').selectOption('on')
      await panel.locator('[data-test-subj="policy-cooperative-share_nominal_value"]').fill('25.00')
      await panel.locator('[data-test-subj="policy-cooperative-save"]').click()
      // the confirmation is a toast, outside the panel
      await expect(page.locator('[data-test-subj="policy-cooperative-saved"]')).toBeVisible()
    })

    await test.step('The admission, with the board resolution', async () => {
      await page.goto('/cooperative')
      await expect(page.locator('[data-test-subj="cooperative-off"]')).toHaveCount(0)
      await expect(page.locator('[data-test-subj="cooperative-tab-members"]')).toHaveAttribute('aria-selected', 'true')
      await page.locator('[data-test-subj="cooperative-member-new"]').click()
      const flyout = page.locator('[data-test-subj="cooperative-admit-flyout"]')
      await expect(flyout).toBeVisible()
      await pickCustomer(page, flyout, customer.customer_number, { picker: 'cooperative-admit-customer' })
      await flyout.locator('[data-test-subj="cooperative-admit-resolution"]').fill('Delibera del CdA n. 3')
      await flyout.locator('[data-test-subj="cooperative-admit-save"]').click()
      const member = page.locator('[data-test-subj="cooperative-member-flyout"]')
      await expect(member).toBeVisible()
      await expect(member.locator('[data-test-subj="cooperative-member-details"]')).toContainText(customer.customer_number)
      const title = await member.getByRole('heading', { level: 2 }).textContent()
      state.number = Number(/(\d+)/.exec(title)[1])
      await member.locator('[data-test-subj="cooperative-member-close"]').click()
      const row = page.locator(`[data-test-subj="cooperative-member-row-${state.number}"]`)
      await expect(row).toContainText(customer.customer_number)
      await expect(row).toContainText(/Attivo|Active/)
    })

    await test.step('Four shares at the nominal value', async () => {
      await page.locator('[data-test-subj="cooperative-tab-shares"]').click()
      await page.locator(`[data-test-subj="cooperative-shares-record-${state.number}"]`).click()
      const modal = page.locator('[data-test-subj="cooperative-shares-modal"]')
      await expect(modal).toBeVisible()
      await modal.locator('[data-test-subj="cooperative-shares-count"]').fill('4')
      await modal.locator('[data-test-subj="cooperative-shares-save"]').click()
      await expect(modal).toHaveCount(0)
      await expect(page.locator(`[data-test-subj="cooperative-shares-row-${state.number}"]`)).toContainText(euroText('100.00'))
      await expect(page.locator('[data-test-subj="cooperative-shares-movements"]')).toContainText(/Sottoscrizione|Subscription/)
    })
    // the member's id for the forms; the book never names the member in the audit
    const admin2 = await apiAs('admin')
    try {
      const book = await (await admin2.get(`/api/v1/cooperative/members/?search=${customer.customer_number}`)).json()
      state.memberId = book.results.find((row) => row.number === state.number).id
      const events = JSON.stringify(await (await admin2.get('/api/v1/audit-events/?event_type=cooperative.member_admitted&limit=20')).json())
      expect(events).toContain(`"member_number":${state.number}`)
      expect(events).not.toContain(customer.full_name)
    } finally {
      await admin2.dispose()
    }
  })

  test("un acconto oltre il rapporto del valore stimato chiede una conferma e non si registra", async ({ page }) => {
    expect(state.number, 'the member of the previous step').toBeTruthy()
    await setPolicy({ member_invoice_mode: 'member_issues' })
    const office = await apiAs('office')
    try {
      // the member's delivery, validated by the office: a contribution by the campaign's default
      const weighing = await api(office.request).createValidatedWeighing({ customerId: state.customer.id, grossKg: 1050,
        occurredAt: new Date().toISOString() })
      state.kg = weighing.net_kg
      expect(weighing.account).toBe('own')
      const contributions = await (await office.get('/api/v1/cooperative/contributions/')).json()
      const mine = contributions.results.find((row) => row.weighing_id === weighing.id)
      expect(mine?.member?.number).toBe(state.number)
    } finally {
      await office.dispose()
    }
    // 1.0000 €/kg: the value is the kg, the limit 80 % of it
    state.value = Number(state.kg).toFixed(2)
    await loginAs(page, 'admin')
    await page.goto('/cooperative?tab=settlements')
    const form = page.locator('[data-test-subj="cooperative-plan-form"]')
    await expect(form).toBeVisible()
    await form.locator('[data-test-subj="cooperative-pool-0-price"]').fill('1.0000')
    await form.locator('[data-test-subj="cooperative-plan-create"]').click()
    const plan = page.locator('[data-test-subj="cooperative-plan"]')
    await expect(plan.locator('[data-test-subj="cooperative-plan-status"]')).toHaveText(/Bozza|Draft/)
    await plan.locator('[data-test-subj="cooperative-plan-compute"]').click()
    const line = plan.locator(`[data-test-subj="cooperative-plan-member-${state.number}"]`)
    await expect(line).toContainText(euroText(state.value))

    const advance = page.locator('[data-test-subj="cooperative-advance-form"]')
    await advance.locator('[data-test-subj="cooperative-advance-member"]').selectOption(String(state.memberId))
    await advance.locator('[data-test-subj="cooperative-advance-amount"]').fill(state.value)
    await advance.locator('[data-test-subj="cooperative-advance-save"]').click()
    await expect(advance.locator('[data-test-subj="cooperative-advance-confirm-warning-advance_exceeds_estimate"]')).toBeVisible()
    await expect(advance.locator('[data-test-subj="cooperative-advance-save"]')).toBeDisabled()
    await expect(page.locator('[data-test-subj="cooperative-settlements-table"] [data-kind="advance"]')).toHaveCount(0)
  })

  test("il conferimento del socio si liquida con un acconto pagato e poi con il saldo", async ({ page }) => {
    expect(state.value, 'the plan of the previous step').toBeTruthy()
    const half = (Number(state.value) / 2).toFixed(2)
    const rest = (Number(state.value) - Number(half)).toFixed(2)
    await loginAs(page, 'admin')
    await page.goto('/cooperative?tab=settlements')
    const advance = page.locator('[data-test-subj="cooperative-advance-form"]')
    await advance.locator('[data-test-subj="cooperative-advance-member"]').selectOption(String(state.memberId))
    await advance.locator('[data-test-subj="cooperative-advance-amount"]').fill(half)
    await advance.locator('[data-test-subj="cooperative-advance-save"]').click()
    const table = page.locator('[data-test-subj="cooperative-settlements-table"]')
    const advanceRow = table.locator('[data-kind="advance"]')
    await expect(advanceRow).toHaveCount(1)
    await expect(advanceRow).toContainText(euroText(half))

    await test.step('The advance paid by bank transfer', async () => {
      await advanceRow.locator('[data-test-subj^="cooperative-settlement-pay-"]').click()
      const modal = page.locator('[data-test-subj="cooperative-pay-modal"]')
      await expect(modal.locator('[data-test-subj="cooperative-pay-amount"]')).toHaveValue(half)
      await modal.locator('[data-test-subj="cooperative-pay-save"]').click()
      await expect(modal).toHaveCount(0)
      await expect(advanceRow.locator('[data-test-subj^="cooperative-settlement-state-"]')).toHaveText(/Pagato|Paid/)
    })

    await test.step('The plan approved: the balance is the value less the advance', async () => {
      const plan = page.locator('[data-test-subj="cooperative-plan"]')
      await plan.locator('[data-test-subj="cooperative-plan-approve"]').click()
      await expect(plan.locator('[data-test-subj="cooperative-plan-status"]')).toHaveText(/Approvato|Approved/)
      await expect(page.locator('[data-test-subj="cooperative-advance-form"]')).toHaveCount(0)
      const balanceRow = table.locator('[data-kind="balance"]')
      await expect(balanceRow).toHaveCount(1)
      await expect(balanceRow).toContainText(euroText(rest))
      await balanceRow.locator('[data-test-subj^="cooperative-settlement-pay-"]').click()
      const modal = page.locator('[data-test-subj="cooperative-pay-modal"]')
      await expect(modal.locator('[data-test-subj="cooperative-pay-amount"]')).toHaveValue(rest)
      await modal.locator('[data-test-subj="cooperative-pay-save"]').click()
      await expect(modal).toHaveCount(0)
      await expect(balanceRow.locator('[data-test-subj^="cooperative-settlement-state-"]')).toHaveText(/Pagato|Paid/)
    })

    // the contribution shows what it was settled at
    await page.locator('[data-test-subj="cooperative-tab-contributions"]').click()
    await expect(page.locator('[data-test-subj="cooperative-contributions-table"]')).toContainText(euroText(state.value))
  })

  // WH-C fix round: what the office sees of a member's weighing before validating it (the delivery it will
  // get, read only), the statement and the member's documents downloaded, never opened (code review B3,
  // B4), the withholding confirmed by the user (domain review A-3)
  test("prima della convalida la pesata del socio dice come diventerà; prospetto e documenti si scaricano", async ({ page }) => {
    expect(state.memberId, 'the member of the earlier steps').toBeTruthy()
    const office = await apiAs('office')
    let weighing
    try {
      weighing = await (await office.post('/api/v1/weighings/manual/', { customer_id: state.customer.id,
        occurred_at: new Date(Date.now() - 5 * 60_000).toISOString(), gross_kg: '320', movement_type: 1 })).json()
    } finally {
      await office.dispose()
    }
    await loginAs(page, 'office')
    await test.step('The weighing of the member, not validated: a contribution with its A1, read only', async () => {
      await page.goto('/weighings?period=week')
      await page.locator('[data-test-subj="data-table-search"]').first().fill(state.customer.customer_number)
      const row = page.locator(`[data-weighing-id="${weighing.id}"]`)
      await expect(row).toBeVisible()
      await row.locator('[data-test-subj="weighing-open-details"]').click()
      const note = page.locator('[data-test-subj="weighing-detail-flyout"] [data-test-subj="weighing-member-delivery"]')
      await expect(note).toHaveAttribute('data-mode', 'contribution')
      await expect(note).toContainText(/A1/)
      await expect(note.locator('button')).toHaveCount(0)
    })

    const admin = await apiAs('admin')
    try {
      const uploaded = await api(admin.request).post(`/cooperative/members/${state.memberId}/documents/application/`, undefined, {
        multipart: { file: { name: 'domanda-socio-e2e.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 e2e') } } })
      expect(uploaded.status(), await uploaded.text()).toBe(201)
    } finally {
      await admin.dispose()
    }
    const popups = []
    page.context().on('page', (opened) => popups.push(opened.url()))
    await loginAs(page, 'admin')
    await test.step('The statement of the member is a file of its own', async () => {
      await page.goto('/cooperative?tab=settlements')
      const balance = page.locator('[data-test-subj="cooperative-settlements-table"] [data-kind="balance"]')
      await expect(balance).toHaveCount(1)
      const download = page.waitForEvent('download')
      await balance.locator('[data-test-subj^="cooperative-settlement-statement-"]').click()
      expect((await download).suggestedFilename()).toMatch(new RegExp(`^prospetto-socio-${state.number}-.+\\.pdf$`))
    })
    await test.step("The member's application is downloaded, and the withholding confirmed", async () => {
      await page.goto('/cooperative')
      await page.locator(`[data-test-subj="cooperative-member-open-${state.number}"]`).click()
      const flyout = page.locator('[data-test-subj="cooperative-member-flyout"]')
      const download = page.waitForEvent('download')
      await flyout.locator('[data-test-subj="cooperative-member-document-application-download"]').click()
      expect((await download).suggestedFilename()).toBe('domanda-socio-e2e.pdf')
      await expect(flyout.locator('[data-test-subj="cooperative-member-withholding-proposal"]')).toBeVisible()
      const saved = page.waitForResponse((response) => response.request().method() === 'PATCH'
        && response.url().endsWith(`/cooperative/members/${state.memberId}/`))
      // a controlled radio: it turns on with the server's answer
      const applies = flyout.getByLabel(/Si applica|Applies/)
      await applies.click()
      const answer = await saved
      expect(answer.status()).toBe(200)
      expect((await answer.json()).withholding_eligible).toBe(true)
      await expect(applies).toBeChecked()
    })
    expect(popups).toEqual([])
  })

  // code review A2 and M2: the members' settlements in WH-P's payments are the administrators'; domain review
  // M-2: a payment never waits for a datum of its invoice on the member's behalf, made later
  test("i pagamenti ai soci in WH-P sono degli amministratori, e la fattura per conto del socio si fa dopo", async ({ page }) => {
    expect(state.memberId, 'the member of the earlier steps').toBeTruthy()
    const office = await apiAs('office')
    try {
      const payables = await (await office.get(`/api/v1/supplier-payments/payables/?supplier_id=${state.customer.id}&include_settled=true`)).json()
      expect(payables.results.filter((row) => row.kind === 'member_settlement')).toEqual([])
    } finally {
      await office.dispose()
    }
    await loginAs(page, 'admin')
    await test.step('The administrator sees the member settlements among the payables, named as such', async () => {
      await page.goto('/purchases?tab=payments')
      await page.locator('[data-test-subj="payables-include-settled"]').click()
      const row = page.locator('[data-test-subj^="payable-row-member_settlement-"]').first()
      await expect(row).toBeVisible()
      await expect(row).toContainText(new RegExp(`(socio|member) n(o)?\\. ${state.number}`))
      await expect(row).not.toContainText('null')
    })

    // a ristorno in cash, paid with the invoice on the member's behalf: the member's VAT regime is not stated
    await setPolicy({ member_invoice_mode: 'cooperative_issues' })
    const admin = await apiAs('admin')
    try {
      const ristorno = await (await admin.post('/api/v1/cooperative/ristorni/', { resolution_date: new Intl.DateTimeFormat('sv-SE',
        { timeZone: 'Europe/Rome' }).format(new Date()), resolution_ref: 'Assemblea E2E', total_amount: '10.00', basis: 'kg' })).json()
      expect((await admin.post(`/api/v1/cooperative/ristorni/${ristorno.id}/allocate/`, {
        allocations: [{ member_id: state.memberId, amount: '10.00' }] })).status()).toBe(200)
      const approved = await admin.post(`/api/v1/cooperative/ristorni/${ristorno.id}/approve/`, {})
      expect(approved.status(), await approved.text()).toBe(200)
    } finally {
      await admin.dispose()
    }
    await test.step('Paid: recorded without the invoice, which is made later (its refusal stays)', async () => {
      await page.goto('/cooperative?tab=settlements')
      const row = page.locator('[data-test-subj="cooperative-settlements-table"] [data-kind="ristorno"]').last()
      await row.locator('[data-test-subj^="cooperative-settlement-pay-"]').click()
      const modal = page.locator('[data-test-subj="cooperative-pay-modal"]')
      const paid = page.waitForResponse((response) => response.request().method() === 'POST' && /\/cooperative\/settlements\/\d+\/pay\/$/.test(response.url()))
      await modal.locator('[data-test-subj="cooperative-pay-save"]').click()
      const answer = await paid
      expect(answer.status()).toBe(201)
      expect(answer.request().headers()['idempotency-key']).toBeTruthy()
      const codes = (await answer.json()).result_warnings.map((warning) => warning.code)
      expect(codes).toContain('member_invoice_not_created')
      await expect(modal).toHaveCount(0)
      // the toasts of the payment (the draft not made) cover the row's button
      await expect(page.locator('[data-test-subj="toast"]', { hasText: /senza la fattura per conto del socio|without the invoice on the member/ })).toBeVisible()
      await dismissToasts(page)
      await row.locator('[data-test-subj^="cooperative-payment-invoice-"]').click()
      const invoice = page.locator('[data-test-subj="cooperative-payment-invoice-modal"]')
      await invoice.locator('[data-test-subj="cooperative-payment-invoice-save"]').click()
      await expect(invoice.locator('[data-test-subj="cooperative-payment-invoice-error"]')).toContainText(/regime IVA|VAT regime/i)
    })
  })
})
