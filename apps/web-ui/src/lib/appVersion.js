// The release of this bundle: the build-args of apps/web-ui/Dockerfile, which Vite writes into the
// bundle as import.meta.env.VITE_APP_*. The server tells its own in `app` of /auth/state/.
const DEVELOPMENT = 'sviluppo'

const built = (value) => (typeof value === 'string' ? value.trim() : '')

export const appVersion = Object.freeze({
  version: built(import.meta.env.VITE_APP_VERSION) || DEVELOPMENT,
  commit: built(import.meta.env.VITE_APP_COMMIT),
})

// Whether the bundle is the one the server runs. Unknown counts as the same (no `app`, a development
// build on either side): an update is due only on proof.
export function sameVersion(server) {
  const version = typeof server?.version === 'string' ? server.version : ''
  if (!version || version === DEVELOPMENT || appVersion.version === DEVELOPMENT) return true
  if (version !== appVersion.version) return false
  const commit = typeof server.commit === 'string' ? server.commit : ''
  return !commit || !appVersion.commit || commit === appVersion.commit
}

// One release of the server, as a key: the same version and commit give the same key.
export const releaseKey = (server) => `${server.version}+${server.commit ?? ''}`
