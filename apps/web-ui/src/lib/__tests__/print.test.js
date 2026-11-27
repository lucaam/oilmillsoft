import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OCTET_STREAM } from '../download'
import { PDF_URL_LIFETIME_MS, isPdfBlob, openPdf } from '../print'

// jsdom has no object URLs: they are simulated, and their release is checked.
const { createObjectURL, revokeObjectURL } = URL

beforeEach(() => {
  vi.useFakeTimers()
  URL.createObjectURL = vi.fn(() => 'blob:http://web-ui/receipt-1')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  URL.createObjectURL = createObjectURL
  URL.revokeObjectURL = revokeObjectURL
})

const pdf = () => new Blob(['%PDF-1.7'], { type: 'application/pdf' })

describe('openPdf', () => {
  it('opens the PDF in a new tab, cut off from this page, and frees it only later', () => {
    const tab = { opener: window }
    const open = vi.spyOn(window, 'open').mockReturnValue(tab)
    const blob = pdf()

    expect(openPdf(blob)).toBe(tab)

    expect(URL.createObjectURL).toHaveBeenCalledWith(blob)
    expect(open).toHaveBeenCalledWith('blob:http://web-ui/receipt-1', '_blank')
    expect(tab.opener).toBeNull()
    expect(URL.revokeObjectURL).not.toHaveBeenCalled() // the tab is still loading it
    vi.advanceTimersByTime(PDF_URL_LIFETIME_MS)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://web-ui/receipt-1')
  })

  it('downloads the PDF when the browser blocks the new tab', () => {
    vi.spyOn(window, 'open').mockReturnValue(null)
    const clicks = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function recordClick() {
      clicks.push({ href: this.href, download: this.download, attached: document.body.contains(this) })
    })

    expect(openPdf(pdf(), { filename: 'ricevuta-12.pdf' })).toBeNull()

    expect(click).toHaveBeenCalledTimes(1)
    expect(clicks).toEqual([{ href: 'blob:http://web-ui/receipt-1', download: 'ricevuta-12.pdf', attached: true }])
    expect(document.querySelectorAll('a[download]')).toHaveLength(0) // the link does not stay in the page
    vi.advanceTimersByTime(PDF_URL_LIFETIME_MS)
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)
  })

  it('opens a PDF whose type has parameters too', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue({ opener: window })
    expect(isPdfBlob(new Blob(['%PDF'], { type: 'Application/PDF; charset=binary' }))).toBe(true)
    openPdf(new Blob(['%PDF'], { type: 'application/pdf; charset=binary' }))
    expect(open).toHaveBeenCalledTimes(1)
  })

  // a blob: URL has the app's origin: an XHTML "XML" opened in a tab would run its script there
  it.each([
    ['an XML (XHTML with a script)', new Blob(['<html xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></html>'], { type: 'application/xml' }), 'fattura.xml'],
    ['an HTML', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'pagina.html'],
    ['an SVG', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/svg+xml' }), 'logo.svg'],
    ['an untyped blob', new Blob(['%PDF']), 'documento.pdf'],
  ])('never opens %s in a tab: it is downloaded', (_label, blob, filename) => {
    const open = vi.spyOn(window, 'open').mockReturnValue({ opener: window })
    const made = []
    URL.createObjectURL = vi.fn((value) => {
      made.push(value)
      return 'blob:http://web-ui/file-1'
    })
    const clicks = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function recordClick() {
      clicks.push({ href: this.href, download: this.download })
    })

    expect(isPdfBlob(blob)).toBe(false)
    expect(openPdf(blob, { filename })).toBeNull()

    expect(open).not.toHaveBeenCalled()
    expect(clicks).toEqual([{ href: 'blob:http://web-ui/file-1', download: filename }])
    expect(made).toHaveLength(1)
    expect(made[0].type).toBe(OCTET_STREAM) // even a navigation to it could only save it
  })
})
