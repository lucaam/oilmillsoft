import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import CampaignStatsTab from '../CampaignStatsTab'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const CAMPAIGN = { id: 3, label: '2026/27', is_current: true }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// the campaign's API by path; `campaigns` answers the list of the campaigns
const stub = ({ campaigns = () => json({ count: 1, next: null, previous: null, results: [CAMPAIGN] }), customers = [] } = {}) => {
  const fetchMock = vi.fn(async (url) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    if (path.startsWith('/campaigns/')) return campaigns()
    if (path.includes('/daily/')) return json({ campaign: CAMPAIGN, days: [] })
    if (path.includes('/customers/')) return json({ count: customers.length, results: customers })
    if (path.includes('/cultivars/')) return json([])
    if (path.includes('/zones/')) return json({ results: [] })
    if (path.startsWith('/stats/campaigns/?')) return json({ campaigns: [{ ...CAMPAIGN, date_from: '2026-07-01', date_to: '2027-06-30', kpis: {} }] })
    throw new Error(`richiesta non prevista: ${path}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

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

  it('says a failed read of the campaigns with its retry, which reads them again', async () => {
    let down = true
    const fetchMock = stub({ campaigns: () => (down ? json({ detail: 'Servizio non disponibile.' }, 503) : json({ count: 1, next: null, previous: null, results: [CAMPAIGN] })) })
    renderUi(<CampaignStatsTab />)
    const error = await screen.findByTestId('cstats-error')
    expect(error).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByTestId('cstats-period')).toBeNull()
    down = false
    fireEvent.click(within(error).getByRole('button', { name: 'Riprova' }))
    expect(await screen.findByTestId('cstats-period')).toHaveTextContent('2026/27')
    expect(screen.queryByTestId('cstats-error')).toBeNull()
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/v1/campaigns/'))).toHaveLength(2)
  })

  it('saves the customers of the campaign as a CSV named for it', async () => {
    stub({ customers: [{ customer_id: 1, customer_number: '0007', customer_name: 'Mario Rossi', weighed_kg: '1234.500', partite: 2, oil_kg: '210.25', yield_percent: '17.03' }] })
    const files = []
    URL.createObjectURL = vi.fn((blob) => {
      files.push({ blob })
      return 'blob:cstats'
    })
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
      files.at(-1).name = this.download
    })
    renderUi(<CampaignStatsTab />)
    const save = await screen.findByTestId('cstats-export-customers')
    await waitFor(() => expect(save).toBeEnabled())
    fireEvent.click(save)
    expect(files).toHaveLength(1)
    expect(files[0].name).toBe('clienti_2026-27.csv')
    const lines = (await files[0].blob.text()).replace(/^\uFEFF/, '').split('\r\n')
    expect(lines[0]).toBe('Codice;Cliente;Kg conferiti;Kg campagna di confronto;Differenza kg;Differenza %;Partite;Olio (kg);Resa %')
    expect(lines[1]).toBe('0007;Mario Rossi;1234,5;;;;2;210,25;17,03')
  })
})
