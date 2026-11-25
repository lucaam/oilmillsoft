import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

import ReconciliationPage from '../../../pages/ReconciliationPage'

// ADM-6 in the reconciliation (amministrazione-sian-pacchetti.md §10.3): an open item
// SALE_WITHOUT_DOCUMENT names its by-product sale, and "Collega documento" links the document to
// the sale (POST /byproducts/sales/{id}/fiscal-document/), never to a payment.
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const item = {
  id: 31, code: 'SALE_WITHOUT_DOCUMENT', status: 'open', severity: 'warning', subject_key: 'sale:21',
  campaign: { id: 1, label: '2026/27' }, customer: null, ticket: null, payment: null, document: null,
  sale: { id: 21, sold_on: '2026-11-25', amount: '40.00', method: 'cash', voided: false, fiscal_document_id: null },
  details: { sale_id: 21, amount: '40.00', method: 'cash', cause: 'no_document' }, detected_at: '2026-11-25T10:00:00+01:00', age_days: 0,
  resolved_at: null, closed_at: null, closed_by: null, close_reason: '', actions: ['link_document'],
}

function server() {
  const writes = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    if ((init.method || 'GET') !== 'GET') {
      writes.push({ path, body: JSON.parse(init.body || '{}') })
      return response({ id: 21, has_document: true })
    }
    if (path.startsWith('/reconciliation/items/')) return response({ count: 1, page: 1, page_size: 25, results: [item], sian_available: false })
    if (path.startsWith('/reconciliation/partite/')) {
      return response({ count: 0, page: 1, page_size: 25, results: [], sian_available: false, campaign: { id: 1, label: '2026/27' }, campaigns: [] })
    }
    return response({}, 404)
  }))
  return writes
}

afterEach(() => vi.unstubAllGlobals())

describe('ReconciliationPage, a by-product sale without its document', { timeout: 20_000 }, () => {
  it('shows the sale and links its document to the sale', async () => {
    const writes = server()
    render(<EuiProvider colorMode="light"><MemoryRouter initialEntries={['/reconciliation?tab=items']}><ReconciliationPage user={{ role: 'office' }} /></MemoryRouter></EuiProvider>)
    const row = await screen.findByTestId('recon-item-row-31')
    expect(row).toHaveTextContent('Vendita senza documento')
    expect(row).toHaveTextContent('Vendita di sottoprodotti del 2026-11-25')
    expect(row).toHaveTextContent('40,00')
    fireEvent.click(within(row).getByTestId('recon-action-link_document'))
    const flyout = await screen.findByTestId('byprod-sale-document-flyout')
    expect(within(flyout).getByLabelText('Fattura')).toBeDisabled() // a passer-by
    fireEvent.click(within(flyout).getByLabelText('Documento commerciale'))
    fireEvent.change(within(flyout).getByTestId('payment-document-number'), { target: { value: '0012-0040' } })
    fireEvent.click(within(flyout).getByTestId('byprod-sale-document-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ path: '/byproducts/sales/21/fiscal-document/', body: { fiscal_document: { kind: 'commercial', number: '0012-0040' } } })
    expect(screen.queryByTestId('payment-link-flyout')).toBeNull()
  })
})
