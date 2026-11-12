// Identifiers for the outbox. Production runs on plain HTTP (an insecure context), where
// crypto.randomUUID does not exist: the UUID v4 comes from crypto.getRandomValues, which every
// browser has in any context (docs/specs/fase-2-ux-offline.md §3.9).

function randomBytes(size) {
  const bytes = new Uint8Array(size)
  const cryptoApi = globalThis.crypto
  if (cryptoApi?.getRandomValues) {
    cryptoApi.getRandomValues(bytes)
  } else {
    // never seen on the supported browsers; still unique enough for a per-user key
    for (let index = 0; index < size; index += 1) bytes[index] = Math.floor(Math.random() * 256)
  }
  return bytes
}

// RFC 4122 version 4: the Idempotency-Key the backend accepts.
export function uuidv4() {
  const bytes = randomBytes(16)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

// This tab, for the lease and the claims of the outbox.
let currentTabId = null
export function tabId() {
  if (!currentTabId) currentTabId = uuidv4()
  return currentTabId
}
