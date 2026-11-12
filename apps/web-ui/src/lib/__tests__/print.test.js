import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDF_URL_LIFETIME_MS, openPdf } from '../print'

// jsdom has no object URLs: they are simulated, and their release is checked.
const { createObjectURL, revokeObjectURL } = URL

beforeEach(() => {
  vi.useFakeTimers()
  URL.createObjectURL = vi.fn(() => 'blob:http://web-ui/receipt-1')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  vi.useRealTimers()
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
})
