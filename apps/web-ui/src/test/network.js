import { vi } from 'vitest'
import { resetNetworkForTests } from '../offline/network'

// The browser on or off line for a test, with navigator.onLine saying the same: every answer of
// the server reads navigator.onLine again (offline/network.js, reportResponse), so a state set
// without it is undone by an answer that lands after it. `change` resets the other fields too.
export function setBrowserOnline(online, change = {}) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
  resetNetworkForTests({ ...change, browserOnline: online })
}
