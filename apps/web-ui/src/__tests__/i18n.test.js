import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n, { LANGUAGE_STORAGE_KEY, chooseLanguage, initialLanguage, languageFromUrl } from '../i18n'

const at = (search, hash = '') => ({ search, hash })

afterEach(async () => {
  window.localStorage.clear()
  window.history.replaceState(null, '', '/')
  await i18n.changeLanguage('it')
})

describe('languageFromUrl', () => {
  it('reads ?lang= from the query string or from inside the hash route', () => {
    expect(languageFromUrl(at('?lang=en'))).toBe('en')
    expect(languageFromUrl(at('', '#/public_queue?lang=it'))).toBe('it')
    expect(languageFromUrl(at('?kiosk=1', '#/public_queue?lang=it'))).toBe('it')
  })

  it('ignores missing or unsupported languages', () => {
    expect(languageFromUrl(at(''))).toBeNull()
    expect(languageFromUrl(at('?lang=de', '#/public_queue?lang=fr'))).toBeNull()
  })
})

describe('initialLanguage', () => {
  it('prefers the address, then the choice saved on this device, then the browser', () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('en-US')
    expect(initialLanguage()).toBe('en')

    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'it')
    expect(initialLanguage()).toBe('it')

    window.history.replaceState(null, '', '/?lang=en')
    expect(initialLanguage()).toBe('en')
  })

  it('falls back to the browser language when the storage is unavailable', () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('it-IT')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    expect(initialLanguage()).toBe('it')
  })
})

describe('chooseLanguage', () => {
  it('applies the language, remembers it and updates <html lang>', async () => {
    await chooseLanguage('en')
    expect(i18n.language).toBe('en')
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en')
    expect(document.documentElement.lang).toBe('en')
  })

  it('still applies the language when it cannot be remembered', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    await chooseLanguage('en')
    expect(i18n.language).toBe('en')
  })

  it('does not remember a language that only came from the address', () => {
    window.history.replaceState(null, '', '/#/public_queue?lang=en')
    expect(initialLanguage()).toBe('en')
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull()
  })
})
