// Read cache of minimized snapshots (docs/specs/fase-2-ux-offline.md §3.2 and §3.8): what a
// page last read, shown when the network is gone (the TV keeps its public payload).
//   saveSnapshot(name, data) -> Promise<{ savedAt } | null>: projects `data` with
//     offline/projections.js and stores { savedAt, data } under <userId>:<name>;
//   loadSnapshot(name) -> Promise<{ savedAt, data } | null>: null when missing or expired (24 h).
// Pages write after every successful GET and read only when the GET failed for the network
// (or at an offline start). A snapshot that was read marks the page's data as stale until the
// next save of the same name: SyncBanner shows "Data from 10:42, not up to date".
// Names: the projections' keys (queue, insights, suggestions, weighings, customer_index,
// settings) belong to the bound user; `public:*` (the TV) belongs to the device. Unknown names
// are refused: nothing reaches the disk without a closed list of keys.
import { objectStore } from './db'
import { MERGED_SNAPSHOTS, hasProjection, isPublicSnapshot, project } from './projections'

export const SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000
const SESSION_KEY = 'device:session'

const snapshots = () => objectStore('snapshots')
let boundUserId = null
const stale = new Map()
const staleListeners = new Set()

// The ConnectivityProvider binds the signed-in user (null after the logout).
export function bindReadCacheUser(userId) {
  boundUserId = userId ?? null
}

function keyFor(name) {
  if (isPublicSnapshot(name)) return name
  return boundUserId == null ? null : `${boundUserId}:${name}`
}

function notifyStale() {
  staleListeners.forEach((listener) => listener(getStaleSince()))
}

function markStale(name, savedAt) {
  stale.set(name, savedAt)
  notifyStale()
}

function clearStale(name) {
  if (stale.delete(name)) notifyStale()
}

// The oldest snapshot on screen (ISO), or null when every page shows fresh data.
export function getStaleSince() {
  const times = Array.from(stale.values()).filter(Boolean).sort()
  return times[0] ?? null
}

export function subscribeStale(listener) {
  staleListeners.add(listener)
  return () => staleListeners.delete(listener)
}

// A new page: what the previous one showed from the cache is no longer on screen.
export function clearStaleMarks() {
  if (stale.size === 0) return
  stale.clear()
  notifyStale()
}

const expired = (record, now = Date.now()) => !record || !(record.savedAt > now - SNAPSHOT_TTL_MS)

// A clean-up (logout, another user) bumps the user's generation: a save that started before it
// is dropped instead of landing after it.
const generations = new Map()
const generationOf = (userId) => generations.get(userId) ?? 0

export async function saveSnapshot(name, data) {
  if (!hasProjection(name)) {
    console.warn(`[readCache] snapshot "${name}" has no projection: not stored`)
    return null
  }
  const key = keyFor(name)
  if (!key) return null
  const owner = isPublicSnapshot(name) ? null : boundUserId
  const generation = generationOf(owner)
  try {
    let projected = project(name, data)
    if (MERGED_SNAPSHOTS.has(name)) {
      const previous = await snapshots().get(key)
      if (!expired(previous)) projected = { ...previous.data, ...projected }
    }
    if (generationOf(owner) !== generation) return null
    const savedAt = Date.now()
    await snapshots().put({ key, userId: owner, name, savedAt, data: projected })
    clearStale(name)
    return { savedAt: new Date(savedAt).toISOString() }
  } catch (error) {
    console.warn(`[readCache] snapshot "${name}" not stored`, error)
    return null
  }
}

// `markStale: false` for data that only helps (the customer index of the picker), not shown.
export async function loadSnapshot(name, { markStale: mark = true } = {}) {
  const key = hasProjection(name) ? keyFor(name) : null
  if (!key) return null
  try {
    const record = await snapshots().get(key)
    if (!record) return null
    if (expired(record)) {
      await snapshots().delete(key)
      return null
    }
    const savedAt = new Date(record.savedAt).toISOString()
    if (mark) markStale(name, savedAt)
    return { savedAt, data: record.data }
  } catch (error) {
    console.warn(`[readCache] snapshot "${name}" not readable`, error)
    return null
  }
}

// Read through the cache, for the pages' data hooks: the fetcher's data (saved as the
// snapshot `name`), or, when the server cannot be reached (network, timeout, 502/503/504,
// offline), the last snapshot. The snapshot is the PROJECTION (masked names, closed keys),
// not the API's shape: `fromCache` tells the page which one it got.
//   const { data, fromCache, savedAt } = await readThrough('queue', () => fetchAll('/queue-tickets/?scope=active'))
const UNREACHABLE_STATUSES = new Set([502, 503, 504])
export async function readThrough(name, fetcher) {
  try {
    const data = await fetcher()
    // awaited: nothing lands after a logout's clean-up (and a dropped save stays dropped)
    await saveSnapshot(name, data)
    return { data, fromCache: false, savedAt: null }
  } catch (error) {
    const unreachable = error?.name === 'NetworkError' || error?.name === 'OfflineError' || UNREACHABLE_STATUSES.has(error?.status)
    if (!unreachable) throw error
    const snapshot = await loadSnapshot(name)
    if (!snapshot) throw error
    return { data: snapshot.data, fromCache: true, savedAt: snapshot.savedAt }
  }
}

// The customers met online join the device's index (ids and numbers): the picker finds them
// by number when the network is gone. The customers page saves the whole index.
const INDEX_LIMIT = 20_000
export async function addToCustomerIndex(customers) {
  const key = keyFor('customer_index')
  if (!key || !Array.isArray(customers) || customers.length === 0) return null
  const owner = boundUserId
  const generation = generationOf(owner)
  try {
    const previous = await snapshots().get(key)
    const known = new Map((expired(previous) ? [] : previous.data).map((entry) => [entry.id, entry]))
    project('customer_index', customers).forEach((entry) => known.set(entry.id, entry))
    const data = Array.from(known.values()).slice(-INDEX_LIMIT)
    if (generationOf(owner) !== generation) return null
    // the save time of a full index stays: a few additions do not make it fresh
    await snapshots().put({ key, userId: owner, name: 'customer_index', savedAt: expired(previous) ? Date.now() : previous.savedAt, data })
    return true
  } catch (error) {
    console.warn('[readCache] customer index not updated', error)
    return null
  }
}

// The user of an offline start (hooks/useCurrentUser.js): { id, username, role, ... } only.
export async function saveSessionSnapshot(user) {
  if (!user?.id) return null
  try {
    await snapshots().put({ key: SESSION_KEY, userId: user.id, name: 'session', savedAt: Date.now(), data: project('session', user) })
    return true
  } catch (error) {
    console.warn('[readCache] session snapshot not stored', error)
    return null
  }
}

export async function loadSessionSnapshot() {
  try {
    const record = await snapshots().get(SESSION_KEY)
    if (!record) return null
    if (expired(record)) {
      await snapshots().delete(SESSION_KEY)
      return null
    }
    return { savedAt: new Date(record.savedAt).toISOString(), data: record.data }
  } catch {
    return null
  }
}

export async function clearSessionSnapshot() {
  await snapshots().delete(SESSION_KEY).catch(() => undefined)
}

// Logout and change of user (the ConnectivityProvider, also without a logout in between):
// every snapshot of that user goes, and the saves of theirs still in flight are dropped.
export async function clearUserSnapshots(userId) {
  if (userId == null) return
  generations.set(userId, generationOf(userId) + 1)
  if (boundUserId === userId) boundUserId = null
  const records = await snapshots().getAll().catch(() => [])
  await Promise.all(records
    .filter((record) => record.userId === userId)
    .map((record) => snapshots().delete(record.key).catch(() => undefined)))
  stale.clear()
  notifyStale()
}

// At start-up: snapshots older than the TTL go, whoever they belong to.
export async function purgeExpiredSnapshots(now = Date.now()) {
  const records = await snapshots().getAll().catch(() => [])
  await Promise.all(records
    .filter((record) => expired(record, now))
    .map((record) => snapshots().delete(record.key).catch(() => undefined)))
}

// Tests only.
export function resetReadCacheForTests() {
  boundUserId = null
  generations.clear()
  stale.clear()
  staleListeners.clear()
}
