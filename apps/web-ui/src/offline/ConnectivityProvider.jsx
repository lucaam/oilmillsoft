import { createContext, useContext } from 'react'

// Connectivity of this device (docs/specs/fase-2-ux-offline.md §3.2).
// WP0 stub: always online, nothing waiting, nothing to resolve. WP3 implements the states
// (online · offline · unreachable · syncing), the probe of /healthz, the outbox counters and
// the `oilmill:resync` event, keeping this API:
//   <ConnectivityProvider user refreshUser>   wraps the app (main.jsx)
//   useConnectivity() -> { status, online, pending, conflicts }
export const CONNECTIVITY_ONLINE = Object.freeze({ status: 'online', online: true, pending: 0, conflicts: 0 })

// The default value is the stub's too: components used outside the provider (tests) read
// "online".
const ConnectivityContext = createContext(CONNECTIVITY_ONLINE)

export function ConnectivityProvider({ children }) {
  return <ConnectivityContext.Provider value={CONNECTIVITY_ONLINE}>{children}</ConnectivityContext.Provider>
}

export function useConnectivity() {
  return useContext(ConnectivityContext)
}

export default ConnectivityProvider
