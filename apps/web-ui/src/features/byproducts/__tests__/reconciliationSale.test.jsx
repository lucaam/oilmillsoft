import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import ReconciliationPage from '../../../pages/ReconciliationPage'
import { renderUi } from '../../../test/renderUi'

// In the reconciliation an open item SALE_WITHOUT_DOCUMENT names its by-product sale, and
// "Collega documento" links the document to the sale (POST /byproducts/sales/{id}/fiscal-document/),
// never to a payment.
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const item = {
  id: 31, code: 'SALE_WITHOUT_DOCUMENT', status: 'open', severity: 'warning', subject_key: 'sale:21',
  campaign: { id: 1, label: '2026/27' }, customer: null, ticket: null, payment: null, document: null,
  sale: { id: 21, sold_on: '2026-11-25', amount: '40.00', method: 'cash', voided: false, fiscal_document_id: null },
  details: { sale_id: 21, amount: '40.00', method: 'cash', cause: 'no_document' }, detected_at: '2026-11-25T10:00:00+01:00', age_days: 0,
  resolved_at: null, closed_at: null, closed_by: null, close_reason: '', actions: ['link_document'],
}

// a document of 40,00 paid by a sale of 40,00 and a payment of 27,00 (a voided sale does not
// count): the fiscal-documents detail of views/credits
const sharedDocument = {
  id: 9, kind: 'commercial', other_kind: '', number: '0012-0041', rt_serial: '', issued_on: '2026-11-25', amount: '40.00',
  voided: false, needs_confirmation: false, confirmed_at: null, certifies: true, customer_id: null, customer: null,
  paid_amount: '67.00', sales_amount: '40.00', linked_amount: '0.00', payments_count: 1, sales_count: 1, links_count: 0,
  payments: [{ id: 4, received_on: '2026-11-25', amount: '27.00', method: 'pos', voided: false }],
  sales: [{ id: 20, sold_on: '2026-11-24', amount: '40.00', method: 'cash', voided: true },
    { id: 21, sold_on: '2026-11-25', amount: '40.00', method: 'cash', voided: false }],
  credits: [],
}
const documentItem = (code, details, actions) => ({
  ...item, id: 32, code, subject_key: 'document:9', sale: null, details: { document_id: 9, amount: '40.00', ...details }, actions,
  document: { id: 9, kind: 'commercial', other_kind: '', number: '0012-0041', rt_serial: '', issued_on: '2026-11-25', amount: '40.00',
    voided: false, needs_confirmation: false, confirmed_at: null, certifies: true },
})

function server(items = [item]) {
  const writes = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    if ((init.method || 'GET') !== 'GET') {
      writes.push({ path, body: JSON.parse(init.body || '{}') })
      return response({ id: 21, has_document: true })
    }
    if (path.startsWith('/reconciliation/items/')) return response({ count: items.length, page: 1, page_size: 25, results: items, sian_available: false })
    if (path.startsWith('/fiscal-documents/9/')) return response(sharedDocument)
    if (path.startsWith('/reconciliation/partite/')) {
      return response({ count: 0, page: 1, page_size: 25, results: [], sian_available: false, campaign: { id: 1, label: '2026/27' }, campaigns: [] })
    }
    return response({}, 404)
  }))
  return writes
}

afterEach(() => vi.unstubAllGlobals())

describe('ReconciliationPage, a by-product sale without its document', () => {
  it('shows the sale and links its document to the sale', async () => {
    const writes = server()
    renderUi(<ReconciliationPage user={{ role: 'office' }} />, { route: '/reconciliation?tab=items' })
    const row = await screen.findByTestId('recon-item-row-31')
    expect(row).toHaveTextContent('Vendita senza documento')
    expect(row).toHaveTextContent('Vendita di sottoprodotti del 25/11/26')
    expect(row).toHaveTextContent('40,00')
    fireEvent.click(within(row).getByTestId('recon-action-link_document'))
    const flyout = await screen.findByTestId('byprod-sale-document-flyout')
    // the drawer of the sale's document, never the one that links a document to a payment
    expect(screen.getByRole('dialog', { name: 'Documento fiscale della vendita' })).toBe(flyout)
    expect(screen.queryByRole('dialog', { name: 'Collega documento fiscale' })).toBeNull()
    expect(within(flyout).getByLabelText('Fattura')).toBeDisabled() // a passer-by
    fireEvent.click(within(flyout).getByLabelText('Documento commerciale'))
    fireEvent.change(within(flyout).getByTestId('payment-document-number'), { target: { value: '0012-0040' } })
    fireEvent.click(within(flyout).getByTestId('byprod-sale-document-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ path: '/byproducts/sales/21/fiscal-document/', body: { fiscal_document: { kind: 'commercial', number: '0012-0040' } } })
  })
})

describe('ReconciliationPage, the document of a by-product sale', () => {
  const open = () => renderUi(<ReconciliationPage user={{ role: 'office' }} />, { route: '/reconciliation?tab=items' })

  it('says why a document is unmatched: left with voided sales only', async () => {
    server([documentItem('DOCUMENT_UNMATCHED', { cause: 'voided_sales' }, ['link_credit', 'link_payment'])])
    open()
    const row = await screen.findByTestId('recon-item-row-32')
    expect(row).toHaveTextContent('Documento senza riscontro')
    expect(row).toHaveTextContent('0012-0041')
    expect(row).toHaveTextContent('resta solo con vendite stornate')
  })

  it('lists the sales the document pays, which count in its paid amount', async () => {
    server([documentItem('DOCUMENT_AMOUNT_MISMATCH', { paid: '67.00', difference: '27.00' }, ['open_document'])])
    open()
    fireEvent.click(within(await screen.findByTestId('recon-item-row-32')).getByTestId('recon-action-open_document'))
    const flyout = await screen.findByTestId('recon-document-flyout')
    await waitFor(() => expect(flyout).toHaveTextContent('incassi collegati 67,00'))
    const sales = within(flyout).getByTestId('recon-document-sales')
    expect(sales.querySelectorAll('li')).toHaveLength(2)
    expect(sales).toHaveTextContent(/25\/11\/26 · Contanti · 40,00\s€/)
    expect(sales).toHaveTextContent(/24\/11\/26 · Contanti · 40,00\s€ \(stornato\)/)
  })
})

describe('ReconciliationPage, the vegetation water stored too long', () => {
  it('names the item by the limit of the rules, never a fixed number of days', async () => {
    server([{
      ...item, id: 33, code: 'AV_STORAGE_OVER_30_DAYS', severity: 'high', subject_key: 'container:2', sale: null, vegetation_water_container: { id: 2, code: 'V1' },
      details: { container_id: 2, age_days: 46, storage_max_days: 45 }, actions: ['open_vegetation_water'],
    }])
    renderUi(<ReconciliationPage user={{ role: 'office' }} />, { route: '/reconciliation?tab=items' })
    const row = await screen.findByTestId('recon-item-row-33')
    expect(row).toHaveTextContent('Acque stoccate oltre il limite')
    expect(row).toHaveTextContent('Contenitore V1 · 46 giorni')
    expect(row).not.toHaveTextContent('30 giorni')
  })
})
