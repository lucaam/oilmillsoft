import { afterEach, describe, expect, it } from 'vitest'
import { COLOR_MODE_STORAGE_KEY, readColorMode, resetUiPreferences, saveColorMode } from '../uiPreferences'

afterEach(() => window.localStorage.clear())

describe('the saved colour mode', () => {
  it.each([
    ['dark', 'dark'], ['light', 'light'],
    // values the app never writes, which made EuiProvider throw: always the default
    ['system', 'light'], ['auto', 'light'], ['', 'light'], ['DARK', 'light'], ['inverse', 'light'],
  ])('%j reads as %j', (saved, expected) => {
    window.localStorage.setItem(COLOR_MODE_STORAGE_KEY, saved)
    expect(readColorMode()).toBe(expected)
  })

  it('without any value, or without a usable storage, is light', () => {
    expect(readColorMode()).toBe('light')
    expect(readColorMode(null)).toBe('light')
    expect(readColorMode({ getItem: () => { throw new Error('denied') } })).toBe('light')
  })

  it('is saved only as light or dark', () => {
    saveColorMode('dark')
    expect(window.localStorage.getItem(COLOR_MODE_STORAGE_KEY)).toBe('dark')
    saveColorMode('system')
    expect(window.localStorage.getItem(COLOR_MODE_STORAGE_KEY)).toBe('light')
  })
})

describe('resetting the interface preferences', () => {
  it('removes the preferences and nothing else (never the portal session or the outbox signals)', () => {
    const kept = { 'oilmill-portal:abc': '{"key":"x"}', 'oilmill-outbox-signal': '1', 'oilmill_notifications:v2:e2e.office': '[]', 'other-app': 'y' }
    const removed = {
      'oilmill-color-mode': 'system', 'oilmill-language': 'it', 'oilmill-table:weighings': '{}', 'oilmill-table:queue': '{}',
      'oilmill-oil-unit': 'kg', 'oilmill-touch-mode': 'on', 'oilmill-receipt-prefs': '{}', oilmill_notification_preferences: '[]',
    }
    for (const [key, value] of Object.entries({ ...kept, ...removed })) window.localStorage.setItem(key, value)
    expect(resetUiPreferences().sort()).toEqual(Object.keys(removed).sort())
    expect(Object.keys(removed).filter((key) => window.localStorage.getItem(key) !== null)).toEqual([])
    for (const [key, value] of Object.entries(kept)) expect(window.localStorage.getItem(key)).toBe(value)
  })

  it('with no storage removes nothing and does not throw', () => {
    expect(resetUiPreferences(null)).toEqual([])
  })
})
