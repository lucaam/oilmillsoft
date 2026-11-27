const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { api } = require('./helpers/fase2')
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
      await expect(panel.locator('[data-test-subj="policy-cooperative-saved"]')).toBeVisible()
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
})
