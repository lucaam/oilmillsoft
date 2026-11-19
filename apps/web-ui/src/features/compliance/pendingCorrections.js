// The oil corrections waiting for their second approval, shared by every card of the board
// (docs/specs/amministrazione-sian-pacchetti.md §3.5 OilCorrectionAction): one request
// (GET /oil-corrections/?status=pending) for all the cards that show `oilcorr-badge-pending`,
// refreshed on the events of the corrections and of the queue (the `staff` socket reaches
// onDataChanged), never one request per card.
import { useEffect, useState } from 'react'
import { apiFetch, onDataChanged } from '../../lib/api'

const EMPTY = Object.freeze(new Map())
let byBatch = EMPTY
let loading = null
let stopEvents = null
let reloadTimer = null
const listeners = new Set()

function emit() {
  listeners.forEach((listener) => listener(byBatch))
}

export async function reloadPendingCorrections() {
  if (loading) return loading
  loading = (async () => {
    try {
      const data = await apiFetch('/oil-corrections/?status=pending&page_size=200')
      const items = Array.isArray(data) ? data : (data?.results ?? [])
      byBatch = new Map(items.map((item) => [item.batch_id, item]))
    } catch {
      // the badge is a hint: the flyout reads the correction again and the server refuses anyway
    } finally {
      loading = null
      emit()
    }
  })()
  return loading
}

function schedule() {
  clearTimeout(reloadTimer)
  reloadTimer = setTimeout(() => reloadPendingCorrections(), 300)
}

function subscribe(listener) {
  listeners.add(listener)
  listener(byBatch) // a reload that ended between the render and this effect is not lost
  if (listeners.size === 1) {
    stopEvents = onDataChanged(['oil_correction.', 'queue.'], schedule)
    reloadPendingCorrections()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stopEvents?.()
      stopEvents = null
      clearTimeout(reloadTimer)
      byBatch = EMPTY
    }
  }
}

// The pending correction of `batchId` (or null); `enabled` false: nothing is read.
export default function usePendingCorrection(batchId, enabled = true) {
  const [map, setMap] = useState(byBatch)
  useEffect(() => (enabled ? subscribe(setMap) : undefined), [enabled])
  return enabled && batchId != null ? (map.get(batchId) ?? null) : null
}

// For the tests: forget everything between them.
export function resetPendingCorrections() {
  byBatch = EMPTY
  loading = null
  clearTimeout(reloadTimer)
}
