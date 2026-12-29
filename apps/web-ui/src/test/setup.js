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

// getByTestId reads the project's test attribute (data-test-subj); findBy/waitFor wait up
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
  undoStore.resetForTests() // an action of one test left on its way never holds the next one's undo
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
