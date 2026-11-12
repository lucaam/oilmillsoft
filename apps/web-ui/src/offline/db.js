// The device's offline database `oilmill-offline` (docs/specs/fase-2-ux-offline.md §3.2-3.3):
//   snapshots  read cache, key `<userId>:<name>` (offline/readCache.js)
//   outbox     operations waiting to be sent, key = the operation id (= Idempotency-Key)
//   meta       the sender lease of the outbox (offline/lease.js)
// IndexedDB exists also on plain HTTP. When it cannot be opened (private mode, a kiosk policy,
// a full disk) every store falls back to memory: offline then lasts as long as the page.

const DB_NAME = 'oilmill-offline'
const DB_VERSION = 1
export const STORE_NAMES = Object.freeze(['snapshots', 'outbox', 'meta'])

let dbPromise = null
const memory = new Map(STORE_NAMES.map((name) => [name, new Map()]))
const KEY_PATHS = { snapshots: 'key', outbox: 'id', meta: 'key' }

// values are JSON (no Dates, no functions): the memory copy behaves like IndexedDB's clone
const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))

function upgrade(db) {
  if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'key' })
  if (!db.objectStoreNames.contains('outbox')) {
    const outbox = db.createObjectStore('outbox', { keyPath: 'id' })
    outbox.createIndex('byUser', ['userId', 'createdAt'])
    outbox.createIndex('byUserResource', ['userId', 'resource', 'createdAt'])
  }
  if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' })
}

export function openDb() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    let factory = null
    try {
      factory = globalThis.indexedDB || null
    } catch {
      factory = null
    }
    if (!factory) {
      resolve(null)
      return
    }
    let request
    try {
      request = factory.open(DB_NAME, DB_VERSION)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => upgrade(request.result)
    request.onsuccess = () => {
      const db = request.result
      // a newer version opened in another tab: let it upgrade, reopen on the next access
      db.onversionchange = () => {
        db.close()
        dbPromise = null
      }
      resolve(db)
    }
    request.onerror = () => {
      console.warn('[offline] IndexedDB not available, keeping offline data in memory', request.error)
      resolve(null)
    }
    request.onblocked = () => console.warn('[offline] IndexedDB upgrade blocked by another tab')
  })
  return dbPromise
}

function run(db, name, mode, operate) {
  return new Promise((resolve, reject) => {
    let result
    const transaction = db.transaction(name, mode)
    const done = operate(transaction.objectStore(name))
    done.onsuccess = () => { result = done.result }
    transaction.oncomplete = () => resolve(result)
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}

// get · getAll · put · delete · clear · update. `update(key, change)` is atomic, also between
// tabs (one readwrite transaction): change(current) returns the new value, null to delete, or
// undefined to leave it as it is; it resolves with the value stored afterwards.
export function objectStore(name) {
  const fallback = memory.get(name)
  const keyPath = KEY_PATHS[name]
  return {
    get: (key) => openDb()
      .then((db) => (db ? run(db, name, 'readonly', (store) => store.get(key)) : clone(fallback.get(key))))
      .then((value) => value ?? null),
    getAll: () => openDb().then((db) => (db
      ? run(db, name, 'readonly', (store) => store.getAll())
      : Array.from(fallback.values(), clone))),
    put: (value) => openDb().then((db) => {
      if (!db) {
        fallback.set(value[keyPath], clone(value))
        return value
      }
      return run(db, name, 'readwrite', (store) => store.put(value)).then(() => value)
    }),
    delete: (key) => openDb().then((db) => {
      if (!db) {
        fallback.delete(key)
        return undefined
      }
      return run(db, name, 'readwrite', (store) => store.delete(key)).then(() => undefined)
    }),
    clear: () => openDb().then((db) => {
      if (!db) {
        fallback.clear()
        return undefined
      }
      return run(db, name, 'readwrite', (store) => store.clear()).then(() => undefined)
    }),
    update: (key, change) => openDb().then((db) => {
      if (!db) {
        const current = clone(fallback.get(key)) ?? null
        const next = change(current)
        if (next === undefined) return current
        if (next === null) fallback.delete(key)
        else fallback.set(key, clone(next))
        return next
      }
      return new Promise((resolve, reject) => {
        let result = null
        const transaction = db.transaction(name, 'readwrite')
        const store = transaction.objectStore(name)
        const read = store.get(key)
        read.onsuccess = () => {
          const current = read.result ?? null
          let next
          try {
            next = change(current)
          } catch (error) {
            transaction.abort()
            reject(error)
            return
          }
          if (next === undefined) {
            result = current
          } else if (next === null) {
            store.delete(key)
            result = null
          } else {
            store.put(next)
            result = next
          }
        }
        transaction.oncomplete = () => resolve(result)
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error)
      })
    }),
  }
}

// In memory only, with the same interface: the outbox keeps here the operations with personal
// data while their first send is in flight (they reach IndexedDB only if the network fails).
export function memoryStore(keyPath = 'id') {
  const items = new Map()
  return {
    get: async (key) => clone(items.get(key)) ?? null,
    getAll: async () => Array.from(items.values(), clone),
    put: async (value) => {
      items.set(value[keyPath], clone(value))
      return value
    },
    delete: async (key) => {
      items.delete(key)
    },
    clear: async () => items.clear(),
    update: async (key, change) => {
      const current = clone(items.get(key)) ?? null
      const next = change(current)
      if (next === undefined) return current
      if (next === null) items.delete(key)
      else items.set(key, clone(next))
      return next
    },
  }
}

// Tests only: forget the connection (each test gets a new IndexedDB factory) and the memory.
export async function resetDbForTests() {
  const db = await dbPromise?.catch(() => null)
  db?.close()
  dbPromise = null
  memory.forEach((store) => store.clear())
}
