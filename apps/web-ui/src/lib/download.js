// Files from the API saved to disk, never opened in a tab of the app.
//
// A blob: URL has the app's origin. A file a user uploaded (a supplier's document, a signed
// contract, a certificate, an HACCP attachment, a FIR) opened from one in a tab would run as a
// page of the app: an "XML" that is really XHTML with a <script> would run in the office user's
// session. The server's `Content-Disposition: attachment` and `nosniff` do not reach a blob tab, so
// every file of the protected archive goes through `downloadApiFile` / `saveBlob` (an a[download]
// with the server's file name). Only the PDFs the backend renders itself open in a tab
// (lib/print.js `openPdf`, which checks the type too).
import { apiFetchBlob } from './api'

export const OCTET_STREAM = 'application/octet-stream'
// the download reads the URL after the click returns: freed later, not at once
export const DOWNLOAD_URL_LIFETIME_MS = 60_000

// The MIME type without its parameters, lower case ('application/pdf; x=y' -> 'application/pdf').
export function mimeEssence(type) {
  return String(type || '').split(';')[0].trim().toLowerCase()
}

// The file name of an answer's Content-Disposition: the RFC 5987 `filename*=utf-8''...` first,
// then `filename="..."`, then a bare `filename=...`; `fallback` without one. Never a path.
export function fileNameOf(headers, fallback) {
  const disposition = headers?.get?.('Content-Disposition') || ''
  let name = ''
  const encoded = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(disposition)
  if (encoded) {
    try {
      name = decodeURIComponent(encoded[1].trim())
    } catch {
      name = ''
    }
  }
  if (!name) name = /filename\s*=\s*"([^"]*)"/i.exec(disposition)?.[1] ?? ''
  if (!name) name = /filename\s*=\s*([^;"\s]+)/i.exec(disposition)?.[1] ?? ''
  name = name.replace(/^.*[\\/]/, '').trim()
  return name || fallback
}

// Saves a Blob as `filename` through a temporary a[download]. The URL is made from a copy typed
// application/octet-stream: a browser that ignored `download` and navigated to it would save it
// as well, never render it as a page of the app.
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(new Blob([blob], { type: OCTET_STREAM }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS)
  return filename
}

// A file of the API (the protected archive, an export): through apiFetchBlob (credentials, CSRF,
// timeout, the DRF error as an ApiError), saved with the name of the answer. `options` as for
// apiFetchBlob (a POST: { method, body }). Returns { name, size, type } of what was saved.
export async function downloadApiFile(path, fallbackName, options = {}) {
  const { blob, headers } = await apiFetchBlob(path, options)
  const name = fileNameOf(headers, fallbackName)
  saveBlob(blob, name)
  return { name, size: blob.size, type: blob.type }
}
