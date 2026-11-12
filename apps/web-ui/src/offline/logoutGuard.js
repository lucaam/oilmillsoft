// Hooks around the logout (docs/specs/fase-2-ux-offline.md §3.7-3.8), called by main.jsx:
//   beforeLogout({ user }) -> Promise<boolean>: false keeps the user logged in (WP3 warns
//     about operations not sent yet: "if you log out they are deleted");
//   afterLogout({ user }) -> Promise<void>: after the server ended the session, clears this
//     user's read cache and outbox.
// WP0 stub: the logout always goes ahead and nothing is stored, so nothing is cleared.
export async function beforeLogout() {
  return true
}

export async function afterLogout() {}
