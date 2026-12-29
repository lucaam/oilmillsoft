import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderUi } from '../../../test/renderUi'
import EInvoicesList from '../EInvoicesList'
import { SOURCES } from '../einvoicingApi'
import { DATA_CHANGED_EVENT } from '../../../lib/api'

// The filters of the e-invoices' list: each one reads the list again from its first page with its
// parameter; the open action opens the row.
const office = { id: 3, role: 'office' }
const ROW = {
  id: 5, document_type: 'TD01', source: 'partita', status: 'generated', self_invoice: false, series: 'A', number_text: 'A/12',
  issued_on: '2026-11-25', customer_id: 7, customer_number: 'C0007', customer_name: 'Oleificio Cliente S.r.l.', taxable_amount: '100.00',
  vat_amount: '4.00', total_amount: '104.00', stamp_duty_amount: null, file_name: 'IT01234567897_00001.xml', sdi_id: '',
  courtesy_copy_required: true, courtesy_copy_done_at: null, credited: false,
}

function server(series = []) {
  const fetchMock = vi.fn(async (url) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    if (path === '/einvoices/series/') return { ok: true, status: 200, headers: new Headers(), json: async () => series }
    if (path.startsWith('/einvoices/?')) return { ok: true, status: 200, headers: new Headers(), json: async () => ({ count: 1, page: 1, page_size: 25, results: [ROW] }) }
    throw new Error(`request not expected: ${path}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  const lists = () => fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/einvoices/?'))
    .map((url) => Object.fromEntries(new URL(url, 'http://test').searchParams))
  return { lists }
}

afterEach(() => vi.unstubAllGlobals())

describe('the e-invoices list', () => {
  it('reads a tab with its states, its first page of 25', async () => {
    const { lists } = server()
    renderUi(<EInvoicesList user={office} tab="issued" onOpen={vi.fn()} />)
    expect(await screen.findByTestId('einvoice-row-5')).toHaveTextContent('A/12')
    expect(lists()[0]).toEqual({ page: '1', page_size: '25', status: 'generated,sent,delivered,issued_not_delivered' })
  })

  it('filters by type, source, dates and the courtesy copies still to give', async () => {
    const { lists } = server()
    renderUi(<EInvoicesList user={office} tab="all" onOpen={vi.fn()} />)
    await screen.findByTestId('einvoice-row-5')
    fireEvent.change(screen.getByTestId('einvoice-filter-type'), { target: { value: 'TD24' } })
    await waitFor(() => expect(lists().at(-1)).toMatchObject({ document_type: 'TD24', page: '1' }))
    fireEvent.change(screen.getByTestId('einvoice-filter-source'), { target: { value: 'free' } })
    await waitFor(() => expect(lists().at(-1)).toMatchObject({ document_type: 'TD24', source: 'free' }))
    fireEvent.change(screen.getByTestId('einvoice-filter-from'), { target: { value: '2026-11-01' } })
    await waitFor(() => expect(lists().at(-1)).toMatchObject({ date_from: '2026-11-01' }))
    fireEvent.change(screen.getByTestId('einvoice-filter-to'), { target: { value: '2026-11-30' } })
    await waitFor(() => expect(lists().at(-1)).toMatchObject({ date_to: '2026-11-30' }))
    fireEvent.click(screen.getByTestId('einvoice-filter-courtesy'))
    await waitFor(() => expect(lists().at(-1)).toMatchObject({ courtesy_copy: 'pending' }))
  })

  it('has no courtesy filter on the drafts, and opens a row', async () => {
    server()
    const onOpen = vi.fn()
    renderUi(<EInvoicesList user={office} tab="drafts" onOpen={onOpen} />)
    await screen.findByTestId('einvoice-row-5')
    expect(screen.queryByTestId('einvoice-filter-courtesy')).toBeNull()
    expect(screen.queryByTestId('einvoice-export-zip')).toBeNull()
    fireEvent.click(screen.getByTestId('einvoice-open'))
    expect(onOpen).toHaveBeenCalledWith(5)
  })

  it('filters the invoices asked at the counter, which no new draft makes', async () => {
    const { lists } = server()
    renderUi(<EInvoicesList user={office} tab="all" onOpen={vi.fn()} />)
    await screen.findByTestId('einvoice-row-5')
    const filter = screen.getByTestId('einvoice-filter-source')
    expect(within(filter).getByRole('option', { name: 'Vendita al banco' })).toHaveValue('retail_sale')
    fireEvent.change(filter, { target: { value: 'retail_sale' } })
    await waitFor(() => expect(lists().at(-1)).toMatchObject({ source: 'retail_sale' }))
    expect(SOURCES).not.toContain('retail_sale')
  })

  it('offers the invoices on a member\'s behalf, by source and by series, only to the administrators, the ones the server shows them to', async () => {
    // GET /einvoices/series/ lists the members' series only to who settles the members: the filter shows what it gets
    const SERIES = [
      { code: 'A', description: 'Fatture', self_invoice: false, document_types: ['TD01'], is_active: true, default_for: ['TD01'], member_settlement: false },
    ]
    const MEMBER = { code: 'AS', description: 'Fatture per conto dei soci', self_invoice: true, document_types: ['TD01'], is_active: true, default_for: [], member_settlement: true }
    server(SERIES)
    const values = (subj) => within(screen.getByTestId(subj)).getAllByRole('option').map((option) => option.value)
    const { unmount } = renderUi(<EInvoicesList user={office} tab="all" onOpen={vi.fn()} />)
    await screen.findByTestId('einvoice-row-5')
    await waitFor(() => expect(values('einvoice-filter-series')).toEqual(['', 'A']))
    expect(values('einvoice-filter-source')).not.toContain('member_settlement')
    expect(values('einvoice-filter-source')).toContain('retail_sale')
    unmount()
    const { lists } = server([...SERIES, MEMBER])
    renderUi(<EInvoicesList user={{ id: 1, role: 'admin' }} tab="all" onOpen={vi.fn()} />)
    await screen.findByTestId('einvoice-row-5')
    await waitFor(() => expect(values('einvoice-filter-series')).toEqual(['', 'A', 'AS']))
    const filter = screen.getByTestId('einvoice-filter-source')
    expect(within(filter).getByRole('option', { name: 'Per conto del socio' })).toHaveValue('member_settlement')
    fireEvent.change(filter, { target: { value: 'member_settlement' } })
    await waitFor(() => expect(lists().at(-1)).toMatchObject({ source: 'member_settlement' }))
    fireEvent.change(screen.getByTestId('einvoice-filter-series'), { target: { value: 'AS' } })
    await waitFor(() => expect(lists().at(-1)).toMatchObject({ source: 'member_settlement', series: 'AS' }))
  })

  it('reads the list again on the e-invoices\' events only', async () => {
    const { lists } = server()
    renderUi(<EInvoicesList user={office} tab="all" onOpen={vi.fn()} />)
    await screen.findByTestId('einvoice-row-5')
    expect(lists()).toHaveLength(1)
    const announce = (event) => window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event, id: 5 } }))
    // an audit code, never a websocket event: nothing to read again
    announce('fiscal_document.created')
    announce('einvoice.updated')
    await waitFor(() => expect(lists()).toHaveLength(2))
  })

  it('goes back to the first page when the one asked is gone (404), without an error', async () => {
    const answer = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
    // the backend's DRF pagination: no page nor page_size in the answer
    const firstPage = { count: 30, next: '/api/v1/einvoices/?page=2&page_size=25', previous: null, results: [ROW] }
    const fetchMock = vi.fn(async (url) => {
      const path = String(url).replace(/^.*\/api\/v1/, '')
      if (path === '/einvoices/series/') return answer([])
      const page = new URL(path, 'http://test').searchParams.get('page')
      return page === '2' ? answer({ detail: 'Pagina non valida.' }, 404) : answer(firstPage)
    })
    vi.stubGlobal('fetch', fetchMock)
    renderUi(<EInvoicesList user={office} tab="all" onOpen={vi.fn()} />)
    await screen.findByTestId('einvoice-row-5')
    fireEvent.click(screen.getByTestId('einvoice-pagination-next'))
    await waitFor(() => expect(screen.getByTestId('einvoice-pagination-1')).toHaveAttribute('data-active', 'true'))
    expect(screen.queryByTestId('einvoice-list-error')).toBeNull()
    expect(screen.getByTestId('einvoice-row-5')).toBeInTheDocument()
  })

  it('chooses for the ZIP only the rows with a file, the whole page too, and forgets them on another page', async () => {
    const answer = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })
    const rows = [ROW, { ...ROW, id: 6, number_text: 'A/13', file_name: '' }, { ...ROW, id: 7, number_text: 'A/14' }]
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const path = String(url).replace(/^.*\/api\/v1/, '')
      if (path === '/einvoices/series/') return answer([])
      const second = new URL(path, 'http://test').searchParams.get('page') === '2'
      return answer({ count: 30, next: null, previous: null, results: second ? [{ ...ROW, id: 8 }] : rows })
    }))
    renderUi(<EInvoicesList user={office} tab="issued" onOpen={vi.fn()} />)
    const row = await screen.findByTestId('einvoice-row-6')
    expect(within(row).getByRole('checkbox')).toBeDisabled()
    expect(screen.getByTestId('einvoice-export-zip')).toBeDisabled()
    fireEvent.click(within(screen.getByTestId('einvoice-table')).getAllByRole('checkbox')[0])
    expect(screen.getByTestId('einvoice-export-zip')).toHaveTextContent('Scarica ZIP (2)')
    expect(within(screen.getByTestId('einvoice-row-7')).getByRole('checkbox')).toBeChecked()
    fireEvent.click(within(screen.getByTestId('einvoice-row-5')).getByRole('checkbox'))
    expect(screen.getByTestId('einvoice-export-zip')).toHaveTextContent('Scarica ZIP (1)')
    fireEvent.click(screen.getByTestId('einvoice-pagination-2'))
    await screen.findByTestId('einvoice-row-8')
    expect(screen.getByTestId('einvoice-export-zip')).toBeDisabled()
    expect(screen.getByTestId('einvoice-export-zip')).toHaveTextContent('Scarica ZIP (0)')
  })
})
