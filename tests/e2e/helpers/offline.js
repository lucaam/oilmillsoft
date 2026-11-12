// Offline helpers (docs/specs/fase-2-ux-offline.md §4.1, WP3).
//   await goOffline(context, page)   network off, waits for the header to say "Offline"
//   await goOnline(context, page)    network back, waits for "Online" (the probe runs every 10 s)
//   const dump = await dumpIndexedDb(page)   every record of the device's offline database
//   expect(JSON.stringify(dump)).not.toMatch(SEED_PERSONAL_DATA)
// Production is plain HTTP and so is the E2E stack (http://web-ui:5176): no service worker,
// no Web Locks, no crypto.subtle, as on the mill's tablets.
const { expect } = require('@playwright/test')

const DB_NAME = 'oilmill-offline'
const indicator = (page) => page.locator('[data-test-subj="sync-indicator"]')

async function goOffline(context, page) {
  await context.setOffline(true)
  await expect(indicator(page)).toContainText(/Offline/)
}

async function goOnline(context, page) {
  await context.setOffline(false)
  await expect(indicator(page)).toContainText(/Online/, { timeout: 20_000 })
}

// Opening a database that does not exist would create it empty (and the app would then find
// it without its stores): the upgrade is aborted instead, and the dump is empty.
async function dumpIndexedDb(page) {
  return page.evaluate(async (name) => {
    const db = await new Promise((resolve) => {
      const request = indexedDB.open(name)
      request.onupgradeneeded = () => request.transaction.abort()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
    })
    if (!db) return {}
    const dump = {}
    for (const store of Array.from(db.objectStoreNames)) {
      dump[store] = await new Promise((resolve, reject) => {
        const read = db.transaction(store, 'readonly').objectStore(store).getAll()
        read.onsuccess = () => resolve(read.result)
        read.onerror = () => reject(read.error)
      })
    }
    db.close()
    return dump
  }, DB_NAME)
}

// URLs in Cache Storage (none on plain HTTP, where `caches` does not exist).
async function cachedUrls(page) {
  return page.evaluate(async () => {
    if (!('caches' in window)) return []
    const urls = []
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      urls.push(...(await cache.keys()).map((request) => request.url))
    }
    return urls
  })
}

// Names, tax codes, VAT numbers, phones and e-mails of the seeded customers (seeding.py).
const SEED_PERSONAL_DATA = new RegExp([
  'Mario Rossi', 'Rossi', 'RSSMRA80A01H501U', '3331234567',
  'Anna Maria De Luca', 'De Luca', 'anna\\.deluca@example\\.com',
  "Giuseppe D'Angelo", "D'Angelo",
  'Società Agricola Olivi del Sud', '12345678903',
  'Zoë Ünal', 'Ünal',
  'Cliente E2E \\d\\d',
].join('|'))

module.exports = { SEED_PERSONAL_DATA, cachedUrls, dumpIndexedDb, goOffline, goOnline }
