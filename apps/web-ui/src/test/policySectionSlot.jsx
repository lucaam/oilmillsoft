import { render } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../lib/api'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
// the API path of a request, without the base and the query
const pathOf = (url) => new URL(String(url), 'http://test').pathname.replace(/^\/api\/v1/, '')

// The H0 contract of a wave H package (docs/specs/parere-ondata-h.md §0 H0-7): its slot index
// lists the policy panel and the API of its AdminPolicy section; the panel renders nothing and
// calls no API until the package fills it in; the API module reads and saves the section through
// lib/api.js (the caller's AbortSignal, a refusal as an ApiError with its code, a PATCH of the
// changed fields only).
export function describePolicySectionSlot({ label, section, path, index, Panel, panelName, api }) {
  describe(`${label} slots (H0)`, () => {
    it('lists the policy panel and the API of the section in the slot index', () => {
      expect(index[panelName]).toBe(Panel)
      expect(index.POLICY_SECTION).toBe(section)
      expect(api.POLICY_SECTION).toBe(section)
      expect(api.POLICY_PATH).toBe(path)
      expect(index.loadPolicy).toBe(api.loadPolicy)
      expect(index.savePolicy).toBe(api.savePolicy)
    })

    it.each(['superuser', 'admin', 'office'])('render no policy for the %s, and call no API', (role) => {
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)
      const onSaved = vi.fn()
      const { container } = render(<EuiProvider colorMode="light"><Panel user={{ role }} onSaved={onSaved} /></EuiProvider>)
      expect(container).toBeEmptyDOMElement()
      expect(onSaved).not.toHaveBeenCalled()
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe(`${label} API (H0)`, () => {
    it(`reads the ${section} section with a GET through lib/api.js`, async () => {
      const body = { updated_at: null, updated_by_username: null }
      const fetchMock = vi.fn(async () => json(body))
      vi.stubGlobal('fetch', fetchMock)
      await expect(api.loadPolicy()).resolves.toEqual(body)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [url, init] = fetchMock.mock.calls[0]
      expect(pathOf(url)).toBe(path)
      expect(init.method).toBe('GET')
      expect(init.credentials).toBe('include')
    })

    it('never sends a read the caller already aborted', async () => {
      const fetchMock = vi.fn(async () => json({}))
      vi.stubGlobal('fetch', fetchMock)
      const controller = new AbortController()
      controller.abort()
      await expect(api.loadPolicy({ signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('saves the changed fields with a PATCH; a refusal is an ApiError with its code', async () => {
      const refusal = { code: 'invalid_policy', detail: 'invalid', errors: { field: ['not valid'] } }
      const fetchMock = vi.fn(async () => json(refusal, 400))
      vi.stubGlobal('fetch', fetchMock)
      const error = await api.savePolicy({ field: 'value' }).catch((caught) => caught)
      expect(error).toBeInstanceOf(ApiError)
      expect(error.status).toBe(400)
      expect(error.code).toBe('invalid_policy')
      expect(error.data.errors).toEqual({ field: ['not valid'] })
      const [url, init] = fetchMock.mock.calls[0]
      expect(pathOf(url)).toBe(path)
      expect(init.method).toBe('PATCH')
      expect(JSON.parse(init.body)).toEqual({ field: 'value' })
    })
  })
}
