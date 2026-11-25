// Shared helpers of the by-products package (ADM-6, docs/specs/amministrazione-sian-pacchetti.md
// §10.4-§10.5 and the domain opinion of wave F §3): the API paths and reads, the translated
// error of a refusal (`byproducts.errors.<code>`, else the credits' ones for the shared fiscal
// document, else describeError), the closed lists of kinds, movements and classifications, and
// the arithmetic on decimal strings (never floats: amounts are cents, kg two decimals).
import i18n from '../../i18n'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { formatEuro } from '../../lib/format'

export const PRODUCTS_PATH = '/byproducts/'
export const SALES_PATH = '/byproducts/sales/'
export const POLICY_PATH = '/admin-policy/byproducts/'
export const REPORT_PATH = '/byproducts/report/'
export const PRICE_PATH = '/byproducts/price/'

export const KINDS = Object.freeze(['nocciolino', 'other'])
export const CLASSIFICATIONS = Object.freeze(['unverified', 'by_product', 'waste'])
// the movements recorded by hand: the production (byproducts.write) and the adjustments (stock.adjust)
export const MANUAL_KINDS = Object.freeze(['production', 'adjustment_in', 'adjustment_out'])
export const ADJUSTMENT_KINDS = Object.freeze(['adjustment_in', 'adjustment_out'])
export const UNVERIFIED_POLICIES = Object.freeze(['warn', 'confirm', 'block'])
// never oil: a payment in oil is the molenda at the delivery (review of wave E, B2)
export const SALE_METHODS = Object.freeze(['cash', 'pos', 'bank_transfer', 'cheque', 'other'])
export const REASON_MIN = 10 // adjustments, reversals, a document to be issued, the classification note
export const VOID_REASON_MIN = 3 // as the voids of payments and documents
export const PAGE_SIZE = 25

export const productPath = (id) => `${PRODUCTS_PATH}${id}/`
export const movementsPath = (productId) => `${productPath(productId)}movements/`
export const reversePath = (movementId) => `${PRODUCTS_PATH}movements/${movementId}/reverse/`
export const salePath = (saleId) => `${SALES_PATH}${saleId}/`

export const loadProducts = (options) => apiFetch(PRODUCTS_PATH, options)
export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)

// The text of a refusal: byproducts.errors.<code>, then credits.errors.<code> (the document
// section is the payments' one), else describeError with the fallback key.
export function errorText(error, fallbackKey) {
  if (error instanceof ApiError && error.code) {
    const values = {
      ...(error.data || {}),
      limit: error.data?.limit ? formatEuro(error.data.limit) : '',
      amount: error.data?.amount ? formatEuro(error.data.amount) : '',
    }
    for (const namespace of ['byproducts', 'credits']) {
      const key = `${namespace}.errors.${error.code}`
      if (i18n.exists(key)) return i18n.t(key, values)
    }
  }
  return describeError(error, i18n.t(fallbackKey))
}

// --- decimal strings ------------------------------------------------------------------------

const cents = (value) => {
  const match = /^(-?)(\d*)(?:\.(\d{0,2}))?$/.exec(String(value ?? '0').trim())
  if (!match) return 0n
  const units = BigInt((match[2] || '0') + (match[3] || '').padEnd(2, '0'))
  return match[1] ? -units : units
}

const fromCents = (units) => {
  const negative = units < 0n
  const text = (negative ? -units : units).toString().padStart(3, '0')
  return `${negative ? '-' : ''}${text.slice(0, -2)}.${text.slice(-2)}`
}

export const sumAmounts = (values) => fromCents(values.reduce((total, value) => total + cents(value), 0n))

// A whole number of bags from a form field ("10"), or null
export function parseUnits(value) {
  const text = String(value ?? '').trim()
  if (!/^\d{1,6}$/.test(text)) return null
  const units = Number(text)
  return units > 0 && units <= 100000 ? units : null
}

// A weight in kg with at most 3 decimals ("20", "20,5"), as the API string, or null
export function parseWeight(value) {
  const text = String(value ?? '').trim().replace(',', '.')
  if (!/^\d{1,5}(\.\d{1,3})?$/.test(text) || Number(text) <= 0) return null
  return text
}

// The kg of `units` bags of `weight` kg ("20.000"), at the cent HALF_UP as the server computes
// them: exact arithmetic on thousandths, never floats. null for anything that is not a weight.
export function kgOf(units, weight) {
  const match = /^(\d+)(?:\.(\d{0,3}))?$/.exec(String(weight ?? '').trim())
  if (!match || !Number.isInteger(units) || units <= 0) return null
  const grams = BigInt(match[1] + (match[2] || '').padEnd(3, '0')) * BigInt(units)
  const centsValue = (grams + 5n) / 10n // HALF_UP from thousandths to cents
  const text = centsValue.toString().padStart(3, '0')
  return `${text.slice(0, -2)}.${text.slice(-2)}`
}

// the signed units of a movement for the tables ("+50", "−10")
export const signedUnits = (movement) => `${movement.direction > 0 ? '+' : '−'}${movement.units}`
