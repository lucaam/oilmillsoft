import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_CHANGED_EVENT, RESYNC_EVENT } from '../../lib/api'
import { renderUi } from '../../test/renderUi'

// The SIAN deadlines, replaced by a marker that records its props: the dashboard's own requests
// stay the ones counted below.
const { deadlines, panel } = vi.hoisted(() => ({ deadlines: [], panel: { mounts: 0 } }))
vi.mock('../../features/sian/SianDeadlinesPanel', async () => {
  const { useEffect } = await import('react')
  return {
    default: function SianDeadlinesPanelMock({ user }) {
      deadlines.push(user)
      // a new mount reads the deadlines again
      useEffect(() => { panel.mounts += 1 }, [])
      return <div data-test-subj="sian-deadlines-slot">{user.role}</div>
    },
  }
})

import Dashboard, { REFRESH_DELAY_MS } from '../Dashboard'

const CURRENT = { id: 4, label: '2026/27', start_date: '2026-07-01', end_date: '2027-06-30', is_current: true }
const CAMPAIGNS = [
  { id: 4, label: '2026/27', is_current: true },
  { id: 3, label: '2025/26', is_current: false },
  { id: 2, label: '2024/25', is_current: false },
]
const summary = (weighings, oliveKg) => ({
  period: 'week',
  campaign: CURRENT,
  previous_campaign: { id: 3, label: '2025/26' },
  devices: [],
  totals: {
    customers: 18,
    customers_total: 61,
    weighings,
    queued_tickets: 2,
    olive_kg_today: oliveKg,
    oil_kg_total: '65.00',
    oil_kg_third_party: '52.10',
    oil_kg_own: '12.90',
    oil_liters_total: '70.95',
    storage_tanks: 2,
    active_tanks: 1,
    oil_in_tanks_total: '41.25',
  },
  period_stats: { total_kg: '599.750', count: 3, max_kg: null, min_kg: null },
  operations: { kpis: {}, queue_snapshot: {}, predictions: [] },
  charts: {
    period_weights: [{ date: '2026-11-13', label: '13/11', kg: '499.750' }],
    queue_by_status: [{ status: 'milling', label: 'Milling', count: 1 }],
    oil_by_tank: [{ tank: 'Botte Nord', code: 'T001', liters: '41.25', capacity_liters: '1200.00', fill_percentage: '3.4', status: 'in_use' }],
  },
})

let responses
let fetchMock
// the summaries asked so far (the campaigns of the selector are read once, apart)
const summaryCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('/dashboard/summary/'))
beforeEach(() => {
  deadlines.length = 0
  panel.mounts = 0
  responses = [summary(8, '499.750'), summary(9, '623.250')]
  fetchMock = vi.fn(async (url) => {
    if (String(url).endsWith('/campaigns/')) return { ok: true, status: 200, json: async () => ({ results: CAMPAIGNS }) }
    const body = responses[Math.min(summaryCalls().length - 1, responses.length - 1)]
    return { ok: true, status: 200, json: async () => (typeof body === 'function' ? body(String(url)) : body) }
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
})

const renderPage = (route = '/dashboard') => renderUi(<Dashboard user={{ role: 'office', username: 'e2e.office' }} />, { route })
const emit = (event) => act(() => {
  window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event, id: 1 } }))
})

describe('Dashboard', () => {
  it('shows the decimal strings of the API through format.js', async () => {
    renderPage()
    expect(await screen.findByTestId('dashboard-metric-olive-today-value')).toHaveTextContent('499,75 kg')
    expect(screen.getByTestId('dashboard-metric-oil-produced-value')).toHaveTextContent('65 kg')
    expect(screen.getByTestId('dashboard-metric-oil-split')).toHaveTextContent('70,95 L · conto terzi 52,1 kg · conto proprio 12,9 kg')
    expect(screen.getByTestId('dashboard-metric-oil-in-tanks-value')).toHaveTextContent('41,25 L')
    expect(screen.getByTestId('dashboard-period-total')).toHaveTextContent('600 kg')
    // no weighing extremes in the payload: a dash, not "0 kg"
    expect(screen.getByText('Massimo').nextSibling).toHaveTextContent('—')
    expect(screen.getByTestId('dashboard-queue-milling')).toHaveTextContent('In molitura')
  })

  it('reloads once after a burst of weighing events, without a page reload', async () => {
    renderPage()
    expect(await screen.findByTestId('dashboard-metric-weighings-value')).toHaveTextContent('8')
    emit('weighing.created')
    emit('weighing.updated')
    emit('queue.updated')
    await waitFor(() => expect(screen.getByTestId('dashboard-metric-weighings-value')).toHaveTextContent('9'), { timeout: REFRESH_DELAY_MS + 4000 })
    expect(summaryCalls()).toHaveLength(2)
    expect(screen.getByTestId('dashboard-metric-olive-today-value')).toHaveTextContent('623,25 kg')
  })

  it('ignores events that do not change its numbers and reloads after a resync', async () => {
    renderPage()
    await screen.findByTestId('dashboard-metric-weighings-value')
    emit('notification.sent')
    await new Promise((resolve) => setTimeout(resolve, REFRESH_DELAY_MS + 200))
    expect(summaryCalls()).toHaveLength(1)

    act(() => {
      window.dispatchEvent(new CustomEvent(RESYNC_EVENT, { detail: { source: 'websocket' } }))
    })
    await waitFor(() => expect(summaryCalls()).toHaveLength(2), { timeout: REFRESH_DELAY_MS + 4000 })
  })

  it('refreshes every 60 s by itself, without events, and stops when it unmounts', async () => {
    // only the interval is fake: the requests and React's own timers stay real
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { unmount } = renderPage()
    expect(await screen.findByTestId('dashboard-metric-weighings-value')).toHaveTextContent('8')
    expect(summaryCalls()).toHaveLength(1)
    act(() => { vi.advanceTimersByTime(59_999) })
    expect(summaryCalls()).toHaveLength(1)
    act(() => { vi.advanceTimersByTime(1) })
    await waitFor(() => expect(screen.getByTestId('dashboard-metric-weighings-value')).toHaveTextContent('9'))
    expect(summaryCalls()).toHaveLength(2)
    act(() => { vi.advanceTimersByTime(60_000) })
    await waitFor(() => expect(summaryCalls()).toHaveLength(3))
    unmount()
    act(() => { vi.advanceTimersByTime(120_000) })
    expect(summaryCalls()).toHaveLength(3)
  })

  it('formats the operations KPIs the same as numbers or as decimal strings', async () => {
    const kpis = (shape) => ({
      avg_weighing_to_queue_minutes: shape(12.5),
      avg_queue_to_milling_minutes: shape(30),
      avg_milling_minutes: shape(48.25),
      avg_total_cycle_minutes: shape(90.75),
      throughput_liters_per_hour: shape(120.5),
    })
    for (const shape of [(value) => value, (value) => value.toFixed(2)]) {
      responses = [{ ...summary(8, '499.750'), operations: { kpis: kpis(shape), queue_snapshot: { predicted_next_start_in_minutes: shape(7.5) }, predictions: [] } }]
      fetchMock.mockClear()
      const { unmount } = renderPage()
      expect(await screen.findByText('12,5 min')).toBeInTheDocument()
      expect(screen.getByText('48,3 min')).toBeInTheDocument()
      expect(screen.getByText(/120,5 L/)).toBeInTheDocument()
      expect(screen.queryByText(/NaN/)).toBeNull()
      unmount()
    }
  })

  it('keeps the numbers on screen when a refresh fails, with the error and the time they are from', async () => {
    renderPage()
    expect(await screen.findByTestId('dashboard-metric-weighings-value')).toHaveTextContent('8')
    fetchMock.mockImplementation(async () => ({ ok: false, status: 502, json: async () => null }))
    emit('weighing.created')
    const alert = await screen.findByTestId('dashboard-error', {}, { timeout: REFRESH_DELAY_MS + 4000 })
    expect(alert).toHaveTextContent('Impossibile caricare la dashboard. (HTTP 502)')
    expect(alert).toHaveTextContent(/Dati delle \d\d:\d\d, non aggiornati\./)
    expect(within(alert).getByTestId('dashboard-error-retry')).toBeInTheDocument()
    expect(screen.getByTestId('dashboard-metric-weighings-value')).toHaveTextContent('8')
    expect(screen.getByTestId('dashboard-updated')).toBeInTheDocument()
  })

  it('shows the error and its retry, and no zeros, when the first read fails', async () => {
    const failing = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ detail: 'Errore del server.' }) }))
    responses = [failing]
    fetchMock.mockImplementation(async (url) => {
      if (String(url).endsWith('/campaigns/')) return { ok: true, status: 200, json: async () => ({ results: CAMPAIGNS }) }
      return failing(url)
    })
    renderPage()
    const alert = await screen.findByTestId('dashboard-error')
    expect(alert).toHaveTextContent('Errore del server.')
    expect(alert).not.toHaveTextContent('non aggiornati')
    // no figures, charts or tables that would read as an empty mill
    expect(screen.queryByTestId('dashboard-metric-customers')).toBeNull()
    expect(screen.queryByTestId('dashboard-metric-oil-in-tanks')).toBeNull()
    expect(screen.queryByText('Pesate della settimana')).toBeNull()
    expect(screen.queryByText('Riempimento botti')).toBeNull()
    expect(screen.queryByTestId('dashboard-updated')).toBeNull()
    // the SIAN deadlines read on their own: they stay
    expect(screen.getByTestId('sian-deadlines-slot')).toBeInTheDocument()

    fetchMock.mockImplementation(async (url) => {
      if (String(url).endsWith('/campaigns/')) return { ok: true, status: 200, json: async () => ({ results: CAMPAIGNS }) }
      return { ok: true, status: 200, json: async () => summary(8, '499.750') }
    })
    fireEvent.click(within(alert).getByTestId('dashboard-error-retry'))
    expect(await screen.findByTestId('dashboard-metric-weighings-value')).toHaveTextContent('8')
    expect(screen.queryByTestId('dashboard-error')).toBeNull()
    // the SIAN panel stayed mounted through the error and the retry: it did not read again
    expect(panel.mounts).toBe(1)
  })

  it('shows no numbers of another period when the read of the chosen one fails', async () => {
    renderPage()
    expect(await screen.findByTestId('dashboard-metric-weighings-value')).toHaveTextContent('8')
    fetchMock.mockImplementation(async (url) => {
      if (String(url).endsWith('/campaigns/')) return { ok: true, status: 200, json: async () => ({ results: CAMPAIGNS }) }
      return { ok: false, status: 500, json: async () => null }
    })
    fireEvent.click(screen.getByText('Giorno'))
    const alert = await screen.findByTestId('dashboard-error')
    expect(alert).toHaveTextContent('Impossibile caricare la dashboard.')
    expect(alert).not.toHaveTextContent('non aggiornati')
    expect(screen.queryByTestId('dashboard-metric-weighings')).toBeNull()
    expect(screen.queryByText('Pesate del giorno')).toBeNull()
  })

  it('shows no numbers of another campaign when the read of the chosen one fails', async () => {
    const PAST = { id: 3, label: '2025/26', start_date: '2025-07-01', end_date: '2026-06-30', is_current: false }
    responses = [{ ...summary(140, '0.000'), campaign: PAST }]
    renderPage('/dashboard?campaign=3')
    expect(await screen.findByTestId('dashboard-metric-weighings-value')).toHaveTextContent('140')
    fetchMock.mockImplementation(async (url) => {
      if (String(url).endsWith('/campaigns/')) return { ok: true, status: 200, json: async () => ({ results: CAMPAIGNS }) }
      return { ok: false, status: 500, json: async () => null }
    })
    const selector = screen.getByTestId('dashboard-campaign')
    await waitFor(() => expect(selector.options).toHaveLength(3))
    fireEvent.change(selector, { target: { value: '2' } })
    const alert = await screen.findByTestId('dashboard-error')
    expect(alert).not.toHaveTextContent('non aggiornati')
    expect(screen.queryAllByTestId(/^dashboard-metric-/)).toHaveLength(0)
  })

  it('takes a past campaign on hand for the current one no more, once no campaign is chosen', async () => {
    const PAST = { id: 2, label: '2024/25', start_date: '2024-07-01', end_date: '2025-06-30', is_current: false }
    responses = [{ ...summary(140, '0.000'), campaign: PAST, previous_campaign: null }]
    // the address loses its ?campaign= (back, a link to /dashboard)
    function Back() {
      const navigate = useNavigate()
      return <button type="button" onClick={() => navigate('/dashboard')}>back</button>
    }
    renderUi(<><Dashboard user={{ role: 'office', username: 'e2e.office' }} /><Back /></>, { route: '/dashboard?campaign=2' })
    expect(await screen.findByTestId('dashboard-metric-weighings-value')).toHaveTextContent('140')
    fetchMock.mockImplementation(async (url) => {
      if (String(url).endsWith('/campaigns/')) return { ok: true, status: 200, json: async () => ({ results: CAMPAIGNS }) }
      return { ok: false, status: 500, json: async () => null }
    })
    fireEvent.click(screen.getByText('back'))
    await waitFor(() => expect(String(summaryCalls().at(-1)[0])).toBe('/api/v1/dashboard/summary/?period=week'))
    expect(await screen.findByTestId('dashboard-error')).not.toHaveTextContent('non aggiornati')
    expect(screen.queryAllByTestId(/^dashboard-metric-/)).toHaveLength(0)
  })

  it('keeps the answer of the latest read when an older one comes back after it', async () => {
    let releaseWeek
    fetchMock.mockImplementation(async (url) => {
      if (String(url).endsWith('/campaigns/')) return { ok: true, status: 200, json: async () => ({ results: CAMPAIGNS }) }
      // the week's answer is held past the abort of its request, as when its headers had already come
      if (String(url).includes('period=week')) {
        await new Promise((resolve) => { releaseWeek = resolve })
        return { ok: true, status: 200, json: async () => summary(8, '499.750') }
      }
      return { ok: true, status: 200, json: async () => ({ ...summary(9, '623.250'), period: 'day' }) }
    })
    renderPage()
    await waitFor(() => expect(releaseWeek).toBeTypeOf('function'))
    fireEvent.click(screen.getByText('Giorno'))
    expect(await screen.findByTestId('dashboard-metric-weighings-value')).toHaveTextContent('9')
    await act(async () => { releaseWeek() })
    expect(screen.getByTestId('dashboard-metric-weighings-value')).toHaveTextContent('9')
    expect(screen.getByText('Pesate del giorno')).toBeInTheDocument()
    expect(screen.getByTestId('dashboard-metric-olive-today-value')).toHaveTextContent('623,25 kg')
  })

  it('puts the figures two per row on a phone', async () => {
    renderPage()
    const tile = await screen.findByTestId('dashboard-metric-customers')
    // Mantine writes the columns of a responsive grid in the inline style before it: the first rule is the phone's
    const css = tile.parentElement.previousElementSibling
    expect(css.tagName).toBe('STYLE')
    expect(css.textContent.split('@media')[0]).toContain('--sg-cols:2;')
  })

  it.each([
    [{ queued: 3, predicted_next_start_in_minutes: '12.5' }, 'Prossimo avvio molitura previsto tra 12,5 minuti'],
    [{ queued: 2, predicted_next_start_in_minutes: 0 }, 'La prossima partita in coda può entrare in molitura subito.'],
    [{ queued: 0, predicted_next_start_in_minutes: 0 }, 'Nessuna partita in coda da avviare.'],
  ])('says when the next milling starts (%o)', async (snapshot, text) => {
    responses = [{ ...summary(8, '499.750'), operations: { kpis: {}, queue_snapshot: snapshot, predictions: [] } }]
    renderPage()
    expect(await screen.findByTestId('dashboard-next-start')).toHaveTextContent(text)
    expect(screen.getByTestId('dashboard-next-start')).not.toHaveTextContent('0,0 minuti')
  })
})

describe('Dashboard period and devices', () => {
  it('reads the summary of the chosen period', async () => {
    renderPage()
    await screen.findByTestId('dashboard-metric-weighings-value')
    expect(String(summaryCalls()[0][0])).toBe('/api/v1/dashboard/summary/?period=week')
    expect(screen.getByText('Pesate della settimana')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Giorno'))
    await waitFor(() => expect(String(summaryCalls().at(-1)[0])).toBe('/api/v1/dashboard/summary/?period=day'))
  })

  it('tells a silent, a revoked and a never seen device apart', async () => {
    responses = [{
      ...summary(8, '499.750'),
      devices: [
        { name: 'scale', is_active: true, stale: false, minutes_since_last_seen: 3 },
        { name: 'forklift', is_active: true, stale: true, minutes_since_last_seen: null },
        { name: 'Vecchia bilancia', is_active: false, stale: true, minutes_since_last_seen: 900 },
      ],
    }]
    renderPage()
    const devices = await screen.findByTestId('dashboard-devices')
    expect(devices).toHaveTextContent('Bilancia ultimo contatto 3 min fa')
    expect(devices).toHaveTextContent('Muletto nessun contatto')
    expect(devices).toHaveTextContent('Vecchia bilancia Revocato')
    expect(within(devices).getAllByTestId('dashboard-device-revoked')).toHaveLength(1)
  })

  it('shows no devices block without devices', async () => {
    renderPage()
    await screen.findByTestId('dashboard-metric-weighings-value')
    expect(screen.queryByTestId('dashboard-devices')).toBeNull()
  })
})

describe('Dashboard by campaign', () => {
  it('says the campaign it counts and which numbers are of the campaign, which of now', async () => {
    renderPage()
    expect(await screen.findByTestId('dashboard-campaign-label')).toHaveTextContent('Campagna 2026/27, in corso')
    expect(screen.getByTestId('dashboard-metric-customers')).toHaveTextContent('Clienti della campagna')
    expect(screen.getByTestId('dashboard-metric-customers')).toHaveTextContent('su 61 in anagrafica')
    expect(screen.getByTestId('dashboard-metric-customers-value')).toHaveTextContent('18')
    expect(screen.getByTestId('dashboard-metric-weighings')).toHaveTextContent('Pesate della campagna')
    expect(screen.getByTestId('dashboard-metric-oil-produced')).toHaveTextContent('Olio prodotto nella campagna')
    expect(screen.getByTestId('dashboard-metric-olive-today')).toHaveTextContent('Olive pesate oggi')
    expect(screen.getByTestId('dashboard-metric-queued')).toHaveTextContent('In coda ora')
    expect(screen.getByText('Le partite in corso adesso; pronte e ritirate nella campagna 2026/27.')).toBeInTheDocument()
  })

  it('opens on the campaign of the address (?campaign=), so a reload or a link keeps it', async () => {
    responses = [{ ...summary(140, '0.000'), campaign: { id: 2, label: '2024/25', start_date: '2024-07-01', end_date: '2025-06-30', is_current: false }, previous_campaign: null }]
    renderPage('/dashboard?campaign=2')
    await waitFor(() => expect(String(summaryCalls()[0][0])).toBe('/api/v1/dashboard/summary/?period=week&campaign=2'))
    expect(await screen.findByText('Campagna 2024/25')).toBeInTheDocument()
  })

  it('reads the campaign chosen in the selector', async () => {
    responses = [summary(8, '499.750'), {
      ...summary(140, '0.000'), campaign: { id: 2, label: '2024/25', start_date: '2024-07-01', end_date: '2025-06-30', is_current: false }, previous_campaign: null,
    }]
    renderPage()
    const selector = await screen.findByTestId('dashboard-campaign')
    await waitFor(() => expect([...selector.options].map((option) => option.textContent)).toEqual(['2026/27', '2025/26', '2024/25']))
    expect(selector).toHaveValue('4')
    fireEvent.change(selector, { target: { value: '2' } })
    await waitFor(() => expect(String(summaryCalls().at(-1)[0])).toBe('/api/v1/dashboard/summary/?period=week&campaign=2'))
    expect(await screen.findByText('Campagna 2024/25')).toBeInTheDocument()
    expect(screen.getByTestId('dashboard-metric-weighings-value')).toHaveTextContent('140')
  })

  it('offers the previous campaign while the current one has nothing yet', async () => {
    responses = [summary(0, '0.000'), { ...summary(312, '0.000'), campaign: { ...CURRENT, id: 3, label: '2025/26', is_current: false } }]
    renderPage()
    expect(await screen.findByTestId('dashboard-campaign-empty')).toHaveTextContent('Nessuna pesata ancora nella campagna 2026/27.')
    fireEvent.click(screen.getByTestId('dashboard-previous-campaign'))
    await waitFor(() => expect(String(summaryCalls().at(-1)[0])).toContain('campaign=3'))
    await waitFor(() => expect(screen.queryByTestId('dashboard-campaign-empty')).toBeNull())
  })

  it.each([
    [{ weighing_to_queue: 'configured', queue_to_milling: 'configured', milling: 'configured' }, 'Stime dai tempi attesi delle Impostazioni', false],
    [{ weighing_to_queue: 'measured', queue_to_milling: 'measured', milling: 'measured' }, 'Stime dalla media delle ultime operazioni registrate.', false],
    [{ weighing_to_queue: 'measured', queue_to_milling: 'configured', milling: 'measured' }, 'dove ce ne sono almeno 3', true],
  ])('says where the estimates come from (%o)', async (sources, text, each) => {
    responses = [{ ...summary(8, '499.750'), operations: { kpis: { estimates_source: sources }, queue_snapshot: {}, predictions: [] } }]
    renderPage()
    expect(await screen.findByTestId('dashboard-estimates-source')).toHaveTextContent(text)
    if (each) {
      expect(screen.getByTestId('dashboard-estimate-queue_to_milling')).toHaveTextContent('dalle Impostazioni')
      expect(screen.getByTestId('dashboard-estimate-milling')).toHaveTextContent('media misurata')
    } else {
      expect(screen.queryByTestId('dashboard-estimate-milling')).toBeNull()
    }
  })

  it('shows a partita in milling with its real start, no wait, and its expected end', async () => {
    responses = [{ ...summary(8, '499.750'), operations: { kpis: {}, queue_snapshot: {}, predictions: [
      { ticket_id: 13, queue_number: 9, status: 'milling', customer_name: 'Cliente C0023', estimated_wait_minutes: 0, estimated_start_at: '2026-11-13T09:00:00+01:00', estimated_end_at: '2026-11-13T09:50:00+01:00' },
      { ticket_id: 12, queue_number: 8, status: 'queued', customer_name: 'Cliente C0022', estimated_wait_minutes: 20, estimated_start_at: '2026-11-13T09:50:00+01:00', estimated_end_at: '2026-11-13T10:40:00+01:00' },
    ] } }]
    renderPage()
    const milling = (await screen.findAllByText('Cliente C0023'))[0].closest('tr')
    expect(milling).toHaveTextContent('In molitura dalle 09:00')
    expect(milling).toHaveTextContent('—')
    expect(screen.getAllByText('Cliente C0022')[0].closest('tr')).toHaveTextContent('20,0 min')
  })
})

describe('SIAN deadlines on the dashboard', () => {
  it.each(['superuser', 'admin', 'office'])('mounts the panel for the %s, after the metrics and before the charts', async (role) => {
    const user = { role, username: `e2e.${role}` }
    renderUi(<Dashboard user={user} />)
    const slot = await screen.findByTestId('sian-deadlines-slot')
    expect(deadlines.at(-1)).toBe(user)
    const metric = await screen.findByTestId('dashboard-metric-oil-in-tanks')
    const chart = await screen.findByTestId('dashboard-period-total')
    expect(metric.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(slot.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // it reads nothing through the dashboard: only the summary and the campaigns were requested
    expect(fetchMock.mock.calls.map(([url]) => String(url)).every((url) => url.includes('/dashboard/summary/') || url.endsWith('/campaigns/'))).toBe(true)
  })

  it.each(['tablet', 'forklift', 'viewer'])('does not mount it for the %s', async (role) => {
    renderUi(<Dashboard user={{ role, username: `e2e.${role}` }} />)
    await screen.findByTestId('dashboard-metric-weighings-value')
    expect(screen.queryByTestId('sian-deadlines-slot')).toBeNull()
    expect(deadlines).toEqual([])
  })
})
