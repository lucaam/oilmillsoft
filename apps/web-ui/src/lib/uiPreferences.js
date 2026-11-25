// The preferences of the interface the browser keeps (localStorage): what they may hold, and how
// to reset them. A saved value the app does not know must never break the start: an unknown
// colour mode made EuiProvider throw outside every error boundary and the page stayed white.
//   readColorMode()           'light' | 'dark' (anything else, or no storage: 'light')
//   resetUiPreferences()      removes only the interface preferences: never the offline outbox
//                             (IndexedDB), its lease signals, nor a customer's portal session

export const COLOR_MODE_STORAGE_KEY = 'oilmill-color-mode'
export const COLOR_MODES = Object.freeze(['light', 'dark'])

// the keys (or key prefixes, ending with ':') of the interface preferences
export const UI_PREFERENCE_KEYS = Object.freeze([
  COLOR_MODE_STORAGE_KEY,
  'oilmill-language',
  'oilmill-table:',
  'oilmill-oil-unit',
  'oilmill-touch-mode',
  'oilmill-receipt-prefs',
  'oilmill_notification_preferences',
])

function localStore() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null // storage disabled (private mode, policies)
  }
}

export function readColorMode(storage = localStore()) {
  try {
    const saved = storage?.getItem(COLOR_MODE_STORAGE_KEY)
    return COLOR_MODES.includes(saved) ? saved : 'light'
  } catch {
    return 'light'
  }
}

export function saveColorMode(mode, storage = localStore()) {
  try {
    storage?.setItem(COLOR_MODE_STORAGE_KEY, COLOR_MODES.includes(mode) ? mode : 'light')
  } catch {
    // a full or disabled storage only loses the preference
  }
}

const isPreferenceKey = (key) => UI_PREFERENCE_KEYS.some((entry) => (entry.endsWith(':') ? key.startsWith(entry) : key === entry))

// Removes the interface preferences; returns the keys removed.
export function resetUiPreferences(storage = localStore()) {
  if (!storage) return []
  const keys = []
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (key && isPreferenceKey(key)) keys.push(key)
    }
    keys.forEach((key) => storage.removeItem(key))
  } catch {
    // nothing more to do: the reload starts from the defaults it can read
  }
  return keys
}
