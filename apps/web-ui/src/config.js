export function getApiConfig() {
  const isLocalDevHost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  const apiProto = import.meta.env.VITE_API_PROTO ||
    (window.location.protocol === 'https:' ? 'https' : 'http')
  const wsProto = import.meta.env.VITE_WS_PROTO ||
    (apiProto === 'https' ? 'wss' : 'ws')

  if (isLocalDevHost) {
    return {
      api: {
        base: '/api/v1',
        healthz: '/healthz',
      },
      websocket: {
        customers: `${wsProto}://${window.location.hostname}:8010/ws/customers/`,
        operations: `${wsProto}://${window.location.hostname}:8010/ws/operations/`,
      },
      oidc: {
        enabled: import.meta.env.VITE_OIDC_ENABLED === 'true',
        loginPath: '/api/v1/auth/oidc/login/',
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
      customers: `${wsProto}://${apiHost}/ws/customers/`,
      operations: `${wsProto}://${apiHost}/ws/operations/`,
    },
    oidc: {
      enabled: import.meta.env.VITE_OIDC_ENABLED === 'true',
      loginPath: '/api/v1/auth/oidc/login/',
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
