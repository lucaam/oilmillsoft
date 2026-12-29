import { useEffect, useMemo, useState } from 'react'

// Layout of this device, from the window width and the pointer:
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

// Lower bounds in px of 's', 'm', 'l', 'xl'; below 575 is 'xs'.
const BREAKPOINTS = [['xl', 1200], ['l', 992], ['m', 768], ['s', 575]]

export const breakpointFor = (width) => BREAKPOINTS.find(([, min]) => width >= min)?.[0] ?? 'xs'

export function useBreakpoint() {
  const [breakpoint, setBreakpoint] = useState(() => breakpointFor(window.innerWidth))
  useEffect(() => {
    const onResize = () => setBreakpoint(breakpointFor(window.innerWidth))
    window.addEventListener('resize', onResize)
    onResize()
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return breakpoint
}

// Below 992 px the shell's navigation opens over the page from the header.
export const isCompact = (breakpoint) => ['xs', 's', 'm'].includes(breakpoint)

// breakpoint: 'xs' | 's' | 'm' | 'l' | 'xl'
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

// Minimum touch target (48×48 px) for the EUI pages not migrated yet; the Mantine theme sizes
// its components in touch mode by itself.
export const TOUCH_TARGET = Object.freeze({ minHeight: 48, minWidth: 48 })

// The stored preference ('auto' | 'on' | 'off'), kept in step with writeTouchMode() on this
// page and with the other tabs (`storage` event).
function useStoredTouchMode() {
  const [touchMode, setTouchMode] = useState(readTouchMode)

  useEffect(() => {
    const onTouchMode = (event) => setTouchMode(TOUCH_MODES.includes(event?.detail) ? event.detail : readTouchMode())
    const onStorage = (event) => {
      if (event.key === null || event.key === TOUCH_MODE_STORAGE_KEY) setTouchMode(readTouchMode())
    }
    window.addEventListener(TOUCH_MODE_EVENT, onTouchMode)
    window.addEventListener('storage', onStorage)
    setTouchMode(readTouchMode()) // it may have changed between the first render and this effect
    return () => {
      window.removeEventListener(TOUCH_MODE_EVENT, onTouchMode)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  return touchMode
}

// The "Modalità touch" selector of the user menu: [mode, setMode], with mode 'auto' | 'on' |
// 'off'. setMode saves it for this device and switches every useLayoutMode() at once.
export function useTouchModePreference() {
  return [useStoredTouchMode(), writeTouchMode]
}

export default function useLayoutMode() {
  const breakpoint = useBreakpoint()
  const [coarsePointer, setCoarsePointer] = useState(() => Boolean(coarsePointerQuery()?.matches))
  const touchMode = useStoredTouchMode()

  useEffect(() => {
    const query = coarsePointerQuery()
    const onPointerChange = () => setCoarsePointer(Boolean(query?.matches))
    const stopPointer = listen(query, onPointerChange)
    onPointerChange() // it may have changed between the first render and this effect
    return stopPointer
  }, [])

  return useMemo(() => layoutModeFor({ breakpoint, coarsePointer, touchMode }), [breakpoint, coarsePointer, touchMode])
}
