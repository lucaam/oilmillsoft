import { webcrypto } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fingerprint, fingerprintFields, fingerprintsAvailable, matchesFingerprint, sha256 } from '../fingerprint'

const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
const utf8 = (text) => new TextEncoder().encode(text)

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('sha256 (the fallback without crypto.subtle)', () => {
  it('gives the FIPS 180-4 test vectors', () => {
    expect(hex(sha256(utf8('')))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(hex(sha256(utf8('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(hex(sha256(utf8('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')))).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1')
  })

  it('matches crypto.subtle on every padding boundary and on UTF-8 text', async () => {
    for (const size of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 1000]) {
      const bytes = new Uint8Array(size).map((_, index) => (index * 31 + 7) & 0xff)
      expect(hex(sha256(bytes)), `size ${size}`).toBe(hex(new Uint8Array(await webcrypto.subtle.digest('SHA-256', bytes))))
    }
    const text = utf8('op\u0000Città di Castello — è')
    expect(hex(sha256(text))).toBe(hex(new Uint8Array(await webcrypto.subtle.digest('SHA-256', text))))
  })
})

describe('fingerprints on plain HTTP', () => {
  it('exist without crypto.subtle and equal the secure-context ones', async () => {
    const secure = await fingerprint('Roma', 'op-1')
    vi.stubGlobal('isSecureContext', false)
    expect(fingerprintsAvailable()).toBe(true)
    expect(await fingerprint('Roma', 'op-1')).toBe(secure)
    vi.stubGlobal('crypto', { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) }) // no subtle at all
    expect(await fingerprint('Roma', 'op-1')).toBe(secure)
    expect(secure).toMatch(/^[0-9a-f]{16}$/)
    const fields = await fingerprintFields({ city: 'Roma', birth_date: null }, 'op-1')
    expect(await matchesFingerprint(fields.city, 'Roma')).toBe(true)
    expect(await matchesFingerprint(fields.city, 'Bari')).toBe(false)
    expect(await matchesFingerprint(fields.birth_date, '')).toBe(true) // null and '' are the same empty value
    expect(JSON.stringify(fields)).not.toMatch(/Roma/)
  })
})
