// One realtime websocket channel with the reconnection rules of WP3 (docs/specs/fase-2-ux-
// offline.md §3.2), shared by the NotificationProvider's channels (/ws/operations/ and, for the
// staff, /ws/staff/):
//   - an absolute URL (older tablet browsers throw on relative WebSocket URLs);
//   - backoff 1 s, 2 s, 4 s ... up to 30 s; the browser's `online` event reconnects at once;
//   - `onOpen({ gap })`: `gap` is false at the first open (the page loads its own data) and true
//     after a reconnection, when the events sent meanwhile were lost;
//   - `onMessage(payload)`: every JSON message; an invalid one, or a handler that throws, is
//     logged and never closes the channel;
//   - `onClose(event, { reconnect, isDisposed })`: the channel's own close policy (the server's
//     codes: 4000 reconnect, 4401 session ended, 4403 role not allowed). Without it the channel
//     reconnects with the backoff;
//   - the returned function disposes of it: no reconnection of a zombie socket afterwards (that
//     produced duplicate toasts after the next login).
export function absoluteSocketUrl(configured) {
  if (!configured) return null
  if (!configured.startsWith('/')) return configured
  const wsOrigin = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`
  return `${wsOrigin}${configured}`
}

export function openRealtimeSocket(url, { label = 'realtime', onOpen, onMessage, onClose } = {}) {
  let socket = null
  let retryCount = 0
  let retryTimer = null
  let disposed = false
  let everOpened = false

  const scheduleReconnect = () => {
    if (disposed) return
    if (retryTimer) clearTimeout(retryTimer)
    const delay = Math.min(30000, 1000 * 2 ** retryCount)
    retryCount += 1
    retryTimer = window.setTimeout(() => {
      if (!disposed) connect()
    }, delay)
  }

  // The network is back: reconnect now instead of waiting for the backoff (up to 30 s).
  const reconnectNow = () => {
    if (disposed || !retryTimer) return
    clearTimeout(retryTimer)
    retryTimer = null
    retryCount = 0
    connect()
  }

  const call = (handler, ...args) => {
    try {
      handler?.(...args)
    } catch (error) {
      console.error(`[${label}] websocket handler failed`, error)
    }
  }

  function connect() {
    try {
      socket = new WebSocket(url)
    } catch (error) {
      console.warn(`[${label}] cannot open websocket`, error)
      scheduleReconnect()
      return
    }

    socket.addEventListener('open', () => {
      retryCount = 0
      retryTimer = null
      const gap = everOpened
      everOpened = true
      call(onOpen, { gap })
    })

    socket.addEventListener('message', (event) => {
      let payload
      try {
        payload = JSON.parse(event.data)
      } catch (error) {
        console.warn(`[${label}] invalid websocket payload`, error)
        return
      }
      call(onMessage, payload)
    })

    socket.addEventListener('error', (event) => {
      console.warn(`[${label}] websocket error`, event)
    })

    socket.addEventListener('close', (event) => {
      if (disposed) return
      if (!onClose) {
        scheduleReconnect()
        return
      }
      call(onClose, event, { reconnect: scheduleReconnect, isDisposed: () => disposed })
    })
  }

  connect()
  window.addEventListener('online', reconnectNow)

  return () => {
    disposed = true
    window.removeEventListener('online', reconnectNow)
    if (retryTimer) clearTimeout(retryTimer)
    if (socket) socket.close()
  }
}
