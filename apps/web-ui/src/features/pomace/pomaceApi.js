// The pomace, vegetation water and spreading tabs: the API paths, the closed lists the server
// accepts, the translated error of a refusal, the decimal inputs as the API strings (kg with 2
// decimals, m³ with 3, hectares with 4: never floats) and the body of a write with a file.
import i18n from '../../i18n'
import { ApiError, describeError } from '../../lib/api'
import { downloadApiFile } from '../../lib/download'
import { apiDecimal, formatNumber, readableDates } from '../../lib/format'

export const POMACE = Object.freeze({
  summary: '/pomace/summary/',
  movements: '/pomace/movements/',
  exits: '/pomace/exits/',
  returns: '/pomace/customer-returns/',
  opening: '/pomace/opening-balance/',
  inventories: '/pomace/inventories/',
  preview: '/pomace/inventories/preview/',
  partite: '/pomace/partite/',
  missing: '/pomace/missing-productions/',
  policy: '/admin-policy/byproducts/',
})
export const movementPath = (id) => `${POMACE.movements}${id}/`
export const WATER = Object.freeze({
  containers: '/vegetation-water/containers/',
  movements: '/vegetation-water/movements/',
  millings: '/quality/millings/',
  transfers: '/vegetation-water/transfers/',
})
export const SPREADING = Object.freeze({
  status: '/spreading/status/',
  ruleSets: '/spreading/rule-sets/',
  parcels: '/spreading/parcels/',
  notices: '/spreading/notices/',
  events: '/spreading/events/',
  export: '/spreading/events/export/',
  ordinances: '/spreading/ordinances/',
  policy: '/admin-policy/spreading/',
})

// the destinations of an exit and those that need the counterparty (a company with VAT number
// and SIAN subject code)
export const DESTINATIONS = Object.freeze([
  'pomace_plant', 'foreign_company', 'own_establishment', 'biogas_third_party', 'own_reuse', 'spreading_third_party', 'waste',
])
export const COUNTERPARTY_DESTINATIONS = Object.freeze(['pomace_plant', 'foreign_company', 'biogas_third_party', 'spreading_third_party'])
export const DESTINATION_CODES = Object.freeze({
  pomace_plant: 'G3', foreign_company: 'G4', own_establishment: 'G5', biogas_third_party: 'G3', own_reuse: 'G9',
  spreading_third_party: 'G3', waste: null,
})
// recorded by hand; `production` is the measure of a milling, also one without an estimate
export const WATER_KINDS = Object.freeze(['waste_exit', 'production', 'loss', 'opening_balance'])
export const REASON_KINDS = Object.freeze(['loss', 'opening_balance'])
export const MATERIALS = Object.freeze(['vegetation_water', 'wet_pomace'])
export const EXCLUSIONS = Object.freeze([
  'excluded_near_water_source', 'excluded_near_inhabited_area', 'excluded_vegetable_crops', 'excluded_shallow_groundwater',
  'excluded_frozen_or_saturated',
])
// L. 574/1996 art. 5 c) and e): conditions of the day, declared at every spreading
export const DECLARATIONS = Object.freeze(['declared_no_vegetable_crops', 'declared_soil_suitable'])
// the exits a spreading of wet pomace may come from: to the mill's own plots, to a third party's
export const SPREADING_EXIT_DESTINATIONS = Object.freeze(['own_reuse', 'spreading_third_party'])
// the G5 and G9 exits whose DDT, without a counterparty, goes to the mill's own site
export const OWN_SITE_DESTINATIONS = Object.freeze(['own_establishment', 'own_reuse'])
// the warning a notice without its technical report is sent with, once confirmed (`acknowledge`)
export const REPORT_MISSING = 'technical_report_missing'
export const TENURES = Object.freeze(['', 'owned', 'rented', 'loan', 'other'])
export const PROFESSIONALS = Object.freeze(['', 'agronomist', 'agricultural_expert', 'agrotechnician', 'geologist'])
export const TRANSPORTS = Object.freeze(['recipient', 'sender', 'carrier'])
export const REASON_MIN = 10
// the name of a spreading region; a region added by an administrator shows its code
export const regionName = (t, code) => t(`pomace.policy.regions.${code}`, { defaultValue: code })
export const PAGE_SIZE = 25

// The text of a refusal: pomace.errors.<code>_<reason> when the server says why (e.g.
// notice_missing_outside_notice_year), pomace.errors.<code>, then byproducts.errors.<code> and
// credits.errors.<code>, else describeError with the fallback key.
export function errorText(error, fallbackKey) {
  if (error instanceof ApiError && error.code) {
    const values = { ...readableDates(error.data), missing: (error.data?.missing || []).join(', '), exclusions: (error.data?.exclusions || []).join(', ') }
    const reason = typeof error.data?.reason === 'string' ? error.data.reason : ''
    if (reason && i18n.exists(`pomace.errors.${error.code}_${reason}`)) return i18n.t(`pomace.errors.${error.code}_${reason}`, values)
    for (const namespace of ['pomace', 'byproducts', 'credits']) {
      const key = `${namespace}.errors.${error.code}`
      if (i18n.exists(key)) return i18n.t(key, values)
    }
  }
  return describeError(error, i18n.t(fallbackKey))
}

// A file of the protected archive (a FIR, a report) saved to disk with the server's name, never
// opened in a tab of the app
export const downloadFile = (path, fallbackName) => downloadApiFile(path, fallbackName)

// The warnings of an answer, one sentence each (`pomace.warnings.<code>`)
export const warningsText = (warnings = []) => warnings
  .map((warning) => i18n.t(`pomace.warnings.${warning.code}`, { ...readableDates(warning), defaultValue: warning.code })).join(' ')

// A non-negative decimal with at most `places` decimals ("12,5" → "12.5"), as the API string, or
// null; `allowZero` for a count of nothing.
export function parseDecimal(value, places, { allowZero = false, max = 1e9 } = {}) {
  const text = apiDecimal(value)
  const pattern = new RegExp(`^\\d{1,10}(\\.\\d{1,${places}})?$`)
  if (!pattern.test(text)) return null
  const number = Number(text)
  if ((!allowZero && number <= 0) || number > max) return null
  return text
}
export const parseKg = (value, options) => parseDecimal(value, 2, options)
export const parseM3 = (value, options) => parseDecimal(value, 3, options)
export const parseHa = (value, options) => parseDecimal(value, 4, options)

// "1200.00" - "1000.00" on cents, never floats ("-200.00")
export function subtractKg(left, right) {
  const cents = (value) => {
    const match = /^(-?)(\d+)(?:\.(\d{0,2}))?$/.exec(String(value ?? '0').trim())
    if (!match) return 0n
    const units = BigInt(match[2] + (match[3] || '').padEnd(2, '0'))
    return match[1] ? -units : units
  }
  const difference = cents(left) - cents(right)
  const negative = difference < 0n
  const text = (negative ? -difference : difference).toString().padStart(3, '0')
  return `${negative ? '-' : ''}${text.slice(0, -2)}.${text.slice(-2)}`
}

// The body of a write: a plain object as JSON, or a FormData when a file goes with it (the
// server reads the same fields from both).
export function writeBody(fields, files = {}) {
  const attached = Object.entries(files).filter(([, file]) => file)
  if (!attached.length) return fields
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null && value !== '') form.append(key, typeof value === 'boolean' ? String(value) : value)
  }
  for (const [key, file] of attached) form.append(key, file)
  return form
}

// m³ (3 decimals) and hectares (4) for the tables, "—" without a value; the cadastre of a plot
export const m3Text = (value) => (value === null || value === undefined ? '—' : `${formatNumber(value, { minimumFractionDigits: 3, maximumFractionDigits: 3 })} m³`)
export const haText = (value) => (value === null || value === undefined ? '—' : `${formatNumber(value, { minimumFractionDigits: 4, maximumFractionDigits: 4 })} ha`)
export const cadastre = (row) => [row.section, row.sheet, row.parcel].filter(Boolean).join('/')
