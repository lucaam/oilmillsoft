import { useEffect, useMemo, useState } from 'react'
import { useCurrentEuiBreakpoint } from '@elastic/eui'

// Layout of this device (docs/specs/fase-2-ux-offline.md §2.4), from EUI's breakpoints (the
// same ones EUI's own responsive components switch on) and from the pointer:
//   layout  'phone' below 768 px (xs, s); 'tablet' from 768 to 1199 px, or in touch mode from
//           768 px up; 'desktop' otherwise
//   touch   a coarse pointer, or the device preference "Modalità touch" (auto | on | off)
//   cards   lists as cards: on a phone, or in touch mode below 992 px
//   lanes   queue lanes as 'columns' from 992 px up, as 'tabs' below
// The preference belongs to the device, not to a person: localStorage, no personal data.

export const TOUCH_MODE_STORAGE_KEY = 'oilmill-touch-mode'
export const TOUCH_MODES = Object.freeze(['auto', 'on', 'off'])
const TOUCH_MODE_EVENT = 'oilmill:touch-mode'
const COARSE_POINTER_QUERY = '(pointer: coarse)'

export function readTouchMode() {
  try {
    const stored = window.localStorage.getItem(TOUCH_MODE_STORAGE_KEY)
    return TOUCH_MODES.includes(stored) ? stored : 'auto'
  } catch {
    return 'auto' // storage unavailable (private mode, kiosk policies)
  }
}

// Saves the preference and updates every useLayoutMode() of this page (other tabs follow the
// `storage` event).
export function writeTouchMode(mode) {
  const next = TOUCH_MODES.includes(mode) ? mode : 'auto'
  try {
    window.localStorage.setItem(TOUCH_MODE_STORAGE_KEY, next)
  } catch {
    // not remembered, still applied to this page
  }
  window.dispatchEvent(new CustomEvent(TOUCH_MODE_EVENT, { detail: next }))
}

// breakpoint: EUI's 'xs' | 's' | 'm' | 'l' | 'xl' (undefined outside EuiProvider: desktop)
export function layoutModeFor({ breakpoint, coarsePointer = false, touchMode = 'auto' }) {
  const touch = touchMode === 'on' || (touchMode !== 'off' && Boolean(coarsePointer))
  const phone = breakpoint === 'xs' || breakpoint === 's'
  const belowL = phone || breakpoint === 'm'
  const belowXl = belowL || breakpoint === 'l'
  let layout = 'desktop'
  if (phone) layout = 'phone'
  else if (belowXl || touch) layout = 'tablet'
  return { layout, touch, cards: phone || (touch && belowL), lanes: belowL ? 'tabs' : 'columns' }
}

function coarsePointerQuery() {
  return typeof window.matchMedia === 'function' ? window.matchMedia(COARSE_POINTER_QUERY) : null
}

function listen(query, handler) {
  if (!query) return () => {}
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', handler)
    return () => query.removeEventListener('change', handler)
  }
  query.addListener?.(handler) // Safari before 14
  return () => query.removeListener?.(handler)
}

export default function useLayoutMode() {
  const breakpoint = useCurrentEuiBreakpoint()
  const [coarsePointer, setCoarsePointer] = useState(() => Boolean(coarsePointerQuery()?.matches))
  const [touchMode, setTouchMode] = useState(readTouchMode)

  useEffect(() => {
    const query = coarsePointerQuery()
    const onPointerChange = () => setCoarsePointer(Boolean(query?.matches))
    const onTouchMode = (event) => setTouchMode(TOUCH_MODES.includes(event?.detail) ? event.detail : readTouchMode())
    const onStorage = (event) => {
      if (event.key === null || event.key === TOUCH_MODE_STORAGE_KEY) setTouchMode(readTouchMode())
    }
    const stopPointer = listen(query, onPointerChange)
    window.addEventListener(TOUCH_MODE_EVENT, onTouchMode)
    window.addEventListener('storage', onStorage)
    onPointerChange() // it may have changed between the first render and this effect
    return () => {
      stopPointer()
      window.removeEventListener(TOUCH_MODE_EVENT, onTouchMode)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  return useMemo(() => layoutModeFor({ breakpoint, coarsePointer, touchMode }), [breakpoint, coarsePointer, touchMode])
}
