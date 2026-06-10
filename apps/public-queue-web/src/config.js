/**
 * API configuration for frontend applications.
 * Uses environment variables with sensible defaults for development.
 */

export function getApiConfig() {
  // In development (Vite dev mode), use different defaults than production
  const isDev = import.meta.env.DEV;

  const apiHost = import.meta.env.VITE_API_HOST || (isDev ? "localhost:8010" : window.location.hostname + (window.location.port ? `:${window.location.port}` : ""));
  const apiProto = import.meta.env.VITE_API_PROTO || (isDev ? "http" : window.location.protocol.slice(0, -1));
  const wsProto = import.meta.env.VITE_WS_PROTO || (apiProto === "https" ? "wss" : "ws");

  return {
    api: {
      base: `${apiProto}://${apiHost}/api/v1`,
      healthz: `${apiProto}://${apiHost}/healthz`,
    },
    websocket: {
      customers: `${wsProto}://${apiHost}/ws/customers/`,
      operations: `${wsProto}://${apiHost}/ws/operations/`,
    },
  };
}
