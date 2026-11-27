// API module of the finished product and its labels (WH-E, docs/specs/parere-ondata-h.md §4): its
// paths and calls, always through lib/api.js (apiFetch checks res.ok, turns a DRF refusal into an
// ApiError with its `code`, takes the caller's AbortSignal; fetchAll follows `next` on a paginated
// list; apiFetchBlob reads the PDFs). The policy section `labels` (H0-7: GET for the STAFF, PATCH
// for the ADMINS, 400 `invalid_policy` with the errors per field); the articles (ProductArticle,
// H0-10), the label texts and templates, the previews and prints, the lots of the mill, their stock
// and movements (FinishedGoodsMovement, H0-11) and the DDT `product_sale`.
import { apiFetch, apiFetchBlob, fetchAll } from '../../lib/api'
import { openPdf } from '../../lib/print'

export const POLICY_SECTION = 'labels'
export const POLICY_PATH = '/admin-policy/labels/'

export const PATHS = Object.freeze({
  articles: '/labels/articles/',
  categoryTexts: '/labels/category-texts/',
  originTexts: '/labels/origin-texts/',
  templates: '/labels/templates/',
  legibility: '/labels/legibility/',
  tmcProposal: '/labels/tmc-proposal/',
  preview: '/labels/preview/',
  prints: '/labels/prints/',
  lots: '/finished-goods/lots/',
  stock: '/finished-goods/stock/',
  movements: '/finished-goods/movements/',
  sales: '/finished-goods/sales/',
  formats: '/packaging-formats/',
})

export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)
// only the changed fields; a policy is never queued offline (lib/api refuses the write)
export const savePolicy = (changes, options = {}) => apiFetch(POLICY_PATH, { ...options, method: 'PATCH', body: changes })

const save = (base, id, body, options = {}) => apiFetch(id ? `${base}${id}/` : base, { ...options, method: id ? 'PATCH' : 'POST', body })

export const loadArticles = (options) => fetchAll(PATHS.articles, options)
export const saveArticle = (id, body, options) => save(PATHS.articles, id, body, options)
// the EU organic logo of an article (PNG or JPEG, multipart `file`): 201 the article (domain fix A-4)
export function uploadOrganicLogo(id, file) {
  const body = new FormData()
  body.append('file', file)
  return apiFetch(`${PATHS.articles}${id}/organic-logo/`, { method: 'POST', body })
}
// the maximum values at the TMC of a lot (Reg. UE 2022/2104 art. 10 lett. d; domain fix A-5)
export const loadLotLabelData = (runId, options) => apiFetch(`/labels/lots/${runId}/label-data/`, options)
export const saveLotLabelData = (runId, body, options = {}) => apiFetch(`/labels/lots/${runId}/label-data/`, { ...options, method: 'PATCH', body })
export const loadTexts = (kind, options) => apiFetch(kind === 'category' ? PATHS.categoryTexts : PATHS.originTexts, options)
export const saveText = (kind, id, body, options) => save(kind === 'category' ? PATHS.categoryTexts : PATHS.originTexts, id, body, options)
export const loadTemplates = (options) => apiFetch(PATHS.templates, options)
export const saveTemplate = (id, body, options) => save(PATHS.templates, id, body, options)
export const loadLegibility = (options) => apiFetch(PATHS.legibility, options)
export const loadTmcProposal = (performedOn, options) => apiFetch(`${PATHS.tmcProposal}?performed_on=${encodeURIComponent(performedOn)}`, options)
export const previewPrint = (body, options = {}) => apiFetch(PATHS.preview, { ...options, method: 'POST', body })
export const createPrint = (body, options = {}) => apiFetch(PATHS.prints, { ...options, method: 'POST', body })
export const loadPrints = (options) => fetchAll(PATHS.prints, options)
export const loadPrint = (id, options) => apiFetch(`${PATHS.prints}${id}/`, options)
export const loadMillLots = (options) => fetchAll(PATHS.lots, options)
export const recordMillLot = (body, options = {}) => apiFetch(PATHS.lots, { ...options, method: 'POST', body })
export const loadStock = (options) => apiFetch(PATHS.stock, options)
export const loadMovements = (runId, options) => fetchAll(`${PATHS.movements}?run_id=${runId}`, options)
export const recordMovement = (body, options = {}) => apiFetch(PATHS.movements, { ...options, method: 'POST', body })
export const reverseMovement = (id, reason, options = {}) => apiFetch(`${PATHS.movements}${id}/reverse/`, { ...options, method: 'POST', body: { reason } })
export const recordSale = (body, options = {}) => apiFetch(PATHS.sales, { ...options, method: 'POST', body })
export const loadFormats = (options) => fetchAll(`${PATHS.formats}?active=1`, options)

// The PDF of a print, from its frozen snapshot (every call is a print: `print_count`); opened by
// lib/print.js, never stored on the device.
export async function printLabels(labelPrint) {
  const { blob } = await apiFetchBlob(`${PATHS.prints}${labelPrint.id}/pdf/`, { method: 'POST' })
  return openPdf(blob, { filename: `etichette-${String(labelPrint.lot_code).replace(/\//g, '-')}-${labelPrint.id}.pdf` })
}
