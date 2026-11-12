// Shared API client: every page should go through these helpers instead of hand-written
// fetch() calls, so credentials, CSRF, error messages and pagination are handled once.
import { getApiConfig, getCsrfToken, getJsonHeaders } from '../config'
import i18n from '../i18n'

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

// Absolute URLs and paths that already carry the API base are used as they are; other
// API paths get the base (calling it twice must not produce /api/v1/api/v1/...).
export function apiUrl(path) {
  if (/^https?:\/\//.test(path)) return path
  const base = getApiConfig().api.base
  if (base.startsWith('/') && (path === base || path.startsWith(`${base}/`))) return path
  return `${base}${path}`
}

// DRF `next` links are absolute and built from the backend's view of the request (behind a
// TLS proxy they can say http://, i.e. mixed content): keep only the API path and query.
export function nextPagePath(next) {
  if (!next) return null
  const url = new URL(next, window.location.origin)
  const basePath = new URL(getApiConfig().api.base, window.location.origin).pathname.replace(/\/$/, '')
  const path = basePath && url.pathname.startsWith(`${basePath}/`) ? url.pathname.slice(basePath.length) : url.pathname
  return `${path}${url.search}`
}

// Human readable message from a DRF error payload ({detail} or {field: [errors]}).
export function errorMessage(data, status) {
  const fallback = i18n.t('common.error_status', { status })
  if (!data || typeof data !== 'object') return fallback
  if (typeof data.detail === 'string') return data.detail
  const parts = Object.entries(data).map(([field, value]) => `${field}: ${Array.isArray(value) ? value.join(' ') : value}`)
  return parts.join(' · ') || fallback
}

// What to tell the user about a failed request: the backend's own explanation when it gave
// one (DRF detail or field errors), otherwise the page's message for that action, with the
// HTTP status for support (a proxy error page, a backend restarting, the network down).
export function describeError(error, fallback) {
  const data = error instanceof ApiError ? error.data : null
  if (data && typeof data === 'object' && Object.keys(data).length > 0) return error.message
  return error instanceof ApiError && error.status ? `${fallback} (HTTP ${error.status})` : fallback
}

// `body`: a plain object is sent as JSON; a FormData (file uploads) as multipart, with the
// browser's own Content-Type (boundary) and the CSRF header.
function requestInit({ method, body, signal, headers }) {
  const isWrite = !['GET', 'HEAD'].includes(method)
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
  let baseHeaders = {}
  if (isForm) {
    const csrfToken = isWrite ? getCsrfToken() : ''
    baseHeaders = csrfToken ? { 'X-CSRFToken': csrfToken } : {}
  } else if (isWrite || body !== undefined) {
    baseHeaders = getJsonHeaders({ includeCsrf: isWrite })
  }
  return {
    method,
    credentials: 'include',
    signal,
    headers: { ...baseHeaders, ...headers },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  }
}

async function refused(response) {
  const data = await response.json().catch(() => null)
  return new ApiError(errorMessage(data, response.status), response.status, data)
}

export async function apiFetch(path, { method = 'GET', body, signal, headers } = {}) {
  const response = await fetch(apiUrl(path), requestInit({ method, body, signal, headers }))
  if (!response.ok) throw await refused(response)
  return response.status === 204 ? null : response.json().catch(() => null)
}

// A file from the API (PDF receipts): the body as a Blob and the response headers (e.g. the
// receipt number and PIN). Same credentials, CSRF and errors as apiFetch: a refusal is DRF JSON.
export async function apiFetchBlob(path, { method = 'GET', body, signal, headers } = {}) {
  const response = await fetch(apiUrl(path), requestInit({ method, body, signal, headers }))
  if (!response.ok) throw await refused(response)
  return { blob: await response.blob(), headers: response.headers }
}

// Every item of a paginated list endpoint (follows DRF `next` links).
export async function fetchAll(path, { pageSize = 200, signal } = {}) {
  const separator = path.includes('?') ? '&' : '?'
  let next = `${path}${separator}page_size=${pageSize}`
  const items = []
  while (next) {
    const data = await apiFetch(next, { signal })
    if (Array.isArray(data)) return data
    items.push(...(data?.results || []))
    next = nextPagePath(data?.next)
  }
  return items
}

// Realtime: the NotificationProvider re-emits every websocket event as a DOM event, so pages
// can refetch what changed (payloads carry ids only, never personal data).
export const DATA_CHANGED_EVENT = 'oilmill:data-changed'

export function onDataChanged(prefixes, handler) {
  const listener = (event) => {
    const type = event.detail?.event || ''
    if (prefixes.some((prefix) => type.startsWith(prefix))) handler(event.detail)
  }
  window.addEventListener(DATA_CHANGED_EVENT, listener)
  return () => window.removeEventListener(DATA_CHANGED_EVENT, listener)
}
