import { render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import StatsPage, { trendData } from '../StatsPage'

const insights = {
  kpis: {
    throughput_kg_per_hour_actual: 812.5,
    throughput_liters_per_hour_actual: 104.2,
    avg_milling_minutes_actual: 47,
  },
  charts: { period_weights: [], period_milling: [], period_oil: [] },
  queue_snapshot: { queued: 7, milling: 2, free_milling_slots: 3 },
}

function renderPage() {
  return render(
    <EuiProvider colorMode="light">
      <StatsPage />
    </EuiProvider>,
  )
}

describe('StatsPage', () => {
  it('loads operations insights and shows KPIs and the queue snapshot', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => insights })
    vi.stubGlobal('fetch', fetchMock)

    renderPage()

    expect(fetchMock.mock.calls[0][0]).toContain('/operations/insights/')
    expect(await screen.findByText('812,5')).toBeInTheDocument()
    expect(screen.getByText('104,2')).toBeInTheDocument()
    expect(screen.getByText('47')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('formats the KPIs the same when they come as decimal strings', async () => {
    const strings = { ...insights, kpis: { throughput_kg_per_hour_actual: '812.50', throughput_liters_per_hour_actual: '104.20', avg_milling_minutes_actual: '47.00' } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => strings }))
    renderPage()
    expect(await screen.findByText('812,5')).toBeInTheDocument()
    expect(screen.getByText('104,2')).toBeInTheDocument()
    expect(screen.getByText('47')).toBeInTheDocument()
  })

  it('gives the charts numbers from numbers or decimal strings', () => {
    const rows = [{ label: '12/11', milling_kg: '499.750' }, { label: '13/11', milling_kg: 120 }, { label: '14/11', milling_kg: null }]
    expect(trendData(rows, 'milling_kg').map((row) => row.milling_kg)).toEqual([499.75, 120, 0])
    expect(trendData([{ label: 'x', oil_liters: '70.95' }], 'oil_liters')[0]).toEqual({ label: 'x', oil_liters: 70.95 })
    expect(trendData(undefined, 'kg')).toEqual([])
  })

  it('explains a failed load instead of loading forever', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({ detail: 'Servizio non disponibile.' }) }))
    renderPage()
    expect(await screen.findByText('Servizio non disponibile.')).toBeInTheDocument()
  })
})
