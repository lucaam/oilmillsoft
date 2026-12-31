import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderUi } from '../../../test/renderUi'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

import LinkDocumentFlyout from '../LinkDocumentFlyout'

const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => body })
const payment = { id: 5, customer_id: 7, amount: '50.00', received_on: '2026-12-18', method: 'pos' }
const invoice = { id: 51, kind: 'invoice', number: 'FT 9', issued_on: '2026-12-12', amount: '50.00', rt_serial: '', linkable: true }

let writes
function server({ refuse = false, documentsFailures = 0 } = {}) {
  writes = []
  let failures = documentsFailures
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '').split('?')[0]
    const method = init.method || 'GET'
    if (method === 'GET' && path === '/fiscal-documents/' && failures > 0) {
      failures -= 1
      return response({ detail: 'Database non raggiungibile.' }, 500)
    }
    if (method === 'GET' && path === '/fiscal-documents/') return response({ count: 1, page: 1, page_size: 200, results: [invoice] })
    if (method === 'POST' && path === '/payments/5/fiscal-document/') {
      writes.push({ body: JSON.parse(init.body), key: init.headers['Idempotency-Key'] })
      return refuse ? response({ detail: 'Documento già usato.', code: 'document_in_use' }, 409) : response({ ...payment, has_document: true })
    }
    throw new Error(`richiesta non prevista: ${method} ${path}`)
  }))
}

const open = (props = {}) => renderUi(
  <LinkDocumentFlyout payment={payment} customerLabel="F2PAG01" onClose={vi.fn()} onLinked={vi.fn()} {...props} />,
)

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('LinkDocumentFlyout', () => {
  it('says which payment it is for, and sends nothing while the document is incomplete', async () => {
    server()
    open()
    expect(screen.getByTestId('recon-link-document-flyout')).toHaveTextContent('Incasso di 50,00 € del 18/12/26')
    expect(screen.getByTestId('recon-link-document-flyout')).toHaveTextContent('F2PAG01')
    fireEvent.click(screen.getByTestId('recon-link-save'))
    expect(await screen.findByTestId('recon-link-error')).toHaveTextContent('Completa i dati del documento.')
    // an invoice needs its amount
    fireEvent.click(screen.getByLabelText('Fattura'))
    fireEvent.change(screen.getByTestId('recon-link-number'), { target: { value: 'FT 10' } })
    fireEvent.click(screen.getByTestId('recon-link-save'))
    expect(await screen.findByTestId('recon-link-error')).toHaveTextContent('Completa i dati del documento.')
    expect(writes).toEqual([])
  })

  it('records a new commercial document with its register and amount', async () => {
    server()
    const onLinked = vi.fn()
    const onClose = vi.fn()
    open({ onLinked, onClose })
    fireEvent.change(screen.getByTestId('recon-link-number'), { target: { value: '0012-0034' } })
    fireEvent.change(screen.getByTestId('recon-link-date'), { target: { value: '2026-12-20' } })
    fireEvent.change(screen.getByTestId('recon-link-rt'), { target: { value: 'RT1' } })
    fireEvent.change(screen.getByTestId('recon-link-amount'), { target: { value: '50,5' } })
    fireEvent.click(screen.getByTestId('recon-link-save'))
    await waitFor(() => expect(onLinked).toHaveBeenCalled())
    expect(onClose).toHaveBeenCalled()
    expect(writes).toHaveLength(1)
    expect(writes[0].body).toEqual({ fiscal_document: { kind: 'commercial', number: '0012-0034', issued_on: '2026-12-20', rt_serial: 'RT1', amount: '50.50' } })
    expect(writes[0].key).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('links a document already recorded, and shows a refusal', async () => {
    server({ refuse: true })
    const onLinked = vi.fn()
    open({ onLinked })
    fireEvent.click(screen.getByLabelText('Collega documento esistente'))
    const combo = await screen.findByTestId('recon-link-existing')
    fireEvent.click(combo)
    fireEvent.click(await screen.findByText(/FT 9/))
    fireEvent.click(screen.getByTestId('recon-link-save'))
    expect(await screen.findByTestId('recon-link-error')).toHaveTextContent('Documento già usato.')
    expect(writes.map((write) => write.body)).toEqual([{ fiscal_document_id: 51 }])
    expect(onLinked).not.toHaveBeenCalled()
  })

  it('says when the documents to link could not be read, and reads them again on retry', async () => {
    server({ documentsFailures: 1 })
    open()
    fireEvent.click(screen.getByLabelText('Collega documento esistente'))
    const failure = await screen.findByTestId('recon-link-existing-error')
    expect(failure).toHaveTextContent('Impossibile leggere i documenti del cliente.')
    expect(failure).toHaveTextContent('Database non raggiungibile.')
    fireEvent.click(screen.getByTestId('recon-link-existing-error-retry'))
    await waitFor(() => expect(screen.queryByTestId('recon-link-existing-error')).toBeNull())
    fireEvent.click(screen.getByTestId('recon-link-existing'))
    expect(await screen.findByRole('option', { name: /FT 9/ })).toBeInTheDocument()
  })
})
