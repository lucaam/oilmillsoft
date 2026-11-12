// Shared API client: every page should go through these helpers instead of hand-written
// fetch() calls, so credentials, CSRF, error messages and pagination are handled once.
import { getApiConfig, getJsonHeaders } from '../config'

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

// Absolute URLs (e.g. DRF `next` links) are used as they are; API paths get the base.
export function apiUrl(path) {
  if (/^https?:\/\//.test(path)) return path
  return `${getApiConfig().api.base}${path}`
}

// Human readable message from a DRF error payload ({detail} or {field: [errors]}).
export function errorMessage(data, status) {
  if (!data || typeof data !== 'object') return `Errore ${status}`
  if (typeof data.detail === 'string') return data.detail
  const parts = Object.entries(data).map(([field, value]) => `${field}: ${Array.isArray(value) ? value.join(' ') : value}`)
  return parts.join(' · ') || `Errore ${status}`
}

export async function apiFetch(path, { method = 'GET', body, signal, headers } = {}) {
  const isWrite = !['GET', 'HEAD'].includes(method)
  const response = await fetch(apiUrl(path), {
    method,
    credentials: 'include',
    signal,
    headers: { ...(isWrite || body !== undefined ? getJsonHeaders({ includeCsrf: isWrite }) : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const data = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(errorMessage(data, response.status), response.status, data)
  return data
}

// Every item of a paginated list endpoint (follows DRF `next` links).
export async function fetchAll(path, { pageSize = 200, signal } = {}) {
  const separator = path.includes('?') ? '&' : '?'
  let url = apiUrl(`${path}${separator}page_size=${pageSize}`)
  const items = []
  while (url) {
    const data = await apiFetch(url, { signal })
    if (Array.isArray(data)) return data
    items.push(...(data?.results || []))
    url = data?.next || null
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
