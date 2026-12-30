import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'

const downloads = []
vi.mock('../../../lib/download', () => ({
  downloadApiFile: vi.fn(async (path, name) => {
    downloads.push({ path, name })
    return { name, size: 1, type: 'application/pdf' }
  }),
}))

import i18n from '../../../i18n'
import CooperativePolicyPanel from '../CooperativePolicyPanel'
import ContributionsTab from '../ContributionsTab'
import MembersTab from '../MembersTab'
import SettlementsTab from '../SettlementsTab'
import { cooperativeWarningText } from '../cooperativeModel'
import { LIST_SOURCES, SOURCES } from '../../einvoicing/einvoicingApi'
import { findToast } from '../../../test/toasts'

// The payment of a settlement with its Idempotency-Key and the VAT owed on the member's behalf, the invoice
// of a payment recorded without it, the statement and the member's documents downloaded, the member's
// withholding confirmed, the policy's VAT fields and financial year, the settled value only for the settlement.
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const t = i18n.getFixedT('it')
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const wrap = (node) => renderUi(node, { route: '/cooperative' })

function server(routes) {
  const writes = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path, body: typeof init.body === 'string' ? JSON.parse(init.body) : null, headers: init.headers })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? path.startsWith(pattern) && method === 'GET' : pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer() : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  }))
  return { writes }
}

const CAMPAIGN = { id: 4, label: '2026/27', start_date: '2026-07-01', end_date: '2027-06-30' }
const OVERVIEW = { cooperative_mode: 'on', enabled: true, member_invoice_mode: 'cooperative_issues', advance_max_ratio: '0.80', campaign: CAMPAIGN }
const REF = { id: 9, number: 1, full_name: 'Socio Uno', customer_id: 30, status: 'active' }
const PLAN = { id: 2, kind: 'regular', status: 'approved', campaign: CAMPAIGN, adjusts_id: null, warnings: [], pools: [], members: [], lines: [],
  total_kg: '0.000', total_value: '0.00' }
const PAYABLE = { kind: 'member_settlement', id: 15, amount: '1064.00', paid: '0.00', residual: '1064.00', settled_value: '1000.00',
  taxable_amount: '1000.00', vat_rate: '6.40', vat_mode: 'net', vat_pending: false, vat_regime: 'agri_exempt', state: 'open', warnings: [] }
const BALANCE = { id: 15, kind: 'balance', member: REF, campaign: '2026/27', amount: '1000.00', due_on: '2026-11-25', warnings: [], nature: 'contribution',
  payments: [], payable: PAYABLE }
const PAID = { ...BALANCE, id: 16, payments: [{ supplier_payment_id: 31, paid_on: '2026-11-20', amount: '500.00', method: 'bank_transfer', voided: false,
  einvoice_id: null, einvoice_status: null, einvoice_number: null }], payable: { ...PAYABLE, id: 16, paid: '500.00', residual: '564.00' } }

afterEach(() => {
  downloads.length = 0
  vi.unstubAllGlobals()
})

describe('the payment of a settlement', () => {
  const routes = (extra = []) => [...extra, ['/cooperative/plans/', { campaign: CAMPAIGN, results: [PLAN] }],
    ['/cooperative/settlements/', page([BALANCE, PAID])], ['/cooperative/members/', page([])]]

  it('shows what is owed with the VAT and sends the payment with an Idempotency-Key', async () => {
    const { writes } = server(routes([[/^POST \/cooperative\/settlements\/15\/pay\/$/, [{ ...BALANCE, result_warnings: [
      { code: 'member_invoice_draft', einvoice_id: 77 }, { code: 'member_series_unverified', series: 'AS' }] }, 201]]]))
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    expect(await screen.findByTestId('cooperative-settlement-payable-15')).toHaveTextContent('IVA 6,40%')
    fireEvent.click(screen.getByTestId('cooperative-settlement-pay-15'))
    const modal = await screen.findByTestId('cooperative-pay-modal')
    expect(within(modal).getByTestId('cooperative-pay-amount')).toHaveValue('1064,00')
    expect(within(modal).getByTestId('cooperative-pay-vat')).toHaveTextContent('Prezzo deliberato imponibile')
    expect(within(modal).queryByTestId('cooperative-pay-vat-rate')).toBeNull() // an exempt member: the compensation rate
    fireEvent.click(within(modal).getByTestId('cooperative-pay-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ method: 'bank_transfer', amount: '1064.00' })
    expect(writes[0].headers['Idempotency-Key']).toMatch(/\S{8,}/)
  })

  it('lets the server compute the residual once an ordinary member product rate is given', async () => {
    const pending = { ...BALANCE, payable: { ...PAYABLE, amount: '1000.00', residual: '1000.00', vat_rate: null, vat_pending: true, vat_regime: 'ordinary',
      warnings: [{ code: 'member_vat_rate_pending', reason: 'vat_rate_required' }] } }
    const { writes } = server([[/^POST \/cooperative\/settlements\/15\/pay\/$/, [{ ...pending, result_warnings: [
      { code: 'member_invoice_not_created', reason: 'compensation_rate_missing', threshold: 'AGRI_COMPENSATION_OLIVES' }] }, 201]],
    ['/cooperative/plans/', { campaign: CAMPAIGN, results: [PLAN] }], ['/cooperative/settlements/', page([pending])], ['/cooperative/members/', page([])]])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    expect(await screen.findByTestId('cooperative-settlement-payable-15')).toHaveTextContent('IVA da determinare')
    fireEvent.click(screen.getByTestId('cooperative-settlement-pay-15'))
    const modal = await screen.findByTestId('cooperative-pay-modal')
    fireEvent.change(within(modal).getByTestId('cooperative-pay-vat-rate'), { target: { value: '4' } })
    expect(within(modal).getByTestId('cooperative-pay-amount')).toBeDisabled()
    fireEvent.click(within(modal).getByTestId('cooperative-pay-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual(expect.objectContaining({ member_vat_rate: '4' }))
    expect(writes[0].body).not.toHaveProperty('amount')
    await findToast('Pagamento registrato senza la fattura per conto del socio: Manca la percentuale di compensazione delle olive: la inserisce un amministratore in Regole amministrative, scheda Conformità (Soglie di legge). Creala dopo dalla liquidazione.', 'yellow')
  })

  it('says in words that the members\' series is off, after the payment and when the invoice is asked', async () => {
    const { writes } = server(routes([
      [/^POST \/cooperative\/settlements\/15\/pay\/$/, [{ ...BALANCE, result_warnings: [
        { code: 'member_invoice_not_created', reason: 'member_series_missing', series: 'AS' }] }, 201]],
      [/^POST \/cooperative\/payments\/31\/member-invoice\/$/, [{ detail: 'La serie dei soci (AS) non è attiva.', code: 'member_series_missing', series: 'AS' }, 409]],
    ]))
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    fireEvent.click(await screen.findByTestId('cooperative-settlement-pay-15'))
    fireEvent.click(within(await screen.findByTestId('cooperative-pay-modal')).getByTestId('cooperative-pay-save'))
    const toast = await findToast('Pagamento registrato senza la fattura per conto del socio: La serie dei soci (AS) non è attiva: va attivata tra le serie delle fatture elettroniche. Creala dopo dalla liquidazione.', 'yellow')
    // the way to the switch, from the toast (outside the router: a plain link)
    expect(within(toast).getByTestId('cooperative-pay-member-series')).toHaveAttribute('href', '/settings#einvoice-member-series')
    fireEvent.click(await screen.findByTestId('cooperative-payment-invoice-31'))
    const modal = await screen.findByTestId('cooperative-payment-invoice-modal')
    fireEvent.click(within(modal).getByTestId('cooperative-payment-invoice-save'))
    await waitFor(() => expect(writes).toHaveLength(2))
    const error = await within(modal).findByTestId('cooperative-payment-invoice-error')
    expect(error).toHaveTextContent('La serie dei soci (AS) non è attiva: va attivata tra le serie delle fatture elettroniche.')
    expect(within(error).getByRole('link', { name: 'Apri la serie dei soci' })).toHaveAttribute('href', '/settings#einvoice-member-series')
  })

  it('links to the members\' series only when the refusal is about it', async () => {
    server(routes([[/^POST \/cooperative\/payments\/31\/member-invoice\/$/, [{ detail: 'Socio privato.', code: 'member_invoice_not_due' }, 409]]]))
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    fireEvent.click(await screen.findByTestId('cooperative-payment-invoice-31'))
    const modal = await screen.findByTestId('cooperative-payment-invoice-modal')
    fireEvent.click(within(modal).getByTestId('cooperative-payment-invoice-save'))
    expect(await within(modal).findByTestId('cooperative-payment-invoice-error')).toHaveTextContent('Socio privato: nessuna fattura per suo conto.')
    expect(within(modal).queryByTestId('cooperative-payment-invoice-member-series')).toBeNull()
  })

  it('creates later the invoice of a payment recorded without it', async () => {
    const { writes } = server(routes([[/^POST \/cooperative\/payments\/31\/member-invoice\/$/, [{ einvoice_id: 88, supplier_payment_id: 31,
      result_warnings: [] }, 201]]]))
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    fireEvent.click(await screen.findByTestId('cooperative-payment-invoice-31'))
    const modal = await screen.findByTestId('cooperative-payment-invoice-modal')
    expect(modal).toHaveTextContent('La fattura totalizza il pagamento')
    fireEvent.click(within(modal).getByTestId('cooperative-payment-invoice-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/cooperative/payments/31/member-invoice/', body: {} })
    expect(writes[0].headers['Idempotency-Key']).toBeTruthy()
    await findToast('Pagamento registrato: bozza di fattura n. 88 per conto del socio.', 'green')
  })

  it('links the member\'s own invoice to a payment when the member issues it', async () => {
    const LINKED = { ...PAID, id: 17, payments: [{ ...PAID.payments[0], supplier_payment_id: 32, member_document_id: 4 }] }
    const { writes } = server([
      [/^POST \/cooperative\/settlements\/16\/member-invoice\/$/, { ...PAID, member_document_id: 5 }],
      ['/purchases/documents/', page([{ id: 5, supplier: { id: 30 }, document_type: 'TD01', number: 'F-7', issued_on: '2026-11-22', total_amount: '500.00', voided_at: null }])],
      ['/cooperative/plans/', { campaign: CAMPAIGN, results: [PLAN] }],
      ['/cooperative/settlements/', page([PAID, LINKED])], ['/cooperative/members/', page([])],
    ])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={{ ...OVERVIEW, member_invoice_mode: 'member_issues' }} />)
    expect(await screen.findByTestId('cooperative-payment-linked-32')).toHaveTextContent('Fattura del socio collegata')
    expect(screen.queryByTestId('cooperative-payment-invoice-31')).toBeNull()
    fireEvent.click(screen.getByTestId('cooperative-payment-link-31'))
    const modal = await screen.findByTestId('cooperative-link-invoice-modal')
    await waitFor(() => expect(within(modal).getByTestId('cooperative-link-invoice-document')).toHaveValue('5'))
    fireEvent.click(within(modal).getByTestId('cooperative-link-invoice-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/cooperative/settlements/16/member-invoice/', body: { document_id: 5, supplier_payment_id: 31 } })
    expect(writes[0].headers['Idempotency-Key']).toBeTruthy()
    await findToast('Fattura del socio collegata al pagamento.', 'green')
  })

  const VOIDED_DOCUMENT = { id: 4, supplier: { id: 30 }, document_type: 'TD01', number: 'F-6', issued_on: '2026-11-21', total_amount: '500.00',
    voided_at: '2026-11-21T10:00:00+01:00' }
  const linkRoutes = (documents) => [
    [/^POST \/cooperative\/settlements\/16\/member-invoice\/$/, { ...PAID, member_document_id: 5 }],
    ['/purchases/documents/', page(documents)],
    ['/cooperative/plans/', { campaign: CAMPAIGN, results: [PLAN] }],
    ['/cooperative/settlements/', page([PAID])], ['/cooperative/members/', page([])],
  ]

  it('preselects the first live document of the member, skipping a voided one listed first', async () => {
    const { writes } = server(linkRoutes([VOIDED_DOCUMENT,
      { id: 5, supplier: { id: 30 }, document_type: 'TD01', number: 'F-7', issued_on: '2026-11-22', total_amount: '500.00', voided_at: null }]))
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={{ ...OVERVIEW, member_invoice_mode: 'member_issues' }} />)
    fireEvent.click(await screen.findByTestId('cooperative-payment-link-31'))
    const modal = await screen.findByTestId('cooperative-link-invoice-modal')
    await waitFor(() => expect(within(modal).getByTestId('cooperative-link-invoice-document')).toHaveValue('5'))
    fireEvent.click(within(modal).getByTestId('cooperative-link-invoice-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ document_id: 5, supplier_payment_id: 31 })
  })

  it('never offers a document already linked to another payment of the member', async () => {
    const LINKED = { ...PAID, id: 17, payments: [{ ...PAID.payments[0], supplier_payment_id: 32, member_document_id: 4 }] }
    server([
      ['/purchases/documents/', page([{ ...VOIDED_DOCUMENT, voided_at: null },
        { id: 5, supplier: { id: 30 }, document_type: 'TD01', number: 'F-7', issued_on: '2026-11-22', total_amount: '500.00', voided_at: null }])],
      ['/cooperative/plans/', { campaign: CAMPAIGN, results: [PLAN] }],
      ['/cooperative/settlements/', page([PAID, LINKED])], ['/cooperative/members/', page([])],
    ])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={{ ...OVERVIEW, member_invoice_mode: 'member_issues' }} />)
    fireEvent.click(await screen.findByTestId('cooperative-payment-link-31'))
    const select = await within(await screen.findByTestId('cooperative-link-invoice-modal')).findByTestId('cooperative-link-invoice-document')
    await waitFor(() => expect([...select.querySelectorAll('option')].map((option) => option.value)).toEqual(['5']))
  })

  it('never offers a document linked to a payment of the member in another campaign', async () => {
    const PAST = { id: 3, label: '2025/26', start_date: '2025-07-01', end_date: '2026-06-30' }
    const OLDER = { id: 2, label: '2024/25', start_date: '2024-07-01', end_date: '2025-06-30' }
    const LAST_YEAR = { ...PAID, id: 9, campaign: '2025/26', payments: [{ ...PAID.payments[0], supplier_payment_id: 20, member_document_id: 4 },
      { ...PAID.payments[0], supplier_payment_id: 21, member_document_id: 6, voided: true }] }
    const reads = []
    server([
      [/^GET \/cooperative\/settlements\/\?campaign_id=3&member_id=9&page_size=\d+$/, () => { reads.push(3); return page([LAST_YEAR]) }],
      [/^GET \/cooperative\/settlements\/\?campaign_id=2&member_id=9&page_size=\d+$/, () => { reads.push(2); return page([]) }],
      ['/purchases/documents/', page([{ ...VOIDED_DOCUMENT, voided_at: null },
        { id: 5, supplier: { id: 30 }, document_type: 'TD01', number: 'F-7', issued_on: '2026-11-22', total_amount: '500.00', voided_at: null },
        { id: 6, supplier: { id: 30 }, document_type: 'TD01', number: 'F-5', issued_on: '2025-11-22', total_amount: '500.00', voided_at: null }])],
      ['/cooperative/plans/', { campaign: CAMPAIGN, results: [PLAN] }],
      ['/cooperative/settlements/', page([PAID])], ['/cooperative/members/', page([])],
    ])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN}
      overview={{ ...OVERVIEW, member_invoice_mode: 'member_issues', campaigns: [CAMPAIGN, PAST, OLDER] }} />)
    fireEvent.click(await screen.findByTestId('cooperative-payment-link-31'))
    const select = await within(await screen.findByTestId('cooperative-link-invoice-modal')).findByTestId('cooperative-link-invoice-document')
    // F-6 is linked to last campaign's payment; F-5's payment is voided, so it is free again
    await waitFor(() => expect([...select.querySelectorAll('option')].map((option) => option.value)).toEqual(['5', '6']))
    expect(reads.sort()).toEqual([2, 3])
  })

  it('still offers the documents when another campaign\'s links cannot be read', async () => {
    const PAST = { id: 3, label: '2025/26', start_date: '2025-07-01', end_date: '2026-06-30' }
    server([
      [/^GET \/cooperative\/settlements\/\?campaign_id=3&member_id=9&page_size=\d+$/, [{ detail: 'Errore interno.' }, 500]],
      ['/purchases/documents/', page([{ ...VOIDED_DOCUMENT, voided_at: null },
        { id: 5, supplier: { id: 30 }, document_type: 'TD01', number: 'F-7', issued_on: '2026-11-22', total_amount: '500.00', voided_at: null }])],
      ['/cooperative/plans/', { campaign: CAMPAIGN, results: [PLAN] }],
      ['/cooperative/settlements/', page([PAID])], ['/cooperative/members/', page([])],
    ])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN}
      overview={{ ...OVERVIEW, member_invoice_mode: 'member_issues', campaigns: [CAMPAIGN, PAST] }} />)
    fireEvent.click(await screen.findByTestId('cooperative-payment-link-31'))
    const modal = await screen.findByTestId('cooperative-link-invoice-modal')
    const select = await within(modal).findByTestId('cooperative-link-invoice-document')
    // the server refuses one linked in 2025/26 (409 member_invoice_in_use): both are offered
    await waitFor(() => expect([...select.querySelectorAll('option')].map((option) => option.value)).toEqual(['4', '5']))
    expect(within(modal).queryByText(t('cooperative.settlements.documents_failed'))).toBeNull()
  })

  it('says the member has no document to link when every one is voided, and keeps the link disabled', async () => {
    server(linkRoutes([VOIDED_DOCUMENT]))
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={{ ...OVERVIEW, member_invoice_mode: 'member_issues' }} />)
    fireEvent.click(await screen.findByTestId('cooperative-payment-link-31'))
    const modal = await screen.findByTestId('cooperative-link-invoice-modal')
    expect(await within(modal).findByTestId('cooperative-link-invoice-none')).toHaveTextContent(t('cooperative.settlements.link_none'))
    expect(within(modal).queryByTestId('cooperative-link-invoice-document')).toBeNull()
    expect(within(modal).getByTestId('cooperative-link-invoice-save')).toBeDisabled()
  })

  it('downloads the statement through lib/download.js, never opening it', async () => {
    server(routes())
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    fireEvent.click(await screen.findByTestId('cooperative-settlement-statement-15'))
    await waitFor(() => expect(downloads).toEqual([{ path: '/cooperative/members/9/statement/?campaign_id=4&output=pdf',
      name: 'prospetto-socio-1.pdf' }]))
  })
})

describe('the member flyout', () => {
  const MEMBER = { id: 9, number: 1, category: 'cooperator', status: 'active', customer: { id: 30, customer_number: 'C0030', full_name: 'Socio Uno' },
    admission_date: '2026-05-01', exit_date: null, admission_resolution: 'Delibera n. 1', shares: { subscribed: '0.00', paid: '0.00' },
    files: { application: { id: 4, filename: 'domanda.pdf' }, admission: null, exit: null }, share_movements: [], commitments: [],
    withholding_eligible: null, withholding_proposal: { proposed: true, reason: 'natural_person' } }

  it('downloads a document of the book and confirms the withholding the data propose', async () => {
    const { writes } = server([[/^PATCH \/cooperative\/members\/9\/$/, { ...MEMBER, withholding_eligible: true }], ['/cooperative/members/9/', MEMBER],
      ['/cooperative/members/', page([MEMBER])]])
    wrap(<MembersTab user={admin} />)
    fireEvent.click(await screen.findByTestId('cooperative-member-open-1'))
    const flyout = await screen.findByTestId('cooperative-member-flyout')
    expect(await within(flyout).findByTestId('cooperative-member-withholding-proposal')).toHaveAttribute('data-proposed', 'true')
    fireEvent.click(within(flyout).getByTestId('cooperative-member-document-application-download'))
    await waitFor(() => expect(downloads).toEqual([{ path: '/cooperative/members/9/documents/application/', name: 'domanda.pdf' }]))
    expect(within(flyout).queryByTestId('cooperative-member-document-admission-download')).toBeNull()
    fireEvent.click(within(flyout).getByLabelText('Si applica (persona fisica non imprenditore)'))
    await waitFor(() => expect(writes).toEqual([expect.objectContaining({ method: 'PATCH', path: '/cooperative/members/9/',
      body: { withholding_eligible: true } })]))
  })
})

describe('the withholding proposal of a member', () => {
  it('names a qualified participation among the exclusions, never the code', async () => {
    const MEMBER = { id: 9, number: 1, category: 'cooperator', status: 'active', customer: { id: 30, customer_number: 'C0030', full_name: 'Socio Uno' },
      admission_date: '2026-05-01', exit_date: null, admission_resolution: 'Delibera n. 1', shares: { subscribed: '5000.00', paid: '5000.00' },
      files: { application: null, admission: null, exit: null }, share_movements: [], commitments: [],
      withholding_eligible: null, withholding_proposal: { proposed: false, reason: 'qualified_participation' } }
    server([['/cooperative/members/9/', MEMBER], ['/cooperative/members/', page([MEMBER])]])
    wrap(<MembersTab user={admin} />)
    fireEvent.click(await screen.findByTestId('cooperative-member-open-1'))
    const proposal = await screen.findByTestId('cooperative-member-withholding-proposal')
    expect(proposal).toHaveAttribute('data-proposed', 'false')
    expect(proposal).toHaveTextContent('Dai dati: partecipazione qualificata al capitale, escluso.')
    for (const lang of ['it', 'en']) expect(i18n.exists('cooperative.members.withholding_proposal_qualified_participation', { lng: lang })).toBe(true)
  })
})

describe('the policy and the contributions', () => {
  const POLICY = { cooperative_mode: 'on', member_delivery_default: 'contribution', share_nominal_value: null, share_value_min: null, share_value_max: null,
    advance_max_ratio: '0.80', member_invoice_mode: 'cooperative_issues', ristorno_withholding: 'off', prevalence_warning_ratio: '0.50',
    member_price_vat_mode: 'net', cooperative_vat_regime: 'unknown', social_year_start_month: 7, updated_at: null, updated_by_username: null }

  it('saves the VAT mode of the price and the financial year, warning while the cooperative regime is unknown', async () => {
    const { writes } = server([['/admin-policy/cooperative/', POLICY], [/^PATCH \/admin-policy\/cooperative\/$/, { ...POLICY,
      member_price_vat_mode: 'gross', social_year_start_month: 1 }]])
    wrap(<CooperativePolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-cooperative-vat-regime-unknown')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('policy-cooperative-member_price_vat_mode'), { target: { value: 'gross' } })
    fireEvent.change(screen.getByTestId('policy-cooperative-social_year_start_month'), { target: { value: '13' } })
    expect(screen.getByTestId('policy-cooperative-save')).toBeDisabled()
    fireEvent.change(screen.getByTestId('policy-cooperative-social_year_start_month'), { target: { value: '1' } })
    fireEvent.click(screen.getByTestId('policy-cooperative-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ member_price_vat_mode: 'gross', social_year_start_month: 1 })
    fireEvent.change(screen.getByTestId('policy-cooperative-cooperative_vat_regime'), { target: { value: 'special' } })
    expect(screen.queryByTestId('policy-cooperative-vat-regime-unknown')).toBeNull()
  })

  it('says the withholding rate in force with its source once the withholding is on, instead of a fixed law', async () => {
    const reads = []
    const answer = (reference) => () => {
      reads.push('/cooperative/overview/')
      return { ...OVERVIEW, ristorno_withholding_reference: reference }
    }
    server([['/admin-policy/cooperative/', POLICY], ['/cooperative/overview/', answer({ source_title: 'TUIR art. 266', source_url: 'https://example.org/tuir',
      rate: '12.50', valid_from: '2027-01-01', valid_to: null })]])
    const { unmount } = wrap(<CooperativePolicyPanel user={admin} onSaved={vi.fn()} />)
    const select = await screen.findByTestId('policy-cooperative-ristorno_withholding')
    expect(screen.getByText(/accesa, mostra l'aliquota in vigore/)).toBeInTheDocument()
    expect(reads).toEqual([])
    fireEvent.change(select, { target: { value: 'on' } })
    const reference = await screen.findByTestId('policy-cooperative-withholding-reference')
    expect(reference).toHaveTextContent('Aliquota 12,50% dal 01/01/2027: TUIR art. 266')
    expect(within(reference).getByRole('link')).toHaveAttribute('href', 'https://example.org/tuir')
    expect(screen.queryByText(/art\. 266 c\. 2 TU/)).toBeNull()
    unmount()
    server([['/admin-policy/cooperative/', { ...POLICY, ristorno_withholding: 'on' }], ['/cooperative/overview/', answer(null)]])
    wrap(<CooperativePolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByText("L'aliquota della ritenuta non è nelle soglie normative.")).toBeInTheDocument()
  })

  it('reads the rate again after a failed read, on request or when the withholding is switched on again', async () => {
    let calls = 0
    server([['/admin-policy/cooperative/', POLICY], ['/cooperative/overview/', () => {
      calls += 1
      return calls === 2 ? { ...OVERVIEW, ristorno_withholding_reference: { source_title: 'TUIR art. 266', source_url: '', rate: '12.50',
        valid_from: '2027-01-01', valid_to: null } } : [{ detail: 'Errore interno.' }, 500]
    }]])
    wrap(<CooperativePolicyPanel user={admin} onSaved={vi.fn()} />)
    const select = await screen.findByTestId('policy-cooperative-ristorno_withholding')
    fireEvent.change(select, { target: { value: 'on' } })
    expect(await screen.findByTestId('policy-cooperative-withholding-reference-error')).toHaveTextContent("Impossibile leggere l'aliquota della ritenuta in vigore.")
    fireEvent.click(screen.getByTestId('policy-cooperative-withholding-reference-error-retry'))
    expect(await screen.findByTestId('policy-cooperative-withholding-reference')).toHaveTextContent('Aliquota 12,50% dal 01/01/2027')
    expect(calls).toBe(2)
    expect(screen.queryByTestId('policy-cooperative-withholding-reference-error')).toBeNull()
  })

  it('reads the rate again when the withholding is switched off and on after a failed read', async () => {
    let calls = 0
    server([['/admin-policy/cooperative/', POLICY], ['/cooperative/overview/', () => {
      calls += 1
      return calls === 2 ? { ...OVERVIEW, ristorno_withholding_reference: null } : [{ detail: 'Errore interno.' }, 500]
    }]])
    wrap(<CooperativePolicyPanel user={admin} onSaved={vi.fn()} />)
    const select = await screen.findByTestId('policy-cooperative-ristorno_withholding')
    fireEvent.change(select, { target: { value: 'on' } })
    expect(await screen.findByTestId('policy-cooperative-withholding-reference-error')).toBeInTheDocument()
    fireEvent.change(select, { target: { value: 'off' } })
    fireEvent.change(select, { target: { value: 'on' } })
    expect(await screen.findByText("L'aliquota della ritenuta non è nelle soglie normative.")).toBeInTheDocument()
    expect(calls).toBe(2)
  })

  it('shows the settled value of a contribution to the settlement only', async () => {
    const row = { id: 5, weighing_id: 3, member: REF, campaign: '2026/27', kg: '1000.000', received_at: '2026-11-20T10:00:00+01:00',
      receipt_number: 1, queue_ticket_id: null, warnings: [], pending_confirmations: [], settled_value: '1400.00' }
    server([['/cooperative/contributions/', page([row])], ['/cooperative/prevalence/', { warnings: [] }], ['/cooperative/commitments/', { results: [] }],
      ['/cooperative/members/', page([])]])
    const { unmount } = wrap(<ContributionsTab user={admin} campaign={CAMPAIGN} />)
    expect(await screen.findByTestId('cooperative-contributions-table')).toHaveTextContent('1400,00')
    unmount()
    const { settled_value: _hidden, ...withoutValue } = row
    server([['/cooperative/contributions/', page([withoutValue])]])
    wrap(<ContributionsTab user={office} campaign={CAMPAIGN} />)
    const table = await screen.findByTestId('cooperative-contributions-table')
    await waitFor(() => expect(table).toHaveTextContent('1000'))
    expect(table).not.toHaveTextContent(t('cooperative.contributions.settled'))
  })

  it('names the warnings of the round with their data, and the e-invoices of the members among the sources', () => {
    expect(cooperativeWarningText(t, { code: 'withholding_eligibility_unconfirmed', member_numbers: [3, 5] })).toBe(
      'Ritenuta non applicata ai soci n. 3, 5: conferma prima se sono persone fisiche non imprenditori.')
    expect(cooperativeWarningText(t, { code: 'member_series_unverified', series: 'AS' })).toBe(
      'Serie AS unica per tutti i soci: da verificare con il commercialista.')
    expect(LIST_SOURCES).toContain('member_settlement')
    expect(SOURCES).not.toContain('member_settlement') // never a draft of the new e-invoice flyout
    for (const lang of ['it', 'en']) expect(i18n.exists('einvoicing.sources.member_settlement', { lng: lang })).toBe(true)
  })
})
