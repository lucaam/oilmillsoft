// Hooks around the logout (docs/specs/fase-2-ux-offline.md §3.7-3.8), called by main.jsx:
//   beforeLogout({ user }) -> Promise<boolean>: false keeps the user logged in;
//   afterLogout({ user }) -> Promise<void>: after the server ended the session.
// Offline the logout is refused with an explanation (the server must end the session). With
// operations not sent yet the user chooses (the dialog of the ConnectivityProvider, focus on
// "Cancel"): stay; leave and keep them for the next login (they are this user's and only this
// user sends them: the actor of the audit stays right); leave and delete them. Operations with
// customers' personal data never outlive the session: they are deleted at every logout, as
// are this user's snapshots and the session cache.
import { networkStatus, getNetworkState } from './network'
import { clearSessionSnapshot, clearUserSnapshots } from './readCache'
import { getOutbox } from './runtime'
import { clearSessionCache } from './sessionCache'

let askUser = null

// The ConnectivityProvider registers its dialog: ask({ kind: 'offline' }) resolves when closed;
// ask({ kind: 'pending', pending, personal }) resolves 'cancel' | 'keep' | 'discard'.
export function registerLogoutDialog(ask) {
  askUser = ask
  return () => {
    if (askUser === ask) askUser = null
  }
}

export async function beforeLogout({ user } = {}) {
  if (!askUser || user?.id == null) return true
  if (networkStatus(getNetworkState()) !== 'online') {
    await askUser({ kind: 'offline' })
    return false
  }
  const items = (await getOutbox().all()).filter((item) => item.userId === user.id && item.state !== 'done')
  if (items.length === 0) return true
  const choice = await askUser({ kind: 'pending', pending: items.length, personal: items.filter((item) => item.personal).length })
  if (choice === 'discard') {
    await getOutbox().clearUser(user.id)
    return true
  }
  return choice === 'keep'
}

export async function afterLogout({ user } = {}) {
  const outbox = getOutbox()
  clearSessionCache()
  await clearSessionSnapshot()
  if (user?.id == null) return
  await outbox.clearUser(user.id, { personalOnly: true })
  // what was sent and answered is not needed any more
  for (const item of await outbox.all()) {
    if (item.userId === user.id && item.state === 'done') await outbox.remove(item.id)
  }
  await clearUserSnapshots(user.id)
  outbox.bindUser(null)
}
