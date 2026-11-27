import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api'
import { DOWNLOAD_URL_LIFETIME_MS, OCTET_STREAM, downloadApiFile, fileNameOf, mimeEssence, saveBlob } from '../download'

// jsdom has no object URLs: they are simulated, and what they were made from is recorded.
const { createObjectURL, revokeObjectURL } = URL
let made
let clicks
let open

beforeEach(() => {
  vi.useFakeTimers()
  made = []
  clicks = []
  URL.createObjectURL = vi.fn((blob) => {
    made.push(blob)
    return `blob:http://web-ui/file-${made.length}`
  })
  URL.revokeObjectURL = vi.fn()
  open = vi.spyOn(window, 'open').mockReturnValue({})
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function recordClick() {
    clicks.push({ href: this.href, download: this.download, attached: document.body.contains(this) })
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  URL.createObjectURL = createObjectURL
  URL.revokeObjectURL = revokeObjectURL
})

const headersOf = (disposition) => new Headers(disposition ? { 'Content-Disposition': disposition } : {})
// an "XML" that is really XHTML with a script: what must never open in a tab of the app
const XHTML = '<html xmlns="http://www.w3.org/1999/xhtml"><script>alert(document.cookie)</script></html>'
const xhtml = () => new Blob([XHTML], { type: 'application/xml' })

describe('fileNameOf', () => {
  it('reads the RFC 5987 name first, then the quoted one, then a bare one', () => {
    expect(fileNameOf(headersOf("attachment; filename*=utf-8''fattura%20d%E2%80%99acquisto.xml"), 'x')).toBe('fattura d’acquisto.xml')
    expect(fileNameOf(headersOf('attachment; filename="IT01234567897_00001.xml"'), 'x')).toBe('IT01234567897_00001.xml')
    expect(fileNameOf(headersOf('attachment; filename=registro.csv'), 'x')).toBe('registro.csv')
    expect(fileNameOf(headersOf('attachment; filename="a.pdf"; filename*=UTF-8\'\'b.pdf'), 'x')).toBe('b.pdf')
  })

  it('falls back without a name, with a broken encoding, and never keeps a path', () => {
    expect(fileNameOf(headersOf(''), 'documento-4')).toBe('documento-4')
    expect(fileNameOf(null, 'documento-4')).toBe('documento-4')
    expect(fileNameOf(headersOf("attachment; filename*=utf-8''%E2%80"), 'documento-4')).toBe('documento-4')
    expect(fileNameOf(headersOf('attachment; filename="../../etc/passwd"'), 'x')).toBe('passwd')
    expect(fileNameOf(headersOf('attachment; filename="C:\\\\temp\\\\a.xml"'), 'x')).toBe('a.xml')
  })
})

describe('mimeEssence', () => {
  it('drops the parameters and the case', () => {
    expect(mimeEssence('Application/PDF; charset=binary')).toBe('application/pdf')
    expect(mimeEssence('')).toBe('')
    expect(mimeEssence(undefined)).toBe('')
  })
})

describe('saveBlob', () => {
  it('downloads through a temporary a[download], from an octet-stream copy, and frees the URL later', () => {
    const blob = xhtml()
    expect(saveBlob(blob, 'fattura.xml')).toBe('fattura.xml')

    expect(open).not.toHaveBeenCalled()
    expect(clicks).toEqual([{ href: 'blob:http://web-ui/file-1', download: 'fattura.xml', attached: true }])
    expect(made).toHaveLength(1)
    expect(made[0]).not.toBe(blob) // a copy: a navigation to the URL could only save it
    expect(made[0].type).toBe(OCTET_STREAM)
    expect(made[0].size).toBe(blob.size)
    expect(document.querySelectorAll('a[download]')).toHaveLength(0)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(DOWNLOAD_URL_LIFETIME_MS)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://web-ui/file-1')
  })
})

describe('downloadApiFile', () => {
  it('saves the file of the archive with the name of the answer, never opening it', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(XHTML, {
      status: 200, headers: { 'Content-Type': 'application/xml', 'Content-Disposition': 'attachment; filename="fattura-fornitore.xml"' },
    }))
    vi.stubGlobal('fetch', fetchMock)

    const saved = await downloadApiFile('/purchases/documents/4/file/', 'documento-4')

    expect(saved).toMatchObject({ name: 'fattura-fornitore.xml', type: 'application/xml' })
    expect(String(fetchMock.mock.calls[0][0])).toContain('/purchases/documents/4/file/')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'GET', credentials: 'include' })
    expect(open).not.toHaveBeenCalled()
    expect(clicks).toEqual([{ href: 'blob:http://web-ui/file-1', download: 'fattura-fornitore.xml', attached: true }])
    expect(made[0].type).toBe(OCTET_STREAM)
  })

  it('uses the fallback name and passes a POST on', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('PK', { status: 200, headers: { 'Content-Type': 'application/zip' } }))
    vi.stubGlobal('fetch', fetchMock)

    const saved = await downloadApiFile('/einvoices/export-zip/', 'fatture.zip', { method: 'POST', body: { ids: [1] } })

    expect(saved.name).toBe('fatture.zip')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: JSON.stringify({ ids: [1] }) })
    expect(clicks.map((click) => click.download)).toEqual(['fatture.zip'])
  })

  it('throws the DRF refusal and saves nothing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, headers: new Headers(), json: async () => ({ detail: 'File non trovato.', code: 'not_found' }) }))

    await expect(downloadApiFile('/purchases/documents/4/file/', 'documento-4')).rejects.toMatchObject({ status: 404, code: 'not_found' })
    await expect(downloadApiFile('/purchases/documents/4/file/', 'documento-4')).rejects.toBeInstanceOf(ApiError)
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    expect(clicks).toEqual([])
  })
})
