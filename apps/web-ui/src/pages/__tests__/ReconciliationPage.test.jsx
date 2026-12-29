import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../notifications/NotificationProvider', () => import('../../test/toasts'))

import ReconciliationPage from '../ReconciliationPage'
import { renderUi } from '../../test/renderUi'
import { clearToasts, findToast } from '../../test/toasts'

// The reconciliation: the partite with olives, oil, the SIAN column (unavailable without the
// registry), due, paid and certified; the open items with the actions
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

const page = (user, entry = '/reconciliation') => renderUi(<ReconciliationPage user={user} />, { route: entry })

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
    // an SdI document keeps the partite it bills and is voided by its credit note, so the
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
    // the length is said under the reason, and nothing is sent
    expect(await screen.findByText('Da 10 a 200 caratteri.')).toBeInTheDocument()
    expect(writes).toEqual([])
    fireEvent.change(screen.getByTestId('recon-close-reason'), { target: { value: 'Scontrino emesso a mano, verificato' } })
    fireEvent.click(screen.getByTestId('recon-close-confirm'))
    await waitFor(() => expect(writes).toEqual([{ path: '/reconciliation/items/21/close/', body: { reason: 'Scontrino emesso a mano, verificato' }, key: expect.stringMatching(/^[0-9a-f-]{36}$/) }]))
    expect(screen.getByTestId('recon-scan')).toBeInTheDocument()
  })
})

afterEach(() => clearToasts())

// a fetch by "METHOD path" (regex); every read and write recorded; anything else is a 404
function routes(table) {
  const reads = []
  const writes = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method === 'GET') reads.push(path)
    else writes.push({ path, body: init.body ? JSON.parse(init.body) : null, key: init.headers?.['Idempotency-Key'] ?? null })
    for (const [pattern, answer] of table) {
      if (pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer(path) : answer
        if (value instanceof Response) return value
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  }))
  return { reads, writes }
}
const queryOf = (path) => Object.fromEntries(new URLSearchParams(path.split('?')[1]))
function Where() {
  const location = useLocation()
  return <span data-test-subj="where">{`${location.pathname}${location.search}`}</span>
}
const partite = (results = [row]) => ({ count: results.length, page: 1, page_size: 25, results, sian_available: false, campaign: { id: 1, label: '2026/27' },
  campaigns: [{ id: 1, label: '2026/27' }, { id: 2, label: '2025/26' }] })
const items = (results) => ({ count: results.length, page: 1, page_size: 25, results, sian_available: false })

describe('ReconciliationPage: the partite', () => {
  it('sends the filters to the server and exports the CSV with them', async () => {
    const { reads } = routes([
      [/^GET \/reconciliation\/partite\/export\.csv/, () => new Response('Partita;Cliente', { status: 200, headers: { 'Content-Type': 'text/csv' } })],
      [/^GET \/reconciliation\/partite\//, partite()],
    ])
    URL.createObjectURL = vi.fn(() => 'blob:csv')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    page({ role: 'office' })
    await screen.findByTestId('recon-partita-row-3')
    expect(queryOf(reads[0])).toEqual({ page: '1', page_size: '25' })
    fireEvent.change(screen.getByTestId('recon-filter-campaign'), { target: { value: '2' } })
    fireEvent.click(screen.getByTestId('recon-filter-with-items'))
    fireEvent.change(screen.getByTestId('recon-filter-partite-code'), { target: { value: 'MILLING_NOT_CERTIFIED' } })
    fireEvent.change(screen.getByTestId('recon-filter-search'), { target: { value: 'F2REC01' } })
    await waitFor(() => expect(queryOf(reads.filter((path) => !path.includes('export')).at(-1))).toEqual({
      campaign: '2', with_items: '1', code: 'MILLING_NOT_CERTIFIED', q: 'F2REC01', page: '1', page_size: '25',
    }))
    fireEvent.click(screen.getByTestId('recon-export'))
    await waitFor(() => expect(click).toHaveBeenCalled())
    expect(reads.find((path) => path.includes('export.csv'))).toBe('/reconciliation/partite/export.csv?campaign=2&with_items=1&code=MILLING_NOT_CERTIFIED&q=F2REC01')
  })

  it('says a failed read is a failure', async () => {
    routes([[/^GET \/reconciliation\/partite\//, [{ detail: 'Errore interno' }, 500]]])
    page({ role: 'office' })
    expect(await screen.findByTestId('recon-partite-error')).toBeInTheDocument()
    expect(screen.queryByTestId('recon-partita-row-3')).toBeNull()
  })

  it('switches to the open items and back', async () => {
    const { reads } = routes([
      [/^GET \/reconciliation\/partite\//, partite()],
      [/^GET \/reconciliation\/items\//, items([item(['link_document'])])],
    ])
    page({ role: 'office' })
    await screen.findByTestId('recon-partita-row-3')
    fireEvent.click(screen.getByTestId('recon-tab-items'))
    expect(await screen.findByTestId('recon-item-row-21')).toHaveTextContent('Fase Collaudo A')
    expect(queryOf(reads.at(-1))).toEqual({ status: 'open', page: '1', page_size: '25' })
    fireEvent.click(screen.getByTestId('recon-tab-partite'))
    expect(await screen.findByTestId('recon-partita-row-3')).toBeInTheDocument()
  })
})

describe('ReconciliationPage: the open items', () => {
  it('sends the filters to the server and rescans for the administrators', async () => {
    const { reads, writes } = routes([
      [/^POST \/reconciliation\/scan\//, { opened: 2, resolved: 1, open: 5 }],
      [/^GET \/reconciliation\/items\//, items([item(['link_document'])])],
    ])
    page({ role: 'admin' }, '/reconciliation?tab=items')
    await screen.findByTestId('recon-item-row-21')
    fireEvent.change(screen.getByTestId('recon-filter-status'), { target: { value: 'closed' } })
    fireEvent.change(screen.getByTestId('recon-filter-code'), { target: { value: 'PAYMENT_WITHOUT_DOCUMENT' } })
    fireEvent.change(screen.getByTestId('recon-filter-age'), { target: { value: '7' } })
    await waitFor(() => expect(queryOf(reads.at(-1))).toEqual({ status: 'closed', code: 'PAYMENT_WITHOUT_DOCUMENT', older_than_days: '7', page: '1', page_size: '25' }))
    fireEvent.click(screen.getByTestId('recon-scan'))
    await findToast('Ricalcolo: nuovi 2, risolti 1, aperti 5', 'green')
    expect(writes).toEqual([{ path: '/reconciliation/scan/', body: null, key: null }])
  })

  it('reads the list again from its error', async () => {
    let fail = true
    const { reads } = routes([[/^GET \/reconciliation\/partite\//, () => (fail ? [{ detail: 'Errore interno' }, 500] : { count: 0, next: null, previous: null, results: [] })]])
    page({ role: 'office' })
    expect(await screen.findByTestId('recon-partite-error')).toHaveTextContent('Errore interno')
    fail = false
    fireEvent.click(screen.getByTestId('recon-partite-error-retry'))
    await waitFor(() => expect(screen.queryByTestId('recon-partite-error')).toBeNull())
    expect(reads.filter((path) => path.startsWith('/reconciliation/partite/'))).toHaveLength(2)
  })

  it('tells "nothing open" from a failed read', async () => {
    let fail = true
    routes([[/^GET \/reconciliation\/items\//, () => (fail ? [{ detail: 'Errore interno' }, 500] : items([]))]])
    page({ role: 'office' }, '/reconciliation?tab=items')
    expect(await screen.findByTestId('recon-items-error')).toBeInTheDocument()
    expect(screen.queryByTestId('recon-empty')).toBeNull()
    fail = false
    fireEvent.change(screen.getByTestId('recon-filter-status'), { target: { value: 'all' } })
    expect(await screen.findByTestId('recon-empty')).toHaveTextContent('Nessun punto aperto')
    expect(screen.queryByTestId('recon-items-error')).toBeNull()
  })

  it('links a document to a credit of its customer with the amount typed', async () => {
    const unmatched = { ...item(['link_credit', 'close']), code: 'DOCUMENT_UNMATCHED', subject_key: 'document:41', payment: null,
      document: { id: 41, kind: 'invoice', number: 'FT-7', issued_on: '2026-11-18', amount: '104.00', voided: false, source: 'manual', linkable: true, einvoice_id: null } }
    const { writes } = routes([
      [/^GET \/customers\/7\/account\//, { credits: [{ id: 11, status: 'open', queue_number: 41, amount_due: '228.52' }, { id: 12, status: 'cancelled', queue_number: 42, amount_due: '1.00' }] }],
      [/^POST \/fiscal-documents\/41\/credits\//, [{ id: 1 }, 201]],
      [/^GET \/reconciliation\/items\//, items([unmatched])],
    ])
    page({ role: 'admin' }, '/reconciliation?tab=items')
    fireEvent.click(within(await screen.findByTestId('recon-item-row-21')).getByTestId('recon-action-link_credit'))
    const modal = await screen.findByTestId('recon-link-credit-modal')
    const select = await within(modal).findByTestId('recon-link-credit-select')
    expect([...select.querySelectorAll('option')].map((option) => option.textContent.replace(/\s/g, ' '))).toEqual(['Partita 41 (228,52 €)'])
    expect(within(modal).getByTestId('recon-link-credit-amount')).toHaveAttribute('placeholder', '104,00')
    fireEvent.change(within(modal).getByTestId('recon-link-credit-amount'), { target: { value: '100.5' } })
    fireEvent.click(within(modal).getByTestId('recon-link-credit-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ path: '/fiscal-documents/41/credits/', body: { credit_id: 11, amount: '100.50' }, key: expect.stringMatching(/^[0-9a-f-]{36}$/) })
    await findToast('Collegamento registrato', 'green')
  })
})

describe('ReconciliationPage: a failed read never looks like "nothing"', () => {
  it('says the partite could not be read, not that there are none', async () => {
    routes([[/^GET \/reconciliation\/partite\//, [{ detail: 'Errore interno' }, 500]]])
    page({ role: 'office' })
    expect(await screen.findByTestId('recon-partite-error')).toBeInTheDocument()
    expect(screen.queryByText('Nessuna partita molita in questo periodo')).toBeNull()
  })

  it('says the document could not be read, and reads it again on request', async () => {
    let fail = true
    const documentItem = { ...item(['open_document', 'close']), code: 'DOCUMENT_AMOUNT_MISMATCH', subject_key: 'document:41', payment: null,
      document: { id: 41, kind: 'invoice', number: 'FT-7', issued_on: '2026-11-18', amount: '104.00', voided: false, source: 'manual', linkable: true, einvoice_id: null } }
    routes([
      [/^GET \/fiscal-documents\/41\//, () => (fail ? [{ detail: 'Errore interno' }, 500] : {
        id: 41, kind: 'invoice', number: 'FT-7', issued_on: '2026-11-18', amount: '104.00', paid_amount: '0.00', linked_amount: '0.00', payments: [], sales: [], credits: [],
      })],
      [/^GET \/reconciliation\/items\//, items([documentItem])],
    ])
    page({ role: 'admin' }, '/reconciliation?tab=items')
    fireEvent.click(within(await screen.findByTestId('recon-item-row-21')).getByTestId('recon-action-open_document'))
    const flyout = await screen.findByTestId('recon-document-flyout')
    expect(await within(flyout).findByTestId('recon-document-error')).toBeInTheDocument()
    fail = false
    fireEvent.click(within(flyout).getByTestId('recon-document-retry'))
    expect(await within(flyout).findByText('Importo 104,00 €, incassi collegati 0,00 €, collegato ai crediti 0,00 €', { normalizer: (text) => text.replace(/\s+/g, ' ') })).toBeInTheDocument()
    expect(within(flyout).queryByTestId('recon-document-error')).toBeNull()
  })
})

describe('ReconciliationPage: the standard pagination and the items closed only by resolving them', () => {
  const pageOf = (path) => queryOf(path).page
  const notFound = [{ detail: 'Pagina non valida.', code: 'not_found' }, 404]

  it('shows the first page when the page asked is past the end of a list that shrank (404)', async () => {
    let shrunk = false
    const { reads } = routes([[/^GET \/reconciliation\/items\//, (path) => {
      if (pageOf(path) === '2') return notFound
      return shrunk ? items([item(['link_document'])]) : { ...items([item(['link_document'])]), count: 30, next: 'http://web-ui:5176/api/v1/reconciliation/items/?page=2&page_size=25' }
    }]])
    page({ role: 'office' }, '/reconciliation?tab=items')
    await screen.findByTestId('recon-item-row-21')
    shrunk = true
    fireEvent.click(screen.getByRole('button', { name: 'Pagina 2' }))
    await waitFor(() => expect(reads.filter((path) => pageOf(path) === '1')).toHaveLength(3))
    expect(screen.getByTestId('recon-item-row-21')).toBeInTheDocument()
    expect(screen.queryByTestId('recon-items-error')).toBeNull()
    // the page shown is the first again: the next reload asks for it, not for the missing one
    const asked = reads.length
    window.dispatchEvent(new CustomEvent('oilmill:data-changed', { detail: { event: 'reconciliation.updated' } }))
    await waitFor(() => expect(reads.length).toBeGreaterThan(asked))
    expect(reads.slice(reads.findIndex((path) => pageOf(path) === '2') + 1).map(pageOf).every((number) => number === '1')).toBe(true)
  })

  it('shows the first page of the partite too when the page asked is past the end', async () => {
    let shrunk = false
    const { reads } = routes([[/^GET \/reconciliation\/partite\//, (path) => {
      if (pageOf(path) === '2') return notFound
      return shrunk ? partite() : { ...partite(), count: 30 }
    }]])
    page({ role: 'office' })
    await screen.findByTestId('recon-partita-row-3')
    shrunk = true
    fireEvent.click(screen.getByRole('button', { name: 'Pagina 2' }))
    await waitFor(() => expect(reads.map(pageOf)).toEqual(['1', '2', '1', '1']))
    expect(screen.getByTestId('recon-partita-row-3')).toBeInTheDocument()
    expect(screen.queryByTestId('recon-partite-error')).toBeNull()
    expect(reads[0]).toBe('/reconciliation/partite/?page=1&page_size=25')
  })

  it('says that a payment without its document is closed only by resolving it, and the row loses "Chiudi" (409 item_not_closable)', async () => {
    let closable = true
    const { writes } = routes([
      [/^POST \/reconciliation\/items\/21\/close\//, [{ detail: 'Questo punto si chiude solo risolvendolo.', code: 'item_not_closable', item_code: 'PAYMENT_WITHOUT_DOCUMENT' }, 409]],
      // a list read before the rule offered "Chiudi"; the server's answer now leaves it out
      [/^GET \/reconciliation\/items\//, () => items([item(closable ? ['link_document', 'create_document', 'void_payment', 'close'] : ['link_document', 'create_document', 'void_payment'])])],
    ])
    page({ role: 'admin' }, '/reconciliation?tab=items')
    fireEvent.click(await screen.findByTestId('recon-close'))
    closable = false
    fireEvent.change(screen.getByTestId('recon-close-reason'), { target: { value: 'Scontrino emesso a mano, verificato' } })
    fireEvent.click(screen.getByTestId('recon-close-confirm'))
    expect(await screen.findByTestId('recon-close-error'))
      .toHaveTextContent("Questo punto si chiude solo risolvendolo: collega o registra il documento dell'incasso, oppure storna l'incasso.")
    expect(writes.map((write) => write.path)).toEqual(['/reconciliation/items/21/close/'])
    await waitFor(() => expect(within(screen.getByTestId('recon-item-row-21')).queryByTestId('recon-close')).toBeNull())
    expect(within(screen.getByTestId('recon-item-row-21')).getByTestId('recon-action-link_document')).toBeInTheDocument()
  })

  it('names a counter sale not collected, opens the sales of its day and says when to close it', async () => {
    const notCollected = { ...item(['open_retail_sale', 'close']), code: 'RETAIL_NOT_COLLECTED', subject_key: 'retail_sale:31', payment: null,
      retail_sale: { id: 31, status: 'confirmed', sold_on: '2026-11-18', total_amount: '24.00' },
      details: { retail_sale_id: 31, amount: '5.00', sold_on: '2026-11-18' } }
    routes([[/^GET \/reconciliation\/items\//, items([notCollected])]])
    renderUi(
      <Routes>
        <Route path="/reconciliation" element={<ReconciliationPage user={{ role: 'admin' }} />} />
        <Route path="/retail" element={<Where />} />
      </Routes>,
      { route: '/reconciliation?tab=items' },
    )
    const itemRow = await screen.findByTestId('recon-item-row-21')
    expect(within(itemRow).getByTestId('recon-severity-21')).toHaveTextContent('Vendita al banco non riscossa')
    // the amount not collected, never the sale's total
    expect(itemRow).toHaveTextContent('Vendita al banco n. 31 del 18/11/26, non riscossi 5,00 €')
    expect(itemRow).not.toHaveTextContent('24,00')
    expect(within(screen.getByTestId('recon-filter-code')).getByRole('option', { name: 'Vendita al banco non riscossa' })).toBeInTheDocument()
    fireEvent.click(within(itemRow).getByTestId('recon-close'))
    expect(await screen.findByText('Chiudilo quando l\'importo è incassato: non si chiude da solo e resta chiuso anche alle scansioni successive.')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('recon-close-cancel'))
    fireEvent.click(within(itemRow).getByTestId('recon-action-open_retail_sale'))
    expect(await screen.findByTestId('where')).toHaveTextContent('/retail?tab=sales&date=2026-11-18')
  })

  it('lists the counter sales a document pays apart from the by-product ones', async () => {
    const documentItem = { ...item(['open_document', 'close']), code: 'DOCUMENT_AMOUNT_MISMATCH', subject_key: 'document:41', payment: null,
      document: { id: 41, kind: 'commercial', number: '0012-0003', issued_on: '2026-11-18', amount: '30.00', voided: false, source: 'manual', linkable: true, einvoice_id: null } }
    routes([
      [/^GET \/fiscal-documents\/41\//, {
        id: 41, kind: 'commercial', number: '0012-0003', issued_on: '2026-11-18', amount: '30.00', paid_amount: '34.40', linked_amount: '0.00',
        sales_amount: '10.00', sales_count: 1, retail_sales_amount: '24.40', retail_sales_count: 1, payments: [],
        sales: [{ id: 7, sold_on: '2026-11-18', amount: '10.00', method: 'cash', voided: false }],
        retail_sales: [{ id: 31, sold_on: '2026-11-18', amount: '24.40', status: 'confirmed' }, { id: 32, sold_on: '2026-11-17', amount: '5.00', status: 'voided' }],
        credits: [],
      }],
      [/^GET \/reconciliation\/items\//, items([documentItem])],
    ])
    page({ role: 'admin' }, '/reconciliation?tab=items')
    fireEvent.click(within(await screen.findByTestId('recon-item-row-21')).getByTestId('recon-action-open_document'))
    const flyout = await screen.findByTestId('recon-document-flyout')
    const counter = await within(flyout).findByTestId('recon-document-retail-sales')
    expect([...counter.querySelectorAll('li')].map((node) => node.textContent.replace(/\s+/g, ' ')))
      .toEqual(['Vendita n. 31 · 18/11/26 · 24,40 €', 'Vendita n. 32 · 17/11/26 · 5,00 € (Annullata)'])
    expect(within(flyout).getByTestId('recon-document-sales')).toHaveTextContent('10,00')
    expect(within(flyout).getByTestId('recon-document-sales')).not.toHaveTextContent('24,40')
  })
})
