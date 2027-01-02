import '@testing-library/jest-dom/vitest'
// IndexedDB for the offline modules (jsdom has none): a fresh, empty database for every test
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { notifications } from '@mantine/notifications'
import { afterEach, vi } from 'vitest'
import { cleanup, configure } from '@testing-library/react'
import i18n from '../i18n'
import { resetDbForTests } from '../offline/db'
import { resetNetworkForTests } from '../offline/network'
import undoStore from '../lib/undoStore'
import { resetReadCacheForTests } from '../offline/readCache'
import { resetRuntimeForTests } from '../offline/runtime'
import { clearSessionCache } from '../offline/sessionCache'
import { resetNewsForTests } from '../features/novita/news'

// getByTestId reads the project's test attribute (data-test-subj); findBy/waitFor wait up
// to 5 s: the default 1 s fails at random on a machine busy with builds and E2E stacks
configure({ testIdAttribute: 'data-test-subj', asyncUtilTimeout: 5000 })

// jsdom's own timer, as it is before any test fakes the timers
const realSetTimeout = globalThis.setTimeout

// Tests assert on Italian copy (the app default) unless they switch language.
i18n.changeLanguage('it')

afterEach(async () => {
  cleanup()
  notifications.clean() // a toast of one test never shows in the next
  // Mantine's Notifications re-renders 0 ms after a toast is added, with a timer it never clears
  // (Notifications.mjs, useDidUpdate): let it run now, on the unmounted provider, and not after
  // the file's jsdom is gone ("window is not defined"). A faked timer never fires: nothing to wait.
  await new Promise((resolve) => realSetTimeout(resolve, 0))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  resetRuntimeForTests()
  resetReadCacheForTests()
  clearSessionCache()
  resetNetworkForTests()
  undoStore.resetForTests() // an action of one test left on its way never holds the next one's undo
  resetNewsForTests() // /novita.json is read once per page load: every test is one
  await resetDbForTests()
  globalThis.indexedDB = new IDBFactory()
})

// --- Browser APIs missing in jsdom that Mantine and the tables rely on ---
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
