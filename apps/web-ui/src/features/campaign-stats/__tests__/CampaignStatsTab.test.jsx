import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import CampaignStatsTab from '../CampaignStatsTab'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const CAMPAIGN = { id: 3, label: '2026/27', is_current: true }

afterEach(() => vi.unstubAllGlobals())

describe('CampaignStatsTab', () => {
  it('says the unit of the chart above it, following the metric, never as a label on its axis', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const path = String(url).replace(/^.*\/api\/v1/, '')
      if (path.startsWith('/campaigns/')) return json({ count: 1, next: null, previous: null, results: [CAMPAIGN] })
      if (path.includes('/daily/')) return json({ campaign: CAMPAIGN, days: [] })
      if (path.includes('/customers/')) return json({ count: 0, results: [] })
      if (path.includes('/cultivars/')) return json([])
      if (path.includes('/zones/')) return json({ results: [] })
      return json({ campaigns: [{ ...CAMPAIGN }] })
    }))
    renderUi(<CampaignStatsTab />)
    const axis = await screen.findByTestId('cstats-chart-axis')
    expect(axis).toHaveTextContent('kg conferiti (cumulati)')
    // outside the chart's box, where the rotated label ran into the title
    expect(within(screen.getByTestId('cstats-chart')).queryByText('kg conferiti (cumulati)')).toBeNull()
    fireEvent.click(screen.getByTestId('cstats-chart-metric-milled'))
    expect(axis).toHaveTextContent('kg moliti (cumulati)')
  })
})
