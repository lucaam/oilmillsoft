import '@testing-library/jest-dom/vitest'
// IndexedDB for the offline modules (jsdom has none): a fresh, empty database for every test
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { createElement } from 'react'
import { notifications } from '@mantine/notifications'
import { afterEach, vi } from 'vitest'
import { cleanup, configure } from '@testing-library/react'
import i18n from '../i18n'
import { resetDbForTests } from '../offline/db'
import { resetNetworkForTests } from '../offline/network'
import { resetReadCacheForTests } from '../offline/readCache'
import { resetRuntimeForTests } from '../offline/runtime'
import { clearSessionCache } from '../offline/sessionCache'

// While pages migrate from EUI to Mantine, a test that wraps in EuiProvider also gets the Mantine
// theme (a migrated dialog may open from a page still on EUI). Goes away with EUI.
vi.mock('@elastic/eui', async (importOriginal) => {
  const eui = await importOriginal()
  const { default: UiProvider } = await import('../ui/UiProvider')
  const EuiProvider = (props) => createElement(UiProvider, { env: 'test', colorScheme: props.colorMode === 'dark' ? 'dark' : 'light' }, createElement(eui.EuiProvider, props))
  return { ...eui, EuiProvider }
})

// Whole pages render in jsdom while the suite runs in parallel: 5 s per test timed out at random
vi.setConfig({ testTimeout: 15_000 })

// getByTestId reads the project's test attribute (EUI's data-test-subj); findBy/waitFor wait up
// to 5 s: the default 1 s fails at random on a machine busy with builds and E2E stacks
configure({ testIdAttribute: 'data-test-subj', asyncUtilTimeout: 5000 })

// Tests assert on Italian copy (the app default) unless they switch language.
i18n.changeLanguage('it')

afterEach(async () => {
  cleanup()
  notifications.clean() // a toast of one test never shows in the next
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  resetRuntimeForTests()
  resetReadCacheForTests()
  clearSessionCache()
  resetNetworkForTests()
  await resetDbForTests()
  globalThis.indexedDB = new IDBFactory()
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
