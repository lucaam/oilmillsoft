import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import { ApiError, apiFetch, apiUrl, describeError, errorMessage, fetchAll, nextPagePath } from '../api'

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

describe('errorMessage', () => {
  afterEach(async () => {
    await i18n.changeLanguage('it')
  })

  it('reads the DRF detail or the field errors', () => {
    expect(errorMessage({ detail: 'Ticket non trovato.' }, 404)).toBe('Ticket non trovato.')
    expect(errorMessage({ tax_code: ['Codice fiscale non valido.'], address: ['Indirizzo mancante.'] }, 400))
      .toBe('tax_code: Codice fiscale non valido. · address: Indirizzo mancante.')
  })

  it('falls back to the status code in the current language', async () => {
    expect(errorMessage(null, 502)).toBe('Errore 502')
    await i18n.changeLanguage('en')
    expect(errorMessage({}, 500)).toBe('Error 500')
  })
})

describe('apiFetch', () => {
  it('throws an ApiError with the message and the status of a refused request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ detail: 'Stato cambiato.' }) }))
    await expect(apiFetch('/queue-tickets/1/', { method: 'PATCH', body: {} })).rejects.toMatchObject({
      name: 'ApiError',
      status: 409,
      message: 'Stato cambiato.',
    })
  })
})

describe('apiFetch bodies', () => {
  it('sends objects as JSON with the CSRF header on writes', async () => {
    document.cookie = 'csrftoken=abc123'
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: 1 }) })
    vi.stubGlobal('fetch', fetchMock)
    await apiFetch('/app-settings/', { method: 'PATCH', body: { mill_name: 'Frantoio' } })
    const [, options] = fetchMock.mock.calls[0]
    expect(options.body).toBe('{"mill_name":"Frantoio"}')
    expect(options.headers['Content-Type']).toBe('application/json')
    expect(options.headers['X-CSRFToken']).toBe('abc123')
  })

  it('sends FormData as multipart: no JSON content type, CSRF header kept', async () => {
    document.cookie = 'csrftoken=abc123'
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    const form = new FormData()
    form.append('mill_name', 'Frantoio')
    await apiFetch('/app-settings/', { method: 'PATCH', body: form })
    const [, options] = fetchMock.mock.calls[0]
    expect(options.body).toBe(form)
    expect(options.headers['Content-Type']).toBeUndefined()
    expect(options.headers['X-CSRFToken']).toBe('abc123')
  })
})

describe('describeError', () => {
  it("prefers the backend's explanation", () => {
    expect(describeError(new ApiError('Ticket non trovato.', 404, { detail: 'Ticket non trovato.' }), 'Salvataggio non riuscito.'))
      .toBe('Ticket non trovato.')
    expect(describeError(new ApiError('tax_code: non valido', 400, { tax_code: ['non valido'] }), 'Salvataggio non riuscito.'))
      .toBe('tax_code: non valido')
  })

  it("uses the page's message, with the status, when the backend gave no explanation", () => {
    // e.g. the proxy's 502 page while the backend restarts (not JSON: data is null)
    expect(describeError(new ApiError('Errore 502', 502, null), 'Salvataggio non riuscito.')).toBe('Salvataggio non riuscito. (HTTP 502)')
    expect(describeError(new ApiError('Errore 500', 500, {}), 'Salvataggio non riuscito.')).toBe('Salvataggio non riuscito. (HTTP 500)')
    expect(describeError(new TypeError('Failed to fetch'), 'Salvataggio non riuscito.')).toBe('Salvataggio non riuscito.')
  })
})
