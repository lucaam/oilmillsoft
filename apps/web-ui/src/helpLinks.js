// Pages of the user manual (served at /manuale/), by route id or "route.tab". Maintained with the
// manual: a key without an entry shows no help link.
export const HELP_LINKS = Object.freeze({})

const MANUAL_BASE = (import.meta.env.VITE_MANUAL_URL || '/manuale/').replace(/\/?$/, '/')

export const manualUrl = (path = '') => `${MANUAL_BASE}${path.replace(/^\//, '')}`

// The page of a tab, else of its route; null when the manual has none.
export function helpUrlFor(routeId, tab) {
  const path = (tab && HELP_LINKS[`${routeId}.${tab}`]) || HELP_LINKS[routeId]
  return path ? manualUrl(path) : null
}
