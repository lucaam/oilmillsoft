import { lazy, Suspense } from 'react'
import { screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ErrorBoundary from '../../components/ErrorBoundary'
import RootErrorBoundary from '../../components/RootErrorBoundary'
import { renderUi } from '../../test/renderUi'
import { CHUNK_RELOAD_KEY, currentBuild, reloadOnStaleChunk, resetRepairForTests } from '../repair'

// What Vite's preload helper does around a dynamic import that fails.
function vitePreload(load) {
  return load().catch((error) => {
    const event = new Event('vite:preloadError', { cancelable: true })
    event.payload = error
    window.dispatchEvent(event)
    if (!event.defaultPrevented) throw error
  })
}

function tree(Page) {
  return (
    <RootErrorBoundary>
      <ErrorBoundary>
        <Suspense fallback={null}><Page /></Suspense>
      </ErrorBoundary>
    </RootErrorBoundary>
  )
}

let reload

beforeEach(() => {
  reload = vi.fn()
  vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, origin: 'https://frantoio.lan', reload })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // a device with the app shell, and the server answering
  vi.stubGlobal('navigator', { onLine: true, serviceWorker: { getRegistrations: async () => [{ unregister: async () => true }] } })
  vi.stubGlobal('caches', { keys: async () => [], delete: async () => true })
  // the web front serves the worker script (canRepair)
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200, headers: { 'Content-Type': 'application/javascript' } })))
  reloadOnStaleChunk()
})

afterEach(() => {
  resetRepairForTests()
  window.sessionStorage.clear()
})

describe('a page that does not load', () => {
  it('right after the automatic reload, goes past the page boundary to the root one, which offers the repair', async () => {
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, currentBuild()) // this build already reloaded once
    const Page = lazy(() => vitePreload(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))))
    renderUi(tree(Page), { router: false })
    expect(await screen.findByTestId('root-error-repair')).toBeInTheDocument()
    expect(screen.queryByTestId('error-boundary')).toBeNull()
    expect(reload).not.toHaveBeenCalled()
  })

  it('a bug of the page stays in the page boundary', async () => {
    const Page = lazy(async () => ({ default: () => { throw new Error('bug in the page') } }))
    renderUi(tree(Page), { router: false })
    expect(await screen.findByTestId('error-boundary')).toBeInTheDocument()
    expect(screen.queryByTestId('root-error-boundary')).toBeNull()
  })
})
