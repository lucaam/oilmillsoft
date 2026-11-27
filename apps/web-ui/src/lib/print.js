// Printing of the PDFs the backend renders (receipts: A4 or thermal 80/58 mm; signs, DDT, labels,
// notices). The PDF opens in a new tab and the browser prints it with the printer's own driver (no
// ESC/POS). A pop-up blocker (the PDF arrives after a request, not straight from the click) turns
// it into a download of `filename` instead.
//
// Only a Blob typed application/pdf ever opens in a tab: a blob: URL has the app's origin, and
// anything else (an XML, an HTML, an untyped blob) opened there would run as a page of the app.
// Those are downloaded (lib/download.js). The files users upload (the protected archive) never
// come here at all: they are always downloaded with `downloadApiFile`.
import { mimeEssence, saveBlob } from './download'

export const PDF_URL_LIFETIME_MS = 5 * 60 * 1000
export const PDF_TYPE = 'application/pdf'

export const isPdfBlob = (blob) => mimeEssence(blob?.type) === PDF_TYPE

export function openPdf(blob, { filename = 'document.pdf' } = {}) {
  if (!isPdfBlob(blob)) {
    saveBlob(blob, filename)
    return null
  }
  const url = URL.createObjectURL(blob)
  const opened = window.open(url, '_blank')
  if (opened) {
    opened.opener = null
  } else {
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
  }
  // the tab (or the download) reads the URL after this returns: free it later, not now
  setTimeout(() => URL.revokeObjectURL(url), PDF_URL_LIFETIME_MS)
  return opened
}
