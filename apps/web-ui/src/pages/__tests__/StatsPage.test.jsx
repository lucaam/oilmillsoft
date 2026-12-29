import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderUi } from '../../test/renderUi'
import StatsPage, { trendData } from '../StatsPage'

const insights = {
  kpis: {
    throughput_kg_per_hour_actual: 812.5,
    throughput_liters_per_hour_actual: 104.2,
    avg_milling_minutes: 47,
    avg_milling_minutes_actual: 47,
    measured_counts: { weighing_to_queue: 12, queue_to_milling: 10, milling: 8, window: 20 },
    estimates_source: { weighing_to_queue: 'measured', queue_to_milling: 'measured', milling: 'measured' },
  },
  charts: { period_weights: [], period_milling: [], period_oil: [] },
  queue_snapshot: { queued: 7, milling: 2, free_milling_slots: 3 },
}

function renderPage() {
  return renderUi(<StatsPage />, { route: '/stats' })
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

  it('shows the expected throughput of the settings next to the actual one', async () => {
    const expected = { ...insights, kpis: { ...insights.kpis, expected_kg_per_hour: '800.00', expected_kg_per_day: '12500.00' } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => expected }))
    renderPage()
    expect(await screen.findByTestId('stats-expected-throughput')).toHaveTextContent('Attesi: 800 kg/h, 12.500 kg al giorno')
  })

  it('says when the expected throughput is not set', async () => {
    const unset = { ...insights, kpis: { ...insights.kpis, expected_kg_per_hour: '0.00', expected_kg_per_day: '0.00' } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => unset }))
    renderPage()
    expect(await screen.findByTestId('stats-expected-throughput')).toHaveTextContent('Valori attesi non impostati')
  })

  // the average of the millings measured is null without any; the queue's estimate is the settings' until 3 are
  const configured = (actual, count) => ({ ...insights, kpis: { ...insights.kpis, avg_milling_minutes: 45, avg_milling_minutes_actual: actual,
    measured_counts: { ...insights.kpis.measured_counts, milling: count }, estimates_source: { ...insights.kpis.estimates_source, milling: 'configured' } } })

  it('shows «—» without a measured milling, and the settings\' minutes as the queue\'s estimate', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => configured(null, 0) }))
    renderPage()
    const tile = await screen.findByTestId('stats-avg-milling')
    expect(await within(tile).findByTestId('stats-avg-milling-value')).toHaveTextContent(/^—$/)
    expect(within(tile).queryByTestId('stats-avg-milling-count')).toBeNull()
    expect(within(tile).getByTestId('stats-avg-milling-source')).toHaveTextContent('Le stime della coda usano 45 min dalle Impostazioni, fino a 3 moliture completate')
  })

  it('shows the real average of one or two millings, while the estimate is still the settings\'', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => configured('62.5', 2) }))
    renderPage()
    const tile = await screen.findByTestId('stats-avg-milling')
    expect(await within(tile).findByTestId('stats-avg-milling-value')).toHaveTextContent(/^62,5$/)
    expect(within(tile).getByTestId('stats-avg-milling-count')).toHaveTextContent('Su 2 moliture misurate')
    expect(within(tile).getByTestId('stats-avg-milling-source')).toHaveTextContent('45 min dalle Impostazioni')
  })

  it('shows the average of the millings measured without a source line', async () => {
    // the estimate averages only the latest millings
    const measured = { ...insights, kpis: { ...insights.kpis, avg_milling_minutes: 40 } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => measured }))
    renderPage()
    const tile = await screen.findByTestId('stats-avg-milling')
    expect(await within(tile).findByTestId('stats-avg-milling-value')).toHaveTextContent(/^47$/)
    expect(within(tile).getByTestId('stats-avg-milling-count')).toHaveTextContent('Su 8 moliture misurate')
    expect(within(tile).queryByTestId('stats-avg-milling-source')).toBeNull()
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

  it('opens the campaigns tab: KPIs with the delta against the previous campaign, and the tables', async () => {
    const campaign = (id, label, extra = {}) => ({ id, label, start_date: `${label.slice(0, 4)}-07-01`, end_date: `${Number(label.slice(0, 4)) + 1}-06-30`, is_current: false, date_from: `${label.slice(0, 4)}-07-01`, date_to: `${label.slice(0, 4)}-11-13`, ...extra })
    const kpis = (weighed, delta) => ({ weighed_kg: weighed, weighings: 3, customers: 2, member_kg: '0.000', member_share_percent: null, partite: 1, milled_kg: '100.00', oil_kg: '15.00', oil_liters: '16.38', yield_percent: '15.00', avg_kg_per_partita: '100.00', molenda_kg: '0.00', revenue: '20.00', ...delta })
    const responses = {
      '/campaigns/': { results: [campaign(5, '2026/27', { is_current: true }), campaign(4, '2025/26')] },
      '/stats/campaigns/?': { as_of: '11-13', campaigns: [
        { ...campaign(5, '2026/27', { is_current: true }), kpis: kpis('1250.500'), compare_id: 4, delta: { weighed_kg: '25.04', yield_percent: null } },
        { ...campaign(4, '2025/26'), kpis: kpis('1000.000'), compare_id: null, delta: null },
      ] },
      '/daily/': { campaign: campaign(5, '2026/27'), days: [{ date: '2026-11-12', day_of_campaign: 134, cumulative_weighed_kg: '1250.500', cumulative_milled_kg: '100.00', cumulative_oil_kg: '15.00' }] },
      '/customers/': { compare: campaign(4, '2025/26'), count: 1, results: [{ customer_id: 9, customer_number: 'C0101', customer_name: 'Rossi Anna', weighed_kg: '1250.500', compare_weighed_kg: '1000.000', delta_kg: '250.500', delta_percent: '25.05', partite: 1, oil_kg: '15.00', yield_percent: '15.00' }] },
      '/zones/': { results: [{ code: null, name: null, is_unknown: true, weighed_kg: '1250.500', weighings: 3, customers: 2, share_percent: '100.00', partite: 0, milled_kg: '0.00', oil_kg: '0.00', yield_percent: null }] },
      '/cultivars/': { results: [{ cultivar_id: null, name: null, is_unknown: false, is_blend: true, weighed_kg: null, weighings: null, share_percent: null, partite: 1, milled_kg: '100.00', oil_kg: '15.00', yield_percent: '15.00' }] },
    }
    const fetchMock = vi.fn(async (url) => {
      const path = String(url)
      const key = path.endsWith('/api/v1/campaigns/') ? '/campaigns/' : Object.keys(responses).find((part) => part !== '/campaigns/' && path.includes(part)) || null
      const body = key ? responses[key] : insights
      return { ok: true, status: 200, headers: new Headers(), json: async () => body }
    })
    vi.stubGlobal('fetch', fetchMock)
    renderPage()

    fireEvent.click(screen.getByTestId('cstats-tab'))

    const tile = await screen.findByTestId('cstats-kpi-weighed_kg')
    expect(await within(tile).findByText('1250,5 kg')).toBeInTheDocument()
    expect(within(tile).getByTestId('cstats-kpi-weighed_kg-delta').textContent).toBe('+25,0%')
    expect(within(screen.getByTestId('cstats-kpi-member_share_percent')).getByText('—')).toBeInTheDocument()
    expect(within(screen.getByTestId('cstats-kpi-yield_percent')).getByTestId('cstats-kpi-yield_percent-delta').textContent).toMatch(/n\.d\.|n\/a/)
    const urls = fetchMock.mock.calls.map(([url]) => String(url))
    expect(urls.some((url) => url.includes('/stats/campaigns/?ids=5%2C4&as_of='))).toBe(true)
    expect(urls.some((url) => url.includes('/stats/campaigns/5/customers/?order=-weighed_kg&limit=500&offset=0&compare=4'))).toBe(true)
    expect(await within(screen.getByTestId('cstats-customers')).findByText('C0101')).toBeInTheDocument()
    expect(await within(screen.getByTestId('cstats-zones')).findByText(/Non indicato|Not indicated/)).toBeInTheDocument()
    expect(await within(screen.getByTestId('cstats-cultivars')).findByText(/Miscela|Blend/)).toBeInTheDocument()
  })

  it('says when there is no campaign yet', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, status: 200, headers: new Headers(), json: async () => (String(url).endsWith('/campaigns/') ? { results: [] } : insights) })))
    renderPage()
    fireEvent.click(screen.getByTestId('cstats-tab'))
    expect(await screen.findByTestId('cstats-empty')).toHaveTextContent('Nessuna campagna')
  })

  it('shows a failed read of the campaign figures with a retry that reads them again', async () => {
    let kpiReads = 0
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const path = String(url)
      const answer = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
      if (path.endsWith('/campaigns/')) return answer({ results: [{ id: 5, label: '2026/27', is_current: true }] })
      if (path.includes('/stats/campaigns/?')) {
        kpiReads += 1
        return kpiReads === 1 ? answer({ detail: 'Statistiche non disponibili.' }, 503) : answer({ campaigns: [{ id: 5, label: '2026/27', date_from: '2026-07-01', date_to: '2026-11-13', kpis: { weighed_kg: '10.000' }, delta: null }] })
      }
      if (path.includes('/daily/')) return answer({ campaign: { id: 5, label: '2026/27' }, days: [] })
      if (path.includes('/customers/')) return answer({ count: 0, results: [], compare: null })
      if (path.includes('/zones/') || path.includes('/cultivars/')) return answer({ results: [] })
      return answer(insights)
    }))
    renderPage()
    fireEvent.click(screen.getByTestId('cstats-tab'))
    expect(await screen.findByTestId('cstats-error')).toHaveTextContent('Statistiche non disponibili.')
    fireEvent.click(screen.getByTestId('cstats-retry'))
    await waitFor(() => expect(screen.queryByTestId('cstats-error')).toBeNull())
    expect(kpiReads).toBe(2)
    expect(screen.getByTestId('cstats-kpi-weighed_kg')).toHaveAttribute('data-value', '10.000')
    expect(screen.getByTestId('cstats-period')).toHaveTextContent('13/11/2026')
  })

  it('reads the campaigns again when their first read failed and the retry is pressed', async () => {
    let campaignReads = 0
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const path = String(url)
      const answer = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
      if (path.endsWith('/campaigns/')) {
        campaignReads += 1
        return campaignReads === 1 ? answer({ detail: 'Campagne non disponibili.' }, 503) : answer({ results: [{ id: 5, label: '2026/27', is_current: true }] })
      }
      if (path.includes('/stats/campaigns/?')) return answer({ campaigns: [{ id: 5, label: '2026/27', date_from: '2026-07-01', date_to: '2026-11-13', kpis: { weighed_kg: '10.000' }, delta: null }] })
      if (path.includes('/daily/')) return answer({ campaign: { id: 5, label: '2026/27' }, days: [] })
      if (path.includes('/customers/')) return answer({ count: 0, results: [], compare: null })
      if (path.includes('/zones/') || path.includes('/cultivars/')) return answer({ results: [] })
      return answer(insights)
    }))
    renderPage()
    fireEvent.click(screen.getByTestId('cstats-tab'))
    expect(await screen.findByTestId('cstats-error')).toHaveTextContent('Campagne non disponibili.')
    fireEvent.click(screen.getByTestId('cstats-retry'))
    await waitFor(() => expect(screen.getByTestId('cstats-kpi-weighed_kg')).toHaveAttribute('data-value', '10.000'))
    expect(campaignReads).toBe(2)
    expect(screen.queryByTestId('cstats-error')).toBeNull()
  })
})
