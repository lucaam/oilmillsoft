// Shared helpers of the credits package (WP-PAG+ADM-5, docs/specs/amministrazione-sian-pacchetti.md
// §5.4-§5.5): the API paths, the Idempotency-Key of a submission, the translated error of a
// refusal, the labels of methods, document kinds and reconciliation codes, and the money
// arithmetic on decimal strings (never floats: amounts are cents).
import { useMemo, useRef } from 'react'
import i18n from '../../i18n'
import { ApiError, apiFetch, apiFetchBlob, describeError } from '../../lib/api'
import { formatEuro, lineAmount } from '../../lib/format'
import { uuidv4 } from '../../offline/ids'

// every method a payment may have (the labels of the payments of before), and those a new
// payment may take: never oil, which is the molenda at the delivery (review B2)
export const METHODS = Object.freeze(['cash', 'pos', 'bank_transfer', 'cheque', 'oil', 'other'])
export const PAYMENT_METHODS = Object.freeze(METHODS.filter((method) => method !== 'oil'))
export const DOCUMENT_KINDS = Object.freeze(['commercial', 'invoice', 'other'])
// the subtype of an "other" document (review C3); `other` certifies only once an administrator confirms it
export const OTHER_KINDS = Object.freeze(['self_invoice', 'exempt_operation', 'other'])
// why a payment or a document is voided (review C4)
export const VOID_KINDS = Object.freeze(['entry_error', 'fiscal_cancellation'])
export const VAT_REGIMES = Object.freeze(['unknown', 'private', 'ordinary', 'agri_exempt', 'agri_special', 'flat_rate'])
export const RECON_CODES = Object.freeze([
  'PAYMENT_WITHOUT_DOCUMENT', 'DOCUMENT_AMOUNT_MISMATCH', 'DOCUMENT_UNMATCHED', 'MILLING_NOT_CERTIFIED',
  'MILLING_WITHOUT_SIAN', 'SIAN_OIL_MISMATCH', 'SALE_WITHOUT_DOCUMENT',
  // wave G (WG-S): the vegetation water stored beyond the limit
  'AV_STORAGE_OVER_30_DAYS',
  // wave G (WG-F): a commercial document of the RT whose electronic part is not its POS payments
  'RT_POS_MISMATCH',
  // wave H (WH-R): a counter sale without its commercial document; a daily close against its documents
  'RETAIL_WITHOUT_RT_DOCUMENT', 'RT_DAILY_TOTAL_MISMATCH',
])
export const REASON_MIN = 10 // a document to be issued, closing an item
export const VOID_REASON_MIN = 3 // voids and agreed due dates

// a new key for every submission: a retry after a network error reuses it, a new answer never
export const newIdempotencyKey = () => uuidv4()

// The Idempotency-Key of each pending action of a component (`name`, e.g. `void:12`): the same
// key until the server answers (a retry after a network error is replayed, never done twice),
// then a new one. send(name, request) -> request(key)'s result.
export function useSubmissionKeys() {
  const keys = useRef(new Map())
  return useMemo(() => ({
    async send(name, request) {
      if (!keys.current.has(name)) keys.current.set(name, newIdempotencyKey())
      try {
        const result = await request(keys.current.get(name))
        keys.current.delete(name)
        return result
      } catch (error) {
        if (error instanceof ApiError) keys.current.delete(name)
        throw error
      }
    },
  }), [])
}

// The text of a refusal: `<namespace>.errors.<code>` when it exists, else describeError.
export function errorText(error, fallbackKey, namespace = 'credits') {
  if (error instanceof ApiError && error.code) {
    const key = `${namespace}.errors.${error.code}`
    if (i18n.exists(key)) return i18n.t(key, { ...(error.data || {}), limit: error.data?.limit ? formatEuro(error.data.limit) : '' })
  }
  return describeError(error, i18n.t(fallbackKey))
}

// --- decimal strings ------------------------------------------------------------------------

// "12,50" or "12.5" -> "12.50"; null when it is not a positive amount with at most 2 decimals
export function parseAmount(value) {
  const text = String(value ?? '').trim().replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null
  const [whole, fraction = ''] = text.split('.')
  const normalized = `${BigInt(whole)}.${fraction.padEnd(2, '0')}`
  return normalized === '0.00' ? null : normalized
}

const cents = (value) => {
  const text = String(value ?? '0').trim()
  const match = /^(-?)(\d*)(?:\.(\d{0,2}))?$/.exec(text)
  if (!match) return 0n
  const units = BigInt((match[2] || '0') + (match[3] || '').padEnd(2, '0'))
  return match[1] ? -units : units
}

const fromCents = (units) => {
  const negative = units < 0n
  const abs = negative ? -units : units
  const text = abs.toString().padStart(3, '0')
  return `${negative ? '-' : ''}${text.slice(0, -2)}.${text.slice(-2)}`
}

export const sumAmounts = (values) => fromCents(values.reduce((total, value) => total + cents(value), 0n))
export const isPositive = (value) => cents(value) > 0n
export const compareAmounts = (a, b) => (cents(a) === cents(b) ? 0 : cents(a) > cents(b) ? 1 : -1)
// kg × €/kg at the cent, as the backend computes an oil payment
export const oilAmount = (kg, valuePerKg) => lineAmount(valuePerKg, kg)

// --- downloads ------------------------------------------------------------------------------

export async function downloadCsv(path, filename) {
  const { blob, headers } = await apiFetchBlob(path)
  const disposition = headers?.get?.('Content-Disposition') || ''
  const match = /filename="([^"]+)"/.exec(disposition)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = match ? match[1] : filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// --- reads shared by the flyouts --------------------------------------------------------------

export const loadAccount = (customerId, campaignId) => apiFetch(
  `/customers/${customerId}/account/${campaignId ? `?campaign=${campaignId}` : ''}`,
)

export const loadPolicy = () => apiFetch('/admin-policy/credits/')

// Every row of a list of the credits module: they are paginated in the database with
// {count, page, page_size, results} and no `next` link (fetchAll follows `next`), so the pages
// are read until `count` rows came (at most MAX_PAGES pages of COUNTED_PAGE_SIZE rows).
const COUNTED_PAGE_SIZE = 200 // views/credits.py MAX_PAGE_SIZE
const MAX_PAGES = 50
export async function fetchCounted(path, { signal } = {}) {
  const separator = path.includes('?') ? '&' : '?'
  const rows = []
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const data = await apiFetch(`${path}${separator}page=${page}&page_size=${COUNTED_PAGE_SIZE}`, { signal })
    if (Array.isArray(data)) return data
    const results = data?.results ?? []
    rows.push(...results)
    if (results.length === 0 || rows.length >= (data?.count ?? 0)) break
  }
  return rows
}

// the documents a payment of this customer may use: its own and those of nobody, not voided,
// that certify (wave G: `linkable` false for a credit note, a self-invoice, an RT void or return,
// refused with document_not_linkable)
export async function loadUsableDocuments(customerId) {
  const rows = await fetchCounted(`/fiscal-documents/?for_customer=${customerId}&include_voided=false`)
  return rows.filter((document) => document.linkable !== false)
}

// the documents a partita may be linked to: the usable ones that are not an e-invoice of the SdI
// (its partite are those it bills: 409 einvoice_links_immutable)
export const creditLinkable = (document) => document.linkable !== false && !document.einvoice_id

export function documentLabel(t, document) {
  if (!document) return '—'
  const kind = t(`credits.document_kinds.${document.kind}`)
  const serial = document.rt_serial ? ` (${document.rt_serial})` : ''
  return `${kind} ${document.number}${serial} · ${document.issued_on}`
}
