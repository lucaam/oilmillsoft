export function getApiConfig() {
  const apiHost = import.meta.env.VITE_API_HOST || 
    (window.location.hostname === 'localhost' ? 'localhost:8010' : window.location.host)
  const apiProto = import.meta.env.VITE_API_PROTO || 
    (window.location.protocol === 'https:' ? 'https' : 'http')
  const wsProto = import.meta.env.VITE_WS_PROTO || 
    (apiProto === 'https' ? 'wss' : 'ws')

  return {
    api: {
      base: `${apiProto}://${apiHost}/api/v1`,
      healthz: `${apiProto}://${apiHost}/healthz`,
    },
    websocket: {
      customers: `${wsProto}://${apiHost}/ws/customers/`,
      operations: `${wsProto}://${apiHost}/ws/operations/`,
    },
  }
}
