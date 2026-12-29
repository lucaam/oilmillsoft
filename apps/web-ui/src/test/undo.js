import undoStore from '../lib/undoStore'

// The undo of an earlier action, registered before the action under test: while that action is
// on its way it must be hidden, and back if the action registers no undo of its own.
export const EARLIER_UNDO = Object.freeze({
  type: 'customer_edit', page: 'customers', description: 'Ripristina cliente C0001',
  undo: { endpoint: '/customers/1/', method: 'PATCH', body: { mobile: '' } },
})

export const registerEarlierUndo = () => undoStore.setLastAction(EARLIER_UNDO)
export const earlierUndoIsBack = () => undoStore.getLastAction()?.description === EARLIER_UNDO.description

// An answer the test sends when it wants: `answer.promise` for the fetch, `answer.send(response)`.
export function heldAnswer() {
  let send
  const promise = new Promise((resolve) => { send = resolve })
  return { promise, send: (response) => send(response) }
}
