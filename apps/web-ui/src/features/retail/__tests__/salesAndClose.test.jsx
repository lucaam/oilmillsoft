import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DATA_CHANGED_EVENT } from '../../../lib/api'
import { renderUi } from '../../../test/renderUi'
import RetailPage from '../../../pages/RetailPage'
import CloseTab from '../CloseTab'
import SalesTab from '../SalesTab'
import SaleTab from '../SaleTab'

// The counter beyond the sale itself: the tab in the address, the actions on a sale of the day,
// the void of a close and the restock from quarantine, the failed reads.
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })

function server(routes) {
  const writes = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path, body: init.body ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? path.startsWith(pattern) && method === 'GET' : pattern.test(`${method} ${path}`)) {
        const value = await (typeof answer === 'function' ? answer({ method, path }) : answer)
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    throw new Error(`request not expected: ${method} ${path}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, writes }
}

const FORMAT = { id: 7, code: 'BOT075', name: 'Bottiglia 0,75 L', kind: 'bottle', capacity_liters: '0.750' }
const ARTICLE = { id: 4, code: 'EVO075', name: 'Olio del Frantoio', category: 'evo', format: FORMAT }
const RUN = { id: 11, lot_code: 'L26-0004', category: 'evo', best_before: '2028-05-20' }
const LINE = { id: 31, kind: 'finished_product', article: ARTICLE, run: RUN, format: FORMAT, byproduct: null, units: 2, returned_units: 0,
  liters: '1.50', unit_price: '12.0000', vat_rate: '4.00', vat_included: true, amount_gross: '24.00' }
const SALE = {
  id: 21, status: 'confirmed', created_at: '2026-11-26T10:00:00+01:00', confirmed_at: '2026-11-26T10:05:00+01:00',
  customer: { id: 7, customer_number: 'C0007' }, total_amount: '24.00', amount_cash: '10.00', amount_electronic: '14.00',
  amount_not_collected: '0.00', fiscal_document: null, rt_document_pending: true, lines: [LINE], returns: [], einvoice: null,
}
const DAY = { date: '2026-11-26', sales: { confirmed: 1, without_document: 0, total: '24.00', cash: '10.00', electronic: '14.00' },
  registers: [{ rt_serial: '99MEY000001', documents: 1, total: '24.00' }] }
const CLOSE = { id: 3, rt_serial: '99MEY000001', z_number: '0012', total_amount: '24.00', voided: false,
  comparison: { matches: true, difference_total: '0.00' } }
const QUARANTINE = { run: { id: 11, lot_code: 'L26-0004' }, format: { id: 7, code: 'BOT075' }, units: 2 }

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the counter page', () => {
  it('opens the tab named in the address, and the tabs switch', async () => {
    server([['/retail/day/', DAY], ['/retail/closes/', page([])], ['/retail/s0/', page([])], ['/retail/quarantine/', { results: [] }],
      ['/retail/sales/', page([])]])
    renderUi(<RetailPage user={office} />, { route: '/retail?tab=close' })
    expect(await screen.findByTestId('retail-close-tab')).toBeInTheDocument()
    expect(screen.getByTestId('retail-tab-close')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('retail-tab-sale')).toHaveAttribute('aria-selected', 'false')
    fireEvent.click(screen.getByTestId('retail-tab-sales'))
    expect(await screen.findByTestId('retail-sales-tab')).toBeInTheDocument()
    expect(screen.queryByTestId('retail-close-tab')).toBeNull()
  })
})

describe('a sale of the day', () => {
  it('records the document of a sale confirmed without it', async () => {
    const { writes } = server([
      ['/retail/sales/', page([SALE])],
      [/^POST \/retail\/sales\/21\/document\/$/, { sale: { ...SALE, rt_document_pending: false }, warnings: [] }],
    ])
    renderUi(<SalesTab user={office} />)
    expect(await screen.findByTestId('retail-sale-pending-21')).toHaveTextContent('Da emettere')
    fireEvent.click(screen.getByTestId('retail-sale-document-21'))
    const flyout = await screen.findByTestId('retail-document-flyout')
    fireEvent.change(within(flyout).getByTestId('retail-document-rt-serial'), { target: { value: '99mey000001' } })
    fireEvent.change(within(flyout).getByTestId('retail-document-rt-number'), { target: { value: '0012-0040' } })
    fireEvent.change(within(flyout).getByTestId('retail-document-rt-date'), { target: { value: '2026-11-26' } })
    fireEvent.click(within(flyout).getByTestId('retail-document-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ method: 'POST', path: '/retail/sales/21/document/',
      body: { rt_serial: '99MEY000001', number: '0012-0040', issued_on: '2026-11-26' } })
    await waitFor(() => expect(screen.queryByTestId('retail-document-flyout')).toBeNull())
    // the outcome, closed with its own button
    const done = await screen.findByTestId('retail-sales-done')
    expect(within(done).getByTestId('retail-sales-done-close')).toHaveTextContent(/^Chiudi$/)
    fireEvent.click(within(done).getByTestId('retail-sales-done-close'))
    expect(screen.queryByTestId('retail-sales-done')).toBeNull()
  })

  it('lists the sales of the day named in the address, and keeps the day chosen there', async () => {
    const { fetchMock } = server([['/retail/sales/', page([SALE])]])
    renderUi(<SalesTab user={office} />, { route: '/retail?tab=sales&date=2026-11-18' })
    expect(await screen.findByTestId('retail-sale-row-21')).toBeInTheDocument()
    expect(screen.getByTestId('retail-sales-date')).toHaveValue('2026-11-18')
    const salesRead = () => fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/retail/sales/'))
    expect(salesRead()[0]).toContain('date=2026-11-18')
    fireEvent.change(screen.getByTestId('retail-sales-date'), { target: { value: '2026-11-19' } })
    await waitFor(() => expect(salesRead().at(-1)).toContain('date=2026-11-19'))
    expect(screen.getByTestId('retail-sales-date')).toHaveValue('2026-11-19')
  })

  it('asks the invoice of the sale for its customer', async () => {
    const { writes } = server([
      ['/retail/sales/', page([SALE])],
      ['/customers/7/', { id: 7, customer_number: 'C0007', full_name: 'Mario Rossi' }],
      [/^POST \/retail\/sales\/21\/invoice\/$/, [{ sale: SALE, einvoice: { id: 70 }, warnings: [] }, 201]],
    ])
    renderUi(<SalesTab user={office} />)
    fireEvent.click(await screen.findByTestId('retail-sale-invoice-21'))
    const flyout = await screen.findByTestId('retail-invoice-flyout')
    fireEvent.click(within(flyout).getByTestId('retail-invoice-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ method: 'POST', path: '/retail/sales/21/invoice/', body: { customer_id: 7 } })
  })

  it('discards a draft from the list, and reads the list again', async () => {
    const { writes, fetchMock } = server([
      ['/retail/sales/', page([{ ...SALE, status: 'draft', rt_document_pending: false, customer: null }])],
      [/^POST \/retail\/sales\/21\/cancel\/$/, { sale: { ...SALE, status: 'cancelled' } }],
    ])
    renderUi(<SalesTab user={office} />)
    fireEvent.click(await screen.findByTestId('retail-sale-cancel-21'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/retail/sales/21/cancel/', body: {} }]))
    const reads = () => fetchMock.mock.calls.filter(([url, init]) => String(url).includes('/retail/sales/?') && (init?.method ?? 'GET') === 'GET')
    await waitFor(() => expect(reads()).toHaveLength(2))
  })

  it('says why a draft is not discarded, keeps saying it when the list is read again, and not after a discard', async () => {
    let listed = 0
    let cancels = 0
    const draft = { ...SALE, status: 'draft', rt_document_pending: false, customer: null }
    server([
      ['/retail/sales/', () => page((listed += 1) > 1 ? [draft, { ...SALE, id: 22 }] : [draft])],
      [/^POST \/retail\/sales\/21\/cancel\/$/, () => ((cancels += 1) > 1 ? { sale: { ...draft, status: 'cancelled' } }
        : [{ code: 'sale_not_draft', detail: 'Si annulla solo una vendita in bozza.' }, 409])],
    ])
    renderUi(<SalesTab user={office} />)
    fireEvent.click(await screen.findByTestId('retail-sale-cancel-21'))
    expect(await screen.findByTestId('retail-sales-error')).toHaveTextContent('La vendita non è più in bozza.')
    // another sale announced: the list read again (its new row drawn) leaves the refusal on screen
    act(() => { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'retail.updated', id: 22, status: 'confirmed' } })) })
    expect(await screen.findByTestId('retail-sale-row-22')).toBeInTheDocument()
    expect(screen.getByTestId('retail-sales-error')).toHaveTextContent('La vendita non è più in bozza.')
    fireEvent.click(screen.getByTestId('retail-sale-cancel-21'))
    await waitFor(() => expect(screen.queryByTestId('retail-sales-error')).toBeNull())
    expect(cancels).toBe(2)
  })

  it('leaves the refusal of a draft behind when another status or day is chosen', async () => {
    const { fetchMock } = server([
      ['/retail/sales/', page([{ ...SALE, status: 'draft', rt_document_pending: false, customer: null }])],
      [/^POST \/retail\/sales\/21\/cancel\/$/, [{ code: 'sale_not_draft', detail: 'Si annulla solo una vendita in bozza.' }, 409]],
    ])
    const read = (query) => fetchMock.mock.calls.some(([url]) => String(url).includes('/retail/sales/?') && String(url).includes(query))
    renderUi(<SalesTab user={office} />)
    fireEvent.click(await screen.findByTestId('retail-sale-cancel-21'))
    expect(await screen.findByTestId('retail-sales-error')).toHaveTextContent('La vendita non è più in bozza.')
    fireEvent.change(screen.getByTestId('retail-sales-status'), { target: { value: 'draft' } })
    await waitFor(() => expect(read('status=draft')).toBe(true))
    expect(screen.queryByTestId('retail-sales-error')).toBeNull()

    fireEvent.click(await screen.findByTestId('retail-sale-cancel-21'))
    expect(await screen.findByTestId('retail-sales-error')).toHaveTextContent('La vendita non è più in bozza.')
    fireEvent.change(screen.getByTestId('retail-sales-date'), { target: { value: '2026-11-25' } })
    await waitFor(() => expect(read('date=2026-11-25')).toBe(true))
    expect(screen.queryByTestId('retail-sales-error')).toBeNull()
  })

  it('reads the sales of the day chosen', async () => {
    const { fetchMock } = server([['/retail/sales/', page([])]])
    renderUi(<SalesTab user={office} />)
    expect(await screen.findByText('Nessuna vendita in questo giorno.')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('retail-sales-date'), { target: { value: '2026-11-25' } })
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/retail/sales/?date=2026-11-25&page_size=200'))).toBe(true))
  })

  it('says when the sales cannot be read, never "no sales"', async () => {
    server([['/retail/sales/', [{ detail: 'Errore del server' }, 500]]])
    renderUi(<SalesTab user={office} />)
    expect(await screen.findByTestId('retail-sales-error')).toBeInTheDocument()
    expect(screen.queryByText('Nessuna vendita in questo giorno.')).toBeNull()
  })
})

describe('the quick sale', () => {
  it('says when the catalogue cannot be read, and reads it again on Riprova', async () => {
    let calls = 0
    server([
      ['/retail/catalogue/', () => {
        calls += 1
        return calls === 1 ? [{ detail: 'Errore del server' }, 500] : { date: '2026-11-26', price_list: null, products: [], byproducts: [] }
      }],
      ['/retail/rt-status/', { last_document: null }],
    ])
    renderUi(<SaleTab user={office} />)
    expect(await screen.findByTestId('retail-sale-error')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('retail-sale-retry'))
    expect(await screen.findByTestId('retail-sale-tab')).toBeInTheDocument()
    expect(calls).toBe(2)
  })

  it('books the draft once, however many times it is pressed', async () => {
    let release
    const CATALOGUE = { date: '2026-11-26', price_list: { id: 1, name: 'Listino 2026' }, byproducts: [],
      products: [{ article: ARTICLE, run: RUN, available_units: 20, unit_price: '12.0000', vat_rate: '4.00', vat_included: true, unit_gross: '12.00' }] }
    const { writes } = server([
      ['/retail/catalogue/', CATALOGUE], ['/retail/rt-status/', { last_document: null }],
      [/^POST \/retail\/sales\/$/, () => new Promise((resolve) => { release = resolve })],
    ])
    renderUi(<SaleTab user={office} />)
    fireEvent.click(await screen.findByTestId('retail-add-4-11'))
    fireEvent.click(screen.getByTestId('retail-draft'))
    fireEvent.click(screen.getByTestId('retail-draft'))
    await waitFor(() => expect(writes).toHaveLength(1))
    release([{ sale: { ...SALE, status: 'draft', expires_at: '2026-11-26T12:00:00+01:00' }, warnings: [] }, 201])
    expect(await screen.findByTestId('retail-draft-panel')).toBeInTheDocument()
    expect(writes).toHaveLength(1)
  })
})

describe('the daily close', () => {
  const routes = (extra = []) => [
    ['/retail/day/', DAY], ['/retail/closes/', page([CLOSE])], ['/retail/s0/', page([])], ['/retail/quarantine/', { results: [QUARANTINE] }], ...extra,
  ]

  it('voids a close with a reason, after the confirmation', async () => {
    const { writes } = server(routes([[/^POST \/retail\/closes\/3\/void\/$/, { close: { ...CLOSE, voided: true } }]]))
    renderUi(<CloseTab user={admin} />)
    fireEvent.click(await screen.findByTestId('retail-close-void-3'))
    const modal = await screen.findByTestId('retail-close-void-modal')
    fireEvent.change(within(modal).getByTestId('retail-close-void-reason'), { target: { value: 'Chiusura registrata due volte' } })
    fireEvent.click(within(modal).getByRole('button', { name: 'Annulla la chiusura' }))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/retail/closes/3/void/', body: { reason: 'Chiusura registrata due volte' } }]))
    await waitFor(() => expect(screen.queryByTestId('retail-close-void-modal')).toBeNull())
  })

  it('puts the units of a return back on sale with a reason', async () => {
    const { writes } = server(routes([[/^POST \/retail\/restock\/$/, { restocked: 1 }]]))
    renderUi(<CloseTab user={admin} />)
    expect(await screen.findByTestId('retail-quarantine-units-11-7')).toHaveTextContent('2')
    fireEvent.click(screen.getByTestId('retail-restock-11-7'))
    const modal = await screen.findByTestId('retail-restock-modal')
    fireEvent.change(within(modal).getByTestId('retail-restock-units'), { target: { value: '1' } })
    fireEvent.change(within(modal).getByTestId('retail-restock-reason'), { target: { value: 'Confezione integra controllata' } })
    fireEvent.click(within(modal).getByRole('button', { name: 'Rimetti in vendita' }))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/retail/restock/',
      body: { run_id: 11, format_id: 7, units: 1, reason: 'Confezione integra controllata' } }]))
  })

  it('gives the office no void of a close and no restock while the policy says administrators', async () => {
    server(routes())
    renderUi(<CloseTab user={office} />)
    expect(await screen.findByTestId('retail-close-match-3')).toBeInTheDocument()
    expect(screen.queryByTestId('retail-close-void-3')).toBeNull()
    expect(screen.queryByTestId('retail-restock-11-7')).toBeNull()
  })

  it('shows the documents without a payment split, on the register of the day and on the close compared with them', async () => {
    const day = { ...DAY, registers: [{ rt_serial: '99MEY000001', documents: 3, total: '34.00', cash: '10.00', electronic: '14.00', not_collected: '0.00',
      unsplit: '10.00', close: null }] }
    const close = { ...CLOSE, total_amount: '34.00', comparison: { matches: true, documents: 3, expected_unsplit: '10.00', difference_total: '0.00',
      expected_cash: '10.00', difference_cash: '10.00', expected_electronic: '14.00', difference_electronic: '0.00' } }
    server([['/retail/day/', day], ['/retail/closes/', page([close, { ...close, id: 4, z_number: '0013', comparison: { ...close.comparison, expected_unsplit: '0.00' } }])],
      ['/retail/s0/', page([])], ['/retail/quarantine/', { results: [] }]])
    renderUi(<CloseTab user={office} />)
    const register = await screen.findByTestId('retail-register-99MEY000001')
    expect(register).toHaveTextContent('Registratore 99MEY000001: 3 documenti, netto 34,00 €')
    expect(within(register).getByTestId('retail-register-unsplit-99MEY000001'))
      .toHaveTextContent('10,00 € da documenti senza ripartizione: nella chiusura possono stare in contanti, elettronico o non riscosso.')
    expect(await screen.findByTestId('retail-close-unsplit-3')).toHaveTextContent('10,00 € senza ripartizione')
    expect(screen.getByTestId('retail-close-match-4')).toBeInTheDocument()
    expect(screen.queryByTestId('retail-close-unsplit-4')).toBeNull()
  })

  it('says why a close is refused, and keeps saying it when the day is read again', async () => {
    let listed = 0
    server([
      ['/retail/day/', DAY], ['/retail/closes/', () => page((listed += 1) > 1 ? [CLOSE, { ...CLOSE, id: 4, z_number: '0013' }] : [CLOSE])],
      ['/retail/s0/', page([])], ['/retail/quarantine/', { results: [] }],
      [/^POST \/retail\/closes\/$/, [{ code: 'daily_close_exists', detail: 'Chiusura già registrata.' }, 409]],
    ])
    renderUi(<CloseTab user={office} />)
    expect(await screen.findByTestId('retail-close-rt_serial')).toHaveValue('99MEY000001')
    fireEvent.change(screen.getByTestId('retail-close-z_number'), { target: { value: '0012' } })
    fireEvent.change(screen.getByTestId('retail-close-total_amount'), { target: { value: '24.00' } })
    fireEvent.change(screen.getByTestId('retail-close-amount_cash'), { target: { value: '10.00' } })
    fireEvent.change(screen.getByTestId('retail-close-amount_electronic'), { target: { value: '14.00' } })
    fireEvent.click(screen.getByTestId('retail-close-save'))
    expect(await screen.findByTestId('retail-close-error')).toHaveTextContent('La chiusura di questo registratore e giorno è già registrata.')
    // a sale at the counter announced: the day read again (its new close drawn) leaves the refusal on screen
    act(() => { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'retail.updated', id: 22, status: 'confirmed' } })) })
    expect(await screen.findByTestId('retail-close-match-4')).toBeInTheDocument()
    expect(screen.getByTestId('retail-close-error')).toHaveTextContent('La chiusura di questo registratore e giorno è già registrata.')
  })

  it('leaves the refusal of a close behind when another day is chosen', async () => {
    const { fetchMock } = server(routes([[/^POST \/retail\/closes\/$/, [{ code: 'daily_close_exists', detail: 'Chiusura già registrata.' }, 409]]]))
    renderUi(<CloseTab user={office} />)
    expect(await screen.findByTestId('retail-close-rt_serial')).toHaveValue('99MEY000001')
    fireEvent.change(screen.getByTestId('retail-close-z_number'), { target: { value: '0012' } })
    fireEvent.change(screen.getByTestId('retail-close-total_amount'), { target: { value: '24.00' } })
    fireEvent.change(screen.getByTestId('retail-close-amount_cash'), { target: { value: '10.00' } })
    fireEvent.change(screen.getByTestId('retail-close-amount_electronic'), { target: { value: '14.00' } })
    fireEvent.click(screen.getByTestId('retail-close-save'))
    expect(await screen.findByTestId('retail-close-error')).toHaveTextContent('La chiusura di questo registratore e giorno è già registrata.')
    fireEvent.change(screen.getByTestId('retail-close-day'), { target: { value: '2026-11-25' } })
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/retail/day/?date=2026-11-25'))).toBe(true))
    expect(screen.queryByTestId('retail-close-error')).toBeNull()
  })

  it('says when the day cannot be read', async () => {
    server([['/retail/day/', [{ detail: 'Errore del server' }, 500]], ['/retail/closes/', page([])], ['/retail/s0/', page([])],
      ['/retail/quarantine/', { results: [] }]])
    renderUi(<CloseTab user={office} />)
    expect(await screen.findByTestId('retail-close-error')).toBeInTheDocument()
  })

  it('reads the day again from the retry of a failed read', async () => {
    let reads = 0
    server([['/retail/day/', () => ((reads += 1) === 1 ? [{ detail: 'Errore del server' }, 500] : DAY)], ['/retail/closes/', page([])],
      ['/retail/s0/', page([])], ['/retail/quarantine/', { results: [] }]])
    renderUi(<CloseTab user={office} />)
    const alert = await screen.findByTestId('retail-close-error')
    expect(screen.queryByTestId('retail-day-total')).toBeNull()
    fireEvent.click(within(alert).getByRole('button', { name: 'Riprova' }))
    expect(await screen.findByTestId('retail-day-total')).toHaveTextContent('24,00 €')
    expect(screen.queryByTestId('retail-close-error')).toBeNull()
    expect(reads).toBe(2)
  })

  it('offers no retry with a refused close: the retry reads, it does not record', async () => {
    server(routes([[/^POST \/retail\/closes\/$/, [{ code: 'daily_close_exists', detail: 'Chiusura già registrata.' }, 409]]]))
    renderUi(<CloseTab user={office} />)
    expect(await screen.findByTestId('retail-close-rt_serial')).toHaveValue('99MEY000001')
    fireEvent.change(screen.getByTestId('retail-close-z_number'), { target: { value: '0012' } })
    fireEvent.change(screen.getByTestId('retail-close-total_amount'), { target: { value: '24.00' } })
    fireEvent.change(screen.getByTestId('retail-close-amount_cash'), { target: { value: '10.00' } })
    fireEvent.change(screen.getByTestId('retail-close-amount_electronic'), { target: { value: '14.00' } })
    fireEvent.click(screen.getByTestId('retail-close-save'))
    const alert = await screen.findByTestId('retail-close-error')
    expect(alert).toHaveTextContent('La chiusura di questo registratore e giorno è già registrata.')
    expect(within(alert).queryByRole('button', { name: 'Riprova' })).toBeNull()
  })

  it('asks the close number without an example in the field: its four digits are in the hint', async () => {
    server(routes())
    renderUi(<CloseTab user={office} />)
    const number = await screen.findByTestId('retail-close-z_number')
    expect(number).not.toHaveAttribute('placeholder')
    expect(number).toHaveAccessibleDescription('4 cifre, come stampato.')
  })
})
