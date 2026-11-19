// Customer portal (F5, docs/specs/fase-2-funzioni-competitor.md §4 F5): the API of the portal
// and the key the receipt's PIN gives. The key lives in sessionStorage (`oilmill-portal:<token>`),
// for the tab only: it is a signed value valid 30 minutes, never personal data; the portal's
// data stay in memory. Owner: F5.
import { ApiError, apiFetch, apiFetchBlob } from '../../lib/api'

export const PORTAL_KEY_HEADER = 'X-Portal-Key'
export const PORTAL_STORAGE_PREFIX = 'oilmill-portal:'
// while the partita waits or mills the page reloads it (the spec's 60 seconds)
export const PORTAL_REFRESH_MS = 60_000
export const LIVE_STATUSES = ['registered', 'accepted', 'queued', 'milling']
export const PIN_LENGTH = 6

export const portalStorageKey = (token) => `${PORTAL_STORAGE_PREFIX}${token}`

function storage() {
  try {
    return window.sessionStorage
  } catch {
    return null // storage disabled (private mode of some browsers): the key lives in memory only
  }
}

export function readPortalKey(token) {
  if (!token) return null
  try {
    return storage()?.getItem(portalStorageKey(token)) || null
  } catch {
    return null
  }
}

export function writePortalKey(token, key) {
  try {
    storage()?.setItem(portalStorageKey(token), key)
  } catch {
    // quota or disabled storage: the session still works until the page is reloaded
  }
}

export function clearPortalKey(token) {
  try {
    storage()?.removeItem(portalStorageKey(token))
  } catch {
    // nothing to clear
  }
}

// Digits only, at most 6: what the PIN field keeps of what is typed or pasted.
export const normalizePin = (value) => String(value ?? '').replace(/\D/g, '').slice(0, PIN_LENGTH)

const linkPath = (token) => `/public/links/${encodeURIComponent(token)}`

// POST the PIN: { portal_key, expires_in }; refusals are ApiErrors with the backend's code
// (pin_invalid, pin_locked, no_pin, invalid_pin, link_gone, throttled).
export function unlockPortal(token, pin) {
  return apiFetch(`${linkPath(token)}/pin/`, { method: 'POST', body: { pin } })
}

export function fetchPortal(token, key, { signal } = {}) {
  return apiFetch(`${linkPath(token)}/portal/`, { headers: { [PORTAL_KEY_HEADER]: key }, signal })
}

// The receipt's portal copy (A4, masked name, no PIN): { blob, filename }.
export async function fetchPortalReceipt(token, key, { lang = 'it' } = {}) {
  const { blob, headers } = await apiFetchBlob(`${linkPath(token)}/portal/receipt/?lang=${lang === 'en' ? 'en' : 'it'}`, {
    headers: { [PORTAL_KEY_HEADER]: key },
  })
  const match = /filename="([^"]+)"/.exec(headers?.get?.('Content-Disposition') || '')
  return { blob, filename: match ? match[1] : 'ricevuta.pdf' }
}

// The portal asks for the PIN again: a missing, expired or superseded key (a reprint issued a
// new PIN, or the office reissued the link).
export const isPinRequired = (error) => error instanceof ApiError && error.status === 401

// The link itself is over (revoked, expired after the pickup, unknown): no PIN can help.
export const isLinkGone = (error) => error instanceof ApiError && (error.status === 410 || error.status === 404)

export const isLive = (data) => LIVE_STATUSES.includes(data?.partita?.status)
