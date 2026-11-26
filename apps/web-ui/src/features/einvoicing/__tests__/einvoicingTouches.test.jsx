import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const toasts = []
vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import ReconciliationPage from '../../../pages/ReconciliationPage'
import FiscalDocumentsTab from '../../credits/FiscalDocumentsTab'
import { RECON_CODES, errorText } from '../../credits/creditsApi'
import { errorText as byproductErrorText } from '../../byproducts/byproductsApi'
import { ApiError } from '../../../lib/api'

// WG-F outside its own page (docs/specs/parere-ondata-g.md §3.6, §3.9): an e-invoice of the SdI
// among the fiscal documents is voided by its credit note, never by hand
// (einvoice_credit_note_required); a credit note, a self-invoice, an RT void or return are not
// linkable (document_not_linkable); the reconciliation's RT_POS_MISMATCH names the RT's electronic
// part against the POS payments and opens the document.
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const admin = { role: 'admin' }
const customer = { id: 7, customer_number: 'F2REC01', full_name: 'Fase Collaudo R' }

function Location() {
  const location = useLocation()
  return <span data-test-subj="location">{`${location.pathname}${location.search}`}</span>
}
const wrap = (node, path = '/') => render(
  <EuiProvider colorMode="light">
    <MemoryRouter initialEntries={[path]}><Routes><Route path="*" element={<>{node}<Location /></>} /></Routes></MemoryRouter>
  </EuiProvider>,
)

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

const document = (fields) => ({
  id: 9, kind: 'invoice', other_kind: '', number: 'A/1', rt_serial: '', issued_on: '2026-11-25', amount: '104.00', voided: false,
  needs_confirmation: false, confirmed_at: null, certifies: true, customer_id: 7, customer, source: 'manual', external_id: '', notes: '',
  created_at: '2026-11-25T10:00:00+01:00', voided_at: null, void_reason: '', void_kind: '', corrective_number: '', corrective_date: null,
  confirmed_by: null, paid_amount: '0.00', sales_amount: '0.00', linked_amount: '104.00', payments_count: 0, sales_count: 0, links_count: 1,
  ...fields,
})

describe('the fiscal documents and the e-invoices', () => {
  it('send an e-invoice of the SdI to its credit note instead of voiding it', async () => {
    const writes = server([[/^GET \/fiscal-documents\/\?/, { count: 2, results: [document({ source: 'sdi' }), document({ id: 10, number: 'M-1' })] }]])
    wrap(<FiscalDocumentsTab user={admin} />, '/credits?tab=documents')
    const sdi = await screen.findByTestId('fiscal-row-9')
    expect(within(sdi).getByTestId('fiscal-badge-sdi')).toHaveTextContent('SdI')
    expect(within(sdi).queryByTestId('fiscal-void')).toBeNull()
    expect(within(screen.getByTestId('fiscal-row-10')).getByTestId('fiscal-void')).toBeInTheDocument()
    fireEvent.click(within(sdi).getByTestId('fiscal-einvoice-credit-note'))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/einvoices?tab=issued'))
    expect(writes).toEqual([])
  })

  it('translate the two refusals of wave G in the credits and the by-products', () => {
    const credit = new ApiError('x', 409, { detail: '', code: 'einvoice_credit_note_required', document_id: 9 })
    expect(errorText(credit, 'credits.fiscal.void_failed')).toBe('Una fattura elettronica si annulla con una nota di credito (TD04), dalle fatture elettroniche.')
    const link = new ApiError('x', 409, { detail: '', code: 'document_not_linkable', document_id: 9 })
    expect(errorText(link, 'credits.fiscal.save_failed')).toContain('non certifica incassi, partite né vendite')
    expect(byproductErrorText(link, 'byproducts.sales.save_failed')).toContain('non certifica incassi, partite né vendite')
  })
})

describe('RT_POS_MISMATCH in the reconciliation', () => {
  const item = {
    id: 40, code: 'RT_POS_MISMATCH', status: 'open', severity: 'high', subject_key: 'document:9', campaign: { id: 1, label: '2026/27' }, customer,
    ticket: null, payment: null, sale: null, vegetation_water_container: null,
    document: { id: 9, kind: 'commercial', number: '0012-0034', issued_on: '2026-11-25', amount: '50.00', voided: false },
    details: { document_id: 9, amount_electronic: '20.00', pos_payments: '15.00', difference: '5.00' },
    detected_at: '2026-11-25T10:00:00+01:00', age_days: 0, resolved_at: null, closed_at: null, closed_by: null, close_reason: '',
    actions: ['open_document', 'close'],
  }

  it('names the electronic part and the POS payments, and opens the document with its payments', async () => {
    expect(RECON_CODES).toContain('RT_POS_MISMATCH')
    server([
      [/^GET \/reconciliation\/items\//, { count: 1, page: 1, page_size: 25, results: [item], sian_available: false, can_close: true }],
      [/^GET \/fiscal-documents\/9\//, document({ kind: 'commercial', number: '0012-0034', amount: '50.00', paid_amount: '15.00', linked_amount: '0.00',
        payments: [{ id: 5, received_on: '2026-11-25', amount: '15.00', method: 'pos', voided: false }], sales: [], credits: [] })],
    ])
    wrap(<ReconciliationPage user={admin} />, '/reconciliation?tab=items')
    const row = await screen.findByTestId('recon-item-row-40')
    expect(within(row).getByTestId('recon-severity-40')).toHaveTextContent('Pagamento elettronico RT diverso dal POS')
    expect(within(row).getByTestId('recon-severity-40')).toHaveAttribute('data-severity', 'high')
    expect(row).toHaveTextContent('elettronico 20,00 €, POS 15,00 € (differenza 5,00 €)')
    expect(within(row).getByTestId('recon-close')).toBeInTheDocument()
    fireEvent.click(within(row).getByTestId('recon-action-open_document'))
    const flyout = await screen.findByTestId('recon-document-flyout')
    expect(await within(flyout).findByText(/POS · 15,00/)).toBeInTheDocument()
  })

  it('says when the document cannot be read, never an empty document', async () => {
    server([
      [/^GET \/reconciliation\/items\//, { count: 1, page: 1, page_size: 25, results: [item], sian_available: false, can_close: true }],
      [/^GET \/fiscal-documents\/9\//, [{ detail: 'Errore.' }, 500]],
    ])
    wrap(<ReconciliationPage user={admin} />, '/reconciliation?tab=items')
    fireEvent.click(within(await screen.findByTestId('recon-item-row-40')).getByTestId('recon-action-open_document'))
    expect(await screen.findByTestId('recon-document-error')).toBeInTheDocument()
  })
})
