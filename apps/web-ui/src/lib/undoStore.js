// Minimal observable store backing the global "undo last action" button.
//
// The pending action lives in memory only: undo payloads can contain customer
// data, so they are never persisted (no localStorage/sessionStorage), and the
// action is dropped whenever the authenticated user changes.
//
// Action shape (set by pages after a *successful* mutation):
//   { type, page?, description?, undo?: { endpoint, method?, body?, ifMatch? }, ...extra }
// `ifMatch`: the version the mutation left (the response's `version`) when the undo is a PATCH
// of a versioned record (customers, weighings, batches). The undo sends it as If-Match: if
// someone changed the record since, the server answers 412 and the undo is dropped instead of
// overwriting their edit.

let lastAction = null
let boundUserKey = null
const listeners = new Set()

function emit() {
  listeners.forEach((listener) => {
    try {
      listener(lastAction)
    } catch (error) {
      console.error('undoStore listener failed', error)
    }
  })
}

const undoStore = {
  getLastAction() {
    return lastAction
  },

  setLastAction(action) {
    lastAction = action ? { ...action, recordedAt: Date.now() } : null
    emit()
  },

  clearLastAction() {
    if (lastAction === null) return
    lastAction = null
    emit()
  },

  // A new action is on its way: its undo comes with the answer, and until then "Annulla" must not
  // undo the action before. The returned restore() puts that one back if no new undo came (the
  // action was cancelled, refused or has no undo of its own); call it when the action ends.
  suspend() {
    const previous = lastAction
    undoStore.clearLastAction()
    return () => {
      if (lastAction === null && previous) {
        lastAction = previous
        emit()
      }
    }
  },

  // Called by the app root with a stable user key (e.g. username); any change
  // (login as someone else, logout) discards the pending action.
  bindUser(userKey) {
    const next = userKey ?? null
    if (next === boundUserKey) return
    boundUserKey = next
    undoStore.clearLastAction()
  },

  subscribe(listener) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}

export default undoStore

// An action that may register an undo after the server's answer: while it is on its way the undo
// before is hidden, and it comes back if the action registers none (refused, cancelled, or
// without an undo of its own). Resolves or rejects as `task` does.
export async function withUndo(task) {
  const restore = undoStore.suspend()
  try {
    return await task()
  } finally {
    restore()
  }
}
