// API module of the counter (WH-R, docs/specs/parere-ondata-h.md §5): its paths and calls, always
// through lib/api.js (apiFetch checks res.ok, turns a DRF refusal into an ApiError with its `code`,
// takes the caller's AbortSignal; fetchAll follows `next` on a paginated list). The policy section
// `retail` (H0-7: GET for the STAFF, PATCH for the ADMINS, 400 `invalid_policy` with the errors per
// field); the catalogue of the day, the sales in two phases (the draft books the stock, the
// confirmation records the document of the cash register), the document recorded later, the voids
// and returns (the policy `retail_void_roles`), the invoice on request, the quarantine and its
// restock, the daily closes, the day and the S0 lines.
import { apiFetch, fetchAll } from '../../lib/api'

export const POLICY_SECTION = 'retail'
export const POLICY_PATH = '/admin-policy/retail/'

export const PATHS = Object.freeze({
  catalogue: '/retail/catalogue/',
  rtStatus: '/retail/rt-status/',
  sales: '/retail/sales/',
  quarantine: '/retail/quarantine/',
  restock: '/retail/restock/',
  closes: '/retail/closes/',
  day: '/retail/day/',
  s0: '/retail/s0/',
})

export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)
// only the changed fields; a policy is never queued offline (lib/api refuses the write)
export const savePolicy = (changes, options = {}) => apiFetch(POLICY_PATH, { ...options, method: 'PATCH', body: changes })

const post = (path, body, options = {}) => apiFetch(path, { ...options, method: 'POST', body: body ?? {} })
const query = (params) => {
  const search = new URLSearchParams(Object.entries(params || {}).filter(([, value]) => value !== undefined && value !== null && value !== ''))
  const text = search.toString()
  return text ? `?${text}` : ''
}

export const loadCatalogue = (options) => apiFetch(PATHS.catalogue, options)
export const loadRtStatus = (serial, options) => apiFetch(`${PATHS.rtStatus}${query({ rt_serial: serial })}`, options)
export const loadSales = (params, options) => fetchAll(`${PATHS.sales}${query(params)}`, options)
export const loadSale = (id, options) => apiFetch(`${PATHS.sales}${id}/`, options)
export const createSale = (body, options) => post(PATHS.sales, body, options)
export const confirmSale = (id, body, options) => post(`${PATHS.sales}${id}/confirm/`, body, options)
export const recordDocument = (id, body, options) => post(`${PATHS.sales}${id}/document/`, body, options)
export const cancelSale = (id, options) => post(`${PATHS.sales}${id}/cancel/`, {}, options)
export const voidSale = (id, body, options) => post(`${PATHS.sales}${id}/void/`, body, options)
export const returnSale = (id, body, options) => post(`${PATHS.sales}${id}/return/`, body, options)
export const requestInvoice = (id, body, options) => post(`${PATHS.sales}${id}/invoice/`, body, options)
export const loadQuarantine = (options) => apiFetch(PATHS.quarantine, options)
export const restock = (body, options) => post(PATHS.restock, body, options)
export const loadCloses = (params, options) => fetchAll(`${PATHS.closes}${query(params)}`, options)
export const recordClose = (body, options) => post(PATHS.closes, body, options)
export const voidClose = (id, body, options) => post(`${PATHS.closes}${id}/void/`, body, options)
export const loadDay = (date, options) => apiFetch(`${PATHS.day}${query({ date })}`, options)
export const loadS0 = (params, options) => fetchAll(`${PATHS.s0}${query(params)}`, options)
