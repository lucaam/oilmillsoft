import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import UiProvider from '../../ui/UiProvider'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { typeInto } from '../../test/type'

const toasts = []
vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import ReconciliationPage from '../ReconciliationPage'
import CreditsPolicyPanel from '../../features/credits/CreditsPolicyPanel'
import CustomerAccountPanel from '../../features/credits/CustomerAccountPanel'
import FiscalDocumentsTab from '../../features/credits/FiscalDocumentsTab'
import PaymentFlyout from '../../features/credits/PaymentFlyout'

// Review of wave E, package D2 (amministrazione-revisione-ondata-e.md) in the pages and panels
// of WP-PAG+ADM-5: gross amounts, the amount to certify with the molenda (C1), the VAT mode (C2),
// "other" documents to confirm (C3), the voids with their kind (C4), the delay (C5), the POS
// severity (C6), no payment in oil (B2).
const wrap = (node) => render(<UiProvider env="test"><MemoryRouter>{node}</MemoryRouter></UiProvider>)
function Where() {
  const location = useLocation()
  return <span data-test-subj="where">{`${location.pathname}${location.search}`}</span>
}
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const office = { role: 'office' }
const admin = { role: 'admin' }
const customer = { id: 7, customer_number: 'F2REC01', full_name: 'Fase Collaudo R' }

function server(routes) {
  const writes = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path, body: init.body ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer() : answer
        return Array.isArray(value) ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  }))
  return writes
}

afterEach(() => {
  vi.unstubAllGlobals()
  toasts.length = 0
})

const certification = { amount_to_certify: '63.00', oil_value: '55.00', certified: '8.00', missing: '55.00', delay_days: 2 }
const credit = {
  id: 11, ticket_id: 3, queue_number: 41, customer_id: 7, campaign: { id: 1, label: '2026/27' }, amount_due: '8.00', allocated: '0.00',
  residual: '8.00', is_provisional: false, status: 'open', due_date: '2026-11-20', terms_days: 0, terms_basis: 'private', agreement_note: '',
  overdue_days: 0, created_at: '2026-11-18T10:00:00+01:00', settled_at: null, documents: [], vat_included: true, certification,
}
const payment = {
  id: 5, customer_id: 7, campaign_id: 1, received_on: '2026-11-16', amount: '8.00', method: 'pos', oil_kg: null, oil_value_per_kg: null,
  reference: '', notes: '', fiscal_document_id: 9, has_document: true, document_certifies: true, certification_delay_days: 2,
  fiscal_document: { id: 9, kind: 'commercial', other_kind: '', number: '0012-0001', rt_serial: '', issued_on: '2026-11-18', amount: '8.00', voided: false, needs_confirmation: false, confirmed_at: null, certifies: true },
  document_pending_reason: '', recorded_by_username: 'e2e.office', recorded_at: '2026-11-16T10:00:00+01:00', voided_at: null, void_reason: '',
  void_kind: '', corrective_number: '', corrective_date: null, allocated: '8.00', unallocated: '0.00', allocations: [],
}
const account = {
  customer: { ...customer, is_member: false }, campaign: null, campaigns: [{ id: 1, label: '2026/27' }],
  totals: { charged: '8.00', paid: '0.00', residual: '8.00', overdue: '0.00', advances: '0.00' },
  credits: [credit], payments: [payment], terms: { payment_terms_days: null, payment_terms_agreement: '', vat_regime: 'agri_special', b2b: false, kind: 'person' },
  reminders_opt_out: false, vat_included: true,
}

describe('PaymentFlyout (B2, C1, C2)', () => {
  it('never offers oil, says the amounts include VAT and that the molenda is still to certify', async () => {
    server([
      [/^GET \/customers\/7\/account\//, account],
      [/^GET \/admin-policy\/credits\//, { payment_document_policy: 'require' }],
      [/^GET \/fiscal-documents\//, { count: 0, results: [] }],
    ])
    wrap(<PaymentFlyout customer={customer} onClose={vi.fn()} onSaved={vi.fn()} />)
    const method = await screen.findByTestId('payment-method')
    expect([...method.querySelectorAll('option')].map((option) => option.value)).toEqual(['cash', 'pos', 'bank_transfer', 'cheque', 'other'])
    expect(screen.getByTestId('payment-vat-note')).toHaveTextContent('Importi IVA inclusa')
    expect(screen.queryByRole('textbox', { name: /olio/i })).toBeNull()
    expect(screen.getByTestId('payment-document-molenda-hint')).toHaveTextContent('55,00')
  })
})

describe('CustomerAccountPanel (C1, C4, C5, C7)', () => {
  it('shows the certification and the delay, and voids a payment with its kind', async () => {
    const writes = server([
      [/^GET \/customers\/7\/account\//, account],
      [/^POST \/payments\/5\/void\/$/, { ...payment, voided_at: '2026-11-20T10:00:00+01:00' }],
    ])
    wrap(<CustomerAccountPanel customer={customer} user={admin} onChanged={vi.fn()} />)
    const cell = await screen.findByTestId('credits-account-certification-11')
    expect(cell).toHaveTextContent('Da certificare 63,00')
    expect(cell).toHaveTextContent('Manca da certificare 55,00')
    expect(screen.getByTestId('credits-account-delay-5')).toHaveTextContent('2 giorni di ritardo')
    expect(screen.getByTestId('credits-account-vat-note')).toHaveTextContent('IVA inclusa')
    expect(screen.getByTestId('credits-terms-vat-regime')).toHaveValue('agri_special')

    fireEvent.click(screen.getByTestId('credits-account-void-5'))
    const modal = await screen.findByTestId('credits-void-modal')
    fireEvent.click(within(modal).getByLabelText('Errore di inserimento'))
    fireEvent.change(within(modal).getByTestId('credits-void-reason'), { target: { value: 'Registrato due volte' } })
    fireEvent.click(within(modal).getByTestId('credits-void-confirm'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ method: 'POST', path: '/payments/5/void/', body: { void_kind: 'entry_error', reason: 'Registrato due volte' } })
  })
})

describe('CreditsPolicyPanel (C1, C2)', () => {
  const policy = {
    payment_terms_b2b_days: 30, payment_terms_private_days: 0, member_due_rule: 'campaign_end', member_payment_terms_days: null,
    pickup_open_balance_policy: 'warn', cash_split_window_days: 7, payment_document_policy: 'require', reconciliation_close_roles: 'admins',
    reconciliation_item_policies: { MILLING_NOT_CERTIFIED: 'warn' }, reconciliation_reminder_days: 3, document_unmatched_grace_days: 7,
    price_list_vat_mode: 'included', milling_certification_grace_days: 1, item_codes: ['MILLING_NOT_CERTIFIED'],
    default_vat_rate: { value: '4.00', valid_from: '1973-01-01', source_title: 'DPR 633/72 art. 16 c. 3', source_url: '' }, updated_at: null,
  }

  it('shows the VAT mode with the default rate and saves the changed fields only', async () => {
    const writes = server([
      [/^GET \/admin-policy\/credits\//, policy],
      [/^PATCH \/admin-policy\/credits\//, { ...policy, price_list_vat_mode: 'excluded', milling_certification_grace_days: 0 }],
    ])
    const onSaved = vi.fn()
    wrap(<CreditsPolicyPanel user={admin} onSaved={onSaved} />)
    expect(await screen.findByTestId('policy-credits-default-vat-rate')).toHaveTextContent('Aliquota predefinita 4%')
    expect(screen.getByTestId('policy-recon-item-MILLING_NOT_CERTIFIED')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('policy-credits-vat-mode'), { target: { value: 'excluded' } })
    fireEvent.change(screen.getByTestId('policy-recon-certification-grace'), { target: { value: '0' } })
    fireEvent.click(screen.getByTestId('policy-credits-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(writes[0].body).toEqual({ price_list_vat_mode: 'excluded', milling_certification_grace_days: 0 })
  })
})

describe('FiscalDocumentsTab (C3, C4)', () => {
  const other = {
    id: 9, kind: 'other', other_kind: 'other', number: 'ALT-1', rt_serial: '', issued_on: '2026-11-18', amount: '18.00', voided: false,
    needs_confirmation: true, confirmed_at: null, certifies: false, customer_id: 7, customer, source: 'manual', external_id: '',
    notes: 'Ricevuta di un ente', created_at: null, voided_at: null, void_reason: '', void_kind: '', corrective_number: '', corrective_date: null,
    confirmed_by: null, paid_amount: '18.00', linked_amount: '0.00', payments_count: 1, links_count: 0,
  }
  const voided = { ...other, id: 10, kind: 'commercial', other_kind: '', number: '0012-0002', needs_confirmation: false, voided: true,
    void_kind: 'fiscal_cancellation', corrective_number: 'RESO-1', corrective_date: '2026-11-19' }

  it('shows the "other" documents to confirm and lets the administrator confirm one', async () => {
    const writes = server([
      [/^GET \/fiscal-documents\/\?/, { count: 2, results: [other, voided] }],
      [/^POST \/fiscal-documents\/9\/confirm\/$/, { ...other, confirmed_at: '2026-11-20T10:00:00+01:00', certifies: true }],
    ])
    wrap(<FiscalDocumentsTab user={admin} />)
    const row = await screen.findByTestId('fiscal-row-9')
    expect(within(row).getByTestId('fiscal-badge-to-confirm')).toHaveTextContent('Da confermare')
    expect(row).toHaveTextContent('Altro documento · Altro')
    expect(within(screen.getByTestId('fiscal-row-10')).getByTestId('fiscal-badge-voided')).toHaveTextContent('Annullamento fiscale RESO-1')
    fireEvent.click(within(row).getByTestId('fiscal-confirm'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/fiscal-documents/9/confirm/' })
  })

  it('voids a counter sale\'s document here only as an entry error; its fiscal cancellation goes to the counter', async () => {
    // the sale is voided (no confirmed sale counts it): still the counter's, as the server says with retail_sale_id
    const counter = { ...other, id: 11, kind: 'commercial', other_kind: '', number: '0012-0040', rt_serial: 'RT1', needs_confirmation: false,
      certifies: true, retail_sales_count: 0, retail_sales_amount: '0.00', retail_sale_id: 31, issued_on: '2026-11-19', sold_on: '2026-11-18' }
    server([[/^GET \/fiscal-documents\/\?/, { count: 2, results: [counter, { ...counter, id: 12, number: '0012-0041', retail_sale_id: null, sold_on: null }] }]])
    render(
      <UiProvider env="test">
        <MemoryRouter initialEntries={['/credits']}>
          <Routes>
            <Route path="/credits" element={<FiscalDocumentsTab user={admin} />} />
            <Route path="/retail" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </UiProvider>,
    )
    const row = await screen.findByTestId('fiscal-row-11')
    // the entry error only: the printed receipt is right, the sale goes back to "To be issued"
    fireEvent.click(within(row).getByTestId('fiscal-void'))
    const modal = await screen.findByTestId('fiscal-void-modal')
    expect(within(modal).getByTestId('fiscal-void-kind-entry_error')).toBeInTheDocument()
    expect(within(modal).queryByTestId('fiscal-void-kind-fiscal_cancellation')).toBeNull()
    expect(modal).toHaveTextContent('lo scontrino stampato resta valido')
    fireEvent.click(within(modal).getByTestId('fiscal-void-cancel'))
    // another document offers both voids
    fireEvent.click(within(screen.getByTestId('fiscal-row-12')).getByTestId('fiscal-void'))
    expect(await screen.findByTestId('fiscal-void-kind-fiscal_cancellation')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('fiscal-void-cancel'))
    fireEvent.click(within(row).getByTestId('fiscal-counter-void'))
    expect(await screen.findByTestId('where')).toHaveTextContent('/retail?tab=sales&date=2026-11-18')
  })

  it('hides the confirmation from the office, and a new "other" document needs its subtype', async () => {
    const writes = server([[/^GET \/fiscal-documents\/\?/, { count: 1, results: [other] }]])
    wrap(<FiscalDocumentsTab user={office} />)
    const row = await screen.findByTestId('fiscal-row-9')
    expect(within(row).queryByTestId('fiscal-confirm')).toBeNull()
    fireEvent.click(screen.getByTestId('fiscal-new-open'))
    const flyout = await screen.findByTestId('fiscal-new')
    fireEvent.change(within(flyout).getByTestId('fiscal-kind'), { target: { value: 'other' } })
    fireEvent.change(within(flyout).getByTestId('fiscal-number'), { target: { value: 'AF-1' } })
    fireEvent.change(within(flyout).getByTestId('fiscal-amount'), { target: { value: '10' } })
    fireEvent.click(within(flyout).getByTestId('fiscal-save'))
    expect(await within(flyout).findByTestId('fiscal-error')).toHaveTextContent('sottotipo')
    expect(writes).toHaveLength(0)
  })

  it("says when the customer's credits to link could not be read, and reads them again on retry", async () => {
    let reads = 0
    server([
      [/^GET \/fiscal-documents\/\?/, { count: 1, results: [other] }],
      [/^GET \/customers\/\?search=/, { count: 1, results: [customer] }],
      [/^GET \/customers\/7\/account\//, () => {
        reads += 1
        return reads === 1 ? [{ detail: 'Database non raggiungibile.' }, 500] : account
      }],
    ])
    wrap(<FiscalDocumentsTab user={office} />)
    await screen.findByTestId('fiscal-row-9')
    fireEvent.click(screen.getByTestId('fiscal-new-open'))
    const flyout = await screen.findByTestId('fiscal-new')
    const picker = within(flyout).getByTestId('fiscal-customer')
    fireEvent.click(picker)
    typeInto(picker, 'F2REC')
    fireEvent.click(await screen.findByRole('option', { name: 'F2REC01 - Fase Collaudo R' }))
    const failure = await within(flyout).findByTestId('fiscal-link-credit-error')
    expect(failure).toHaveTextContent('Impossibile caricare i crediti del cliente.')
    expect(failure).toHaveTextContent('Database non raggiungibile.')
    expect(within(flyout).queryByTestId('fiscal-link-credit')).toBeNull()
    fireEvent.click(within(failure).getByTestId('fiscal-link-credit-error-retry'))
    expect(await within(flyout).findByTestId('fiscal-link-credit-11')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('fiscal-link-credit-error')).toBeNull()
  })
})

describe('ReconciliationPage (C1, C3, C5, C6)', () => {
  const partita = {
    ticket_id: 3, queue_number: 41, campaign: { id: 1, label: '2026/27' }, customer, status: 'collected', completed_at: '2026-11-18T10:00:00+01:00',
    milling_date: '2026-11-18', olives_kg: '275.00', oil_kg: '37.79', oil_corrected: false, sian: { available: false }, credit_id: 11,
    credit_status: 'open', amount_due: '8.00', amount_estimated: false, paid: '8.00', certified: '8.00', amount_to_certify: '63.00',
    oil_value: '55.00', certification_missing: '55.00', certification_delay_days: 2, prices_include_vat: true, vat_included: true,
    items: [{ id: 31, code: 'MILLING_NOT_CERTIFIED', severity: 'warning' }],
  }
  const milling = {
    id: 31, code: 'MILLING_NOT_CERTIFIED', status: 'open', severity: 'warning', subject_key: 'ticket:3', campaign: { id: 1, label: '2026/27' },
    customer, ticket: { id: 3, queue_number: 41 }, payment: null, document: null,
    details: { ticket_id: 3, amount_to_certify: '63.00', oil_value: '55.00', certified: '8.00', missing: '55.00' },
    detected_at: '2026-11-19T10:00:00+01:00', age_days: 1, resolved_at: null, closed_at: null, closed_by: null, close_reason: '',
    actions: ['link_partita_document'],
  }
  const pos = {
    ...milling, id: 32, code: 'PAYMENT_WITHOUT_DOCUMENT', severity: 'high', subject_key: 'payment:5', ticket: null,
    payment: { id: 5, received_on: '2026-11-18', amount: '18.00', method: 'pos', voided: false, fiscal_document_id: 9 },
    details: { payment_id: 5, amount: '18.00', method: 'pos', cause: 'document_unconfirmed' }, actions: ['confirm_document', 'void_payment'],
  }

  it('shows the amount to certify, the molenda, the delay and the gross note per partita', async () => {
    server([[/^GET \/reconciliation\/partite\//, { count: 1, page: 1, page_size: 25, results: [partita], sian_available: false, campaign: { id: 1, label: '2026/27' }, campaigns: [] }]])
    wrap(<ReconciliationPage user={office} />)
    const row = await screen.findByTestId('recon-partita-row-3')
    // hidden by default: the column chooser shows them
    expect(within(row).queryByTestId('recon-cell-to-certify')).toBeNull()
    fireEvent.click(within(screen.getByTestId('recon-partite-table')).getByTestId('data-table-columns'))
    fireEvent.click(screen.getByTestId('data-table-column-amount_to_certify'))
    fireEvent.click(screen.getByTestId('data-table-column-certification_delay_days'))
    expect(within(row).getByTestId('recon-cell-to-certify')).toHaveTextContent('63,00')
    expect(within(row).getByTestId('recon-cell-oil-value')).toHaveTextContent('55,00')
    expect(within(row).getByTestId('recon-cell-certified')).toHaveTextContent('manca 55,00')
    expect(within(row).getByTestId('recon-cell-delay')).toHaveTextContent('2 gg')
    expect(within(row).getByTestId('recon-item-badge-MILLING_NOT_CERTIFIED')).toHaveTextContent('Molitura non certificata')
    expect(screen.getByTestId('recon-vat-note')).toHaveTextContent('IVA inclusa')
  })

  it('opens the partita document from MILLING_NOT_CERTIFIED and confirms an "other" document', async () => {
    const writes = server([
      [/^GET \/reconciliation\/items\//, { count: 2, page: 1, page_size: 25, results: [milling, pos], sian_available: false, can_close: false }],
      [/^GET \/fiscal-documents\//, { count: 0, results: [] }],
      [/^POST \/fiscal-documents\/9\/confirm\/$/, { id: 9 }],
    ])
    render(<UiProvider env="test"><MemoryRouter initialEntries={['/reconciliation?tab=items']}><ReconciliationPage user={admin} /></MemoryRouter></UiProvider>)
    const posRow = await screen.findByTestId('recon-item-row-32')
    expect(within(posRow).getByTestId('recon-severity-32')).toHaveAttribute('data-severity', 'high')
    expect(posRow).toHaveTextContent('documento "altro" da confermare')
    const millingRow = screen.getByTestId('recon-item-row-31')
    expect(millingRow).toHaveTextContent('manca 55,00')

    fireEvent.click(within(millingRow).getByTestId('recon-action-link_partita_document'))
    const flyout = await screen.findByTestId('recon-partita-document-flyout')
    expect(within(flyout).getByTestId('recon-partita-link-amount')).toHaveValue('55,00')
    fireEvent.click(within(flyout).getByTestId('recon-partita-cancel'))

    fireEvent.click(within(posRow).getByTestId('recon-action-confirm_document'))
    const confirm = await screen.findByTestId('confirmModalConfirmButton')
    expect(confirm).toHaveTextContent('Conferma documento')
    fireEvent.click(confirm)
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/fiscal-documents/9/confirm/' })
  })
})
