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
import PartitaDocumentFlyout from '../../credits/PartitaDocumentFlyout'
import DeliveryButton from '../../molenda/DeliveryButton'
import ChargesButton from '../../pricing/ChargesButton'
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

  it('read the cash register\'s kind and split, whether a document is linkable and the e-invoice it is from the list (wave G)', async () => {
    const writes = server([[/^GET \/fiscal-documents\/\?/, { count: 3, results: [
      document({ source: 'sdi', linkable: true, einvoice_id: 5, rt_document_kind: '', amount_cash: null, amount_electronic: null, amount_not_collected: null }),
      document({ id: 10, kind: 'commercial', number: '0012-0034', rt_serial: 'RT1', amount: '50.00', rt_document_kind: 'sale', linkable: true, einvoice_id: null,
        amount_cash: '30.00', amount_electronic: '20.00', amount_not_collected: '0.00' }),
      document({ id: 11, kind: 'commercial', number: '0012-0035', rt_serial: 'RT1', amount: '50.00', rt_document_kind: 'void', rt_original_id: 10, linkable: false,
        einvoice_id: null, amount_cash: '30.00', amount_electronic: '20.00', amount_not_collected: '0.00' }),
    ] }]])
    wrap(<FiscalDocumentsTab user={admin} />, '/credits?tab=documents')
    const sdi = await screen.findByTestId('fiscal-row-9')
    const sale = screen.getByTestId('fiscal-row-10')
    const voided = screen.getByTestId('fiscal-row-11')
    expect(within(sale).getByTestId('fiscal-amount-split')).toHaveTextContent('contanti 30,00 € · elettronico 20,00 € · non riscosso 0,00 €')
    expect(within(sdi).queryByTestId('fiscal-amount-split')).toBeNull()
    expect(within(voided).getByTestId('fiscal-badge-rt-void')).toHaveTextContent('Annullo')
    expect(within(voided).getByTestId('fiscal-badge-not-linkable')).toHaveTextContent('Non certifica')
    expect(within(sale).queryByTestId('fiscal-badge-not-linkable')).toBeNull()
    expect(within(sale).queryByTestId('fiscal-einvoice-open')).toBeNull()
    // the credit note opens on the e-invoice itself, and the e-invoice opens from its row
    fireEvent.click(within(sdi).getByTestId('fiscal-einvoice-credit-note'))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/einvoices?tab=issued&einvoice=5'))
    fireEvent.click(within(sdi).getByTestId('fiscal-einvoice-open'))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/einvoices?tab=all&einvoice=5'))
    expect(within(sdi).getByTestId('fiscal-einvoice-open')).toHaveAttribute('href', '/einvoices?tab=all&einvoice=5')
    expect(writes).toEqual([])
  })

  it('never offer an e-invoice of the SdI, nor a document that certifies nothing, to link a partita', async () => {
    server([[/^GET \/fiscal-documents\/\?for_customer=7/, { count: 3, results: [
      document({ id: 20, number: 'A/5', source: 'sdi', linkable: true, einvoice_id: 5 }),
      document({ id: 21, kind: 'commercial', number: '0012-0035', linkable: false, einvoice_id: null, rt_document_kind: 'void' }),
      document({ id: 22, number: 'M-7', linkable: true, einvoice_id: null }),
    ] }]])
    wrap(<PartitaDocumentFlyout ticket={{ id: 31, queue_number: 12 }} customer={customer} details={{ missing: '104.00' }} onClose={vi.fn()} />)
    const flyout = await screen.findByTestId('recon-partita-document-flyout')
    fireEvent.click(within(flyout).getByLabelText('Documento già registrato'))
    fireEvent.click(within(flyout).getByTestId('comboBoxToggleListButton'))
    expect(await screen.findByRole('option', { name: /M-7/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /A\/5/ })).toBeNull()
    expect(screen.queryByRole('option', { name: /0012-0035/ })).toBeNull()
    // and the server's refusal, should one get through, is said
    const immutable = new ApiError('x', 409, { detail: '', code: 'einvoice_links_immutable', document_id: 20 })
    expect(errorText(immutable, 'credits.partita_document.failed')).toBe('Le partite di una fattura elettronica sono quelle che fattura: si cambiano con una nota di credito e una nuova fattura.')
  })

  it('translate the two refusals of wave G in the credits and the by-products', () => {
    const credit = new ApiError('x', 409, { detail: '', code: 'einvoice_credit_note_required', document_id: 9 })
    expect(errorText(credit, 'credits.fiscal.void_failed')).toBe('Una fattura elettronica si annulla con una nota di credito (TD04), dalle fatture elettroniche.')
    const link = new ApiError('x', 409, { detail: '', code: 'document_not_linkable', document_id: 9 })
    expect(errorText(link, 'credits.fiscal.save_failed')).toContain('non certifica incassi, partite né vendite')
    expect(byproductErrorText(link, 'byproducts.sales.save_failed')).toContain('non certifica incassi, partite né vendite')
  })
})

describe('the charges an e-invoice bills (409 charges_invoiced, wave G)', () => {
  const ticket = { id: 31, queue_number: 12, status: 'collected', charges_closed_at: '2026-11-24T10:00:00+01:00', customer: { customer_number: 'C0007' } }
  const CHARGES = {
    ticket_id: 31, status: 'collected', price_list: { id: 1, name: 'Listino E2E', valid_from: '2026-07-01' },
    lines: [{ id: 40, kind: 'milling', item_id: 1, code: 'MOL', description: 'Molitura', unit: 'kg', quantity: '520.000', unit_price: '0.1923', amount: '100.00',
      is_automatic: true, minimum_applied: false, settled_in_oil: false }],
    total: '100.00', closed: true, closed_at: '2026-11-24T10:00:00+01:00', closed_by: 'e2e.office', can_add: false, available_items: [],
  }
  const invoiced = (status) => [{ detail: 'Gli addebiti sono in una fattura elettronica.', code: 'charges_invoiced', einvoice_id: 9, einvoice_status: status }, 409]

  it('the reopening names the invoice\'s state in the flyout and opens it', async () => {
    const writes = server([
      [/^GET \/queue-tickets\/31\/charges\/$/, CHARGES],
      [/^POST \/queue-tickets\/31\/charges\/reopen\/$/, invoiced('draft')],
    ])
    wrap(<ChargesButton ticket={ticket} user={admin} onChanged={vi.fn()} />, '/queue')
    fireEvent.click(screen.getByTestId('charges-open'))
    fireEvent.click(await screen.findByTestId('charges-reopen'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    const callout = await screen.findByTestId('charges-invoiced')
    expect(callout).toHaveTextContent('Gli addebiti della partita sono in una fattura elettronica (Bozza): elimina la bozza, o storna la fattura con una nota di credito, poi riprova.')
    expect(writes).toEqual([{ method: 'POST', path: '/queue-tickets/31/charges/reopen/', body: null }])
    expect(toasts.filter((toast) => toast.color === 'danger')).toEqual([]) // said in the flyout, not in a toast
    const link = within(callout).getByTestId('charges-invoiced-open')
    expect(link).toHaveAttribute('href', '/einvoices?tab=all&einvoice=9')
    fireEvent.click(link)
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/einvoices?tab=all&einvoice=9'))
    expect(screen.queryByTestId('charges-flyout')).toBeNull()
  })

  it('the delivery\'s undo says it in its toast, with the link to the invoice', async () => {
    server([[/^POST \/queue-tickets\/31\/delivery\/undo\/$/, invoiced('delivered')]])
    const settled = { ...ticket, settlement: { payment_mode: 'cash', molenda_kg: '0.000', oil_returned_kg: '45.00', amount_due_cash: '104.00', delivered_at: '2026-11-24T10:00:00+01:00' } }
    wrap(<DeliveryButton ticket={settled} user={admin} onChanged={vi.fn()} />, '/queue')
    fireEvent.click(screen.getByTestId('delivery-undo'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(toasts).toHaveLength(1))
    expect(toasts[0]).toMatchObject({ color: 'danger', title: 'Gli addebiti della partita sono in una fattura elettronica (Consegnata): elimina la bozza, o storna la fattura con una nota di credito, poi riprova.' })
    wrap(toasts[0].text, '/queue')
    expect(screen.getByTestId('delivery-undo-einvoice')).toHaveAttribute('href', '/einvoices?tab=all&einvoice=9')
    expect(screen.getByTestId('delivery-undo-einvoice')).toHaveTextContent('Apri la fattura elettronica')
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
    expect(within(flyout).queryByTestId('recon-document-einvoice')).toBeNull()
  })

  it('opens the e-invoice a document is, from its flyout', async () => {
    server([
      [/^GET \/reconciliation\/items\//, { count: 1, page: 1, page_size: 25, results: [item], sian_available: false, can_close: true }],
      [/^GET \/fiscal-documents\/9\//, document({ source: 'sdi', einvoice_id: 5, payments: [], sales: [], credits: [] })],
    ])
    wrap(<ReconciliationPage user={admin} />, '/reconciliation?tab=items')
    fireEvent.click(within(await screen.findByTestId('recon-item-row-40')).getByTestId('recon-action-open_document'))
    const link = await screen.findByTestId('recon-document-einvoice')
    expect(link).toHaveTextContent('Apri la fattura elettronica')
    fireEvent.click(link)
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/einvoices?tab=all&einvoice=5'))
    expect(screen.queryByTestId('recon-document-flyout')).toBeNull()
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
