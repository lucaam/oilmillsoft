import { apiFetchBlob } from '../../lib/api'
import { openPdf } from '../../lib/print'

// The print of a DDT (POST /delivery-notes/{id}/pdf/: every print counts, `print_count`) and of
// the sign of an unlabelled lot (GET /bottling/runs/{id}/sign/), opened by lib/print.js. The
// PDFs are never stored on the device.
export async function printDdt(note) {
  const { blob } = await apiFetchBlob(`/delivery-notes/${note.id}/pdf/`, { method: 'POST' })
  return openPdf(blob, { filename: `ddt-${note.year}-${note.number}.pdf` })
}

export async function printSign(run) {
  const { blob } = await apiFetchBlob(`/bottling/runs/${run.id}/sign/`)
  return openPdf(blob, { filename: `cartello-${String(run.lot_code).replace(/\//g, '-')}.pdf` })
}
