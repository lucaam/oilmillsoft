import { describe, expect, it, vi } from 'vitest'
import { toCsv } from '../../../lib/format'
import {
  comparisonPath,
  csvRows,
  deltaBadge,
  formatDay,
  overlaySeries,
  previousCampaignId,
  statsPath,
  todayAsOf,
  withSortValues,
} from '../campaignStats'

describe('campaign statistics helpers (F7)', () => {
  it('builds the API paths with as_of only when it is set', () => {
    expect(comparisonPath(3, 2, '11-12')).toBe('/stats/campaigns/?ids=3%2C2&as_of=11-12')
    expect(comparisonPath(3, null, '')).toBe('/stats/campaigns/?ids=3')
    expect(statsPath('/stats/campaigns/3/zones/', '', { by: 'origin_comune' })).toBe('/stats/campaigns/3/zones/?by=origin_comune')
    expect(statsPath('/stats/campaigns/3/daily/', '02-29')).toBe('/stats/campaigns/3/daily/?as_of=02-29')
    expect(statsPath('/stats/campaigns/3/daily/', '')).toBe('/stats/campaigns/3/daily/')
  })

  it("takes today's month and day in the mill's time zone", () => {
    // 23:30 UTC on 30 June is already 1 July in Rome
    expect(todayAsOf(new Date('2026-06-30T23:30:00Z'))).toBe('07-01')
    expect(todayAsOf(new Date('2026-11-13T10:00:00Z'))).toBe('11-13')
  })

  it('finds the previous campaign of a newest-first list', () => {
    const campaigns = [{ id: 5 }, { id: 4 }, { id: 2 }]
    expect(previousCampaignId(campaigns, 5)).toBe(4)
    expect(previousCampaignId(campaigns, 2)).toBeNull()
    expect(previousCampaignId(campaigns, 9)).toBeNull()
  })

  it('shows a delta badge only when there is a delta, colored by its sign', () => {
    expect(deltaBadge(null)).toBeNull()
    expect(deltaBadge('12.50')).toMatchObject({ tone: 'success', direction: 'up' })
    expect(deltaBadge('12.50').text).toMatch(/^\+12[,.]5%$/)
    expect(deltaBadge('-3.00')).toMatchObject({ tone: 'danger', direction: 'down' })
    expect(deltaBadge('0.00')).toMatchObject({ tone: 'neutral', direction: null })
  })

  it('lays the running totals over each other by day of the campaign, as numbers', () => {
    const daily = [
      { label: '2026/27', days: [{ day_of_campaign: 120, cumulative_weighed_kg: '100.500', cumulative_oil_kg: '15.00' }] },
      { label: '2025/26', days: [{ day_of_campaign: 118, cumulative_weighed_kg: '80.000', cumulative_oil_kg: null }] },
    ]
    expect(overlaySeries(daily, 'weighed')).toEqual([
      { label: '2026/27', data: [{ x: 120, y: 100.5, campaign: '2026/27' }] },
      { label: '2025/26', data: [{ x: 118, y: 80, campaign: '2025/26' }] },
    ])
    expect(overlaySeries(daily, 'oil')[1].data[0].y).toBe(0)
    expect(overlaySeries(undefined)).toEqual([])
  })

  it('adds numeric sort values next to the decimal strings', () => {
    const [row] = withSortValues([{ weighed_kg: '1250.500', delta_percent: null }], ['weighed_kg', 'delta_percent'])
    expect(row).toMatchObject({ weighed_kg: '1250.500', weighed_kg_value: 1250.5, delta_percent_value: null })
  })

  it('writes the CSV with BOM and ";", decimals as numbers and codes as text', () => {
    const rows = csvRows(
      ['Codice', 'Kg', 'Resa'],
      [{ customer_number: '0012', weighed_kg: '1250.500', yield_percent: null }],
      ['customer_number', { key: 'weighed_kg', number: true }, { key: 'yield_percent', number: true }],
    )
    expect(rows).toEqual([['Codice', 'Kg', 'Resa'], ['0012', 1250.5, '']])
    expect(toCsv(rows)).toBe('﻿Codice;Kg;Resa\r\n0012;1250,5;')
  })

  it('formats a calendar day without a time zone', () => {
    expect(formatDay('2026-07-01')).toBe('01/07/2026')
    expect(formatDay(null)).toBe('—')
  })
})

describe('fetchCustomers (F7)', () => {
  it('reads every page up to the count, so no customer falls off the table or the CSV', async () => {
    const { fetchCustomers } = await import('../CampaignStatsTab')
    const rows = Array.from({ length: 501 }, (_, index) => ({ customer_id: index + 1 }))
    const offsetOf = (url) => new URL(String(url), 'http://x').searchParams.get('offset')
    const fetchMock = vi.fn(async (url) => {
      const offset = Number(offsetOf(url))
      return { ok: true, status: 200, headers: new Headers(), json: async () => ({ count: 501, results: rows.slice(offset, offset + 500) }) }
    })
    vi.stubGlobal('fetch', fetchMock)
    const page = await fetchCustomers(5, '11-13', { compare: '4' })
    expect(page.results).toHaveLength(501)
    expect(fetchMock.mock.calls.map(([url]) => offsetOf(url))).toEqual(['0', '500'])
    expect(String(fetchMock.mock.calls[1][0])).toContain('compare=4')
  }, 20_000) // the dynamic import loads the charts: over 5 s when the whole suite runs in parallel
})
