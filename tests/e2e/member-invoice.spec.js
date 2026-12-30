// WH-I: member's invoice linked to a cooperative payment (member_invoice_mode=member_issues).
//
// The admin opens the link modal on payment A: both purchase documents of the member are
// offered. After linking D1 to A the modal on payment B shows only D2 (D1's
// member_payment_ids now holds A, so the UI's filter and the backend's member_invoice_in_use
// guard leave it out). The API confirms D1 lists A in member_payment_ids. Office users do not
// see the settlements tab because the cooperative.settlement capability is ADMINS-only.
//
// All data are created through the API in a beforeAll and cleaned up in afterAll (the policy
// only: the customer and settlements are left in the E2E DB and do not affect other specs
// since the prefix WHI is reserved for this file). The cooperative spec uses prefix WHC.
const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { api } = require('./helpers/fase2')
const { dismissToasts } = require('./helpers/lists')

test.describe.configure({ mode: 'serial', timeout: 120_000 })

const POLICY = '/api/v1/admin-policy/cooperative/'
const DEFAULTS = { cooperative_mode: 'off', member_invoice_mode: 'cooperative_issues' }

async function setPolicy(changes) {
  const admin = await apiAs('admin')
  try {
    const response = await admin.patch(POLICY, changes)
    expect(response.ok(), `PATCH ${POLICY}: ${response.status()} ${await response.text()}`).toBeTruthy()
  } finally {
    await admin.dispose()
  }
}

// shared between the serial tests (set up in beforeAll)
const state = {}

test.afterAll(async () => {
  await setPolicy(DEFAULTS)
})

test.describe('WH-I: collego la fattura del socio a un pagamento (member_issues)', () => {
  test.beforeAll(async () => {
    // 1. policy: cooperative on, the member issues the invoice
    await setPolicy({ cooperative_mode: 'on', member_invoice_mode: 'member_issues' })

    const admin = await apiAs('admin')
    try {
      const f2 = api(admin.request)

      // 2. create customer (prefix WHI, never used elsewhere in tests)
      const customer = await f2.createCustomer('WHI')
      state.customer = customer

      // 3. admit as member (require_mode() needs cooperative_mode=on)
      const memberResp = await admin.post('/api/v1/cooperative/members/', {
        customer_id: customer.id,
        admission_resolution: 'Delibera E2E WH-I numero uno',
      })
      expect(memberResp.ok(), `admit member: ${memberResp.status()} ${await memberResp.text()}`).toBeTruthy()
      const member = await memberResp.json()
      state.memberId = member.id
      state.memberNumber = member.number

      // 4. validated weighing → OliveIntake with kind=contribution (member_delivery_default=contribution)
      // occurredAt must be today (or after admission_date) so member.active_on(day) is true
      await f2.createValidatedWeighing({ customerId: customer.id, grossKg: 200, occurredAt: new Date().toISOString() })

      // 5. advance A: 50.00; without a plan the backend warns advance_without_estimate (confirm=True)
      //    acknowledge+reason resolve the confirmation
      const advAResp = await admin.post('/api/v1/cooperative/advances/', {
        member_id: state.memberId,
        amount: '50.00',
        acknowledge: ['advance_without_estimate'],
        reason: 'Acconto di liquidazione E2E WH-I acconto A',
      })
      expect(advAResp.ok(), `create advance A: ${advAResp.status()} ${await advAResp.text()}`).toBeTruthy()
      const advA = await advAResp.json()
      state.settlementAId = advA.id

      // 6. advance B: 50.00 (same amount; a second advance without a plan needs the same acknowledge)
      const advBResp = await admin.post('/api/v1/cooperative/advances/', {
        member_id: state.memberId,
        amount: '50.00',
        acknowledge: ['advance_without_estimate'],
        reason: 'Acconto di liquidazione E2E WH-I acconto B',
      })
      expect(advBResp.ok(), `create advance B: ${advBResp.status()} ${await advBResp.text()}`).toBeTruthy()
      const advB = await advBResp.json()
      state.settlementBId = advB.id

      // 7. pay advance A (default: the full residual = 50.00)
      const payAResp = await admin.post(`/api/v1/cooperative/settlements/${state.settlementAId}/pay/`, { method: 'bank_transfer' })
      expect(payAResp.ok(), `pay advance A: ${payAResp.status()} ${await payAResp.text()}`).toBeTruthy()
      const paidA = await payAResp.json()
      const paymentA = paidA.payments.find((p) => !p.voided)
      expect(paymentA, 'payment A allocation').toBeTruthy()
      state.paymentAId = paymentA.supplier_payment_id
      // the payment amount: with vat_pending the payable = amount = 50.00
      state.paymentAAmount = paymentA.amount

      // 8. pay advance B
      const payBResp = await admin.post(`/api/v1/cooperative/settlements/${state.settlementBId}/pay/`, { method: 'bank_transfer' })
      expect(payBResp.ok(), `pay advance B: ${payBResp.status()} ${await payBResp.text()}`).toBeTruthy()
      const paidB = await payBResp.json()
      const paymentB = paidB.payments.find((p) => !p.voided)
      expect(paymentB, 'payment B allocation').toBeTruthy()
      state.paymentBId = paymentB.supplier_payment_id

      // 9. purchase document D1: total = paymentA amount (the backend checks total == payment amount)
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date())
      const d1Resp = await admin.post('/api/v1/purchases/documents/', {
        supplier_id: customer.id,
        document_type: 'TD01',
        number: `WHI-D1-${state.settlementAId}`,
        issued_on: today,
        taxable_amount: state.paymentAAmount,
        vat_amount: '0.00',
        total_amount: state.paymentAAmount,
      })
      expect(d1Resp.ok(), `create D1: ${d1Resp.status()} ${await d1Resp.text()}`).toBeTruthy()
      const d1 = await d1Resp.json()
      state.documentD1Id = d1.id

      // 10. purchase document D2: same total (advance B was for the same amount)
      const d2Resp = await admin.post('/api/v1/purchases/documents/', {
        supplier_id: customer.id,
        document_type: 'TD01',
        number: `WHI-D2-${state.settlementBId}`,
        issued_on: today,
        taxable_amount: state.paymentAAmount,
        vat_amount: '0.00',
        total_amount: state.paymentAAmount,
      })
      expect(d2Resp.ok(), `create D2: ${d2Resp.status()} ${await d2Resp.text()}`).toBeTruthy()
      const d2 = await d2Resp.json()
      state.documentD2Id = d2.id
    } finally {
      await admin.dispose()
    }
  })

  // Assertion 1–2: UI flow; assertion 3 follows in the next test (API-only, no page needed)
  test("l'admin lega D1 al pagamento A; il modale di B offre solo D2", async ({ page }) => {
    expect(state.paymentAId, 'payment A from beforeAll').toBeTruthy()
    expect(state.documentD1Id, 'document D1 from beforeAll').toBeTruthy()

    await loginAs(page, 'admin')
    await page.goto('/cooperative?tab=settlements')

    const table = page.getByTestId('cooperative-settlements-table')
    await expect(table).toBeVisible()

    await test.step('Payment A: both documents offered, pick D1 and save', async () => {
      const linkBtn = page.getByTestId(`cooperative-payment-link-${state.paymentAId}`)
      await expect(linkBtn).toBeVisible()
      await linkBtn.click()

      const modal = page.getByTestId('cooperative-link-invoice-modal')
      await expect(modal).toBeVisible()

      const docSelect = modal.getByTestId('cooperative-link-invoice-document')
      await expect(docSelect).toBeVisible()
      // both D1 and D2 are free: two options in the select
      await expect(docSelect.locator('option')).toHaveCount(2)

      // pick D1
      await docSelect.selectOption(String(state.documentD1Id))

      // watch the POST request to verify the body
      const linked = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new RegExp(`/cooperative/settlements/${state.settlementAId}/member-invoice/$`).test(response.url()),
      )
      await modal.getByTestId('cooperative-link-invoice-save').click()

      const answer = await linked
      expect(answer.status(), 'link POST status').toBe(200)
      const body = JSON.parse(answer.request().postData())
      expect(body.document_id, 'body.document_id = D1').toBe(state.documentD1Id)
      expect(body.supplier_payment_id, 'body.supplier_payment_id = payment A').toBe(state.paymentAId)
    })

    // the success toast
    await expect(
      page.getByTestId('toast').filter({ hasText: /Member's invoice linked|Fattura del socio collegata/ }),
    ).toBeVisible()
    await dismissToasts(page)

    // the link button on payment A is now replaced by the «linked» text
    await expect(page.getByTestId(`cooperative-payment-linked-${state.paymentAId}`)).toBeVisible()

    await test.step('Payment B: D1 is excluded (member_payment_ids holds A), D2 is offered', async () => {
      const linkBtnB = page.getByTestId(`cooperative-payment-link-${state.paymentBId}`)
      await expect(linkBtnB).toBeVisible()
      await linkBtnB.click()

      const modal = page.getByTestId('cooperative-link-invoice-modal')
      await expect(modal).toBeVisible()

      const docSelect = modal.getByTestId('cooperative-link-invoice-document')
      await expect(docSelect).toBeVisible()
      // D1 is filtered out; only D2 remains
      await expect(docSelect.locator('option')).toHaveCount(1)

      const remaining = await docSelect.locator('option').first().getAttribute('value')
      expect(Number(remaining), 'the remaining option is D2').toBe(state.documentD2Id)

      await modal.getByTestId('cooperative-link-invoice-cancel').click()
      await expect(modal).toHaveCount(0)
    })
  })

  // Assertion 3: the API confirms D1 now lists payment A in member_payment_ids
  test('API: D1 riporta il pagamento A in member_payment_ids', async () => {
    expect(state.documentD1Id, 'D1 id from beforeAll').toBeTruthy()
    const admin = await apiAs('admin')
    try {
      const docResp = await admin.get(`/api/v1/purchases/documents/${state.documentD1Id}/`)
      expect(docResp.ok(), `GET document D1: ${docResp.status()}`).toBeTruthy()
      const doc = await docResp.json()
      expect(doc.member_payment_ids, 'D1.member_payment_ids contains payment A').toContain(state.paymentAId)
    } finally {
      await admin.dispose()
    }
  })

  // Assertion 4: an office user (cooperative.settlement is ADMINS-only) does not see the
  // settlements tab; the tab is hidden by the page's capability filter
  test("l'utente office non vede la scheda Liquidazioni", async ({ page }) => {
    await loginAs(page, 'office')
    await page.goto('/cooperative')
    // office has purchases.write but not cooperative.settlement → tab is not rendered
    await expect(page.getByTestId('cooperative-tab-settlements')).toHaveCount(0)
    // but office can see the contributions tab (purchases.write)
    await expect(page.getByTestId('cooperative-tab-contributions')).toBeVisible()
  })
})
