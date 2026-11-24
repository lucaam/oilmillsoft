import i18n from '../../i18n'
import { NetworkError, describeError } from '../../lib/api'
import { formatNumber, millToday, toNumber } from '../../lib/format'
import { uuidv4 } from '../../offline/ids'

// Display and request helpers of the stock (docs/specs/amministrazione-sian-pacchetti.md §4):
// kilos and litres of the tanks are the API's decimal strings with 2 decimals, shown with 2
// ("490,00 kg": the statement of a deposit reads like an account).

export const MOVEMENT_KINDS = Object.freeze([
  'legacy', 'milling_load', 'molenda_unload', 'molenda_load', 'return_bulk', 'transfer_out', 'transfer_in',
  'loss', 'opening_balance', 'correction', 'reversal', 'bottling_unload',
])
// the chips of the movement lists: one per family of kinds
export const KIND_GROUPS = Object.freeze({
  milling: ['milling_load'],
  molenda: ['molenda_unload', 'molenda_load'],
  withdrawals: ['return_bulk'],
  transfers: ['transfer_out', 'transfer_in'],
  losses: ['loss'],
  adjustments: ['opening_balance', 'correction', 'reversal', 'legacy'],
  bottling: ['bottling_unload'],
})
export const kindGroup = (kind) => Object.keys(KIND_GROUPS).find((group) => KIND_GROUPS[group].includes(kind)) ?? 'adjustments'

// A reason the server keeps (reversals, late withdrawals): 10 to 200 characters.
export const REASON_MIN = 10
export const REASON_MAX = 200
export const reasonValid = (text) => {
  const length = String(text ?? '').trim().length
  return length >= REASON_MIN && length <= REASON_MAX
}
// A withdrawal dated more than 6 days back needs a reason (§4.3, SIAN term of registration).
export const LATE_DAYS = 6

const fixed2 = (value) => formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const kgText = (value) => (toNumber(value) === null ? '—' : `${fixed2(value)} kg`)
export const litersText = (value) => (toNumber(value) === null ? '—' : `${fixed2(value)} L`)
// "+37,79 kg", "-10,00 kg": a movement with its sign
export function signedText(value, unit = 'kg') {
  const number = toNumber(value)
  if (number === null) return '—'
  return `${number > 0 ? '+' : ''}${fixed2(value)} ${unit}`
}

// The label of a tank everywhere: its SIAN code, else its own code ("S1").
export const tankLabel = (tank) => (tank ? tank.sian_code || tank.code || '' : '')
// "S1 · Botte Nord" with the name when it says something more
export function tankTitle(tank) {
  const label = tankLabel(tank)
  return tank?.name && tank.name !== label ? `${label} · ${tank.name}` : label
}

// The owner of a stock line or movement: a customer number, or the mill (null).
export const ownerKey = (owner) => owner?.customer_number || (owner?.customer_id != null ? String(owner.customer_id) : 'mill')
export const ownerLabel = (owner, t) => owner?.customer_number || (owner?.customer_id != null ? `#${owner.customer_id}` : t('stock.mill'))

// A positive quantity with at most 2 decimals, typed with a dot or a comma ("10,5" -> "10.5"),
// or null; `zero` also accepts 0 (a molenda override, a withdrawal of nothing).
export function parseKg(text, { zero = false } = {}) {
  const value = String(text ?? '').trim().replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return null
  return Number(value) > 0 || (zero && Number(value) === 0) ? value : null
}

// Days between two YYYY-MM-DD dates (later - earlier), on the calendar: no time zone involved.
function dayNumber(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? ''))
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000 : null
}
export function daysBefore(date, today = millToday()) {
  const day = dayNumber(date)
  const now = dayNumber(today)
  return day === null || now === null ? null : now - day
}
// `term`: the SIAN term in days (the stock policy's `sian_reg_days`, domain review B3), else 6
export const isLateDate = (date, today = millToday(), term = LATE_DAYS) => (daysBefore(date, today) ?? 0) > (term ?? LATE_DAYS)

// The oil of a partita and the oil already in a tank have a different provenance (BIO, DOP/IGP:
// F2): the server refuses such a load at the completion (409 tank_mixed_origin).
// as services.partita.partita_group_key: the name of a DOP/IGP counts only with a certification
const originKey = (origin) => {
  const certification = String(origin?.certification || '').trim().toLowerCase()
  const name = certification ? String(origin?.certification_name || '').trim() : ''
  return `${Boolean(origin?.is_organic)}|${certification}|${name}`
}
export function mixedOrigin(origins, provenance) {
  if (!Array.isArray(origins) || origins.length === 0) return false
  const own = originKey(provenance)
  return origins.some((origin) => originKey(origin) !== own)
}

// The values a translated code may name, from the error body or the warning (ids, kg, counts:
// the server sends no personal data in them).
export function codeValues(data, t) {
  const values = {}
  if (!data || typeof data !== 'object') return values
  if (data.available_kg != null) values.available = kgText(data.available_kg)
  if (data.free_liters != null) values.free = litersText(data.free_liters)
  if (data.kg != null) values.kg = kgText(data.kg)
  if (data.count != null) values.count = data.count
  if ('customer_number' in data || 'customer_id' in data) values.customer = ownerLabel(data, t)
  if (data.action) values.action = t(`stock.source_action.${data.action}`, { defaultValue: data.action })
  // a late registration (domain review B3): the days since the fact and the SIAN term
  if (Number.isInteger(data.days)) values.days = data.days
  values.term = Number.isInteger(data.term_days) ? data.term_days : LATE_DAYS
  return values
}

// The text of a stable code from the first namespace that knows it (`stock.errors`,
// `molenda.errors`, ...), or null.
export function codeText(t, code, namespaces, data) {
  if (!code) return null
  for (const namespace of namespaces) {
    const key = `${namespace}.${code}`
    if (i18n.exists(key)) return t(key, codeValues(data, t))
  }
  return null
}

// What to tell about a failed stock request: its code translated, else describeError.
export function stockErrorText(t, error, fallbackKey, namespaces = ['stock.errors']) {
  return codeText(t, error?.code, namespaces, error?.data) ?? describeError(error, t(fallbackKey))
}

// The text of a warning ({code, severity, ...}): stock and molenda ones, then the compliance
// advisories of ADM-1 (SELF_INVOICE_REQUIRED, ...); the list of codes is open-ended, so an
// unknown one gets a generic text with its code (never dropped).
export const WARNING_NAMESPACES = Object.freeze(['stock.warnings', 'molenda.warnings', 'compliance.errors', 'compliance.codes'])
export const warningText = (t, warning) => codeText(t, warning?.code, WARNING_NAMESPACES, warning)
  ?? t('stock.warning_generic', { code: String(warning?.code ?? '') })

// The codes a 409 confirmation_required asks to acknowledge: its warnings that are not only
// informative.
export const acknowledgeCodes = (warnings) => [...new Set((warnings || []).filter((warning) => warning?.severity !== 'info').map((warning) => warning.code).filter(Boolean))]

// Idempotency-Key of a write (§1.2): the server stores every answer it gave (also a 409), so a
// new attempt gets a new key; only a request that got no answer at all (network, timeout) is
// sent again with its own key, and the server replays it if it was applied.
export function attemptKeys() {
  let pending = null
  return {
    keyFor(body) {
      const text = JSON.stringify(body)
      if (pending?.text !== text) pending = { text, key: uuidv4() }
      return pending.key
    },
    settle(error = null) {
      if (!(error instanceof NetworkError)) pending = null
    },
  }
}
