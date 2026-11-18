// Campaign statistics (F7): the pure helpers of the "Campaigns" tab of StatsPage. The API
// sends decimals as strings ("499.750"): numbers only for charts and sorting (toNumber), text
// only through src/lib/format.js.
import { formatEuro, formatKg, formatLiters, formatNumber, formatPercent, millToday, toNumber } from '../../lib/format'

// The KPI tiles, in order: `format` turns the API value into text ("—" when there is none:
// a yield without oil, a share without kilos). The kilos delivered keep their grams.
const orDash = (format) => (value) => (value === null || value === undefined || value === '' ? '—' : format(value))
const count = (value) => formatNumber(value, { maximumFractionDigits: 0 })
export const KPIS = [
  { key: 'weighed_kg', format: orDash((value) => formatKg(value, 3)) },
  { key: 'weighings', format: orDash(count) },
  { key: 'customers', format: orDash(count) },
  { key: 'member_share_percent', format: orDash((value) => formatPercent(value, 1)) },
  { key: 'partite', format: orDash(count) },
  { key: 'milled_kg', format: orDash((value) => formatKg(value, 2)) },
  { key: 'oil_kg', format: orDash((value) => formatKg(value, 2)) },
  { key: 'oil_liters', format: orDash((value) => formatLiters(value, 2)) },
  { key: 'yield_percent', format: orDash((value) => formatPercent(value, 2)) },
  { key: 'avg_kg_per_partita', format: orDash((value) => formatKg(value, 2)) },
  { key: 'molenda_kg', format: orDash((value) => formatKg(value, 2)) },
  { key: 'revenue', format: orDash((value) => formatEuro(value)) },
]

// The delta badge: null (no previous value) -> no badge; colors from the EUI theme.
export function deltaBadge(delta) {
  const number = toNumber(delta)
  if (number === null) return null
  const sign = number > 0 ? '+' : ''
  return {
    text: `${sign}${formatPercent(delta, 1)}`,
    color: number > 0 ? 'success' : number < 0 ? 'danger' : 'hollow',
    iconType: number > 0 ? 'sortUp' : number < 0 ? 'sortDown' : undefined,
  }
}

// "MM-DD" of today in the mill's time zone (Europe/Rome), the "at the same date" default.
export const todayAsOf = (now = new Date()) => millToday(now).slice(5)

// The query string of the KPIs: the campaign and, if any, the one it is compared with.
export function comparisonPath(campaignId, compareId, asOf) {
  const ids = [campaignId, compareId].filter((id) => id !== null && id !== undefined && id !== '')
  const params = new URLSearchParams({ ids: ids.join(',') })
  if (asOf) params.set('as_of', asOf)
  return `/stats/campaigns/?${params.toString()}`
}

// An endpoint of a campaign with its parameters and, "at the same date", as_of.
export function statsPath(path, asOf, params = {}) {
  const search = new URLSearchParams(params)
  if (asOf) search.set('as_of', asOf)
  const text = search.toString()
  return text ? `${path}?${text}` : path
}

// "2026-11-13" -> "13/11/2026" (a calendar day: no time zone to convert)
export const formatDay = (iso) => (iso ? iso.split('-').reverse().join('/') : '—')

// The campaign before `campaignId` in a list sorted newest first (the default comparison).
export function previousCampaignId(campaigns, campaignId) {
  const index = (campaigns || []).findIndex((campaign) => campaign.id === campaignId)
  return index >= 0 && index + 1 < campaigns.length ? campaigns[index + 1].id : null
}

export const CHART_METRICS = ['weighed', 'milled', 'oil']

// One line per campaign: the running total of `metric` by day of the campaign (0 = 1 July),
// so campaigns lie over each other. Points: { x, y, campaign } with numbers.
export function overlaySeries(seriesByCampaign, metric = 'weighed') {
  const field = `cumulative_${metric}_kg`
  return (seriesByCampaign || []).filter(Boolean).map(({ label, days }) => ({
    label,
    data: (Array.isArray(days) ? days : []).map((day) => ({ x: day.day_of_campaign, y: toNumber(day[field]) ?? 0, campaign: label })),
  }))
}

// Numbers for sorting a table column: the decimal strings as numbers, missing values last.
export function withSortValues(rows, fields) {
  return (Array.isArray(rows) ? rows : []).map((row) => {
    const values = {}
    for (const field of fields) values[`${field}_value`] = toNumber(row?.[field])
    return { ...row, ...values }
  })
}

// CSV rows for toCsv: a header and one line per row. `fields` are keys (text as is: customer
// numbers keep their zeros) or { key, number: true } for the decimals, written as numbers
// (decimal comma in the file); missing values are empty.
export function csvRows(header, rows, fields) {
  return [header, ...(rows || []).map((row) => fields.map((field) => {
    const key = typeof field === 'string' ? field : field.key
    const value = row?.[key]
    if (value === null || value === undefined) return ''
    return typeof field === 'object' && field.number ? (toNumber(value) ?? '') : value
  }))]
}
