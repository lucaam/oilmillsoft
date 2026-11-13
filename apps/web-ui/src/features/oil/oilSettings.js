// The oil settings the queue needs (docs/specs/fase-2-funzioni-competitor.md F1): the density in
// force and the expected yield %, from GET /app-settings/, and the unit this device measures in.
// Every queue operator reads both fields (the tablet too, since wave C); an older backend gave
// the tablet the public fields only: then the density is the default, marked as an estimate,
// and no low-yield badge is shown.
//   const { density, densityKnown, expectedYield } = useOilSettings()
//   readOilUnit() / writeOilUnit('kg' | 'l')   the device preference `oilmill-oil-unit` (L by default)
// The density shown before a recording is only an estimate for the help text: the server
// converts with its own configured density and keeps it on the batch.
import { useEffect, useState } from 'react'
import { apiFetch } from '../../lib/api'
import { toNumber } from '../../lib/format'

export const DEFAULT_DENSITY = 0.916 // kg/L, the backend's default (services/oil.py)
export const OIL_UNIT_STORAGE_KEY = 'oilmill-oil-unit'
export const OIL_UNITS = Object.freeze(['l', 'kg'])
const TTL_MS = 60_000

// A preference of the device, not of a person: localStorage, no personal data.
export function readOilUnit() {
  try {
    const stored = window.localStorage.getItem(OIL_UNIT_STORAGE_KEY)
    return OIL_UNITS.includes(stored) ? stored : 'l'
  } catch {
    return 'l'
  }
}

export function writeOilUnit(unit) {
  if (!OIL_UNITS.includes(unit)) return
  try {
    window.localStorage.setItem(OIL_UNIT_STORAGE_KEY, unit)
  } catch {
    // not remembered: still used for this entry
  }
}

const EMPTY = Object.freeze({ density: null, expectedYield: null })
let cache = null // { at, promise }

function settingsFrom(data) {
  const density = toNumber(data?.oil_density_kg_per_l)
  const expectedYield = toNumber(data?.expected_yield_percent)
  return {
    density: density && density > 0 ? density : null,
    expectedYield: expectedYield && expectedYield > 0 ? expectedYield : null,
  }
}

// One request for every field and summary of the page (cards, dialogs), at most once a minute.
// A failure is not cached: the field falls back to the default density.
export function loadOilSettings({ now = Date.now() } = {}) {
  if (cache && now - cache.at < TTL_MS) return cache.promise
  const promise = apiFetch('/app-settings/').then(settingsFrom).catch(() => {
    if (cache?.promise === promise) cache = null
    return EMPTY
  })
  cache = { at: now, promise }
  return promise
}

// After the administrator saves the settings: the next field reads them again.
export function invalidateOilSettings() {
  cache = null
}

export function resetOilSettingsForTests() {
  cache = null
}

export function useOilSettings() {
  const [settings, setSettings] = useState(EMPTY)
  useEffect(() => {
    let alive = true
    loadOilSettings().then((loaded) => {
      if (alive) setSettings(loaded)
    })
    return () => {
      alive = false
    }
  }, [])
  return {
    density: settings.density ?? DEFAULT_DENSITY,
    densityKnown: settings.density !== null,
    expectedYield: settings.expectedYield,
  }
}
