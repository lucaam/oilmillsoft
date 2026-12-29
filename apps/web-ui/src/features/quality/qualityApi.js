// The vocabulary of the quality: the API paths, the choices the server knows, the bodies of the
// forms and the text of a refusal. The writes reuse the Idempotency-Key of the SIAN features
// (useIdempotentSend).
import i18n from '../../i18n'
import { ApiError, describeError } from '../../lib/api'
import { formatNumber, readableDates } from '../../lib/format'

export const paths = Object.freeze({
  policy: '/admin-policy/quality/',
  retention: '/quality/retention/',
  lines: '/processing-lines/',
  line: (id) => `/processing-lines/${id}/`,
  limits: '/quality/limits/',
  laboratories: '/quality/laboratories/',
  laboratory: (id) => `/quality/laboratories/${id}/`,
  panels: '/quality/panels/',
  panel: (id) => `/quality/panels/${id}/`,
  samples: '/quality/samples/',
  sample: (id) => `/quality/samples/${id}/`,
  sampleVoid: (id) => `/quality/samples/${id}/void/`,
  analyses: '/quality/analyses/',
  analysesPreview: '/quality/analyses/preview/',
  analysis: (id) => `/quality/analyses/${id}/`,
  analysisVoid: (id) => `/quality/analyses/${id}/void/`,
  certificate: (id) => `/quality/analyses/${id}/certificate/`,
  millings: '/quality/millings/',
  milling: (id) => `/quality/millings/${id}/`,
  millingEvaluate: (id) => `/quality/millings/${id}/evaluate/`,
  readings: '/quality/temperature-readings/',
  readingVoid: (id) => `/quality/temperature-readings/${id}/void/`,
  tanks: '/quality/tanks/',
  tank: (id) => `/quality/tanks/${id}/`,
  sign: (id) => `/quality/tanks/${id}/sign/`,
})

export const PAGE_SIZE = 25
export const CATEGORIES = Object.freeze(['evo', 'virgin', 'lampante'])
export const PURPOSES = Object.freeze(['classification', 'self_control', 'customer_request', 'official_control'])
export const POINTS = Object.freeze(['malaxer_paste', 'decanter_inlet', 'press', 'process_water'])
export const SYSTEMS = Object.freeze(['', 'press', 'centrifuge_2ph', 'centrifuge_3ph', 'centrifuge_2_5ph', 'percolation'])
export const COLD_STATUSES = Object.freeze(['unknown', 'eligible', 'not_eligible'])
// the parameters of an analysis with the decimals of their columns (Reg. UE 2022/2104 annex I)
export const PARAMETERS = Object.freeze([
  { field: 'free_acidity', decimals: 2 },
  { field: 'peroxide_value', decimals: 1 },
  { field: 'k232', decimals: 2 },
  { field: 'k_ext', decimals: 2 },
  { field: 'delta_k', decimals: 3 },
  { field: 'median_defect', decimals: 1 },
  { field: 'median_fruity', decimals: 1 },
  { field: 'ethyl_esters', decimals: 0 },
  // the waxes: C42+C44+C46 (extra vergine and vergine), C40+C42+C44+C46 (lampante); purity, a warning
  { field: 'waxes', decimals: 0 },
  { field: 'waxes_c40_c46', decimals: 0 },
  { field: 'polyphenols', decimals: 0 },
])
export const CELSIUS_MIN = -5
export const CELSIUS_MAX = 60
export const REASON_MIN = 10
export const REASON_MAX = 300

const DECIMAL = /^-?\d+([.,]\d+)?$/

// "0,80" or "0.80" -> "0.80"; "" stays ""; null when it is not a number or has too many decimals
export function decimalText(value, decimals) {
  const text = String(value ?? '').trim()
  if (text === '') return ''
  if (!DECIMAL.test(text)) return null
  const normal = text.replace(',', '.')
  const fraction = normal.split('.')[1] ?? ''
  return fraction.length > decimals ? null : normal
}

// The parameters of the analysis form as the API takes them (strings): { body, invalid: [fields] }
export function parameterBody(form) {
  const body = {}
  const invalid = []
  for (const { field, decimals } of PARAMETERS) {
    const value = decimalText(form[field], decimals)
    if (value === null) invalid.push(field)
    else if (value !== '') body[field] = value
  }
  if (body.k_ext !== undefined) body.k_ext_wavelength = form.k_ext_wavelength || '270'
  return { body, invalid }
}

// A temperature as the API takes it: one decimal, within -5…60 °C (a typing error otherwise)
export function celsiusText(value) {
  const text = decimalText(value, 1)
  if (!text) return null
  const number = Number(text)
  return number < CELSIUS_MIN || number > CELSIUS_MAX ? null : text
}

export const reasonState = (text) => {
  const length = (text ?? '').trim().length
  if (length === 0) return 'empty'
  if (length < REASON_MIN) return 'short'
  if (length > REASON_MAX) return 'long'
  return 'ok'
}

// The quality fields of a classification (POST /sian/classifications/): the analysis it rests
// on, the warnings confirmed and the reason of the confirmation.
export function classificationQuality({ analysisId = '', acknowledge = [], overrideReason = '' } = {}) {
  const body = {}
  if (analysisId) body.analysis_id = Number(analysisId)
  if (acknowledge.length) body.acknowledge = [...acknowledge]
  if (overrideReason.trim()) body.override_reason = overrideReason.trim()
  return body
}

export const categoryLabel = (code, t = i18n.t.bind(i18n)) => (code ? t(`quality.categories.${code}`, { defaultValue: code }) : t('quality.categories.none'))

export const celsiusLabel = (value) => (value === null || value === undefined || value === '' ? '—' : `${formatNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} °C`)

// A measured value or a limit of the API ("0.95", "1.5", "0.0") with its own decimals, in the language ("0,95")
export function measureLabel(value) {
  const text = String(value ?? '').trim()
  if (!/^-?\d+(\.\d+)?$/.test(text)) return text || '—'
  const decimals = text.split('.')[1]?.length ?? 0
  return formatNumber(text, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

// A value out of a category's limit (`out_of_range` of a proposal): «Acidità 0,95: per Extra vergine serve ≤ 0,80»
export const outOfRangeText = (item, t = i18n.t.bind(i18n)) => t('quality.analyses.out_of_range', {
  parameter: t(`quality.parameters.${item.parameter}`), value: measureLabel(item.value), category: categoryLabel(item.category, t),
  comparison: t(`quality.comparisons.${item.comparison}`), limit: measureLabel(item.limit),
})

export const ownerLabel = (owner, isMill, t = i18n.t.bind(i18n)) => (isMill || !owner ? t('quality.mill') : [owner.customer_number, owner.name].filter(Boolean).join(' · '))

// The text of a warning or a reason code (quality.codes.<code>), the code itself when unknown
export const codeText = (code, data = {}) => (i18n.exists(`quality.codes.${code}`) ? i18n.t(`quality.codes.${code}`, readableDates(data)) : code)

// The text of a refusal: the backend writes its detail in Italian, so an Italian user reads it
// as it is; anyone else the translation of its stable code (quality.errors.<code>), else
// describeError with the action's message.
export function qualityErrorText(error, fallbackKey) {
  if (error instanceof ApiError && error.code) {
    const key = `quality.errors.${error.code}`
    if (i18n.exists(key)) {
      const detail = typeof error.data?.detail === 'string' ? error.data.detail.trim() : ''
      if (detail && i18n.language?.startsWith('it')) return detail
      return i18n.t(key, { ...readableDates(error.data), field: error.data?.field ?? '' })
    }
  }
  return describeError(error, i18n.t(fallbackKey))
}

// The refusals of a classification that the quality adds (services/quality.classification_check)
export const CLASSIFICATION_REFUSALS = Object.freeze([
  'analysis_required', 'analysis_voided', 'analysis_subject_mismatch', 'analysis_predates_load', 'organoleptic_missing',
  'analysis_does_not_support', 'analysis_after_classification', 'confirmation_required', 'parameter_missing',
  'analysis_not_representative',
])

const ORGANOLEPTIC = Object.freeze(['median_defect', 'median_fruity'])

// What the analysis says of the category chosen, from its proposal (the server decides with the
// limits of the sampling day and of the classification day, the stricter): 'refused' (a value out
// of the limits, or no panel: analysis_does_not_support / organoleptic_missing), 'parameters'
// (only chemical parameters missing: a confirmation with a reason, parameter_missing), 'below'
// (lower than the proposal), or null.
export function analysisHint(analysis, categoryTo) {
  if (!analysis || !categoryTo) return null
  const proposal = analysis.proposal ?? {}
  const proposed = analysis.proposed_category ?? null
  const status = proposal.status?.[categoryTo]
  if (status === 'failed') return 'refused'
  if (status === 'unknown') {
    const gaps = (proposal.missing ?? []).filter((item) => item.category === categoryTo).map((item) => item.parameter)
    return gaps.length && !gaps.some((parameter) => ORGANOLEPTIC.includes(parameter)) ? 'parameters' : 'refused'
  }
  const rank = { lampante: 1, virgin: 2, evo: 3 }
  // without the status of the category (the lampante, an older body): by the ranks
  if (!status && categoryTo !== 'lampante' && (!proposed || rank[categoryTo] > rank[proposed])) return 'refused'
  return proposed && rank[categoryTo] < rank[proposed] ? 'below' : null
}

// Whether a refusal of a classification is the quality's: its text comes from quality.errors
export const isQualityRefusal = (error) => error instanceof ApiError && CLASSIFICATION_REFUSALS.includes(error.code)

export function listQuery(filters = {}, { page = 0, pageSize = PAGE_SIZE } = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && String(value) !== '') query.set(key, String(value))
  }
  query.set('page', String(page + 1))
  query.set('page_size', String(pageSize))
  return query
}
