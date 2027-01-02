import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import { expectNoSubmit } from '../../../test/confirm'


import i18n from '../../../i18n'
import CooperativePage from '../../../pages/CooperativePage'
import { ApiError } from '../../../lib/api'
import * as index from '..'
import * as api from '../cooperativeApi'
import CooperativePolicyPanel from '../CooperativePolicyPanel'
import SettlementsTab, { gridBands, gridText } from '../SettlementsTab'
import {
  amountValue,
  confirmationWarnings,
  cooperativeErrorText,
  cooperativeWarningText,
  decimalValue,
  percentValue,
  poolsBody,
  priceValue,
  reasonValid,
} from '../cooperativeModel'
import { findToast } from '../../../test/toasts'

// The cooperative page with its "off" state and its tabs by role, the
// policy panel of the section, the members' book, the settlement (an advance above the ratio asks a
// confirmation with a reason, the payment of a settlement), the helpers and the API module.
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const wrap = (node, path = '/cooperative') => renderUi(node, { route: path })

function server(routes) {
  const writes = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path, body: typeof init.body === 'string' ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? path.startsWith(pattern) && method === 'GET' : pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer({ method, path, init }) : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, writes }
}

const CAMPAIGN = { id: 4, label: '2026/27', start_date: '2026-07-01', end_date: '2027-06-30' }
const OVERVIEW = { cooperative_mode: 'on', enabled: true, member_delivery_default: 'contribution', member_invoice_mode: 'cooperative_issues',
  advance_max_ratio: '0.80', ristorno_withholding: 'off', share_nominal_value: '25.00', share_value_min: null, share_value_max: null,
  campaign: CAMPAIGN, campaigns: [CAMPAIGN] }
const POLICY = { cooperative_mode: 'off', member_delivery_default: 'contribution', share_nominal_value: null, share_value_min: null,
  share_value_max: null, advance_max_ratio: '0.80', member_invoice_mode: 'cooperative_issues', ristorno_withholding: 'off',
  prevalence_warning_ratio: '0.50', member_price_vat_mode: 'net', cooperative_vat_regime: 'unknown', social_year_start_month: 7,
  updated_at: null, updated_by_username: null }
const MEMBER = { id: 9, number: 1, category: 'cooperator', status: 'active', customer: { id: 30, customer_number: 'C0030', full_name: 'Socio Uno' },
  admission_date: '2026-05-01', exit_date: null, admission_resolution: 'Delibera n. 1', shares: { shares: 4, subscribed: '100.00', paid: '100.00', outstanding: '0.00' },
  files: { application: null, admission: null, exit: null }, share_movements: [], commitments: [] }
const REF = { id: 9, number: 1, full_name: 'Socio Uno', customer_id: 30, status: 'active' }
const PLAN = { id: 2, kind: 'regular', status: 'draft', campaign: CAMPAIGN, adjusts_id: null, warnings: [], pools: [
  { id: 5, category: null, is_organic: false, certification: null, method: 'per_kg_olives', unit_price: '1.4000', quality_grid: [] }],
members: [{ member: REF, kg: '2000.000', value: '2800.00', advances: '0.00', balance: '2800.00' }], lines: [], total_kg: '2000.000', total_value: '2800.00' }
const ADVANCE = { id: 15, kind: 'advance', member: REF, campaign: '2026/27', amount: '2000.00', due_on: '2026-11-25', warnings: [], payments: [],
  payable: { kind: 'member_settlement', id: 15, amount: '2000.00', paid: '0.00', residual: '2000.00', state: 'open', warnings: [] } }

afterEach(() => vi.unstubAllGlobals())

describe('cooperative helpers', () => {
  it('reads the decimals the API takes', () => {
    expect(decimalValue('1500,50')).toBe('1500.50')
    expect(decimalValue('1.500,50')).toBeNull()
    expect(amountValue('0')).toBeNull()
    expect(amountValue('12.345')).toBeNull()
    expect(priceValue('8.1234')).toBe('8.1234')
    expect(percentValue('0')).toBe('0')
    expect(percentValue('100.01')).toBeNull()
    expect(reasonValid('troppo corto')).toBe(true)
    expect(reasonValid('corto')).toBe(false)
  })

  it('builds the pools of a plan, with the grid of the method by quality', () => {
    expect(gridBands('0.50=1.00; 0.80=0.95')).toEqual([{ acidity_max: '0.50', coefficient: '1.00' }, { acidity_max: '0.80', coefficient: '0.95' }])
    expect(gridBands(' 0,50 = 1,00 ;0,80=0.95')).toEqual([{ acidity_max: '0.50', coefficient: '1.00' }, { acidity_max: '0.80', coefficient: '0.95' }])
    expect(gridText([{ acidity_max: '0.50', coefficient: '1.0000' }])).toBe('0.50=1.0000')
    expect(gridText([{ acidity_max: '0.50', coefficient: '1.0000' }, { acidity_max: '0.80', coefficient: '0.9500' }], ',')).toBe('0,50=1,0000; 0,80=0,9500')
    expect(poolsBody([{ category: 'evo', method: 'per_quality', unit_price: '8', quality_grid: gridBands('0.50=1.00') }])).toEqual([
      { category: 'evo', is_organic: false, certification: '', method: 'per_quality', unit_price: '8', quality_grid: [{ acidity_max: '0.50', coefficient: '1.00' }] }])
    expect(poolsBody([{ method: 'per_quality', unit_price: '8', quality_grid: [] }])).toBeNull()
    expect(poolsBody([{ method: 'per_kg_olives', unit_price: '' }])).toBeNull()
  })

  it('translates the codes of the refusals and of the warnings with their numbers, never a name', () => {
    const t = i18n.t.bind(i18n)
    const refusal = new ApiError('x', 409, { code: 'member_number_taken', detail: 'Numero di socio già usato', number: 10 })
    expect(cooperativeErrorText(t, refusal, 'cooperative.request_failed')).toBe('Il numero di socio 10 è già stato usato: non si riusa.')
    // the amounts as the page shows them, the € only once; kg and percentages with the language's separator
    const spaced = (text) => text.replace(/\s/g, ' ')
    expect(spaced(cooperativeWarningText(t, { code: 'advance_exceeds_estimate', advances: '2000.00', amount: '300.00', limit: '2240.00', estimate: '2800.00' })))
      .toBe('Gli acconti (2000,00 € già dati + 300,00 €) superano 2240,00 €, il limite sul valore stimato di 2800,00 €.')
    expect(spaced(cooperativeWarningText(t, { code: 'negative_balance', member_number: 4, amount: '-120.50' })))
      .toBe('Saldo a debito del socio n. 4: -120,50 € (gestione del conguaglio da verificare).')
    expect(spaced(cooperativeWarningText(t, { code: 'share_value_out_of_statute', subscribed: '50.00', share_value_min: '100.00', share_value_max: null })))
      .toBe('Capitale del socio 50,00 € fuori dai valori dello statuto.')
    expect(spaced(cooperativeWarningText(t, { code: 'ristorno_not_fully_allocated', allocated: '900.00', total_amount: '1000.00' })))
      .toBe('Assegnati 900,00 € su 1000,00 €.')
    expect(spaced(cooperativeWarningText(t, { code: 'estimate_partial', estimate: '2800.00' })))
      .toBe('Stima parziale: il piano valuta 2800,00 € sui conferimenti che sa liquidare.')
    expect(spaced(cooperativeWarningText(t, { code: 'ristorno_capital_vat_unverified', capital: '450.00' })))
      .toBe('Parte a capitale (450,00 €): trattamento IVA e ritenuta da verificare.')
    expect(spaced(cooperativeWarningText(t, { code: 'commitment_shortfall', shortfall_kg: '120.500' }))).toBe('Mancano 120,5 kg rispetto all\'impegno.')
    expect(cooperativeWarningText(t, { code: 'prevalence_below_threshold', ratio_percent: '45.20', threshold_percent: '50.00' }))
      .toBe('Prevalenza al 45,2%, sotto la soglia del 50% (solo informativa).')
    expect(spaced(cooperativeErrorText(t, new ApiError('x', 400, { code: 'cash_limit', limit: '5000.00', amount: '6000.00' }), 'cooperative.request_failed')))
      .toBe('Contanti non ammessi da 5000,00 € in su.')
    expect(spaced(cooperativeErrorText(t, new ApiError('x', 409, { code: 'share_payment_exceeds_subscribed', outstanding: '75.00', amount: '100.00' }),
      'cooperative.request_failed'))).toBe('Il versamento supera il capitale sottoscritto e non versato (75,00 €).')
    expect(spaced(cooperativeErrorText(t, new ApiError('x', 409, { code: 'ristorno_exceeds_resolution', allocated: '1200.00' }), 'cooperative.request_failed')))
      .toBe('L\'assegnato (1200,00 €) supera il ristorno deliberato.')
    expect(spaced(cooperativeErrorText(t, new ApiError('x', 409, { code: 'allocation_exceeds_residual', residual: '80.00' }), 'cooperative.request_failed')))
      .toBe('L\'importo supera il residuo (80,00 €).')
    expect(cooperativeErrorText(t, new ApiError('x', 400, { code: 'quality_out_of_grid', free_acidity: '0.95' }), 'cooperative.request_failed'))
      .toBe('L\'acidità 0,95 è fuori dalla griglia.')
    // not euro: a threshold's code, the ratio of the advances, a number, a count of days
    expect(cooperativeErrorText(t, new ApiError('x', 409, { code: 'member_number_taken', number: 1200 }), 'cooperative.request_failed'))
      .toBe('Il numero di socio 1200 è già stato usato: non si riusa.')
    expect(cooperativeWarningText(t, { code: 'member_payment_terms_198', terms_days: 30 })).toContain('oltre 30 giorni')
    expect(cooperativeWarningText(t, { code: 'unknown_code' })).toBe('Avviso: unknown_code')
    // a contribution that cannot be voided: its approved plan, or the member's advances (never a "rettifica")
    const settled = (data) => cooperativeErrorText(t, new ApiError('x', 409, { code: 'intake_settled', intake_id: 11, ...data }), 'cooperative.request_failed')
    expect(settled({ plan_ids: [4], settlement_ids: [] })).toBe('Il conferimento è in un piano di liquidazione approvato: non si storna più.')
    // any live advance holds it, paid or not: a paid one is voided after its payments
    expect(settled({ plan_ids: [], settlement_ids: [9] })).toBe('Il socio ha acconti nella campagna: storna prima gli acconti (Soci › Liquidazioni), e di un acconto pagato prima i suoi pagamenti.')
    // never the server's detail
    expect(settled({ plan_ids: [], settlement_ids: [9], detail: 'Il socio ha acconti nella campagna: stornali prima, poi storna il conferimento.' })).toBe('Il socio ha acconti nella campagna: storna prima gli acconti (Soci › Liquidazioni), e di un acconto pagato prima i suoi pagamenti.')
    expect(settled({ plan_ids: [4], settlement_ids: [], detail: 'Testo del server' })).toBe('Il conferimento è in un piano di liquidazione approvato: non si storna più.')
    // the member's own document of a payment
    expect(cooperativeErrorText(t, new ApiError('x', 409, { code: 'member_invoice_total_mismatch', document_id: 5, total_amount: '480.00', expected_amount: '500.00' }),
      'cooperative.request_failed').replace(/\s/g, ' ')).toBe('Il totale del documento (480,00 €) non è quello del pagamento (500,00 €).')
    expect(cooperativeErrorText(t, new ApiError('x', 409, { code: 'member_invoice_in_use', document_id: 5, supplier_payment_ids: [32] }), 'cooperative.request_failed'))
      .toBe('Il documento è già collegato a un altro pagamento: scegline un altro.')
    const confirmation = new ApiError('x', 409, { code: 'confirmation_required', warnings: [{ code: 'pool_mismatch' }] })
    expect(confirmationWarnings(confirmation)).toEqual([{ code: 'pool_mismatch' }])
    expect(confirmationWarnings(refusal)).toBeNull()
  })
})

describe('cooperative slots and API', () => {
  it('lists the policy panel, the tabs and the API of the section in the slot index', () => {
    expect(index.CooperativePolicyPanel).toBe(CooperativePolicyPanel)
    expect(index.SettlementsTab).toBe(SettlementsTab)
    expect(index.POLICY_SECTION).toBe('cooperative')
    expect(api.POLICY_PATH).toBe('/admin-policy/cooperative/')
    expect(index.loadPolicy).toBe(api.loadPolicy)
  })

  it('sends a confirmation again with its codes and reason, through lib/api.js', async () => {
    const { writes } = server([[/^POST \/cooperative\/advances\/$/, ADVANCE]])
    await api.createAdvance({ member_id: 9, amount: '300.00', acknowledge: ['advance_exceeds_estimate'], reason: 'Deliberato dal consiglio' })
    expect(writes).toEqual([{ method: 'POST', path: '/cooperative/advances/', body: {
      member_id: 9, amount: '300.00', acknowledge: ['advance_exceeds_estimate'], reason: 'Deliberato dal consiglio' } }])
  })
})

describe('the cooperative policy panel', () => {
  it('saves only the changed fields for an administrator', async () => {
    const { writes } = server([['/admin-policy/cooperative/', POLICY], [/^PATCH \/admin-policy\/cooperative\/$/, { ...POLICY, cooperative_mode: 'on', advance_max_ratio: '0.70' }]])
    const onSaved = vi.fn()
    wrap(<CooperativePolicyPanel user={admin} onSaved={onSaved} />)
    fireEvent.change(await screen.findByTestId('policy-cooperative-cooperative_mode'), { target: { value: 'on' } })
    expect(screen.getByText(/^Predefinito: spente\. Accese, la pagina Soci mostra/)).toBeInTheDocument()
    expect(screen.getByText('Consegna predefinita del socio')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('policy-cooperative-advance_max_ratio'), { target: { value: '0.70' } })
    fireEvent.click(screen.getByTestId('policy-cooperative-save'))
    expect(await screen.findByTestId('policy-cooperative-saved')).toBeInTheDocument()
    expect(writes).toEqual([{ method: 'PATCH', path: '/admin-policy/cooperative/', body: { cooperative_mode: 'on', advance_max_ratio: '0.70' } }])
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('refuses a minimum above the maximum and a ratio above one before sending', async () => {
    server([['/admin-policy/cooperative/', POLICY]])
    wrap(<CooperativePolicyPanel user={admin} onSaved={vi.fn()} />)
    fireEvent.change(await screen.findByTestId('policy-cooperative-share_value_min'), { target: { value: '100' } })
    fireEvent.change(screen.getByTestId('policy-cooperative-share_value_max'), { target: { value: '50' } })
    expect(screen.getByTestId('policy-cooperative-save')).toBeDisabled()
    expect(screen.getByText('Il minimo non supera il massimo.')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('policy-cooperative-share_value_max'), { target: { value: '500' } })
    fireEvent.change(screen.getByTestId('policy-cooperative-advance_max_ratio'), { target: { value: '1.20' } })
    expect(screen.getByTestId('policy-cooperative-save')).toBeDisabled()
  })

  it('is read-only for the office and renders nothing for the tablet', async () => {
    server([['/admin-policy/cooperative/', POLICY]])
    const { unmount } = wrap(<CooperativePolicyPanel user={office} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-cooperative-read-only')).toBeInTheDocument()
    expect(screen.getByTestId('policy-cooperative-cooperative_mode')).toBeDisabled()
    expect(screen.queryByTestId('policy-cooperative-save')).toBeNull()
    unmount()
    const { container } = wrap(<CooperativePolicyPanel user={{ role: 'tablet' }} onSaved={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('says when the rules cannot be read, and reads them again on request', async () => {
    let reads = 0
    server([['/admin-policy/cooperative/', () => ((reads += 1) > 1 ? POLICY : [{ detail: 'Errore interno.' }, 500])]])
    wrap(<CooperativePolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-cooperative-error')).toHaveTextContent('Errore interno.')
    fireEvent.click(screen.getByTestId('policy-cooperative-retry'))
    expect(await screen.findByTestId('policy-cooperative-panel')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-cooperative-error')).toBeNull()
  })
})

describe('the cooperative page', () => {
  it('shows the off state while cooperative_mode is off, with the way to the rules for the administrators', async () => {
    server([['/cooperative/overview/', { ...OVERVIEW, cooperative_mode: 'off', enabled: false }]])
    wrap(<CooperativePage user={admin} />)
    expect(await screen.findByTestId('cooperative-off')).toBeInTheDocument()
    expect(screen.getByTestId('cooperative-off-policy')).toBeInTheDocument()
    expect(screen.queryByTestId('cooperative-tab-members')).toBeNull()
  })

  it('gives the administrators the five tabs and the office the contributions only', async () => {
    server([['/cooperative/overview/', OVERVIEW], ['/cooperative/members/', page([MEMBER])], ['/cooperative/contributions/', page([])],
      ['/cooperative/prevalence/', { kg_ratio_percent: null, value_ratio_percent: null, members_kg: '0.000', purchases_kg: '0.000', warnings: [] }],
      ['/cooperative/commitments/', { results: [] }]])
    const { unmount } = wrap(<CooperativePage user={admin} />)
    expect(await screen.findByTestId('cooperative-member-row-1')).toHaveTextContent('Socio Uno (C0030)')
    expect(screen.getAllByTestId(/^cooperative-tab-/).map((tab) => tab.getAttribute('data-test-subj'))).toEqual([
      'cooperative-tab-members', 'cooperative-tab-shares', 'cooperative-tab-contributions', 'cooperative-tab-settlements', 'cooperative-tab-ristorni'])
    unmount()
    wrap(<CooperativePage user={office} />)
    expect(await screen.findByTestId('cooperative-contributions-table')).toBeInTheDocument()
    expect(screen.getAllByTestId(/^cooperative-tab-/).map((tab) => tab.getAttribute('data-test-subj'))).toEqual(['cooperative-tab-contributions'])
    expect(screen.queryByTestId('cooperative-prevalence')).toBeNull()
  })

  it('admits a customer with the board resolution', async () => {
    const { writes } = server([['/cooperative/overview/', OVERVIEW], ['/cooperative/members/9/', MEMBER], ['/cooperative/members/', page([])],
      ['/customers/', page([{ id: 30, customer_number: 'C0030', full_name: 'Socio Uno' }])], [/^POST \/cooperative\/members\/$/, [MEMBER, 201]]])
    wrap(<CooperativePage user={admin} />)
    fireEvent.click(await screen.findByTestId('cooperative-member-new'))
    const flyout = await screen.findByTestId('cooperative-admit-flyout')
    // the picker's search box: the element with its subject, or the combobox inside it
    const picker = within(flyout).getByTestId('cooperative-admit-customer')
    const input = picker.matches('input') ? picker : within(picker).getByRole('combobox')
    fireEvent.change(input, { target: { value: 'C0030' } })
    fireEvent.click(await within(document.body).findByText('C0030 - Socio Uno'))
    fireEvent.change(within(flyout).getByTestId('cooperative-admit-resolution'), { target: { value: 'Delibera del CdA n. 1' } })
    fireEvent.click(within(flyout).getByTestId('cooperative-admit-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ customer_id: 30, category: 'cooperator', admission_resolution: 'Delibera del CdA n. 1' })
    expect(writes[0].body.admission_date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(await screen.findByTestId('cooperative-member-flyout')).toBeInTheDocument()
    await findToast('Socio n. 1 ammesso.', 'green')
  })
})

describe('the settlements tab', () => {
  const routes = (extra = []) => [
    ...extra,
    ['/cooperative/plans/', { campaign: CAMPAIGN, results: [PLAN] }],
    ['/cooperative/settlements/', page([ADVANCE])],
    ['/cooperative/members/', page([MEMBER])],
  ]

  it('asks a confirmation with a reason for an advance above the ratio, then sends it acknowledged', async () => {
    let calls = 0
    const { writes } = server(routes([[/^POST \/cooperative\/advances\/$/, () => {
      calls += 1
      return calls === 1
        ? [{ code: 'confirmation_required', detail: 'Conferma', warnings: [{ code: 'advance_exceeds_estimate', confirm: true, estimate: '2800.00',
          limit: '2240.00', advances: '2000.00', amount: '300.00' }] }, 409]
        : [ADVANCE, 201]
    }]]))
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    fireEvent.change(await screen.findByTestId('cooperative-advance-amount'), { target: { value: '300' } })
    fireEvent.click(screen.getByTestId('cooperative-advance-save'))
    expect(await screen.findByTestId('cooperative-advance-confirm-warning-advance_exceeds_estimate')).toHaveTextContent('superano 2240,00 €, il limite sul valore stimato di 2800,00 €')
    expect(screen.getByTestId('cooperative-advance-save')).toBeDisabled()
    fireEvent.change(screen.getByTestId('cooperative-advance-confirm-reason'), { target: { value: 'Deliberato dal consiglio' } })
    const save = screen.getByTestId('cooperative-advance-save')
    // right after the question neither a click nor Enter confirms it, the reason typed or not
    expect(screen.getByRole('group', { name: 'Avvisi da confermare' })).toHaveFocus()
    expectNoSubmit(save)
    fireEvent.click(save)
    fireEvent.submit(screen.getByTestId('cooperative-advance-amount').closest('form'))
    await waitFor(() => expect(save).toBeEnabled(), { timeout: 2000 })
    expect(writes).toHaveLength(1)
    fireEvent.click(save)
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[0].body).toEqual({ member_id: 9, campaign_id: 4, plan_id: 2, basis: 'flat', amount: '300' })
    expect(writes[1].body).toEqual({ member_id: 9, campaign_id: 4, plan_id: 2, basis: 'flat', amount: '300',
      acknowledge: ['advance_exceeds_estimate'], reason: 'Deliberato dal consiglio' })
  })

  it('pays a settlement for its residual and tells the draft on the member behalf', async () => {
    const { writes } = server(routes([[/^POST \/cooperative\/settlements\/15\/pay\/$/, [{ ...ADVANCE,
      result_warnings: [{ code: 'member_invoice_draft', einvoice_id: 77 }] }, 201]]]))
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    fireEvent.click(await screen.findByTestId('cooperative-settlement-pay-15'))
    const modal = await screen.findByTestId('cooperative-pay-modal')
    expect(within(modal).getByTestId('cooperative-pay-amount')).toHaveValue('2000,00')
    fireEvent.click(within(modal).getByTestId('cooperative-pay-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ method: 'bank_transfer', amount: '2000.00' })
    await findToast('Pagamento registrato: bozza di fattura n. 77 per conto del socio.', 'green')
  })

  it('approves a plan the server asks to confirm with the reason, only from the armed button', async () => {
    let calls = 0
    const { writes } = server(routes([[/^POST \/cooperative\/plans\/2\/approve\/$/, () => {
      calls += 1
      return calls === 1
        ? [{ code: 'confirmation_required', detail: 'Conferma', warnings: [{ code: 'advance_exceeds_estimate', confirm: true, estimate: '2800.00',
          limit: '2240.00', advances: '2000.00', amount: '300.00' }] }, 409]
        : [{ ...PLAN, status: 'approved' }, 200]
    }]]))
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    await screen.findByTestId('cooperative-plan-member-1')
    const approve = screen.getByTestId('cooperative-plan-approve')
    fireEvent.click(approve)
    await screen.findByTestId('cooperative-plan-confirm-warning-advance_exceeds_estimate')
    expect(screen.getByRole('group', { name: 'Avvisi da confermare' })).toHaveFocus()
    fireEvent.change(screen.getByTestId('cooperative-plan-confirm-reason'), { target: { value: 'Deliberato dal consiglio' } })
    fireEvent.click(approve) // right after the question: not yet
    await waitFor(() => expect(approve).toBeEnabled(), { timeout: 2000 })
    expect(writes).toHaveLength(1)
    fireEvent.click(approve)
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes.map((write) => write.body)).toEqual([{}, { acknowledge: ['advance_exceeds_estimate'], reason: 'Deliberato dal consiglio' }])
  })

  it('approves the plan and shows the members with their balance', async () => {
    const { writes } = server(routes([[/^POST \/cooperative\/plans\/2\/approve\/$/, { ...PLAN, status: 'approved' }]]))
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    expect(await screen.findByTestId('cooperative-plan-member-1')).toHaveTextContent('2800,00')
    fireEvent.click(screen.getByTestId('cooperative-plan-approve'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/cooperative/plans/2/approve/', body: {} }]))
  })
})
