import React from 'react'
import { render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import StatsPage from '../StatsPage'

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

    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/operations/insights/'))
    expect(await screen.findByText('812.5')).toBeInTheDocument()
    expect(screen.getByText('104.2')).toBeInTheDocument()
    expect(screen.getByText('47')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
  })
})
