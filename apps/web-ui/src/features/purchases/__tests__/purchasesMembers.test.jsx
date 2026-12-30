import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'

vi.mock('../../../ui/CustomerPicker', () => ({
  default: ({ onChange, 'data-test-subj': subj }) => <button type="button" data-test-subj={subj} onClick={() => onChange(7)}>pick</button>,
}))

import i18n from '../../../i18n'
import PaymentsTab, { ALLOCATION_FIELDS, allocationBody, allocationText, needsMemberRate, targetText, termsText } from '../PaymentsTab'
import WeighingAccountPanel from '../WeighingAccountPanel'

// A member's settlement among the payables is sent as a member's settlement (never as an oil purchase), with its texts, its terms (none: its due date), the
// payment's allocations named by their kind and the rate of an ordinary member's product; the weighing's
// panel says, read only, what the validation makes of a member's delivery.
const admin = { id: 1, role: 'admin', policy_roles: { supplier_payment_void_roles: 'admins' } }
const t = i18n.getFixedT('it')
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const wrap = (node) => renderUi(node, { route: '/purchases' })

function server(routes) {
  const writes = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path: full, body: typeof init.body === 'string' ? JSON.parse(init.body) : null, headers: init.headers })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? method === 'GET' && full.startsWith(pattern) : pattern.test(`${method} ${full}`)) {
        const value = typeof answer === 'function' ? answer() : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  }))
  return { writes }
}

const SETTLEMENT = { kind: 'member_settlement', id: 15, supplier_id: 7, settlement_kind: 'advance', member_id: 9, member_number: 4,
  amount: '1064.00', paid: '0.00', residual: '1064.00', settled_value: '1000.00', taxable_amount: '1000.00', vat_rate: '6.40', vat_mode: 'net',
  vat_pending: false, vat_regime: 'agri_exempt', delivered_on: null, terms_days: null, due_date: '2026-12-01', state: 'open', warnings: [] }
const ORDINARY = { ...SETTLEMENT, id: 16, amount: '500.00', residual: '500.00', vat_rate: null, vat_pending: true, vat_regime: 'ordinary',
  warnings: [{ code: 'member_vat_rate_pending', severity: 'warning', reason: 'vat_rate_required' }] }

afterEach(() => vi.unstubAllGlobals())

describe('the payables of the members', () => {
  it('maps every kind to its own field and text', () => {
    expect(ALLOCATION_FIELDS).toEqual({ intake: 'intake_id', oil_purchase: 'oil_purchase_id', member_settlement: 'member_settlement_id' })
    expect(allocationBody(SETTLEMENT, '10.00')).toEqual({ member_settlement_id: 15, amount: '10.00' })
    expect(allocationBody({ kind: 'oil_purchase', id: 3 }, '5.00')).toEqual({ oil_purchase_id: 3, amount: '5.00' })
    expect(allocationBody({ kind: 'intake', id: 11 }, '5.00')).toEqual({ intake_id: 11, amount: '5.00' })
    expect(targetText(t, SETTLEMENT)).toBe('socio n. 4: acconto #15')
    expect(targetText(t, { kind: 'oil_purchase', id: 3 })).toBe('acquisto #3')
    expect(allocationText(t, { member_settlement_id: 15, amount: '1.00' })).toBe('liquidazione socio #15')
    expect(allocationText(t, { oil_purchase_id: 3 })).toBe('acquisto #3')
    // a settlement has no legal days: its due date, never "null giorni"
    expect(termsText(t, SETTLEMENT)).toBe('scade il 01/12/26')
    expect(termsText(t, { terms_days: 30 })).toBe('30 giorni')
    expect(needsMemberRate(SETTLEMENT)).toBe(false)
    expect(needsMemberRate(ORDINARY)).toBe(true)
  })

  it('allocates a payment by hand to a member settlement with the product rate of an ordinary member', async () => {
    const { writes } = server([
      [/^POST \/supplier-payments\/$/, [{ id: 6, amount: '520.00', result_warnings: [] }, 201]],
      ['/supplier-payments/payables/', { count: 2, results: [SETTLEMENT, ORDINARY] }],
      ['/supplier-payments/', page([{ id: 5, supplier: { id: 7, customer_number: 'C0007', full_name: 'Rossi Mario' }, paid_on: '2026-11-26',
        amount: '100.00', method: 'bank_transfer', reference: '', allocations: [{ id: 1, intake_id: null, oil_purchase_id: null,
          member_settlement_id: 15, amount: '100.00' }], allocated: '100.00', voided_at: null }])],
    ])
    wrap(<PaymentsTab user={admin} />)
    const row = await screen.findByTestId('payable-row-member_settlement-15')
    expect(row).toHaveTextContent('socio n. 4: acconto #15')
    expect(row).toHaveTextContent('scade il 01/12/26')
    expect(row).not.toHaveTextContent('null')
    expect(await screen.findByTestId('payment-row-5')).toHaveTextContent('liquidazione socio #15')
    fireEvent.click(screen.getByTestId('payment-new'))
    const flyout = await screen.findByTestId('payment-flyout')
    fireEvent.click(within(flyout).getByTestId('payment-supplier'))
    fireEvent.change(within(flyout).getByTestId('payment-amount'), { target: { value: '520' } })
    fireEvent.click(within(flyout).getByTestId('payment-manual'))
    fireEvent.change(await within(flyout).findByTestId('payment-allocation-member_settlement-16'), { target: { value: '500' } })
    const rate = within(flyout).getByTestId('payment-member-vat-rate')
    fireEvent.change(rate, { target: { value: '0' } })
    expect(within(flyout).getByTestId('payment-save')).toBeDisabled()
    fireEvent.change(rate, { target: { value: '4' } })
    fireEvent.click(within(flyout).getByTestId('payment-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ auto_allocate: false, member_vat_rate: '4',
      allocations: [{ member_settlement_id: 16, amount: '500.00' }] })
    expect(writes[0].body.allocations[0]).not.toHaveProperty('oil_purchase_id')
    expect(writes[0].headers['Idempotency-Key']).toBeTruthy()
  })

  it('says why the invoice on the member\'s behalf was not created, with the way to the members\' series for who can turn it on', async () => {
    const pay = async (user, reason) => {
      server([
        [/^POST \/supplier-payments\/$/, [{ id: 6, amount: '1064.00', result_warnings: [{ code: 'member_invoice_not_created', severity: 'warning', reason,
          supplier_payment_id: 6, ...(reason === 'member_series_missing' ? { series: 'AS' } : {}) }] }, 201]],
        ['/supplier-payments/payables/', { count: 1, results: [SETTLEMENT] }],
        ['/supplier-payments/', page([])],
      ])
      const { unmount } = wrap(<PaymentsTab user={user} />)
      fireEvent.click(await screen.findByTestId('payment-new'))
      const flyout = await screen.findByTestId('payment-flyout')
      fireEvent.click(within(flyout).getByTestId('payment-supplier'))
      fireEvent.change(within(flyout).getByTestId('payment-amount'), { target: { value: '1064' } })
      fireEvent.click(within(flyout).getByTestId('payment-save'))
      const row = await screen.findByTestId('payment-warnings-member_invoice_not_created')
      const shown = { text: row.textContent, link: within(row).queryByTestId('payment-warnings-member-series')?.getAttribute('href') ?? null }
      unmount()
      vi.unstubAllGlobals()
      return shown
    }
    expect(await pay(admin, 'member_series_missing')).toEqual({
      text: 'Pagamento registrato senza la fattura per conto del socio: la serie dei soci (AS) non è attiva. Un amministratore la attiva in '
        + 'Impostazioni, «Serie dei soci (AS)»; poi la fattura si crea dalla pagina Soci. Apri la serie dei soci',
      link: '/settings#einvoice-member-series',
    })
    // the office cannot turn it on: the text, no link
    expect((await pay({ id: 3, role: 'office' }, 'member_series_missing')).link).toBeNull()
    // another reason: the page where the invoice is created, no link
    expect(await pay(admin, 'compensation_rate_missing')).toEqual({
      text: 'Pagamento registrato senza la fattura per conto del socio: creala dalla pagina Soci.', link: null })
  })
})

describe('the refusal of a member settlement to the office', () => {
  it('has its own text (member_settlement_admins_only), and any other 403 the server\'s', async () => {
    const { ApiError } = await import('../../../lib/api')
    const { errorText } = await import('../purchasesApi')
    const { cooperativeErrorText } = await import('../../cooperative/cooperativeModel')
    expect(errorText(new ApiError('x', 403, { code: 'member_settlement_admins_only', detail: 'Non consentito.' }), 'purchases.payments.failed'))
      .toBe('Le liquidazioni dei soci si pagano dalla pagina Soci (amministratori).')
    expect(errorText(new ApiError('Permessi insufficienti.', 403, { code: 'permission_denied', detail: 'Permessi insufficienti.' }), 'purchases.payments.failed'))
      .toBe('Permessi insufficienti.')
    expect(cooperativeErrorText(t, new ApiError('x', 403, { code: 'member_settlement_admins_only', detail: 'Non consentito.' }), 'cooperative.request_failed'))
      .toBe('Le liquidazioni dei soci sono degli amministratori.')
    // in the cooperative the refusal has its own code: a role refusal is any other one
    expect(cooperativeErrorText(t, new ApiError('Permessi insufficienti.', 403, { code: 'permission_denied', detail: 'Permessi insufficienti.' }), 'cooperative.request_failed'))
      .toBe('Permessi insufficienti.')
  })
})

describe('the delivery of a member weighing, before its validation', () => {
  it('saves third party on a member weighing as the service, though its account stays the same', async () => {
    let saved = false
    const preview = (mode, source, sian) => ({ member_number: 4, member_active: true, mode, source, sian })
    const { writes } = server([
      [/^POST \/purchases\/weighings\/101\/account\/$/, () => {
        saved = true
        return { id: 101, account: 'third_party', version: 2, trader_acquired_at: null, warnings: [] }
      }],
      ['/purchases/weighings/101/checks/', () => ({ weighing_id: 101, warnings: [],
        member_delivery: saved ? preview('service', 'chosen', 'T0A/T0B') : preview('contribution', 'policy', 'A1') })],
    ])
    wrap(<WeighingAccountPanel weighing={{ id: 101, account: 'third_party', is_validated: false, queue_ticket_id: null, version: 1 }}
      user={admin} onChanged={vi.fn()} />)
    expect(await screen.findByTestId('weighing-member-delivery')).toHaveAttribute('data-mode', 'contribution')
    const save = screen.getByTestId('weighing-account-save')
    expect(save).not.toBeDisabled()
    fireEvent.click(save)
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/purchases/weighings/101/account/', body: { account: 'third_party' } })
    await waitFor(() => expect(screen.getByTestId('weighing-member-delivery')).toHaveAttribute('data-mode', 'service'))
    expect(screen.getByTestId('weighing-account-save')).toBeDisabled()
  })


  it('chooses on the weighing a member\'s delivery as a service, outside the read-only note', async () => {
    let chosen = null
    const preview = (mode, source, sian) => ({ member_number: 4, member_active: true, mode, source, sian })
    const { writes } = server([
      [/^POST \/cooperative\/weighings\/101\/delivery\/$/, () => {
        chosen = 'service'
        return { id: 101, account: 'third_party', member_delivery: 'service', version: 2 }
      }],
      ['/purchases/weighings/101/checks/', () => ({ weighing_id: 101, warnings: [],
        member_delivery: chosen ? preview('service', 'chosen', 'T0A/T0B') : preview('contribution', 'policy', 'A1') })],
    ])
    const onChanged = vi.fn()
    wrap(<WeighingAccountPanel weighing={{ id: 101, account: 'third_party', is_validated: false, queue_ticket_id: null, version: 1 }}
      user={admin} onChanged={onChanged} />)
    const note = await screen.findByTestId('weighing-member-delivery')
    expect(within(note).queryByRole('button')).toBeNull()
    expect(screen.getByTestId('weighing-member-delivery-contribution')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('weighing-member-delivery-service'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/cooperative/weighings/101/delivery/', body: { mode: 'service' } })
    expect(writes[0].headers['Idempotency-Key']).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('weighing-member-delivery')).toHaveAttribute('data-mode', 'service'))
    expect(screen.getByTestId('weighing-member-delivery-service')).toBeDisabled()
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ member_delivery: 'service' }))
  })

  it('starts again from the server after a change of customer: its account, the new customer\'s checks', async () => {
    let customer = 41
    let release = null
    server([['/purchases/weighings/101/checks/', () => (customer === 41
      ? { weighing_id: 101, warnings: [], member_delivery: { member_number: 4, member_active: true, mode: 'contribution', source: 'chosen', sian: 'A1' } }
      : new Promise((resolve) => { release = () => resolve({ weighing_id: 101, warnings: [], member_delivery: null }) }))]])
    const before = { id: 101, customer: { id: 41 }, account: 'third_party', is_validated: false, queue_ticket_id: null, version: 1 }
    const { rerender } = wrap(<WeighingAccountPanel weighing={before} user={admin} onChanged={vi.fn()} />)
    expect(await screen.findByTestId('weighing-member-delivery')).toHaveAttribute('data-mode', 'contribution')
    // chosen here and not saved, then the customer changes: the server's answer has the account it keeps
    fireEvent.click(screen.getByTestId('weighing-account-own'))
    expect(screen.getByTestId('weighing-account-own')).toHaveAttribute('aria-pressed', 'true')
    customer = 52
    rerender(<WeighingAccountPanel weighing={{ ...before, customer: { id: 52 }, version: 2 }} user={admin} onChanged={vi.fn()} />)
    expect(screen.getByTestId('weighing-account-third_party')).toHaveAttribute('aria-pressed', 'true')
    // the previous member's delivery is gone before the new checks come
    expect(screen.queryByTestId('weighing-member-delivery')).toBeNull()
    await waitFor(() => expect(release).toBeTypeOf('function'))
    release()
    await waitFor(() => expect(screen.getByTestId('weighing-account-save')).toBeDisabled())
    expect(screen.queryByTestId('weighing-member-delivery')).toBeNull()
  })

  it('says read only that the validation makes it a contribution with its A1', async () => {
    server([['/purchases/weighings/101/checks/', { weighing_id: 101, warnings: [],
      member_delivery: { member_number: 4, member_active: true, mode: 'contribution', source: 'policy', sian: 'A1' } }]])
    wrap(<WeighingAccountPanel weighing={{ id: 101, account: 'third_party', is_validated: false, queue_ticket_id: null, version: 1 }}
      user={admin} onChanged={vi.fn()} />)
    const note = await screen.findByTestId('weighing-member-delivery')
    expect(note).toHaveAttribute('data-mode', 'contribution')
    expect(note).toHaveTextContent('Socio n. 4: alla convalida sarà un conferimento (A1).')
    expect(note).toHaveTextContent('cambia il codice SIAN')
    expect(within(note).queryByRole('button')).toBeNull()
  })
})
