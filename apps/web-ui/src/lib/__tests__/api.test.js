import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiUrl, fetchAll, nextPagePath } from '../api'

const page = (results, next = null) => ({ ok: true, status: 200, json: async () => ({ results, next }) })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('apiUrl', () => {
  it('adds the API base once', () => {
    expect(apiUrl('/customers/')).toBe('/api/v1/customers/')
    expect(apiUrl(apiUrl('/customers/'))).toBe('/api/v1/customers/')
    expect(apiUrl('https://example.org/x')).toBe('https://example.org/x')
  })
})

describe('nextPagePath', () => {
  it('keeps only the API path and query of DRF next links', () => {
    expect(nextPagePath('http://backend:8010/api/v1/customers/?page=2&page_size=200')).toBe('/customers/?page=2&page_size=200')
    expect(nextPagePath(null)).toBeNull()
  })
})

describe('fetchAll', () => {
  it('requests each page once with the base and concatenates the results', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(page([{ id: 1 }, { id: 2 }], 'http://backend:8010/api/v1/customers/?page=2&page_size=200'))
      .mockResolvedValueOnce(page([{ id: 3 }]))
    vi.stubGlobal('fetch', fetchMock)

    const items = await fetchAll('/customers/')

    expect(items.map((item) => item.id)).toEqual([1, 2, 3])
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/customers/?page_size=200',
      '/api/v1/customers/?page=2&page_size=200',
    ])
  })
})
