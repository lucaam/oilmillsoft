import { act, render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import useLayoutMode, {
  TOUCH_MODE_STORAGE_KEY,
  TOUCH_TARGET,
  layoutModeFor,
  readTouchMode,
  useTouchModePreference,
  writeTouchMode,
} from '../useLayoutMode'

describe('layoutModeFor', () => {
  // EUI breakpoints: xs 0, s 575, m 768, l 992, xl 1200
  it.each([
    ['xs', false, { layout: 'phone', touch: false, cards: true, lanes: 'tabs' }],
    ['s', true, { layout: 'phone', touch: true, cards: true, lanes: 'tabs' }],
    ['m', false, { layout: 'tablet', touch: false, cards: false, lanes: 'tabs' }],
    ['m', true, { layout: 'tablet', touch: true, cards: true, lanes: 'tabs' }],
    ['l', false, { layout: 'tablet', touch: false, cards: false, lanes: 'columns' }],
    ['l', true, { layout: 'tablet', touch: true, cards: false, lanes: 'columns' }],
    ['xl', false, { layout: 'desktop', touch: false, cards: false, lanes: 'columns' }],
    ['xl', true, { layout: 'tablet', touch: true, cards: false, lanes: 'columns' }],
  ])('breakpoint %s, coarse pointer %s', (breakpoint, coarsePointer, expected) => {
    expect(layoutModeFor({ breakpoint, coarsePointer, touchMode: 'auto' })).toEqual(expected)
  })

  it('lets the device preference force touch mode on or off', () => {
    expect(layoutModeFor({ breakpoint: 'xl', coarsePointer: false, touchMode: 'on' })).toMatchObject({ layout: 'tablet', touch: true })
    expect(layoutModeFor({ breakpoint: 'm', coarsePointer: true, touchMode: 'off' })).toMatchObject({ layout: 'tablet', touch: false, cards: false })
  })
})

describe('touch mode preference', () => {
  afterEach(() => window.localStorage.clear())

  it('is auto unless the device stored a valid choice', () => {
    expect(readTouchMode()).toBe('auto')
    window.localStorage.setItem(TOUCH_MODE_STORAGE_KEY, 'sometimes')
    expect(readTouchMode()).toBe('auto')
    writeTouchMode('on')
    expect(window.localStorage.getItem(TOUCH_MODE_STORAGE_KEY)).toBe('on')
    expect(readTouchMode()).toBe('on')
  })

  it('still applies when the storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    expect(readTouchMode()).toBe('auto')
  })
})

function Probe() {
  const mode = useLayoutMode()
  return <output data-test-subj="mode">{`${mode.layout} ${mode.touch} ${mode.cards} ${mode.lanes}`}</output>
}

// only the pointer query is simulated; EUI's own queries keep the jsdom stub of test/setup.js
function coarsePointer(matches) {
  const listeners = new Set()
  const query = {
    matches,
    media: '(pointer: coarse)',
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
  }
  const original = window.matchMedia
  vi.stubGlobal('matchMedia', vi.fn((media) => (media === '(pointer: coarse)' ? query : original(media))))
  return {
    change(next) {
      query.matches = next
      listeners.forEach((listener) => listener({ matches: next }))
    },
  }
}

const renderProbe = () => render(<EuiProvider colorMode="light"><Probe /></EuiProvider>)
const mode = () => screen.getByTestId('mode').textContent
const setWidth = (width) => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })

describe('useLayoutMode', () => {
  const initialWidth = window.innerWidth
  afterEach(() => {
    window.localStorage.clear()
    setWidth(initialWidth)
  })

  it('reads the EUI breakpoint and the pointer, and follows their changes', () => {
    // EUI throttles resizes (one every 50 ms, no trailing call): the clock is moved by hand
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      setWidth(1280)
      const pointer = coarsePointer(false)
      renderProbe()
      expect(mode()).toBe('desktop false false columns')

      act(() => pointer.change(true)) // a touch screen: the 10" tablet in the milling area
      expect(mode()).toBe('tablet true false columns')

      act(() => {
        vi.setSystemTime(Date.now() + 100)
        setWidth(800) // the same tablet held upright
        window.dispatchEvent(new Event('resize'))
      })
      expect(mode()).toBe('tablet true true tabs')
    } finally {
      vi.useRealTimers()
    }
  })

  it('follows the preference chosen on this device', () => {
    setWidth(1280)
    coarsePointer(false)
    renderProbe()
    act(() => writeTouchMode('on'))
    expect(mode()).toBe('tablet true false columns')
    act(() => writeTouchMode('off'))
    expect(mode()).toBe('desktop false false columns')
  })
})

function PreferenceProbe() {
  const [touchMode, setTouchMode] = useTouchModePreference()
  const { touch } = useLayoutMode()
  return (
    <>
      <output data-test-subj="preference">{`${touchMode} ${touch}`}</output>
      <button type="button" data-test-subj="choose-off" onClick={() => setTouchMode('off')}>off</button>
    </>
  )
}

describe('useTouchModePreference', () => {
  afterEach(() => window.localStorage.clear())
  const preference = () => screen.getByTestId('preference').textContent

  it('is the stored choice; choosing saves it and switches every layout of the page', () => {
    coarsePointer(true) // a touch screen
    render(<EuiProvider colorMode="light"><PreferenceProbe /></EuiProvider>)
    expect(preference()).toBe('auto true')
    act(() => screen.getByTestId('choose-off').click())
    expect(preference()).toBe('off false')
    expect(window.localStorage.getItem(TOUCH_MODE_STORAGE_KEY)).toBe('off')
  })

  it('follows a choice made in another tab', () => {
    coarsePointer(false)
    render(<EuiProvider colorMode="light"><PreferenceProbe /></EuiProvider>)
    expect(preference()).toBe('auto false')
    act(() => {
      window.localStorage.setItem(TOUCH_MODE_STORAGE_KEY, 'on')
      window.dispatchEvent(new StorageEvent('storage', { key: TOUCH_MODE_STORAGE_KEY }))
    })
    expect(preference()).toBe('on true')
  })

  it('names the 48 px minimum of a touch target', () => {
    expect(TOUCH_TARGET).toEqual({ minHeight: 48, minWidth: 48 })
  })
})
