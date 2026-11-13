import { act, configure, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_CHANGED_EVENT, RESYNC_EVENT } from '../../lib/api'

configure({ asyncUtilTimeout: 10_000 })

import Dashboard, { REFRESH_DELAY_MS } from '../Dashboard'

const summary = (weighings, oliveKg) => ({
  period: 'week',
  devices: [],
  totals: {
    customers: 61,
    weighings,
    queued_tickets: 2,
    olive_kg_today: oliveKg,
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
beforeEach(() => {
  responses = [summary(8, '499.750'), summary(9, '623.250')]
  fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => responses[Math.min(fetchMock.mock.calls.length - 1, responses.length - 1)] }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
})

const renderPage = () => render(<EuiProvider colorMode="light"><Dashboard user={{ role: 'office', username: 'e2e.office' }} /></EuiProvider>)
const emit = (event) => act(() => {
  window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event, id: 1 } }))
})

describe('Dashboard', { timeout: 20_000 }, () => {
  it('shows the decimal strings of the API through format.js', async () => {
    renderPage()
    expect(await screen.findByTestId('dashboard-metric-olive-today-value')).toHaveTextContent('499,75 kg')
    expect(screen.getByTestId('dashboard-metric-oil-produced-value')).toHaveTextContent('70,95 L')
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
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('dashboard-metric-olive-today-value')).toHaveTextContent('623,25 kg')
  })

  it('ignores events that do not change its numbers and reloads after a resync', async () => {
    renderPage()
    await screen.findByTestId('dashboard-metric-weighings-value')
    emit('notification.sent')
    await new Promise((resolve) => setTimeout(resolve, REFRESH_DELAY_MS + 200))
    expect(fetchMock).toHaveBeenCalledTimes(1)

    act(() => {
      window.dispatchEvent(new CustomEvent(RESYNC_EVENT, { detail: { source: 'websocket' } }))
    })
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2), { timeout: REFRESH_DELAY_MS + 4000 })
  })

  it('refreshes every 60 s by itself, without events, and stops when it unmounts', async () => {
    // only the interval is fake: the requests and React's own timers stay real
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { unmount } = renderPage()
    expect(await screen.findByTestId('dashboard-metric-weighings-value')).toHaveTextContent('8')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    act(() => { vi.advanceTimersByTime(59_999) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    act(() => { vi.advanceTimersByTime(1) })
    await waitFor(() => expect(screen.getByTestId('dashboard-metric-weighings-value')).toHaveTextContent('9'))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    act(() => { vi.advanceTimersByTime(60_000) })
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    unmount()
    act(() => { vi.advanceTimersByTime(120_000) })
    expect(fetchMock).toHaveBeenCalledTimes(3)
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

  it('keeps the numbers on screen when a refresh fails, with the error', async () => {
    renderPage()
    expect(await screen.findByTestId('dashboard-metric-weighings-value')).toHaveTextContent('8')
    fetchMock.mockImplementation(async () => ({ ok: false, status: 502, json: async () => null }))
    emit('weighing.created')
    expect(await screen.findByTestId('dashboard-error', {}, { timeout: REFRESH_DELAY_MS + 4000 })).toHaveTextContent('Impossibile caricare la dashboard. (HTTP 502)')
    expect(screen.getByTestId('dashboard-metric-weighings-value')).toHaveTextContent('8')
  })
})
