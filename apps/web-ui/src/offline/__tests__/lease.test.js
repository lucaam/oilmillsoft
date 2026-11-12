import { describe, expect, it, vi } from 'vitest'
import { memoryStore, objectStore } from '../db'
import { UUID_V4, uuidv4 } from '../ids'
import { LEASE_TTL_MS, createLease, createSignal } from '../lease'

describe('uuidv4 on plain HTTP (no crypto.randomUUID)', () => {
  it('makes RFC 4122 v4 keys from getRandomValues only', () => {
    vi.stubGlobal('crypto', { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) })
    const keys = Array.from({ length: 500 }, uuidv4)
    keys.forEach((key) => expect(key).toMatch(UUID_V4))
    expect(new Set(keys).size).toBe(500)
  })
})

describe('outbox lease (instead of Web Locks)', () => {
  it('is held by one tab at a time, renewed by its holder, taken over when it expires', async () => {
    let now = 1_000
    const store = objectStore('meta')
    const tabA = createLease({ owner: 'a', store, now: () => now })
    const tabB = createLease({ owner: 'b', store, now: () => now })
    expect(await tabA.acquire()).toBe(true)
    expect(await tabB.acquire()).toBe(false)
    now += LEASE_TTL_MS - 1
    expect(await tabA.acquire()).toBe(true) // renewed
    now += LEASE_TTL_MS - 1
    expect(await tabB.acquire()).toBe(false)
    now += 2
    expect(await tabB.acquire()).toBe(true) // A froze: B takes over
    expect(await tabA.acquire()).toBe(false)
    expect(tabA.isHolder()).toBe(false)
  })

  it('is free at once when its holder releases it', async () => {
    const store = memoryStore('key')
    const tabA = createLease({ owner: 'a', store })
    const tabB = createLease({ owner: 'b', store })
    await tabA.acquire()
    await tabB.release() // not B's: nothing happens
    expect(await tabB.acquire()).toBe(false)
    await tabA.release()
    expect(await tabB.acquire()).toBe(true)
  })

  it('is taken by exactly one of many tabs racing for it (one IndexedDB transaction)', async () => {
    const store = objectStore('meta')
    const tabs = Array.from({ length: 6 }, (_, index) => createLease({ owner: `tab-${index}`, store }))
    const results = await Promise.all(tabs.map((tab) => tab.acquire()))
    expect(results.filter(Boolean)).toHaveLength(1)
  })
})

describe('signal between tabs', () => {
  it('falls back to storage events without BroadcastChannel, carrying only the type', () => {
    vi.stubGlobal('BroadcastChannel', undefined)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const signal = createSignal('oilmill-test')
    const listener = vi.fn()
    signal.subscribe(listener)
    signal.post('changed')
    expect(setItem).toHaveBeenCalledWith('oilmill-test-signal', expect.stringMatching(/^\d+:changed$/))
    window.dispatchEvent(new StorageEvent('storage', { key: 'oilmill-test-signal', newValue: '123:released' }))
    expect(listener).toHaveBeenCalledWith('released')
    signal.close()
  })
})
