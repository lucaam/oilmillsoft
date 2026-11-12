import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './locales/en/translation.json'
import it from './locales/it/translation.json'

export const SUPPORTED_LANGUAGES = ['it', 'en']
export const LANGUAGE_STORAGE_KEY = 'oilmill-language'

function readStoredLanguage() {
  try {
    return window.localStorage.getItem(LANGUAGE_STORAGE_KEY)
  } catch {
    return null // storage unavailable (private mode, kiosk policies)
  }
}

// ?lang=it|en in the address (also inside the hash route, e.g. /#/public_queue?lang=it)
// pins the language of that screen: TV kiosks and QR pages do not depend on the device's
// browser language. It is not remembered, so an office PC opening such a link keeps its own.
export function languageFromUrl(location = window.location) {
  const hashQuery = location.hash.includes('?') ? location.hash.slice(location.hash.indexOf('?') + 1) : ''
  // both places: a kiosk URL can carry other parameters before the hash (/?kiosk=1#/...?lang=it)
  for (const query of [location.search, hashQuery]) {
    const requested = new URLSearchParams(query).get('lang')
    if (SUPPORTED_LANGUAGES.includes(requested)) return requested
  }
  return null
}

// Order: the address, the choice made on this device, the browser language.
export function initialLanguage() {
  const fromUrl = languageFromUrl()
  if (fromUrl) return fromUrl
  const stored = readStoredLanguage()
  if (SUPPORTED_LANGUAGES.includes(stored)) return stored
  return (navigator.language || navigator.userLanguage || 'en').startsWith('it') ? 'it' : 'en'
}

// The language picked in the user menu is remembered on this device (not personal data).
export function chooseLanguage(language) {
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
  } catch {
    // not remembered, still applied
  }
  return i18n.changeLanguage(language)
}

i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language
})

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    it: { translation: it },
  },
  lng: initialLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

document.documentElement.lang = i18n.language

export default i18n
