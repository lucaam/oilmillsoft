// Read cache of minimized snapshots (docs/specs/fase-2-ux-offline.md §3.2 and §3.8): what a
// page last read, shown when the network is gone (the TV keeps its public payload).
//   saveSnapshot(name, data) -> Promise: stores { savedAt, data } under <userId>:<name>
//   loadSnapshot(name) -> Promise<{ savedAt, data } | null>: null when missing or expired (24 h)
// WP0 stub: stores nothing and always answers null; WP3 implements it on IndexedDB with the
// projections of offline/projections.js (never personal data in clear).
export async function saveSnapshot() {
  return null
}

export async function loadSnapshot() {
  return null
}
