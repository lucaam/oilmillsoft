import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { cleanup, configure } from '@testing-library/react'
import i18n from '../i18n'

// getByTestId reads the project's test attribute (EUI's data-test-subj)
configure({ testIdAttribute: 'data-test-subj' })

// Tests assert on Italian copy (the app default) unless they switch language.
i18n.changeLanguage('it')

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// --- Browser APIs missing in jsdom that EUI and @elastic/charts rely on ---
if (!window.matchMedia) {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return false
    },
  })
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
window.ResizeObserver = window.ResizeObserver || ResizeObserverStub

// Charts draw on <canvas>; jsdom has no 2D context, so return an inert stub.
const noop = () => {}
const canvasContextStub = new Proxy(
  {
    measureText: () => ({ width: 0, actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0 }),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createPattern: () => null,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  },
  {
    get: (target, prop) => (prop in target ? target[prop] : noop),
    set: (target, prop, value) => {
      target[prop] = value
      return true
    },
  },
)
HTMLCanvasElement.prototype.getContext = function getContext() {
  return canvasContextStub
}
