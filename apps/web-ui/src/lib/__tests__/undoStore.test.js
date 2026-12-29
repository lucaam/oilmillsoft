import { afterEach, describe, expect, it } from 'vitest'
import undoStore, { withUndo } from '../undoStore'

const earlier = { type: 'customer_edit', page: 'customers', description: 'Ripristina cliente C0001', undo: { endpoint: '/customers/1/', method: 'PATCH', body: {} } }
const later = { type: 'tank_create', page: 'tanks', description: 'Elimina la botte B1', undo: { endpoint: '/storage-tanks/9/', method: 'DELETE' } }
const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

afterEach(() => undoStore.clearLastAction())

describe('withUndo', () => {
  it('hides the undo before while the action is on its way, and keeps the one the action registers', async () => {
    undoStore.setLastAction(earlier)
    const answer = deferred()
    const running = withUndo(async () => {
      const value = await answer.promise
      undoStore.setLastAction(later)
      return value
    })
    expect(undoStore.getLastAction()).toBeNull()
    answer.resolve(42)
    await expect(running).resolves.toBe(42)
    expect(undoStore.getLastAction()).toMatchObject({ type: 'tank_create' })
  })

  it('gives the undo before back when the action fails or registers none, and lets the error through', async () => {
    undoStore.setLastAction(earlier)
    await expect(withUndo(async () => { throw new Error('rifiutata') })).rejects.toThrow('rifiutata')
    expect(undoStore.getLastAction()).toMatchObject({ type: 'customer_edit' })
    await withUndo(async () => null)
    expect(undoStore.getLastAction()).toMatchObject({ type: 'customer_edit' })
  })

  it('never gives back an undo already run while the action was on its way', async () => {
    undoStore.setLastAction(earlier)
    const registered = undoStore.getLastAction() // what the header's button undoes
    const answer = deferred()
    const running = withUndo(() => answer.promise)
    undoStore.consume(registered) // the undo of "earlier" ran meanwhile
    answer.reject(new Error('rifiutata'))
    await expect(running).rejects.toThrow('rifiutata')
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('keeps the undo hidden while another action is still on its way', async () => {
    undoStore.setLastAction(earlier)
    const first = deferred()
    const second = deferred()
    const a = withUndo(() => first.promise)
    const b = withUndo(() => second.promise)
    first.reject(new Error('rifiutata'))
    await expect(a).rejects.toThrow()
    expect(undoStore.getLastAction()).toBeNull() // B is still on its way
    second.resolve(null)
    await b
    expect(undoStore.getLastAction()).toMatchObject({ type: 'customer_edit' })
  })

  it('never gives back the undo of the user before a change of user', async () => {
    undoStore.bindUser('office')
    undoStore.setLastAction(earlier)
    const answer = deferred()
    const running = withUndo(() => answer.promise)
    undoStore.bindUser('admin')
    answer.resolve(null)
    await running
    expect(undoStore.getLastAction()).toBeNull()
    undoStore.bindUser(null)
  })
})
