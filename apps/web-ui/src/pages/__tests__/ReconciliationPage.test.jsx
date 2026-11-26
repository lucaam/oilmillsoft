import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

import ReconciliationPage from '../ReconciliationPage'

// The reconciliation (amministrazione-sian-pacchetti.md §5.5): the partite with olives, oil, the
// SIAN column unavailable until wave F, due, paid and certified; the open items with the actions
// the server allows and "Chiudi" only for can(user, 'reconciliation.close').
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const row = { ticket_id: 3, queue_number: 41, campaign: { id: 1, label: '2026/27' }, customer: { id: 7, customer_number: 'F2REC01', full_name: 'Fase Collaudo A' },
  status: 'collected', completed_at: '2026-11-18T10:00:00+01:00', milling_date: '2026-11-18', olives_kg: '1523.46', oil_kg: '150.00', oil_corrected: true,
  sian: { available: false }, credit_id: 11, credit_status: 'open', amount_due: '228.52', amount_estimated: true, paid: '128.52', certified: '100.00',
  items: [{ id: 21, code: 'PAYMENT_WITHOUT_DOCUMENT', severity: 'warning' }] }
const item = (actions) => ({ id: 21, code: 'PAYMENT_WITHOUT_DOCUMENT', status: 'open', severity: 'warning', subject_key: 'payment:5',
  campaign: { id: 1, label: '2026/27' }, customer: { id: 7, customer_number: 'F2REC01', full_name: 'Fase Collaudo A' }, ticket: null,
  payment: { id: 5, received_on: '2026-11-18', amount: '28.52', method: 'cash', voided: false }, document: null, details: {},
  detected_at: '2026-11-18T10:00:00+01:00', age_days: 1, resolved_at: null, closed_at: null, closed_by: null, close_reason: '', actions })

function server(actions) {
  const writes = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    if ((init.method || 'GET') !== 'GET') {
      writes.push({ path, body: JSON.parse(init.body || '{}'), key: init.headers?.['Idempotency-Key'] ?? null })
      return response({ ...item([]), status: 'closed' })
    }
    if (path.startsWith('/reconciliation/partite/')) {
      return response({ count: 1, page: 1, page_size: 25, results: [row], sian_available: false, campaign: { id: 1, label: '2026/27' }, campaigns: [{ id: 1, label: '2026/27' }] })
    }
    if (path.startsWith('/reconciliation/items/')) return response({ count: 1, page: 1, page_size: 25, results: [item(actions)], sian_available: false })
    return response({}, 404)
  }))
  return writes
}

const page = (user, entry = '/reconciliation') => render(
  <EuiProvider colorMode="light"><MemoryRouter initialEntries={[entry]}><ReconciliationPage user={user} /></MemoryRouter></EuiProvider>,
)

describe('ReconciliationPage', () => {
  it('shows a partita with oil, due, paid, certified, its items and the SIAN as unavailable', async () => {
    server([])
    page({ role: 'office' })
    const tableRow = await screen.findByTestId('recon-partita-row-3')
    expect(within(tableRow).getByTestId('recon-cell-due')).toHaveTextContent('228,52')
    expect(within(tableRow).getByTestId('recon-cell-paid')).toHaveTextContent('128,52')
    expect(within(tableRow).getByTestId('recon-cell-certified')).toHaveTextContent('100,00')
    expect(within(tableRow).getByTestId('recon-badge-corrected')).toBeInTheDocument()
    expect(within(tableRow).getByTestId('recon-sian-unavailable')).toBeInTheDocument()
    expect(within(tableRow).getByTestId('recon-item-badge-PAYMENT_WITHOUT_DOCUMENT')).toHaveTextContent('Incasso senza documento')
  })

  it('hides "Chiudi" from the office under the policy admins', async () => {
    server(['link_document', 'create_document'])
    page({ role: 'office', policy_roles: { reconciliation_close_roles: 'admins' } }, '/reconciliation?tab=items')
    const itemRow = await screen.findByTestId('recon-item-row-21')
    expect(within(itemRow).getByTestId('recon-action-link_document')).toBeInTheDocument()
    expect(within(itemRow).queryByTestId('recon-close')).toBeNull()
    expect(screen.queryByTestId('recon-scan')).toBeNull()
  })

  it('opens the e-invoice a document is, and shows only the actions the server allows on it', async () => {
    // wave G: an SdI document keeps the partite it bills and is voided by its credit note, so the
    // server lists neither link_credit nor void_document; the e-invoice opens from the row
    const sdi = { ...item(['link_payment', 'close']), code: 'DOCUMENT_UNMATCHED', subject_key: 'document:40', payment: null,
      document: { id: 40, kind: 'invoice', number: 'A/1', issued_on: '2026-11-18', amount: '104.00', voided: false, source: 'sdi', linkable: true, einvoice_id: 9 },
      details: { cause: 'no_match' } }
    const manual = { ...sdi, id: 22, subject_key: 'document:41', actions: ['link_credit', 'link_payment', 'void_document', 'close'],
      document: { ...sdi.document, id: 41, number: 'FT-7', source: 'manual', einvoice_id: null } }
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const path = String(url).replace(/^.*\/api\/v1/, '')
      if (path.startsWith('/reconciliation/items/')) return response({ count: 2, page: 1, page_size: 25, results: [sdi, manual], sian_available: false })
      return response({}, 404)
    }))
    page({ role: 'admin' }, '/reconciliation?tab=items')
    const sdiRow = await screen.findByTestId('recon-item-row-21')
    const link = within(sdiRow).getByTestId('recon-item-einvoice-21')
    expect(link).toHaveTextContent('Apri la fattura elettronica')
    expect(link).toHaveAttribute('href', '/einvoices?tab=all&einvoice=9')
    expect(within(sdiRow).getByTestId('recon-action-link_payment')).toBeInTheDocument()
    expect(within(sdiRow).queryByTestId('recon-action-link_credit')).toBeNull()
    expect(within(sdiRow).queryByTestId('recon-action-void_document')).toBeNull()
    // a manual document: no e-invoice, every action the server lists
    const manualRow = screen.getByTestId('recon-item-row-22')
    expect(within(manualRow).queryByTestId('recon-item-einvoice-22')).toBeNull()
    expect(['link_credit', 'link_payment', 'void_document'].map((name) => Boolean(within(manualRow).queryByTestId(`recon-action-${name}`))))
      .toEqual([true, true, true])
  })

  it('lets an administrator close an item with a reason of at least 10 characters', async () => {
    const writes = server(['link_document', 'create_document', 'void_payment', 'close'])
    page({ role: 'admin' }, '/reconciliation?tab=items')
    fireEvent.click(await screen.findByTestId('recon-close'))
    fireEvent.change(screen.getByTestId('recon-close-reason'), { target: { value: 'breve' } })
    fireEvent.click(screen.getByTestId('recon-close-confirm'))
    expect(await screen.findByTestId('recon-close-error')).toBeInTheDocument()
    expect(writes).toEqual([])
    fireEvent.change(screen.getByTestId('recon-close-reason'), { target: { value: 'Scontrino emesso a mano, verificato' } })
    fireEvent.click(screen.getByTestId('recon-close-confirm'))
    await waitFor(() => expect(writes).toEqual([{ path: '/reconciliation/items/21/close/', body: { reason: 'Scontrino emesso a mano, verificato' }, key: expect.stringMatching(/^[0-9a-f-]{36}$/) }]))
    expect(screen.getByTestId('recon-scan')).toBeInTheDocument()
  })
})
