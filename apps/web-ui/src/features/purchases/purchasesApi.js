// The own account's API, always through lib/api.js. The writes take an Idempotency-Key: the same key
// while the same body is sent again after no answer, a new one after any answer (useWrite). Kilos,
// prices and amounts stay the API's decimal strings (kg 2 decimals, an intake's kg 3, prices 4,
// amounts 2).
import { can } from '../../capabilities'
import i18n from '../../i18n'
import { ApiError, apiFetch, describeError, fetchAll, nextPagePath } from '../../lib/api'
import { downloadApiFile } from '../../lib/download'
import { euroText, kgText, percentText } from './purchasesModel'
import { formatDate, formatNumber, readableDates } from '../../lib/format'

export const POLICY_SECTION = 'own_account'
export const POLICY_PATH = '/admin-policy/own_account/'

export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)
// only the changed fields; a policy is never queued offline (lib/api refuses the write)
export const savePolicy = (changes, options = {}) => apiFetch(POLICY_PATH, { ...options, method: 'PATCH', body: changes })

// --- closed lists of the backend ----------------------------------------------------------------
export const POLICY_FIELDS = Object.freeze([
  'own_milling_pooling', 'own_milling_codes', 'a1_aggregation', 'purchase_contract_required', 'perishable_olives',
  'bulk_sale_unclassified', 'bulk_sale_invoice_mode', 'self_invoice_deferred', 'einvoice_ali_comp',
  'supplier_payment_due_warning_days', 'supplier_payment_void_roles',
])
export const POLICY_CHOICES = Object.freeze({
  own_milling_pooling: ['per_supplier', 'pooled'],
  own_milling_codes: ['b3', 'b0_b1_b2'],
  a1_aggregation: ['per_weighing', 'daily_per_supplier'],
  purchase_contract_required: ['warn', 'confirm', 'block'],
  // the oil awaiting classification is never put on sale: block only
  bulk_sale_unclassified: ['block'],
  bulk_sale_invoice_mode: ['ask', 'td01', 'td24'],
  // the deferred self-invoice is not taken by the server yet: off only
  self_invoice_deferred: ['off'],
  einvoice_ali_comp: ['off', 'on'],
  supplier_payment_void_roles: ['admins', 'staff'],
})
export const SUBJECTS = Object.freeze(['olives', 'bulk_oil', 'bulk_oil_sale'])
export const PRICE_MODES = Object.freeze(['per_kg_olives', 'per_yield', 'per_kg_oil', 'per_quality', 'to_be_fixed'])
// the modes a subject admits (services.purchases OLIVE_MODES, OIL_MODES)
export const MODES_OF = Object.freeze({
  olives: PRICE_MODES,
  bulk_oil: ['per_kg_oil', 'per_quality', 'to_be_fixed'],
  bulk_oil_sale: ['per_kg_oil', 'per_quality', 'to_be_fixed'],
})
export const YIELD_BASES = Object.freeze(['industrial', 'lab'])
export const INTAKE_YIELD_BASES = Object.freeze(['industrial', 'lab', 'conventional'])
export const PRICE_KINDS = Object.freeze(['base', 'premium'])
export const PREMIUMS = Object.freeze(['organic', 'certified', 'cultivar'])
export const PRICED_CATEGORIES = Object.freeze(['evo', 'virgin', 'lampante'])
export const CATEGORIES = Object.freeze(['evo', 'virgin', 'lampante', 'pending'])
export const CERTIFICATIONS = Object.freeze(['', 'dop', 'igp'])
export const HARVEST_METHODS = Object.freeze(['', 'hand', 'mechanical', 'ground'])
export const PRICE_STATUSES = Object.freeze(['open', 'priced', 'approved'])
export const PRICE_STATUS_COLORS = Object.freeze({ open: 'default', priced: 'primary', approved: 'success' })
export const INTAKE_KINDS = Object.freeze(['purchase', 'contribution', 'own_harvest'])
export const OIL_SOURCES = Object.freeze(['supplier', 'customer_tank', 'customer_milling'])
export const SALE_DESTINATIONS = Object.freeze(['sale', 'third_party_deposit', 'own_site'])
export const DOCUMENT_TYPES = Object.freeze(['TD01', 'TD24', 'TD02', 'TD04', 'other'])
export const PAYMENT_METHODS = Object.freeze(['cash', 'pos', 'bank_transfer', 'cheque', 'other'])
export const VOID_KINDS = Object.freeze(['entry_error', 'fiscal_cancellation'])
export const PAYABLE_STATES = Object.freeze(['open', 'due_soon', 'overdue', 'settled'])
export const PAYABLE_COLORS = Object.freeze({ open: 'default', due_soon: 'warning', overdue: 'danger', settled: 'success' })
// the reasons the server keeps: 10-200 characters (a document or a payment void: 3-200)
export const REASON_MIN = 10
export const SHORT_REASON_MIN = 3
export const REASON_MAX = 200
// the realtime events of the package (ids only) and of what its pages show
export const PURCHASE_EVENTS = Object.freeze(['purchases.', 'queue.', 'stock.'])

// --- paths ----------------------------------------------------------------------------------------
export const paths = Object.freeze({
  contracts: '/purchases/contracts/',
  contract: (id) => `/purchases/contracts/${id}/`,
  contractPrices: (id) => `/purchases/contracts/${id}/prices/`,
  contractVoid: (id) => `/purchases/contracts/${id}/void/`,
  contractFile: (id) => `/purchases/contracts/${id}/signed-file/`,
  weighingAccount: (id) => `/purchases/weighings/${id}/account/`,
  weighingChecks: (id) => `/purchases/weighings/${id}/checks/`,
  intakes: '/purchases/intakes/',
  intake: (id) => `/purchases/intakes/${id}/`,
  intakeAction: (id, action) => `/purchases/intakes/${id}/${action}/`,
  partite: '/purchases/partite/',
  partitaWeighings: (ticketId) => `/purchases/partite/${ticketId}/weighings/`,
  oilPurchases: '/purchases/oil-purchases/',
  oilPurchase: (id) => `/purchases/oil-purchases/${id}/`,
  oilPurchaseVoid: (id) => `/purchases/oil-purchases/${id}/void/`,
  bulkSales: '/purchases/bulk-sales/',
  bulkSale: (id) => `/purchases/bulk-sales/${id}/`,
  bulkSaleVoid: (id) => `/purchases/bulk-sales/${id}/void/`,
  bulkSaleNote: (id) => `/purchases/bulk-sales/${id}/delivery-note/`,
  documents: '/purchases/documents/',
  documentsMissing: '/purchases/documents/missing/',
  document: (id) => `/purchases/documents/${id}/`,
  documentVoid: (id) => `/purchases/documents/${id}/void/`,
  documentFile: (id) => `/purchases/documents/${id}/file/`,
  payments: '/supplier-payments/',
  payables: '/supplier-payments/payables/',
  payment: (id) => `/supplier-payments/${id}/`,
  paymentVoid: (id) => `/supplier-payments/${id}/void/`,
})

export function queryString(query) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null && value !== '' && value !== false) params.set(key, value === true ? 'true' : String(value))
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

const post = (path, body, { idempotencyKey } = {}) => apiFetch(path, { method: 'POST', body: body ?? {}, ...(idempotencyKey ? { idempotencyKey } : {}) })
const patch = (path, body, { idempotencyKey } = {}) => apiFetch(path, { method: 'PATCH', body, ...(idempotencyKey ? { idempotencyKey } : {}) })

// --- contracts --------------------------------------------------------------------------------
export const loadContracts = (query, options) => fetchAll(`${paths.contracts}${queryString(query)}`, options)
export const loadContract = (id, options) => apiFetch(paths.contract(id), options)
export const createContract = (body, options) => post(paths.contracts, body, options)
export const updateContract = (id, body, options) => patch(paths.contract(id), body, options)
export const addContractPrice = (id, body, options) => post(paths.contractPrices(id), body, options)
export const voidContract = (id, reason, options) => post(paths.contractVoid(id), { reason }, options)
export function uploadContractFile(id, file) {
  const body = new FormData()
  body.append('file', file)
  return apiFetch(paths.contractFile(id), { method: 'POST', body })
}
// The signed file of the protected archive: always saved to disk with the server's name, never
// opened in a tab of the app (lib/download.js: a blob: URL has the app's origin).
export const downloadContractFile = (id, fallbackName) => downloadApiFile(paths.contractFile(id), fallbackName || `contratto-${id}`)

// the active cultivars a contract or its premium names (a list, not paged)
export const loadCultivars = (options) => apiFetch('/cultivars/?active=1', options)

// --- weighings --------------------------------------------------------------------------------
// { account: 'own' | 'third_party', trader_acquired_at? } before the validation
export const setWeighingAccount = (id, body, options) => post(paths.weighingAccount(id), body, options)
export const loadWeighingChecks = (id, options) => apiFetch(paths.weighingChecks(id), options)

// --- intakes ----------------------------------------------------------------------------------
export const loadIntakes = (query, options) => fetchAll(`${paths.intakes}${queryString(query)}`, options)
export const loadIntake = (id, options) => apiFetch(paths.intake(id), options)
export const recordIntake = (body, options) => post(paths.intakes, body, options)
export const updateIntake = (id, body, options) => patch(paths.intake(id), body, options)
export const intakeAction = (id, action, body, options) => post(paths.intakeAction(id, action), body, options)

// --- own partite ------------------------------------------------------------------------------
// { weighing_ids } or { intake_ids }: { id, queue_number, account, status, olives_kg, weighing_ids, event_id }
export const createOwnPartita = (body, options) => post(paths.partite, body, options)
export const attachToOwnPartita = (ticketId, body, options) => post(paths.partitaWeighings(ticketId), body, options)
// the active partite of the queue (not paginated): the own ones are filtered by the caller
export const loadActiveTickets = (options) => apiFetch('/queue-tickets/?scope=active', options)
export const OWN_TICKETS_PAGE = 200
// Every own partita, the completed and collected ones too: GET /queue-tickets/?account=own, every
// page. A backend without the `account` filter answers with every partita (django-filter
// ignores an unknown parameter): seen in the first row of another account, the read falls back to
// the active partite of the queue, filtered here. The own ones only, either way:
// { results, complete } (as a page for useList; complete: false on the fallback, the closed own
// partite are missing).
export async function loadOwnTickets({ signal } = {}) {
  const items = []
  let next = `/queue-tickets/?account=own&page_size=${OWN_TICKETS_PAGE}`
  while (next) {
    const data = await apiFetch(next, { signal })
    const rows = Array.isArray(data) ? data : data?.results ?? []
    if (rows.some((ticket) => ticket?.account !== 'own')) {
      const active = await loadActiveTickets({ signal })
      return { results: (Array.isArray(active) ? active : active?.results ?? []).filter((ticket) => ticket?.account === 'own'), complete: false }
    }
    items.push(...rows)
    next = Array.isArray(data) ? null : nextPagePath(data?.next)
  }
  return { results: items, complete: true }
}

// --- bulk oil ---------------------------------------------------------------------------------
export const loadOilPurchases = (query, options) => fetchAll(`${paths.oilPurchases}${queryString(query)}`, options)
export const recordOilPurchase = (body, options) => post(paths.oilPurchases, body, options)
export const voidOilPurchase = (id, reason, options) => post(paths.oilPurchaseVoid(id), { reason }, options)
export const loadBulkSales = (query, options) => fetchAll(`${paths.bulkSales}${queryString(query)}`, options)
export const recordBulkSale = (body, options) => post(paths.bulkSales, body, options)
export const voidBulkSale = (id, reason, options) => post(paths.bulkSaleVoid(id), { reason }, options)
export const issueSaleNote = (id, body, options) => post(paths.bulkSaleNote(id), body, options)
// the tanks (every page) and the partite of a customer for a T0A purchase
export const loadTanks = (options) => fetchAll('/storage-tanks/', options)

// --- suppliers' documents -----------------------------------------------------------------------
export const loadDocuments = (query, options) => fetchAll(`${paths.documents}${queryString(query)}`, options)
export const loadMissingDocuments = (query, options) => apiFetch(`${paths.documentsMissing}${queryString(query)}`, options)
// JSON, or multipart when a file comes with it (the id lists as JSON text)
export function recordDocument(body, file, options = {}) {
  if (!file) return post(paths.documents, body, options)
  const form = new FormData()
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined || value === null || value === '') continue
    form.append(key, Array.isArray(value) ? JSON.stringify(value) : String(value))
  }
  form.append('file', file)
  return apiFetch(paths.documents, { method: 'POST', body: form, ...(options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}) })
}
export const voidDocument = (id, reason, options) => post(paths.documentVoid(id), { reason }, options)
// a supplier's file (PDF, XML, image): saved to disk, never opened (see downloadContractFile)
export const downloadDocumentFile = (id, fallbackName) => downloadApiFile(paths.documentFile(id), fallbackName || `documento-${id}`)

// --- supplier payments --------------------------------------------------------------------------
export const loadPayments = (query, options) => fetchAll(`${paths.payments}${queryString(query)}`, options)
export const loadPayables = (query, options) => apiFetch(`${paths.payables}${queryString(query)}`, options)
export const recordPayment = (body, options) => post(paths.payments, body, options)
export const voidPayment = (id, body, options) => post(paths.paymentVoid(id), body, options)

// --- texts of codes ---------------------------------------------------------------------------

const KG_FIELDS = ['max_kg', 'total_kg', 'available_kg', 'kg', 'required_kg']
const AMOUNT_FIELDS = ['limit', 'amount', 'residual']
const PERCENT_FIELDS = ['yield_percent', 'register_yield_percent', 'expected_yield_percent']
// numbers the texts follow with their unit («4,00 punti»): the language's separator only
const POINT_FIELDS = ['late_interest_extra_points', 'tolerance_points']
const DAY_FIELDS = ['due_date', 'signed_on', 'since', 'delivered_on', 'not_before', 'td01_due', 'td24_due', 'previous_issued_on', 'valid_from',
  'conventional_end_date']

// The values a code's text may name (ids, kg, amounts, dates: never a name), formatted.
export function codeValues(data) {
  const values = {}
  if (!data || typeof data !== 'object') return values
  for (const [key, value] of Object.entries(data)) {
    if (value === null || value === undefined || typeof value === 'object') continue
    if (KG_FIELDS.includes(key)) values[key] = kgText(value)
    else if (AMOUNT_FIELDS.includes(key)) values[key] = euroText(value)
    else if (PERCENT_FIELDS.includes(key)) values[key] = percentText(value)
    else if (POINT_FIELDS.includes(key)) values[key] = formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    else if (DAY_FIELDS.includes(key)) values[key] = formatDate(value)
    else values[key] = value
  }
  if (Array.isArray(data.supplier_ids)) values.count = data.supplier_ids.length
  if (Array.isArray(data.fields)) values.fields = data.fields.join(', ')
  if (data.document_type === null && 'document_type' in data) values.document_type = '—'
  return readableDates(values)
}

// The codes with a text per case: purchases.errors.<code>_<variant> first.
const VARIANTS = Object.freeze({
  // a contribution in an approved plan stays in it; the member's advances are voided first, by whoever settles the members
  intake_settled: (data, user) => {
    if (Array.isArray(data?.plan_ids) && data.plan_ids.length) return 'plan'
    return can(user, 'cooperative.settlement') ? 'advances_admin' : 'advances'
  },
  // the approval of a price is revoked by who approves it
  intake_approved: (data, user) => (can(user, 'purchases.prices') ? 'admin' : null),
})

// The text of a refusal: purchases.errors.<code> (then the stock's), else describeError. `user`: the
// texts that say who can remedy it.
export function errorText(error, fallbackKey, { user = null } = {}) {
  if (error instanceof ApiError && error.code) {
    const variant = VARIANTS[error.code]?.(error.data, user)
    for (const key of [...(variant ? [`purchases.errors.${error.code}_${variant}`] : []), `purchases.errors.${error.code}`, `stock.errors.${error.code}`]) {
      if (i18n.exists(key)) return i18n.t(key, codeValues(error.data))
    }
  }
  return describeError(error, i18n.t(fallbackKey))
}

// The text of a warning ({code, severity, ...}): purchases.warnings.<code>_<reason> when it says why,
// purchases.warnings.<code>, then the stock's; an unknown code gets a generic text with its code (the
// list is open-ended, never dropped).
export function warningText(warning) {
  const code = String(warning?.code ?? '')
  // an overdue payment without the extra points of the late interest (no threshold set): the text
  // without them, never a raw placeholder
  if (code === 'supplier_payment_overdue' && warning?.late_interest_extra_points == null) {
    return i18n.t('purchases.warnings.supplier_payment_overdue_no_points', codeValues(warning))
  }
  const reasoned = typeof warning?.reason === 'string' ? `purchases.warnings.${code}_${warning.reason}` : null
  if (code && reasoned && i18n.exists(reasoned)) return i18n.t(reasoned, codeValues(warning))
  for (const namespace of ['purchases.warnings', 'stock.warnings']) {
    const key = `${namespace}.${code}`
    if (code && i18n.exists(key)) return i18n.t(key, codeValues(warning))
  }
  return i18n.t('purchases.warnings.generic', { code })
}

// the codes a 409 confirmation_required asks to acknowledge (its warnings asking a confirmation)
export const confirmationCodes = (warnings) => [...new Set((warnings || []).filter((warning) => warning?.confirm !== false && warning?.severity !== 'info')
  .map((warning) => warning.code).filter(Boolean))]
