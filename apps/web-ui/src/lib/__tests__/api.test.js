import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import { getNetworkState, networkStatus, onProbeRequest, resetNetworkForTests, toServerIso } from '../../offline/network'
import { setBrowserOnline } from '../../test/network'
import {
  ApiError,
  NetworkError,
  OfflineError,
  RESYNC_EVENT,
  apiFetch,
  apiFetchBlob,
  apiRequest,
  apiUrl,
  describeError,
  errorCodeMessage,
  errorMessage,
  fetchAll,
  fetchPage,
  nextPagePath,
  onDataChanged,
  retryAfterSeconds,
} from '../api'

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

  it('drops `code` only as the error code: a field named `code` keeps its error', () => {
    expect(errorMessage({ code: ['Esiste già un serbatoio con questo codice.'] }, 400)).toBe('code: Esiste già un serbatoio con questo codice.')
    expect(errorMessage({ code: ['Duplicato.'], name: ['Obbligatorio.'] }, 400)).toBe('code: Duplicato. · name: Obbligatorio.')
    expect(errorMessage({ code: 'capacity_full', milling_capacity: 2 }, 409)).toBe('milling_capacity: 2')
    const error = new ApiError(errorMessage({ code: ['Duplicato.'] }, 400), 400, { code: ['Duplicato.'] })
    expect(error.code).toBeNull()
    expect(describeError(error, 'Salvataggio non riuscito')).toBe('code: Duplicato.')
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

describe('apiFetch results', () => {
  it('returns the JSON of a success, and null for 204 No Content', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ id: 7 }) })
      .mockResolvedValueOnce({ ok: true, status: 204, json: async () => { throw new Error('no body') } }))
    await expect(apiFetch('/customers/7/')).resolves.toEqual({ id: 7 })
    await expect(apiFetch('/customers/7/', { method: 'DELETE' })).resolves.toBeNull()
  })

  it('reads a 202 Accepted like any success, also when the idempotency layer replays it', async () => {
    // POST /notifications/customer/ (F8): queued for Celery, the same body on a retry
    const body = { ticket_id: 12, results: { email: { ok: true, status: 'queued', notification_id: 10, code: '', detail: '' } } }
    const replayed = new Headers({ 'Idempotent-Replayed': 'true' })
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 202, headers: new Headers(), json: async () => body })
      .mockResolvedValueOnce({ ok: true, status: 202, headers: replayed, json: async () => body }))
    const options = { method: 'POST', body: { ticket_id: 12, channels: ['email'] }, idempotencyKey: 'k-202' }
    await expect(apiFetch('/notifications/customer/', options)).resolves.toEqual(body)
    await expect(apiRequest('/notifications/customer/', options)).resolves.toEqual({ status: 202, data: body, headers: replayed })
  })
})

describe('apiFetchBlob', () => {
  it('returns the file and the response headers (receipt number, PIN)', async () => {
    document.cookie = 'csrftoken=abc123'
    const pdf = new Blob(['%PDF-1.7'], { type: 'application/pdf' })
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => pdf,
      headers: new Headers({ 'Content-Type': 'application/pdf', 'X-Receipt-Number': '12', 'X-Receipt-Pin': '048213' }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const { blob, headers } = await apiFetchBlob('/weighings/5/receipt/', { method: 'POST', body: { format: 't80', copy: 'customer', lang: 'it' } })

    expect(blob).toBe(pdf)
    expect(headers.get('X-Receipt-Number')).toBe('12')
    expect(headers.get('X-Receipt-Pin')).toBe('048213')
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/weighings/5/receipt/')
    expect(options.method).toBe('POST')
    expect(options.credentials).toBe('include')
    expect(JSON.parse(options.body)).toEqual({ format: 't80', copy: 'customer', lang: 'it' })
    expect(options.headers['X-CSRFToken']).toBe('abc123')
    expect(options.headers['Content-Type']).toBe('application/json')
  })

  it('reads a GET without a body or a JSON content type, with extra headers', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, blob: async () => new Blob(['x']), headers: new Headers() })
    vi.stubGlobal('fetch', fetchMock)
    await apiFetchBlob('/public/links/abc/portal/receipt/', { headers: { 'X-Portal-Key': 'k1' } })
    const [, options] = fetchMock.mock.calls[0]
    expect(options.method).toBe('GET')
    expect(options.body).toBeUndefined()
    expect(options.headers).toEqual({ 'X-Portal-Key': 'k1' })
  })

  it('throws the DRF refusal as an ApiError, like apiFetch', async () => {
    const blob = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ detail: 'La pesata non ha un cliente.' }), blob }))
    await expect(apiFetchBlob('/weighings/5/receipt/', { method: 'POST', body: {} })).rejects.toMatchObject({
      name: 'ApiError',
      status: 409,
      message: 'La pesata non ha un cliente.',
    })
    expect(blob).not.toHaveBeenCalled()
  })

  it('keeps the status of a refusal that is not JSON (a proxy error page)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502, json: async () => { throw new SyntaxError('html') } }))
    const error = await apiFetchBlob('/weighings/5/receipt/').catch((caught) => caught)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(502)
    expect(error.data).toBeNull()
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

  it('translates the stable codes the UI knows for a user who does not read Italian (the backend detail is Italian)', async () => {
    const refusal = (code, detail = 'Dettaglio del server.') => new ApiError(detail, 409, { ...(detail ? { detail } : {}), code })
    // wave H fix round: the edit of a weighing whose intake is approved, paid or invoiced, the undo of an own
    // partita of two suppliers, the void of a bulk sale with payments
    const codes = ['charges_closed', 'partita_has_charges', 'partita_has_notices', 'price_list_changed', 'weighing_has_intake',
      'own_partita_mixed_supplier', 'sale_paid', 'credit_has_payments', 'link_gone',
      // the undo of an addition that would leave the partita without weighings (the header's undo)
      'partita_would_be_empty',
      // the DDT of a pomace exit saved without its counterparty
      'movement_without_counterparty',
      // a deadlock the database rolled back (503 with Retry-After)
      'database_conflict']
    try {
      await i18n.changeLanguage('en')
      for (const code of codes) {
        expect(i18n.exists(`offline.codes.${code}`, { lng: 'it' }), `it ${code}`).toBe(true)
        expect(describeError(refusal(code), 'Save failed.'), `en ${code}`).toBe(i18n.t(`offline.codes.${code}`))
      }
      expect(describeError(refusal('charges_closed'), 'x')).toMatch(/charges are closed/)
      expect(errorCodeMessage('partita_has_notices')).toMatch(/already been notified/)
      // a code without a translation keeps the backend's explanation
      expect(describeError(refusal('customer_required'), 'x')).toBe('Dettaglio del server.')
      // a code that names a number takes it from the answer: the logo too large for its side
      const tooLarge = new ApiError('Immagine troppo grande.', 400, { code: 'image_too_large', field: 'mill_logo', max_side: 1024, detail: 'Immagine troppo grande.' })
      expect(describeError(tooLarge, 'Save failed.')).toBe('The image is too large: at most 1024 px per side.')

      await i18n.changeLanguage('it')
      // Italian: the backend's own detail, which can say more than the code
      expect(describeError(refusal('charges_closed'), 'x')).toBe('Dettaglio del server.')
      // without a detail, the translation of the code, never "HTTP 409"
      expect(describeError(refusal('charges_closed', ''), 'x')).toMatch(/addebiti della partita sono chiusi/)
      expect(describeError(refusal('price_list_changed', ''), 'x')).toMatch(/listino è cambiato/)
    } finally {
      await i18n.changeLanguage('it')
    }
  })
})

describe('retryAfterSeconds', () => {
  const after = (value) => retryAfterSeconds({ headers: new Headers({ 'Retry-After': value }) })
  it('reads whole seconds and an HTTP date, and nothing else', () => {
    expect(after('42')).toBe(42)
    expect(after('0')).toBe(0)
    expect(after(new Date(Date.now() - 60_000).toUTCString())).toBe(0)
    expect(after(new Date(Date.now() + 120_000).toUTCString())).toBeGreaterThanOrEqual(119)
    // not RFC: never a date Date.parse would make of them (2001 for "1.5")
    expect(after('1.5')).toBeNull()
    expect(after('-5')).toBeNull()
    expect(retryAfterSeconds({ headers: new Headers() })).toBeNull()
  })
})

describe('a throttled request (429)', () => {
  const throttled = (headers, body = { detail: 'Troppe richieste: riprova tra 42 secondi.', code: 'throttled' }) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429, headers: new Headers(headers), json: async () => body }))
    return apiFetch('/public/links/abc/pin/', { method: 'POST', body: { pin: '123456' } }).catch((error) => error)
  }

  it('says how long to wait, from Retry-After, in any language', async () => {
    try {
      await i18n.changeLanguage('en')
      expect(describeError(await throttled({ 'Retry-After': '42' }), 'Unlock failed.')).toBe('Too many requests: try again in 42 seconds.')
      await i18n.changeLanguage('it')
      expect(describeError(await throttled({ 'Retry-After': '1' }), 'x')).toBe('Troppe richieste: riprova tra 1 secondo.')
      // a long wait in minutes, also from a proxy's 429 without JSON
      expect(describeError(await throttled({ 'Retry-After': '3540' }, null), 'Prenotazione non riuscita.')).toBe('Troppe richieste: riprova tra 59 minuti.')
    } finally {
      await i18n.changeLanguage('it')
    }
  })

  it('reads a Retry-After given as an HTTP date', async () => {
    const inTwoMinutes = new Date(Date.now() + 120_000).toUTCString()
    expect(describeError(await throttled({ 'Retry-After': inTwoMinutes }, null), 'x')).toBe('Troppe richieste: riprova tra 2 minuti.')
  })

  it('reads the wait in whole seconds, 0 when it asks for none, null when it cannot read one', () => {
    const wait = (value) => retryAfterSeconds({ headers: new Headers(value === undefined ? {} : { 'Retry-After': value }) })
    expect(wait('42')).toBe(42)
    expect(wait('0')).toBe(0)
    expect(wait(new Date(Date.now() - 60_000).toUTCString())).toBe(0)
    expect(wait('soon')).toBeNull()
    expect(wait(undefined)).toBeNull()
    expect(retryAfterSeconds(null)).toBeNull()
  })

  it('keeps the other texts without a wait', async () => {
    expect(describeError(await throttled({}), 'x')).toBe('Troppe richieste: riprova tra 42 secondi.')
    expect(describeError(await throttled({ 'Retry-After': '0' }), 'x')).toBe('Troppe richieste: riprova tra 42 secondi.')
    expect(describeError(await throttled({}, null), 'Prenotazione non riuscita.')).toBe('Prenotazione non riuscita. (HTTP 429)')
    // a 429 with its own code keeps its text (the portal's PIN locked for an hour)
    expect(describeError(await throttled({ 'Retry-After': '3540' }, { detail: 'Troppi tentativi: riprova più tardi.', code: 'pin_locked', retry_after: 3540 }), 'x'))
      .toBe('Troppi tentativi: riprova più tardi.')
    // Retry-After on another refusal is not a throttle (a 503 idempotency_in_progress)
    expect(describeError(new ApiError('Richiesta in corso.', 503, { detail: 'Richiesta in corso.', code: 'idempotency_in_progress' }, new Headers({ 'Retry-After': '2' })), 'x'))
      .toBe('Richiesta in corso.')
  })
})

describe('apiFetch offline (fase-2-ux-offline.md §3.1)', () => {
  it('refuses locally a write that is online only, without sending anything', async () => {
    setBrowserOnline(false)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
      await expect(apiFetch('/app-settings/', { method, body: { mill_name: 'x' } })).rejects.toMatchObject({ name: 'OfflineError', status: 0, reason: 'offline' })
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('still reads, and lets the outbox send what is offline capable', async () => {
    setBrowserOnline(false)
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    await apiFetch('/queue-tickets/')
    await apiFetch('/queue-tickets/1/set-status/', { method: 'POST', body: {}, offlineCapable: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('sends Idempotency-Key, If-Match and X-Client-Queued-At, and returns status, data and headers', async () => {
    const headers = new Headers({ 'Idempotent-Replayed': 'true', ETag: '"8"' })
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 201, headers, json: async () => ({ id: 3, version: 8 }) })
    vi.stubGlobal('fetch', fetchMock)
    const response = await apiRequest('/customers/3/', { method: 'PATCH', body: { phone: '1' }, idempotencyKey: 'k-1', ifMatch: 7, queuedAt: '2026-11-12T10:03:12.000+01:00' })
    expect(response).toEqual({ status: 201, data: { id: 3, version: 8 }, headers })
    const [, options] = fetchMock.mock.calls[0]
    expect(options.headers).toMatchObject({ 'Idempotency-Key': 'k-1', 'If-Match': '"7"', 'X-Client-Queued-At': '2026-11-12T10:03:12.000+01:00' })
    await apiRequest('/customers/3/', { method: 'PATCH', body: {}, ifMatch: 'W/"9"' })
    expect(fetchMock.mock.calls[1][1].headers['If-Match']).toBe('"9"')
    await apiRequest('/customers/3/')
    expect(fetchMock.mock.calls[2][1].headers).not.toHaveProperty('If-Match')
  })

  it('keeps the stable code and the headers of a refusal', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 412, headers: new Headers({ ETag: '"9"' }), json: async () => ({ detail: 'Versione cambiata.', code: 'version_mismatch', current_version: 9 }) }))
    const error = await apiFetch('/customers/3/', { method: 'PATCH', body: {} }).catch((caught) => caught)
    expect(error).toMatchObject({ name: 'ApiError', status: 412, code: 'version_mismatch', message: 'Versione cambiata.' })
    expect(error.headers.get('ETag')).toBe('"9"')
    expect(errorCodeMessage('version_mismatch')).toBe('Il dato è stato modificato da un altro dispositivo.')
    expect(errorCodeMessage('no_such_code')).toBeNull()
  })
})

describe('apiFetch network outcomes', () => {
  it('turns a network failure into a NetworkError and marks the server unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(apiFetch('/queue-tickets/')).rejects.toMatchObject({ name: 'NetworkError', status: 0, reason: 'network' })
    expect(networkStatus(getNetworkState())).toBe('unreachable')

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => [] }))
    await apiFetch('/queue-tickets/')
    expect(networkStatus(getNetworkState())).toBe('online')
  })

  it('with report: false a request says nothing to the network state, whatever its outcome', async () => {
    resetNetworkForTests()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502, headers: new Headers({ 'Content-Type': 'text/html' }), json: async () => { throw new SyntaxError('html') } }))
    await expect(apiRequest('/index.html', { report: false })).rejects.toMatchObject({ status: 502 })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(apiRequest('/index.html', { report: false })).rejects.toMatchObject({ name: 'NetworkError' })
    expect(networkStatus(getNetworkState())).toBe('online')

    resetNetworkForTests({ reachable: false })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => null }))
    await apiRequest('/index.html', { report: false })
    expect(networkStatus(getNetworkState())).toBe('unreachable') // a web front that answers is not the API
  })

  it('takes a 502/503/504 of the proxy as unreachable, a 500 as a server that answers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502, headers: new Headers(), json: async () => { throw new SyntaxError('html') } }))
    await expect(apiFetch('/queue-tickets/')).rejects.toMatchObject({ name: 'ApiError', status: 502 })
    expect(networkStatus(getNetworkState())).toBe('unreachable')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500, headers: new Headers(), json: async () => ({}) }))
    await expect(apiFetch('/queue-tickets/')).rejects.toMatchObject({ status: 500 })
    expect(networkStatus(getNetworkState())).toBe('online')
  })

  it('takes a 502 in JSON as the backend answering: the address service is down, not the server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502, headers: new Headers({ 'Content-Type': 'application/json' }),
      json: async () => ({ code: 'address_lookup_failed', detail: 'Ricerca indirizzi non disponibile.' }) }))
    await expect(apiFetch('/address/suggestions/?q=via')).rejects.toMatchObject({ name: 'ApiError', status: 502, code: 'address_lookup_failed' })
    expect(networkStatus(getNetworkState())).toBe('online')
  })

  it('times out after timeoutMs with a NetworkError, while the caller\'s abort stays an AbortError', async () => {
    const hanging = (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })
    vi.stubGlobal('fetch', vi.fn(hanging))
    await expect(apiFetch('/auth/state/', { timeoutMs: 20 })).rejects.toMatchObject({ name: 'NetworkError', reason: 'timeout' })

    resetNetworkForTests()
    const controller = new AbortController()
    const pending = apiFetch('/customers/?search=x', { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(networkStatus(getNetworkState())).toBe('online') // leaving a page is not a network failure
  })

  it("reads the server's clock from the Date header", async () => {
    const serverTime = new Date(Date.now() + 120_000) // the tablet is two minutes behind
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers({ Date: serverTime.toUTCString() }), json: async () => ({}) }))
    await apiFetch('/auth/state/')
    expect(Math.abs(getNetworkState().clockOffsetMs - 120_000)).toBeLessThan(2000)
    expect(Math.abs(Date.parse(toServerIso()) - serverTime.getTime())).toBeLessThan(2000)
  })

  it('tells the network, the timeout and "offline" apart in the messages', () => {
    expect(describeError(new NetworkError('network'), 'Salvataggio non riuscito')).toBe('Salvataggio non riuscito (server non raggiungibile)')
    expect(describeError(new NetworkError('timeout'), 'Salvataggio non riuscito')).toBe('Salvataggio non riuscito (il server non ha risposto in tempo)')
    expect(describeError(new OfflineError('offline'), 'Salvataggio non riuscito')).toBe('Salvataggio non riuscito (non disponibile offline)')
    expect(describeError(new ApiError('Errore 502', 502, null), 'Salvataggio non riuscito')).toBe('Salvataggio non riuscito (HTTP 502)')
  })
})

describe('timeouts (review MEDIO 6)', () => {
  const hanging = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('never gives up on a write without an Idempotency-Key: a second press would send a second SMS', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.stubGlobal('fetch', vi.fn(hanging))
    const controller = new AbortController()
    let settled = false
    const sending = apiFetch('/notifications/customer/', { method: 'POST', body: { ticket_id: 1 }, signal: controller.signal }).finally(() => { settled = true })
    await vi.advanceTimersByTimeAsync(300_000)
    expect(settled).toBe(false)
    controller.abort()
    await expect(sending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('times out a read and an idempotent write after 15 s, asking for a probe instead of going unreachable', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.stubGlobal('fetch', vi.fn(hanging))
    const probes = vi.fn()
    const stop = onProbeRequest(probes)
    const reading = apiFetch('/queue-tickets/').catch((error) => error)
    const writing = apiFetch('/queue-tickets/1/set-status/', { method: 'POST', body: {}, idempotencyKey: 'k', offlineCapable: true }).catch((error) => error)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(await reading).toMatchObject({ name: 'NetworkError', reason: 'timeout' })
    expect(await writing).toMatchObject({ name: 'NetworkError', reason: 'timeout' })
    expect(probes).toHaveBeenCalledTimes(2)
    expect(networkStatus(getNetworkState())).toBe('online') // one slow answer is not an outage

    const probing = apiFetch('/auth/state/', { timeoutMs: 5000, probe: true }).catch((error) => error)
    await vi.advanceTimersByTimeAsync(5000)
    expect(await probing).toMatchObject({ reason: 'timeout' })
    expect(networkStatus(getNetworkState())).toBe('unreachable') // the probe decides
    stop()
  })

  it('caps uploads and imports without a key at 120 s, as an uncertain outcome, with a probe', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.stubGlobal('fetch', vi.fn(hanging))
    const probes = vi.fn()
    const stop = onProbeRequest(probes)
    const form = new FormData()
    form.append('mill_logo', new Blob(['png']), 'logo.png')
    let settled = false
    const uploading = apiFetch('/app-settings/', { method: 'PATCH', body: form }).catch((error) => error).finally(() => { settled = true })
    await vi.advanceTimersByTimeAsync(119_000)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1_000)
    const error = await uploading
    expect(error).toMatchObject({ name: 'NetworkError', reason: 'uncertain' })
    expect(describeError(error, 'Logo non salvato')).toBe("Logo non salvato (nessuna risposta in tempo: l'operazione potrebbe essere stata eseguita, controlla prima di riprovare)")
    expect(probes).toHaveBeenCalledTimes(1)
    expect(networkStatus(getNetworkState())).toBe('online')

    const seeding = apiFetch('/debug/seed-test-data/', { method: 'POST' }).catch((caught) => caught)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(await seeding).toMatchObject({ reason: 'uncertain' })
    stop()
  })

  it('sends the outbox user as X-Outbox-User', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    await apiRequest('/x/', { method: 'POST', body: {}, idempotencyKey: 'k', outboxUser: 12 })
    await apiRequest('/x/', { method: 'POST', body: {} })
    expect(fetchMock.mock.calls[0][1].headers['X-Outbox-User']).toBe('12')
    expect(fetchMock.mock.calls[1][1].headers).not.toHaveProperty('X-Outbox-User')
  })

  it('takes a 503 in JSON as the backend answering (idempotency in progress), not as an outage', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '1' }), json: async () => ({ code: 'idempotency_in_progress' }) }))
    await expect(apiFetch('/x/', { method: 'POST', body: {}, idempotencyKey: 'k' })).rejects.toMatchObject({ status: 503, code: 'idempotency_in_progress' })
    expect(networkStatus(getNetworkState())).toBe('online')
  })
})

describe('onDataChanged', () => {
  it('runs the handler for its prefixes and after every resync', () => {
    const handler = vi.fn()
    const stop = onDataChanged(['queue.'], handler)
    window.dispatchEvent(new CustomEvent('oilmill:data-changed', { detail: { event: 'queue.updated', id: 1 } }))
    window.dispatchEvent(new CustomEvent('oilmill:data-changed', { detail: { event: 'customer.updated', id: 1 } }))
    window.dispatchEvent(new CustomEvent(RESYNC_EVENT))
    expect(handler.mock.calls.map(([detail]) => detail.event)).toEqual(['queue.updated', 'resync'])
    stop()
    window.dispatchEvent(new CustomEvent(RESYNC_EVENT))
    expect(handler).toHaveBeenCalledTimes(2)
  })
})

describe('fetchPage', () => {
  const answer = (status, body) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })

  it('reads one page with the extra fields of the answer', async () => {
    const fetchMock = vi.fn(async () => answer(200, { count: 30, next: '/x/?page=2', previous: null, results: [{ id: 1 }], warning_days: 30 }))
    vi.stubGlobal('fetch', fetchMock)
    const data = await fetchPage('/haccp/documents/?status=open', { page: 1, pageSize: 25 })
    expect(data).toMatchObject({ count: 30, results: [{ id: 1 }], warning_days: 30, page: 1 })
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/v1/haccp/documents/?status=open&page=1&page_size=25')
  })

  it('goes back to the first page when the asked one no longer exists', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(answer(404, { detail: 'Pagina non valida.', code: 'not_found' }))
      .mockResolvedValueOnce(answer(200, { count: 25, next: null, previous: null, results: [{ id: 9 }] }))
    vi.stubGlobal('fetch', fetchMock)
    const data = await fetchPage('/pomace/movements/', { page: 2 })
    expect(data).toMatchObject({ page: 1, count: 25, results: [{ id: 9 }] })
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(['/api/v1/pomace/movements/?page=2&page_size=25', '/api/v1/pomace/movements/?page=1&page_size=25'])
  })

  it('does not hide a 404 of the first page', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(404, { detail: 'Non trovato.', code: 'not_found' })))
    await expect(fetchPage('/pomace/movements/', { page: 1 })).rejects.toBeInstanceOf(ApiError)
  })
})
