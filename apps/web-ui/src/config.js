export function getApiConfig() {
  const isLocalDevHost =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === 'web-ui'
  const apiProto = import.meta.env.VITE_API_PROTO ||
    (window.location.protocol === 'https:' ? 'https' : 'http')
  const wsProto = import.meta.env.VITE_WS_PROTO ||
    (apiProto === 'https' ? 'wss' : 'ws')

  if (import.meta.env.DEV || isLocalDevHost) {
    return {
      api: {
        base: '/api/v1',
        healthz: '/healthz',
      },
      websocket: {
        operations: '/ws/operations/',
        staff: '/ws/staff/', // STAFF only
      },
    }
  }

  const apiHost = import.meta.env.VITE_API_HOST || window.location.host

  return {
    api: {
      base: `${apiProto}://${apiHost}/api/v1`,
      healthz: `${apiProto}://${apiHost}/healthz`,
    },
    websocket: {
      operations: `${wsProto}://${apiHost}/ws/operations/`,
      staff: `${wsProto}://${apiHost}/ws/staff/`,
    },
  }
}

export function getCsrfToken() {
  const match = document.cookie.match(/(?:^|; )csrftoken=([^;]+)/)
  return match ? decodeURIComponent(match[1]) : ''
}

export function getJsonHeaders({ includeCsrf = false } = {}) {
  const headers = { 'Content-Type': 'application/json' }

  if (includeCsrf) {
    const csrfToken = getCsrfToken()
    if (csrfToken) {
      headers['X-CSRFToken'] = csrfToken
    }
  }

  return headers
}
