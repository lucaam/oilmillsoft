// Fingerprints of the starting values of an offline edit (docs/specs/fase-2-ux-offline.md
// §3.8): SHA-256 truncated to 8 bytes, salted with the operation id, so the outbox can tell
// "the server changed another field" (automatic merge) from "the server changed mine too"
// without keeping the old values in clear.
// crypto.subtle exists only in a secure context: on plain HTTP (production) there are no
// fingerprints, and every overlap goes to the conflict dialog.

export function fingerprintsAvailable() {
  return Boolean(globalThis.crypto?.subtle?.digest) && globalThis.isSecureContext !== false
}

// null, undefined and '' are the same empty value (an unset field reads back as '' or null)
export function canonical(value) {
  if (value === null || value === undefined || value === '') return ''
  if (typeof value !== 'object') return String(value)
  if (Array.isArray(value)) return JSON.stringify(value.map(canonical))
  return JSON.stringify(Object.keys(value).sort().map((key) => [key, canonical(value[key])]))
}

export async function fingerprint(value, salt) {
  if (!fingerprintsAvailable()) return null
  const bytes = new TextEncoder().encode(`${salt}\u0000${canonical(value)}`)
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest.slice(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

// { field: { s: salt, h: fingerprint } } for every field, or null without crypto.subtle. Each
// field keeps its own salt: two edits of the same customer coalesce into one operation.
export async function fingerprintFields(values, salt) {
  if (!values || !fingerprintsAvailable()) return null
  const entries = await Promise.all(Object.entries(values).map(async ([field, value]) => [field, { s: salt, h: await fingerprint(value, salt) }]))
  return Object.fromEntries(entries)
}

// Does `value` match the fingerprint of the starting value? null when it cannot be told.
export async function matchesFingerprint(entry, value) {
  if (!entry?.h || !fingerprintsAvailable()) return null
  return (await fingerprint(value, entry.s)) === entry.h
}
