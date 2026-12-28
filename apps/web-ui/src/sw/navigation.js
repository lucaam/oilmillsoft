// Navigations the service worker leaves to the network: the backend, the Django admin, the files
// nginx serves and the manuals site, which must never receive the app's index.html.
// Tested against `pathname + search`, as NavigationRoute does.
export const NAVIGATION_DENYLIST = Object.freeze([
  /^\/api\//,
  /^\/ws\//,
  /^\/admin\//,
  /^\/static\//,
  /^\/media\//,
  /^\/healthz(?:[/?]|$)/,
  /^\/manuale(?:[/?]|$)/,
])

export const BRANDING_PATH = '/media/branding/'
export const BRANDING_MAX_ENTRIES = 10

export function isAppNavigation(pathAndSearch) {
  return !NAVIGATION_DENYLIST.some((pattern) => pattern.test(pathAndSearch))
}

export function isBrandingRequest({ url, sameOrigin }) {
  return sameOrigin && url.pathname.startsWith(BRANDING_PATH)
}
