// The e-invoices' API paths and closed lists, the texts of their codes, the decimal strings of
// the forms (never floats: unit prices 8 decimals, quantities 3, rates 2, amounts 2).
import i18n from '../../i18n'
import { ApiError, apiFetch, describeError, fetchAll } from '../../lib/api'
import { downloadApiFile } from '../../lib/download'
import { apiDecimal, formatDateTime, formatEuro, readableDates } from '../../lib/format'

export const EINVOICES_PATH = '/einvoices/'
export const SERIES_PATH = '/einvoices/series/'
export const CODE_TABLES_PATH = '/einvoices/code-tables/'
export const RECEIPTS_PATH = '/einvoices/receipts/'
export const EXPORT_ZIP_PATH = '/einvoices/export-zip/'
export const RT_DOCUMENTS_PATH = '/rt-documents/'
export const POLICY_PATH = '/admin-policy/einvoicing/'
export const CANDIDATES_PATH = '/einvoices/candidates/'
// where the numbering continues from another program: a series' last document in a year, the SdI files' progressive
export const NUMBERING_START_PATH = '/numbering/start/'
export const NUMBERING_PROGRESSIVE_PATH = '/numbering/progressive/'
// the delivery notes' numbering, declared like a series of the e-invoices
export const DDT_SERIES = 'DDT'
// the sources a new draft picks its partite for (GET /einvoices/candidates/)
export const CANDIDATE_SOURCES = Object.freeze(['partita', 'self_invoice'])
// the sources whose rows come from the purchases' lists, marked with the live e-invoice the
// candidates name for each (GET /einvoices/candidates/?source=bulk_sale|purchase)
export const MARKED_SOURCES = Object.freeze(['bulk_sale', 'purchase'])

export const einvoicePath = (id) => `${EINVOICES_PATH}${id}/`
export const actionPath = (id, action) => `${einvoicePath(id)}${action}/`
export const xmlPath = (id) => `${einvoicePath(id)}xml/`
export const pdfPath = (id) => `${einvoicePath(id)}pdf/`
export const transmissionXmlPath = (id, transmissionId) => `${einvoicePath(id)}transmissions/${transmissionId}/xml/`
export const receiptFilePath = (id, receiptId) => `${einvoicePath(id)}receipts/${receiptId}/file/`
export const customerCheckPath = (customerId) => `${EINVOICES_PATH}customers/${customerId}/check/`
export const candidatesPath = (customerId, source) => `${CANDIDATES_PATH}?${new URLSearchParams({ customer_id: String(customerId), source })}`
// the page of an e-invoice, its flyout open (EInvoicesPage reads `?einvoice=`): an id, never a name
export const einvoicePagePath = (id) => `/einvoices?tab=all&einvoice=${id}`

export const STATUSES = Object.freeze(['draft', 'generated', 'sent', 'delivered', 'issued_not_delivered', 'rejected', 'discarded'])
// the tone of each state's badge (StatusBadge)
export const STATUS_TONES = Object.freeze({
  draft: 'neutral', generated: 'info', sent: 'brand', delivered: 'success', issued_not_delivered: 'warning',
  rejected: 'danger', discarded: 'neutral',
})
// the tabs of the page and the states each lists (`all`: no filter)
export const TABS = Object.freeze({
  drafts: Object.freeze(['draft']),
  issued: Object.freeze(['generated', 'sent', 'delivered', 'issued_not_delivered']),
  rejected: Object.freeze(['rejected', 'discarded']),
  all: Object.freeze([]),
})
export const TAB_IDS = Object.freeze(Object.keys(TABS))
// TD01 immediate, TD24 deferred (the self-invoice is always a TD01), TD04 the credit note
export const DOCUMENT_TYPES = Object.freeze(['TD01', 'TD24', 'TD04'])
export const INVOICE_TYPES = Object.freeze(['TD01', 'TD24'])
// `bulk_sale`: the bulk oil sold to a buyer (TD01, or TD24 with its DDT); `purchase`: the
// self-invoice of an exempt producer's approved intakes and priced oil purchases (TD01, series AF)
export const SOURCES = Object.freeze(['partita', 'byproduct_sale', 'free', 'self_invoice', 'bulk_sale', 'purchase'])
// the sources billed by the mill for its supplier (always a TD01 in a self-invoice series)
export const SELF_BILLED_SOURCES = Object.freeze(['self_invoice', 'purchase'])
// the invoice the cooperative issues on a member's behalf at a payment: made by the payment,
// never from the new draft's flyout; the list's filter only, for can(user, 'cooperative.settlement')
export const MEMBER_SOURCES = Object.freeze(['member_settlement'])
// their series, by its code as the server knows it (services/cooperative_settlement.MEMBER_SERIES)
export const MEMBER_SERIES = 'AS'
// the invoice a customer asks for a sale of the counter: made from the sale, never from the new draft's flyout
export const RETAIL_SOURCES = Object.freeze(['retail_sale'])
export const LIST_SOURCES = Object.freeze([...SOURCES, ...MEMBER_SOURCES, ...RETAIL_SOURCES, 'credit_note'])
export const PAYMENT_METHODS = Object.freeze(Array.from({ length: 23 }, (_, index) => `MP${String(index + 1).padStart(2, '0')}`))
export const RT_KINDS = Object.freeze(['sale', 'void', 'return'])
export const RECEIPT_KINDS = Object.freeze(['RC', 'MC', 'NS'])
export const RECEIPT_TONES = Object.freeze({ RC: 'success', MC: 'warning', NS: 'danger' })
export const REASON_MIN = 10
export const REASON_MAX = 200
export const NOTES_MAX = 1000
export const MAX_RECEIPTS = 50
export const PAGE_SIZE = 25
// the fields the customer edits for the e-invoices (the customer API takes them from the STAFF)
export const CUSTOMER_FIELDS = Object.freeze(['sdi_recipient_code', 'pec', 'fiscal_regime_code'])
export const SDI_CODE_RE = /^[A-Z0-9]{7}$/
export const RT_NUMBER_RE = /^[0-9]{4}-[0-9]{4}$/
export const RT_SERIAL_RE = /^[A-Z0-9]{1,20}$/
export const FISCAL_REGIME_RE = /^RF[0-9]{2}$/
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
export const isEmail = (value) => EMAIL_RE.test(String(value ?? '').trim())

export const loadSeries = (options) => apiFetch(SERIES_PATH, options)
export const loadCodeTables = (day, options) => apiFetch(`${CODE_TABLES_PATH}${day ? `?date=${day}` : ''}`, options)
export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)
// what a customer can be billed for: its partite, newest first, each with the live e-invoice that
// already bills it ({customer_id, customer_number, source, limit, results})
export const loadCandidates = (customerId, source, options) => apiFetch(candidatesPath(customerId, source), options)

// The live e-invoice of each row of the candidates of a source (`bulk_sale`, `purchase`), by the
// key of the row it bills ('sale:<id>', 'intake:<id>', 'oil:<id>'): { einvoice_id,
// einvoice_status, einvoice_document_type, einvoice_number_text }. A row names what it bills as
// `sale_id` (or `bulk_sale_id`), `intake_id` or `oil_purchase_id`, else `id` with its `target` or
// `kind`; a row without `einvoice_id` is free and is left out.
export function candidateKey(row, source) {
  if (!row || typeof row !== 'object') return null
  if (source === 'bulk_sale') {
    const id = row.sale_id ?? row.bulk_sale_id ?? row.id
    return id == null ? null : `sale:${id}`
  }
  if (row.intake_id != null) return `intake:${row.intake_id}`
  if (row.oil_purchase_id != null) return `oil:${row.oil_purchase_id}`
  const kind = row.target ?? row.kind
  if (row.id == null) return null
  if (kind === 'intake') return `intake:${row.id}`
  if (kind === 'oil' || kind === 'oil_purchase') return `oil:${row.id}`
  return null
}

export function billedByKey(rows, source) {
  const marks = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    const key = candidateKey(row, source)
    if (!key || row.einvoice_id == null || marks.has(key)) continue
    marks.set(key, {
      einvoice_id: row.einvoice_id, einvoice_status: row.einvoice_status ?? null,
      einvoice_document_type: row.einvoice_document_type ?? null, einvoice_number_text: row.einvoice_number_text ?? null,
    })
  }
  return marks
}

// The candidates' marks of a source, or null from a backend that does not list it yet (400
// invalid_source): the rows are then shown unmarked, and the server still refuses a billed one.
export async function loadBilledMarks(customerId, source, options) {
  try {
    const answer = await loadCandidates(customerId, source, options)
    return billedByKey(answer?.results, source)
  } catch (error) {
    if (error instanceof ApiError && error.status === 400 && error.code === 'invalid_source') return null
    throw error
  }
}

// A discarded invoice no live invoice replaces yet: a new draft may name it as `replaces_id` (the
// server refuses the others: replaces_not_discarded, already_replaced)
export const isReplaceable = (einvoice) => einvoice?.status === 'discarded'
  && !(einvoice.replaced_by ?? []).some((row) => row.status !== 'discarded')

// The customer's discarded invoices a new draft may replace, never a credit note (a new draft is
// not one). The list does not name the replacements, so each invoice is read.
export async function loadReplaceable(customerId, { signal } = {}) {
  const query = new URLSearchParams({ status: 'discarded', customer_id: String(customerId) })
  const rows = (await fetchAll(`${EINVOICES_PATH}?${query}`, { signal })).filter((row) => row.document_type !== 'TD04')
  const details = await Promise.all(rows.map((row) => apiFetch(einvoicePath(row.id), { signal })))
  return details.filter(isReplaceable)
}

// "0.00" and "" are not positive, "0.01" is: a decimal string compared without floats
export const isPositiveDecimal = (value) => /^\d+(\.\d+)?$/.test(String(value ?? '')) && /[1-9]/.test(String(value))

// A refusal 409 charges_invoiced (POST charges/reopen/ and delivery/undo/): the e-invoice
// that bills the charges, {einvoiceId, status}, or null for any other error
export function invoicedCharges(error) {
  if (!(error instanceof ApiError) || error.code !== 'charges_invoiced') return null
  const id = Number(error.data?.einvoice_id)
  return { einvoiceId: Number.isInteger(id) && id > 0 ? id : null, status: error.data?.einvoice_status ?? '' }
}

// --- texts ------------------------------------------------------------------------------------

const has = (key) => i18n.exists(key)
const dayText = (value) => (value ? formatDateTime(`${value}T12:00:00`, { dateStyle: 'short' }) : '')
export const formatDay = (value) => (value ? dayText(value) : '—')
export const statusText = (status) => (has(`einvoicing.statuses.${status}`) ? i18n.t(`einvoicing.statuses.${status}`) : String(status ?? ''))
export const fieldText = (field) => (has(`einvoicing.fields.${field}`) ? i18n.t(`einvoicing.fields.${field}`) : String(field))
export const paymentMethodText = (code) => (code ? `${code} · ${i18n.t(`einvoicing.payment_methods.${code}`, { defaultValue: code })}` : '—')

// The number of an e-invoice for people: "A/12 del 25/11/2026", a draft "Bozza n. 7"
export function einvoiceLabel(einvoice) {
  if (!einvoice) return ''
  if (einvoice.number_text) {
    return einvoice.issued_on
      ? i18n.t('einvoicing.label_number_date', { number: einvoice.number_text, date: dayText(einvoice.issued_on) })
      : einvoice.number_text
  }
  return i18n.t('einvoicing.label_draft', { id: einvoice.id })
}

// The values a code's text interpolates, from the refusal's or the warning's own data (ids,
// codes, field names, amounts as strings, ISO dates: never a name)
function codeValues(data = {}) {
  const join = (values) => (Array.isArray(values) ? values.join(', ') : '')
  return {
    ...readableDates(data),
    fields: Array.isArray(data.fields) ? data.fields.map(fieldText).join(', ') : '',
    error_codes: join(data.error_codes),
    allowed: join(data.allowed),
    status: data.status ? statusText(data.status) : '',
    einvoice_status: data.einvoice_status ? statusText(data.einvoice_status) : '',
    receipt_kind: data.kind ? i18n.t(`einvoicing.receipt_kinds.${data.kind}`, { defaultValue: data.kind }) : '',
    effettuazione: dayText(data.effettuazione),
    notified_on: dayText(data.notified_on),
    deadline: dayText(data.deadline),
    previous_date: dayText(data.previous_date),
    original_date: dayText(data.original_date),
    operation_date: dayText(data.operation_date),
    amount: data.amount ? formatEuro(data.amount) : '',
    available: data.available ? formatEuro(data.available) : '',
    original_amount: data.original_amount ? formatEuro(data.original_amount) : '',
    breakdown_total: data.breakdown_total ? formatEuro(data.breakdown_total) : '',
    certified: data.certified ? formatEuro(data.certified) : '',
    vat_regime: data.vat_regime ? i18n.t(`credits.vat_regimes.${data.vat_regime}`, { defaultValue: data.vat_regime }) : '',
    line: Number.isInteger(data.index) ? data.index + 1 : data.line_number ?? '',
  }
}

// The codes with a text of their own per case: `einvoicing.codes.<code>_<variant>` first
// (receipt_invalid by its `reason`: doctype, encoding, syntax; invoice_late naming the partita)
const VARIANTS = Object.freeze({
  receipt_invalid: (data) => (typeof data.reason === 'string' && /^[a-z_]+$/.test(data.reason) ? data.reason : null),
  invoice_late: (data) => (data.queue_number ? 'partita' : null),
  // the original of a void or a return is a counter sale's: the counter's own action, in words
  use_source_action: (data) => (['void_retail_sale', 'retail_return'].includes(data.action) ? data.action : null),
})

// The text of a stable code (a refusal of the API, an error or a warning of the checks):
// einvoicing.codes.<code> (or its variant), else credits.errors.<code> (the fiscal document and
// its links), else null
export function codeText(code, data = {}) {
  if (!code) return null
  const values = codeValues(data)
  const variant = VARIANTS[code]?.(data)
  const keys = [...(variant ? [`einvoicing.codes.${code}_${variant}`] : []), `einvoicing.codes.${code}`, `credits.errors.${code}`]
  for (const key of keys) {
    if (has(key)) return i18n.t(key, values)
  }
  return null
}

// The queue number of the partita `ticketId` among the lines of `einvoice` (a warning names the
// partita by its id: invoice_late), or null
function queueNumberOf(einvoice, ticketId) {
  if (!ticketId || !Array.isArray(einvoice?.lines)) return null
  return einvoice.lines.find((line) => line.ticket_id === ticketId && line.queue_number != null)?.queue_number ?? null
}

// A check's error or warning ({code, ...}) as a text: its code's, else the server's detail;
// `einvoice` (optional) names the partita of a warning by its queue number
export const itemText = (item, einvoice = null) => {
  const number = queueNumberOf(einvoice, item?.ticket_id)
  return codeText(item?.code, number ? { ...item, queue_number: number } : item) ?? item?.detail ?? String(item?.code ?? '')
}

// The text of a failed request: the code's, else describeError with the fallback key
export function errorText(error, fallbackKey) {
  if (error instanceof ApiError && error.code) {
    const text = codeText(error.code, error.data || {})
    if (text) return text
  }
  return describeError(error, i18n.t(fallbackKey))
}

// The other errors a refusal lists: the generation's checks (`errors`, each a code) after the
// first, the file's validation (`errors` of schema_invalid: {code, path, message})
export function errorDetails(error) {
  const list = error instanceof ApiError && Array.isArray(error.data?.errors) ? error.data.errors : []
  if (error?.code === 'schema_invalid') return list.map((item) => [item.path, item.message].filter(Boolean).join(': '))
  return list.slice(1).map(itemText)
}

// --- decimal strings ------------------------------------------------------------------------

// "12,5" -> "12.5": a non-negative decimal of at most `places` decimals, or null
export function decimalText(value, places) {
  const text = apiDecimal(value)
  const pattern = new RegExp(`^\\d+(\\.\\d{1,${places}})?$`)
  if (!pattern.test(text)) return null
  const [whole, fraction] = text.split('.')
  return fraction === undefined ? String(BigInt(whole)) : `${BigInt(whole)}.${fraction}`
}

const isZero = (text) => text !== null && /^0+(\.0+)?$/.test(text)
export const parsePrice = (value) => decimalText(value, 8)
export const parseQuantity = (value) => {
  const text = decimalText(value, 3)
  return text === null || isZero(text) ? null : text
}
export const parseRate = (value) => {
  const text = decimalText(value, 2)
  return text === null || Number(text) > 100 ? null : text
}
// an amount at the cent, zero allowed
export const parseMoney = (value) => decimalText(value, 2)
export const isZeroRate = (value) => isZero(decimalText(value, 2))

// "12.300" -> "12.3", "5.000" -> "5": a decimal string without its trailing zeros (the inputs)
export function trimDecimal(value) {
  if (value === null || value === undefined || value === '') return ''
  const text = String(value)
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text
}

const scaled = (text, places) => {
  const [whole, fraction = ''] = String(text).split('.')
  return BigInt(`${whole || '0'}${fraction.padEnd(places, '0').slice(0, places)}`)
}

// `amount` / `quantity` at `places` decimals, half up, with integers (never floats): the gross
// unit price of a free line kept gross (the API stores the gross amount and the quantity). null
// when either is not a positive decimal.
export function divideDecimal(amount, quantity, places = 8) {
  const a = decimalText(amount, 2)
  const q = decimalText(quantity, 3)
  if (a === null || q === null || isZero(q)) return null
  // amount (10^-2) / quantity (10^-3) in 10^-places units: a * 10^(places + 1) / q
  const numerator = scaled(a, 2) * 10n ** BigInt(places + 1)
  const denominator = scaled(q, 3)
  const units = (numerator * 2n + denominator) / (denominator * 2n)
  const factor = 10n ** BigInt(places)
  return trimDecimal(`${units / factor}.${String(units % factor).padStart(places, '0')}`)
}

// --- downloads ------------------------------------------------------------------------------

// A file of the protected archive (the XML, a receipt, the courtesy copy, the ZIP): through
// lib/download.js (apiFetchBlob: credentials, CSRF, the DRF error), saved to disk with the name it
// comes with, never opened in a tab of the app. `options` for a POST (the ZIP: { method, body }).
export async function downloadFile(path, fallbackName, options = {}) {
  return (await downloadApiFile(path, fallbackName, options)).name
}
