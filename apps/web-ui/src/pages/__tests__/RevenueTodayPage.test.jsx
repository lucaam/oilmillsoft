import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// the partita lines stay mounted in the customer's details, with the row's lines
const { partitaLines } = vi.hoisted(() => ({ partitaLines: vi.fn(() => null) }))
vi.mock('../../features/pricing/RevenuePartitaLines', () => ({ default: partitaLines }))

import { notifications } from '@mantine/notifications'
import RevenueTodayPage, { periodRange, revenueRow } from '../RevenueTodayPage'
import UiProvider from '../../ui/UiProvider'

const MARIO = {
  customer_id: 1,
  customer_number: 'C0001',
  customer_name: 'Mario Rossi',
  total_kg: '499.750',
  price_per_kg: '0.15',
  amount_due: '74.97',
  weighings: [
    { id: 1, occurred_at: '2026-11-13T05:00:00Z', net_kg: '312.500', price_per_kg: '0.1500', amount: '46.88' },
    { id: 2, occurred_at: '2026-11-13T05:20:00Z', net_kg: '187.250', price_per_kg: '0.1500', amount: '28.09' },
  ],
  partita_lines: [{ id: 9, kind: 'service' }],
}
const ANNA = {
  customer_id: 2,
  customer_number: 'C0002',
  customer_name: 'Anna Maria De Luca',
  total_kg: '198.000',
  price_per_kg: '0.20',
  amount_due: '0.00',
  weighings: [{ id: 3, occurred_at: '2026-11-13T06:20:00Z', net_kg: '198.000', price_per_kg: '0.0000', amount: '0.00' }],
  partita_lines: [],
}

let fetchMock
beforeEach(() => {
  // the toasts of the earlier tests: Mantine keeps them in one store
  notifications.clean()
  partitaLines.mockClear()
  fetchMock = vi.fn(async (url, options = {}) => {
    if (options.method === 'PATCH') return { ok: true, status: 200, json: async () => ({ ...MARIO }) }
    return { ok: true, status: 200, json: async () => ({ customers: [MARIO, ANNA], totals: { customers: 2, total_kg: '697.750', amount_due: '74.97' } }) }
  })
  vi.stubGlobal('fetch', fetchMock)
})

const renderPage = (role = 'admin', entry = '/revenue_today?date_from=2026-11-13&date_to=2026-11-13') => render(
  <UiProvider env="test">
    <MemoryRouter initialEntries={[entry]}>
      <RevenueTodayPage user={{ role, username: `e2e.${role}` }} />
    </MemoryRouter>
  </UiProvider>,
)

describe('revenue rows and periods', () => {
  it('uses the price the backend applied, or "prezzi diversi" when it says mixed_prices', () => {
    // new shape: price_per_kg is the applied price (here unlike the lines, to tell them apart)
    expect(revenueRow({ ...MARIO, price_per_kg: '0.1400', mixed_prices: false })).toMatchObject({ price_text: '0.14', mixed_prices: false, missing_price: false })
    expect(revenueRow({ ...MARIO, price_per_kg: null, mixed_prices: true })).toMatchObject({ price_text: null, price_value: null, mixed_prices: true, missing_price: false })
    expect(revenueRow({ ...MARIO, price_per_kg: null, mixed_prices: true, weighings: [] })).toMatchObject({ mixed_prices: true, missing_price: false })
    expect(revenueRow({ ...ANNA, price_per_kg: '0.0000', mixed_prices: false })).toMatchObject({ missing_price: true })
  })

  it('tells the rows with weighings from those with partita lines only, and the rows without a price', () => {
    expect(revenueRow({ ...ANNA, price_per_kg: '0.0000', mixed_prices: false })).toMatchObject({ has_weighings: true, missing_price: true })
    expect(revenueRow({ ...MARIO, price_per_kg: '0.1500', mixed_prices: false })).toMatchObject({ has_weighings: true, missing_price: false })
    // a customer with only a partita line in the period: no weighing, no price
    expect(revenueRow({ ...MARIO, total_kg: '0.000', price_per_kg: null, mixed_prices: false, weighings: [] })).toMatchObject({ has_weighings: false, missing_price: true, price_text: null })
  })

  it('computes the presets in whole days', () => {
    expect(periodRange('today', '2026-11-13')).toEqual(['2026-11-13', '2026-11-13'])
    expect(periodRange('yesterday', '2026-03-01')).toEqual(['2026-02-28', '2026-02-28'])
    expect(periodRange('week', '2026-11-13')).toEqual(['2026-11-07', '2026-11-13'])
    expect(periodRange('yesterday', '2026-03-29')).toEqual(['2026-03-28', '2026-03-28']) // the night of daylight saving time
    expect(periodRange('week', '2026-03-31')).toEqual(['2026-03-25', '2026-03-31'])
  })
})

describe('RevenueTodayPage', () => {
  it('asks the server for the period in the address and formats the API strings', async () => {
    renderPage()
    const row = await screen.findByTestId('revenue-row-C0001')
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/revenue/customers/?date_from=2026-11-13&date_to=2026-11-13')
    expect(row).toHaveTextContent('499,75 kg')
    expect(row).toHaveTextContent('0,15 €/kg')
    expect(row).toHaveTextContent('74,97 €')
    expect(screen.getByTestId('revenue-stat-total')).toHaveTextContent('74,97 €')
    // the details start open (grouped weighings), with the partita lines under the weighings
    expect(screen.getAllByTestId('revenue-details-panel')).toHaveLength(2)
    expect(partitaLines.mock.calls.some(([props]) => props.lines === MARIO.partita_lines)).toBe(true)
  })

  it('sums the period in four figures, each name above its value as on the dashboard', async () => {
    renderPage()
    await screen.findByTestId('revenue-row-C0001')
    expect(screen.getByTestId('revenue-stat-total')).toHaveTextContent(/^Totale stimato74,97 €$/)
    expect(screen.getByTestId('revenue-stat-olives')).toHaveTextContent(/^Olive pesate \(validate\)697,8 kg$/)
    // Anna's weighing has no price: one customer of two is priced
    expect(screen.getByTestId('revenue-stat-with_price')).toHaveTextContent(/^Clienti con prezzo1$/)
    expect(screen.getByTestId('revenue-stat-avg_price')).toHaveTextContent(/^Prezzo medio0,15 €\/kg$/)
  })

  it('shows a dash in the figures when the revenue could not be read, never a zero', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => null }))
    renderPage()
    await screen.findByTestId('data-table-error')
    for (const [key, name] of [['total', 'Totale stimato'], ['olives', 'Olive pesate (validate)'], ['with_price', 'Clienti con prezzo'], ['avg_price', 'Prezzo medio']]) {
      expect(screen.getByTestId(`revenue-stat-${key}`)).toHaveTextContent(`${name}—`)
    }
  })

  it('is titled as its menu entry, the period and the time it was read in the line under it (the totals are the figures\')', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-13T09:42:00Z'))
    try {
      renderPage()
      await screen.findByTestId('revenue-row-C0001')
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Ricavi di oggi$/)
      expect(screen.getByTestId('page-description')).toHaveTextContent(/^Ricavi stimati — 13\/11\/2026 · aggiornati alle 10:42$/)
    } finally {
      vi.useRealTimers()
    }
  })

  it('on a phone starts with the details closed, and opens those of a customer on its button', async () => {
    window.innerWidth = 412
    try {
      renderPage()
      const card = await screen.findByTestId('revenue-row-C0001')
      expect(screen.queryByTestId('revenue-details-panel')).toBeNull()
      const details = within(card).getByTestId('revenue-details')
      expect(details).toHaveTextContent('Dettagli')
      fireEvent.click(details)
      expect(within(card).getByTestId('revenue-details-panel')).toBeInTheDocument()
      expect(screen.getAllByTestId('revenue-details-panel')).toHaveLength(1)
      expect(within(card).getByTestId('revenue-details')).toHaveTextContent('Nascondi dettagli')
      fireEvent.click(within(card).getByTestId('revenue-details'))
      expect(screen.queryByTestId('revenue-details-panel')).toBeNull()
    } finally {
      window.innerWidth = 1024
    }
  })

  it('shows the time of a weighing for one day, the day and the time over more days, never the seconds', async () => {
    const { unmount } = renderPage()
    const [panel] = await screen.findAllByTestId('revenue-details-panel')
    expect(within(panel).getByRole('columnheader', { name: 'Ora pesata' })).toBeInTheDocument()
    expect(within(panel).getByText('06:00')).toBeInTheDocument()
    unmount()
    renderPage('admin', '/revenue_today?date_from=2026-11-07&date_to=2026-11-13')
    const [week] = await screen.findAllByTestId('revenue-details-panel')
    expect(within(week).getByRole('columnheader', { name: 'Data e ora' })).toBeInTheDocument()
    expect(within(week).getByText('13/11/26, 06:00')).toBeInTheDocument()
    expect(week).not.toHaveTextContent('06:00:00')
    expect(within(week).getByRole('table', { name: 'Pesate' })).toBeInTheDocument()
  })

  it('a period preset reloads the revenue of that period', async () => {
    renderPage('admin', '/revenue_today?date_from=2026-11-01&date_to=2026-11-02')
    await screen.findByTestId('revenue-row-C0001')
    fireEvent.click(screen.getByTestId('revenue-period-week'))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => /date_from=\d{4}-\d{2}-\d{2}&date_to=\d{4}-\d{2}-\d{2}$/.test(url) && !url.includes('2026-11-01'))).toBe(true))
    expect(screen.getByTestId('revenue-period-week')).toHaveAttribute('aria-pressed', 'true')
  })

  it('changes a price from the modal with the typed decimal, never a float', async () => {
    renderPage('admin')
    const row = await screen.findByTestId('revenue-row-C0001')
    fireEvent.click(within(row).getByTestId('revenue-edit-price'))
    const modal = await screen.findByTestId('revenue-price-modal')
    const input = within(modal).getByTestId('revenue-price-input')
    expect(input).toHaveValue('0,15')
    fireEvent.change(input, { target: { value: '0,135' } })
    // 312.5 x 0.135 = 42.1875 -> 42.19; 187.25 x 0.135 = 25.27875 -> 25.28
    expect(within(modal).getByTestId('revenue-price-preview')).toHaveTextContent('67,47 €')
    fireEvent.click(within(modal).getByTestId('revenue-price-save'))

    await waitFor(() => expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(true))
    const [url, options] = fetchMock.mock.calls.find(([, call]) => call?.method === 'PATCH')
    expect(url).toBe('/api/v1/revenue/customers/1/')
    expect(JSON.parse(options.body)).toEqual({ price_per_kg: '0.135', date_from: '2026-11-13', date_to: '2026-11-13' })
  })

  it('names the partite with closed charges that refused the repricing (all or nothing, 409)', async () => {
    const lines = [{ id: 9, kind: 'manual', ticket_id: 41, queue_number: 17, closed: true }]
    fetchMock.mockImplementation(async (url, options = {}) => {
      if (options.method === 'PATCH') {
        return {
          ok: false,
          status: 409,
          headers: new Headers(),
          json: async () => ({ detail: 'Alcune pesate sono in partite con addebiti chiusi.', code: 'charges_closed', weighing_ids: [1, 2], queue_ticket_ids: [41, 52] }),
        }
      }
      // partita 52 is not among the row's lines (dated before the period): read from the queue
      if (String(url).endsWith('/queue-tickets/52/')) return { ok: true, status: 200, json: async () => ({ id: 52, queue_number: 23 }) }
      return { ok: true, status: 200, json: async () => ({ customers: [{ ...MARIO, partita_lines: lines }, ANNA], totals: { customers: 2, total_kg: '697.750', amount_due: '74.97' } }) }
    })
    renderPage('admin')
    fireEvent.click(within(await screen.findByTestId('revenue-row-C0001')).getByTestId('revenue-edit-price'))
    const modal = await screen.findByTestId('revenue-price-modal')
    fireEvent.change(within(modal).getByTestId('revenue-price-input'), { target: { value: '0.18' } })
    fireEvent.click(within(modal).getByTestId('revenue-price-save'))

    const blocked = await within(modal).findByTestId('revenue-price-blocked')
    expect(blocked).toHaveTextContent('Prezzo non cambiato: alcune partite hanno gli addebiti chiusi')
    expect(within(blocked).getByTestId('revenue-price-blocked-partite')).toHaveTextContent('Partite: n. 17, n. 23')
    expect(within(blocked).getByTestId('revenue-price-blocked-weighings')).toHaveTextContent('Pesate: 1, 2')
    // the modal stays, nothing was repriced, and no success toast
    expect(screen.getByTestId('revenue-price-modal')).toBeInTheDocument()
    expect(screen.queryByTestId('toast')).toBeNull()
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/queue-tickets/'))).toHaveLength(1)
  })

  it('refuses a price with more than 4 decimals without sending it', async () => {
    renderPage('admin')
    fireEvent.click(within(await screen.findByTestId('revenue-row-C0001')).getByTestId('revenue-edit-price'))
    const modal = await screen.findByTestId('revenue-price-modal')
    fireEvent.change(within(modal).getByTestId('revenue-price-input'), { target: { value: '0.12345' } })
    expect(within(modal).getByTestId('revenue-price-save')).toBeDisabled()
  })

  it('gives the office no price editing (administrators reprice)', async () => {
    renderPage('office')
    const row = await screen.findByTestId('revenue-row-C0001')
    expect(within(row).queryByTestId('revenue-edit-price')).toBeNull()
  })

  it('shows a failed load as an error with a retry, not as "no revenue"', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => null }))
    renderPage()
    expect(await screen.findByTestId('data-table-error')).toHaveTextContent('Impossibile caricare i ricavi (HTTP 500)')
    expect(screen.queryByText('Nessun ricavo nel periodo')).toBeNull()
  })

  it('refuses a range longer than the server allows without asking it, and stops loading', async () => {
    renderPage('admin', '/revenue_today?date_from=2025-01-01&date_to=2026-11-13')
    expect(await screen.findByTestId('revenue-range-invalid')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    // the first load of an invalid range never spins forever
    await waitFor(() => expect(screen.queryByTestId('data-table-loading')).toBeNull())
  })

  it('shows the average of the prices exactly and "prezzi diversi" from the backend', async () => {
    fetchMock.mockImplementation(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        customers: [
          { ...MARIO, price_per_kg: '0.1500', mixed_prices: false },
          { ...ANNA, customer_id: 3, customer_number: 'C0003', price_per_kg: '0.1350', mixed_prices: false, weighings: [{ ...ANNA.weighings[0], price_per_kg: '0.1350' }] },
          { ...ANNA, price_per_kg: null, mixed_prices: true, weighings: [] },
        ],
        totals: { customers: 3, total_kg: '895.750', amount_due: '74.97' },
      }),
    }))
    renderPage()
    expect(await screen.findByTestId('revenue-row-C0002')).toHaveTextContent('Prezzi diversi')
    // only the rows with one price count: (0.15 + 0.135) / 2 = 0.1425 (float: 0.14250000000000002)
    expect(screen.getByTestId('revenue-stat-avg_price')).toHaveTextContent('0,1425 €/kg')
  })

  it('reloads when a weighing is deleted elsewhere (weighing.deleted)', async () => {
    renderPage()
    await screen.findByTestId('revenue-row-C0001')
    const before = fetchMock.mock.calls.length
    window.dispatchEvent(new CustomEvent('oilmill:data-changed', { detail: { event: 'weighing.deleted', id: 7 } }))
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(before))
  })
})
