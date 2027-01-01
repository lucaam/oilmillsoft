import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

import { renderUi } from '../../test/renderUi'
import CreditsPage from '../CreditsPage'

const office = { id: 5, role: 'office' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => body })

const openCredit = { id: 11, ticket_id: 3, queue_number: 41, customer_id: 7, residual: '228.52', overdue_days: 12, status: 'open' }
const rossi = {
  customer: { id: 7, customer_number: 'F2PAG01', full_name: 'Mario Rossi', is_member: true, kind: 'person' },
  open_partite: 1, charged: '228.52', paid: '0.00', residual: '228.52', advances: '0.00', oldest_due_date: '2026-11-10', overdue_days: 12,
  last_payment_on: null, warnings: [], open_credits: [openCredit],
}
const bianchi = {
  customer: { id: 8, customer_number: 'F2PAG02', full_name: 'Luca Bianchi', is_member: false, kind: 'company' },
  open_partite: 1, charged: '50.00', paid: '20.00', residual: '30.00', advances: '0.00', oldest_due_date: '2026-12-20', overdue_days: 0,
  last_payment_on: '2026-12-01', warnings: [], open_credits: [{ ...openCredit, id: 12, customer_id: 8, residual: '30.00', overdue_days: 0 }],
}
const account = {
  customer: { ...rossi.customer }, campaign: null, campaigns: [{ id: 1, label: '2026/27' }],
  totals: { charged: '228.52', paid: '0.00', residual: '228.52', overdue: '228.52', advances: '0.00' },
  credits: [], payments: [], terms: { payment_terms_days: null, payment_terms_agreement: '', vat_regime: 'unknown', b2b: false, kind: 'person' },
}

// The server as the credits view answers: the status and the search filter the rows, the
// totals are those of the rows that pass. Every request is recorded with its query.
let requests
// `down`: the reads that fail while it says so ({ cash, campaigns }), read at every request.
function server({ rows = [rossi, bianchi], fail = false, down = {}, overdue = '228.52' } = {}) {
  requests = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const [path, search = ''] = String(url).replace(/^.*\/api\/v1/, '').split('?')
    const query = new URLSearchParams(search)
    const method = init.method || 'GET'
    requests.push({ method, path, query })
    if (method === 'GET' && path === '/campaigns/') {
      if (down.campaigns) return response({ detail: 'Campagne non raggiungibili' }, 500)
      return response({ results: [{ id: 1, label: '2026/27' }] })
    }
    if (method === 'GET' && path === '/credits/cash-summary/') {
      if (down.cash) return response({ detail: 'Riepilogo di cassa non disponibile' }, 503)
      return response({ total: '50.00', methods: [{ method: 'cash', count: 2, amount: '50.00' }], undocumented: '0.00' })
    }
    if (method === 'GET' && path === '/credits/') {
      if (fail) return response({ detail: 'Archivio dei crediti non raggiungibile' }, 500)
      const term = (query.get('q') || '').toLowerCase()
      const status = query.get('status')
      const shown = rows
        .filter((row) => status !== 'overdue' || row.overdue_days > 0)
        .filter((row) => !term || `${row.customer.customer_number} ${row.customer.full_name}`.toLowerCase().includes(term))
      return response({
        count: shown.length, page: 1, page_size: 25, results: shown,
        totals: { residual: shown.reduce((sum, row) => sum + Number(row.residual), 0).toFixed(2), overdue, customers_overdue: overdue === '0.00' ? 0 : 1 },
      })
    }
    if (method === 'GET' && path === '/credits/export.csv') return new Response('Cliente;Residuo', { status: 200, headers: { 'Content-Type': 'text/csv' } })
    if (method === 'GET' && path === '/customers/7/account/') return response(account)
    if (method === 'GET' && path === '/admin-policy/credits/') return response({ payment_document_policy: 'require' })
    if (method === 'GET' && path === '/fiscal-documents/') return response({ count: 0, page: 1, page_size: 25, results: [] })
    throw new Error(`richiesta non prevista: ${method} ${path}`)
  }))
}
const creditReads = () => requests.filter((request) => request.method === 'GET' && request.path === '/credits/')

const renderPage = (route = '/credits') => renderUi(<CreditsPage user={office} />, { route })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('CreditsPage', () => {
  it('lists one row per customer with its residual, the overdue days and the totals', async () => {
    server()
    renderPage()
    const row = await screen.findByTestId('credits-row-7')
    expect(row).toHaveTextContent('F2PAG01')
    expect(row).toHaveTextContent('Mario Rossi')
    expect(within(row).getByTestId('credits-row-residual')).toHaveTextContent('228,52 €')
    expect(row).toHaveTextContent('Scaduto da 12 gg')
    expect(screen.getByTestId('credits-row-8')).not.toHaveTextContent('Scaduto')
    await waitFor(() => expect(screen.getByTestId('credits-stat-residual')).toHaveTextContent('258,52 €'))
    expect(screen.getByTestId('credits-stat-today')).toHaveTextContent('50,00 €')
    // the overdue amount stands out in the danger state's text (readable on the dark tiles too), the other figures do not
    expect(screen.getByTestId('credits-stat-overdue-value').style.color).toBe('var(--app-text-danger)')
    expect(screen.getByTestId('credits-stat-residual-value').style.color).toBe('')
    expect(creditReads()[0].query.get('status')).toBe('with_residual')
  })

  it('shows a zero overdue total in the plain colour: red only when something is overdue', async () => {
    server({ rows: [bianchi], overdue: '0.00' })
    renderPage()
    await screen.findByTestId('credits-row-8')
    await waitFor(() => expect(screen.getByTestId('credits-stat-overdue-value')).toHaveTextContent('0,00 €'))
    expect(screen.getByTestId('credits-stat-overdue-value').style.color).toBe('')
  })

  it('says every warning of a row in words, a code it does not know as a generic warning with the code in its tooltip', async () => {
    const warnings = [
      { code: 'PAYMENT_WITHOUT_DOCUMENT', count: 2 },
      { code: 'COMPLIANCE_PROFILE_MISSING', severity: 'info' },
      { code: 'FASCICOLO_TO_RECONFIRM', severity: 'warning' },
      { code: 'NEW_SERVER_CODE', severity: 'warning' },
    ]
    server({ rows: [{ ...rossi, warnings }, bianchi] })
    renderPage()
    const row = await screen.findByTestId('credits-row-7')
    expect(within(row).getByTestId('credits-warning-PAYMENT_WITHOUT_DOCUMENT')).toHaveTextContent('Senza documento (2)')
    expect(within(row).getByTestId('credits-warning-COMPLIANCE_PROFILE_MISSING')).toHaveTextContent('Profilo da completare')
    expect(within(row).getByTestId('credits-warning-FASCICOLO_TO_RECONFIRM')).toHaveTextContent('Fascicolo da riconfermare')
    const unknown = within(row).getByTestId('credits-warning-NEW_SERVER_CODE')
    expect(unknown).toHaveTextContent('Avviso da verificare')
    expect(row).not.toHaveTextContent(/[A-Z]{2,}_[A-Z_]+/)
    fireEvent.mouseEnter(unknown)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('NEW_SERVER_CODE')
  })

  it('asks the server for the chosen status and shows only what it returns', async () => {
    server()
    renderPage()
    await screen.findByTestId('credits-row-8')
    fireEvent.change(screen.getByTestId('credits-filter-status'), { target: { value: 'overdue' } })
    await waitFor(() => expect(creditReads().at(-1).query.get('status')).toBe('overdue'))
    await waitFor(() => expect(screen.queryByTestId('credits-row-8')).toBeNull())
    expect(screen.getByTestId('credits-row-7')).toBeInTheDocument()
  })

  it('finds a customer by number', async () => {
    server()
    renderPage()
    await screen.findByTestId('credits-row-8')
    fireEvent.change(screen.getByTestId('credits-filter-search'), { target: { value: 'F2PAG02' } })
    await waitFor(() => expect(screen.queryByTestId('credits-row-7')).toBeNull())
    expect(screen.getByTestId('credits-row-8')).toBeInTheDocument()
  })

  it('exports the CSV of the filters and the search, saved to disk', async () => {
    server()
    const saved = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function recordClick() { saved.push(this.download) })
    const { createObjectURL, revokeObjectURL } = URL
    URL.createObjectURL = vi.fn(() => 'blob:csv')
    URL.revokeObjectURL = vi.fn()
    try {
      renderPage('/credits?status=overdue')
      await screen.findByTestId('credits-row-7')
      fireEvent.change(screen.getByTestId('credits-filter-search'), { target: { value: 'F2PAG01' } })
      fireEvent.click(screen.getByTestId('credits-export'))
      await waitFor(() => expect(saved).toEqual(['crediti.csv']))
      const exported = requests.find((request) => request.path === '/credits/export.csv')
      expect(Object.fromEntries(exported.query)).toEqual({ status: 'overdue', q: 'F2PAG01' })
    } finally {
      click.mockRestore()
      URL.createObjectURL = createObjectURL
      URL.revokeObjectURL = revokeObjectURL
    }
  })

  it('an empty list says there is no open credit; a failed read is an error, not an empty list', async () => {
    server({ rows: [] })
    const { unmount } = renderPage()
    expect(await screen.findByTestId('credits-empty')).toHaveTextContent('Nessun credito aperto')
    unmount()
    server({ fail: true })
    renderPage()
    expect(await screen.findByTestId('credits-load-error')).toHaveTextContent('Archivio dei crediti non raggiungibile')
    expect(screen.queryByTestId('credits-empty')).toBeNull()
  })

  it("a failed read of today's cash or of the campaigns is an error with a retry, never an empty tile or filter", async () => {
    const down = { cash: true, campaigns: true }
    server({ down })
    renderPage()
    const cashError = await screen.findByTestId('credits-cash-error')
    expect(cashError).toHaveTextContent("Impossibile leggere gli incassi di oggi.")
    expect(cashError).toHaveTextContent('Riepilogo di cassa non disponibile')
    expect(screen.getByTestId('credits-stat-today')).toHaveTextContent('—')
    const campaignsError = await screen.findByTestId('credits-campaigns-error')
    expect(campaignsError).toHaveTextContent('Impossibile leggere le campagne')
    expect(campaignsError).toHaveTextContent('Campagne non raggiungibili')
    expect(within(screen.getByTestId('credits-filter-campaign')).queryByRole('option', { name: '2026/27' })).toBeNull()
    expect(await screen.findByTestId('credits-row-7')).toBeInTheDocument() // the list is read all the same

    down.cash = false
    down.campaigns = false
    fireEvent.click(within(cashError).getByTestId('credits-cash-error-retry'))
    fireEvent.click(within(campaignsError).getByTestId('credits-campaigns-error-retry'))
    await waitFor(() => expect(screen.getByTestId('credits-stat-today')).toHaveTextContent('50,00 €'))
    expect(screen.queryByTestId('credits-cash-error')).toBeNull()
    await waitFor(() => expect(screen.queryByTestId('credits-campaigns-error')).toBeNull())
    expect(within(screen.getByTestId('credits-filter-campaign')).getByRole('option', { name: '2026/27' })).toBeInTheDocument()
  })

  it('opens the payment of a row and the account of a customer', async () => {
    server()
    renderPage()
    const row = await screen.findByTestId('credits-row-7')
    fireEvent.click(within(row).getByTestId('credits-register-payment'))
    expect(await screen.findByTestId('payment-flyout')).toBeInTheDocument()
    expect(await screen.findByTestId('payment-residual')).toHaveTextContent('228,52')
    fireEvent.click(screen.getByTestId('payment-cancel'))
    await waitFor(() => expect(screen.queryByTestId('payment-flyout')).toBeNull())

    fireEvent.click(screen.getByTestId('credits-row-expand-7'))
    expect(await screen.findByTestId('credits-account')).toBeInTheDocument()
    expect(screen.getByTestId('credits-account-residual')).toHaveTextContent('228,52')
  })

  it('opens with the filters of the link, as the alert of the overdue credits sends them', async () => {
    server()
    renderPage('/credits?status=overdue&member=maybe')
    await screen.findByTestId('credits-row-7')
    expect(creditReads()[0].query.get('status')).toBe('overdue')
    expect(creditReads()[0].query.has('member')).toBe(false) // a value the filter does not have is left out
    expect(screen.queryByTestId('credits-row-8')).toBeNull()
    expect(screen.getByTestId('credits-filter-status')).toHaveValue('overdue')
  })

  it('opens the documents tab from the address', async () => {
    server()
    renderPage('/credits?tab=documents')
    expect(await screen.findByTestId('fiscal-documents')).toBeInTheDocument()
    expect(creditReads()).toEqual([])
  })

  it('shows the fiscal documents in their tab', async () => {
    server()
    renderPage()
    await screen.findByTestId('credits-row-7')
    fireEvent.click(screen.getByTestId('credits-tab-documents'))
    expect(await screen.findByTestId('fiscal-documents')).toBeInTheDocument()
    await waitFor(() => expect(requests.some((request) => request.path === '/fiscal-documents/')).toBe(true))
    expect(screen.queryByTestId('credits-row-7')).toBeNull()
  })
})
