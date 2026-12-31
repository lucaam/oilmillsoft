import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderUi } from '../../../test/renderUi'
import { afterEach, describe, expect, it, vi } from 'vitest'

const toasts = []
vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import OtherDocumentFields, { otherDocumentError } from '../OtherDocumentFields'
import PartitaDocumentFlyout from '../PartitaDocumentFlyout'
import VoidModal from '../VoidModal'
import { METHODS, PAYMENT_METHODS, RECON_CODES, VAT_REGIMES } from '../creditsApi'
import i18n from '../../../i18n'

// Review of wave E, package D2 (amministrazione-revisione-ondata-e.md): the void with its fiscal
// counterpart (C4), the "other" documents (C3), the document of a delivered partita (C1), no
// payment in oil (B2), the special agricultural regime (C7).
const wrap = (node) => renderUi(node)
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })

function server(routes) {
  const writes = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path, body: init.body ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (!pattern.test(`${method} ${path}`)) continue
      const value = typeof answer === 'function' ? answer() : answer
      return Array.isArray(value) ? response(value[0], value[1]) : response(value)
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, writes }
}

afterEach(() => {
  vi.unstubAllGlobals()
  toasts.length = 0
})

describe('the constants of the review', () => {
  it('never offer oil to a new payment, and list the new regime and code', () => {
    expect(METHODS).toContain('oil') // the label of the payments of before
    expect(PAYMENT_METHODS).not.toContain('oil')
    expect(PAYMENT_METHODS).toEqual(['cash', 'pos', 'bank_transfer', 'cheque', 'other'])
    expect(VAT_REGIMES).toContain('agri_special')
    expect(RECON_CODES).toContain('MILLING_NOT_CERTIFIED')
    for (const code of RECON_CODES) expect(i18n.exists(`reconciliation.codes.${code}`)).toBe(true)
    expect(i18n.t('credits.vat_regimes.agri_special')).toBe('Produttore agricolo in regime speciale')
  })
})

describe('VoidModal', () => {
  it('asks why, and for a fiscal cancellation the corrective document', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined)
    wrap(<VoidModal title="Storno" confirmText="Storna" minDate="2026-11-10" testSubj="fiscal-void" onConfirm={onConfirm} onCancel={vi.fn()} />)
    fireEvent.change(screen.getByTestId('fiscal-void-reason'), { target: { value: 'Reso del cliente' } })
    fireEvent.click(screen.getByTestId('fiscal-void-confirm'))
    expect(await screen.findByTestId('fiscal-void-error')).toHaveTextContent('errore di inserimento o un annullamento fiscale')
    expect(onConfirm).not.toHaveBeenCalled()

    fireEvent.click(screen.getByLabelText('Annullamento fiscale'))
    expect(screen.getByTestId('fiscal-void-corrective-date')).toHaveAttribute('min', '2026-11-10')
    fireEvent.click(screen.getByTestId('fiscal-void-confirm'))
    expect(await screen.findByTestId('fiscal-void-error')).toHaveTextContent('numero e data del documento rettificativo')
    fireEvent.change(screen.getByTestId('fiscal-void-corrective-number'), { target: { value: '0013-0001' } })
    fireEvent.change(screen.getByTestId('fiscal-void-corrective-date'), { target: { value: '2026-11-09' } })
    fireEvent.click(screen.getByTestId('fiscal-void-confirm'))
    expect(await screen.findByTestId('fiscal-void-error')).toHaveTextContent('non può precedere il 10/11/26')
    fireEvent.change(screen.getByTestId('fiscal-void-corrective-date'), { target: { value: '2026-11-12' } })
    fireEvent.click(screen.getByTestId('fiscal-void-confirm'))
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith({
      void_kind: 'fiscal_cancellation', reason: 'Reso del cliente', corrective_number: '0013-0001', corrective_date: '2026-11-12',
    }))
  })

  it('sends a data entry error with its reason only, and shows the refusal of the server', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error('Il documento è già stornato.'))
    wrap(<VoidModal title="Storno" confirmText="Storna" testSubj="payment-void" onConfirm={onConfirm} onCancel={vi.fn()} />)
    fireEvent.click(screen.getByLabelText('Errore di inserimento'))
    expect(screen.queryByTestId('payment-void-corrective-number')).toBeNull()
    fireEvent.change(screen.getByTestId('payment-void-reason'), { target: { value: 'Registrato due volte' } })
    fireEvent.click(screen.getByTestId('payment-void-confirm'))
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith({ void_kind: 'entry_error', reason: 'Registrato due volte' }))
    expect(await screen.findByTestId('payment-void-error')).toHaveTextContent('Il documento è già stornato.')
  })
})

describe('OtherDocumentFields', () => {
  it('asks a subtype and a note, and warns that "other" waits for an administrator', () => {
    const t = i18n.t.bind(i18n)
    expect(otherDocumentError(t, '', 'Autofattura del conferimento')).toMatch(/sottotipo/)
    expect(otherDocumentError(t, 'self_invoice', 'corta')).toMatch(/almeno 10 caratteri/)
    expect(otherDocumentError(t, 'self_invoice', 'Autofattura art. 34 c. 6')).toBe('')
    const onChange = vi.fn()
    const { rerender } = wrap(<OtherDocumentFields otherKind="" notes="" onChange={onChange} testSubj="fiscal" />)
    expect(screen.queryByTestId('fiscal-needs-confirmation')).toBeNull()
    fireEvent.change(screen.getByTestId('fiscal-other-kind'), { target: { value: 'other' } })
    expect(onChange).toHaveBeenCalledWith({ otherKind: 'other' })
    rerender(<OtherDocumentFields otherKind="other" notes="" onChange={onChange} testSubj="fiscal" />)
    expect(screen.getByTestId('fiscal-needs-confirmation')).toHaveTextContent('conferma di un amministratore')
  })
})

describe('PartitaDocumentFlyout', () => {
  const ticket = { id: 3, queue_number: 41 }
  const customer = { id: 7, customer_number: 'F2REC01', full_name: 'Fase Collaudo R' }
  const details = { amount_to_certify: '63.00', oil_value: '55.00', certified: '8.00', missing: '55.00' }

  it('records a new document of the partita for what is missing', async () => {
    const { writes } = server([
      [/^GET \/fiscal-documents\//, { count: 0, results: [] }],
      [/^POST \/fiscal-documents\/$/, [{ id: 90 }, 201]],
    ])
    const onLinked = vi.fn()
    wrap(<PartitaDocumentFlyout ticket={ticket} customer={customer} details={details} onClose={vi.fn()} onLinked={onLinked} />)
    expect(screen.getByTestId('recon-partita-summary')).toHaveTextContent('Da certificare 63,00')
    expect(screen.getByTestId('recon-partita-amount')).toHaveValue('55,00')
    fireEvent.click(screen.getByTestId('recon-partita-save'))
    expect(await screen.findByTestId('recon-partita-error')).toBeInTheDocument()
    expect(writes).toHaveLength(0)
    fireEvent.change(screen.getByTestId('recon-partita-number'), { target: { value: '0012-0099' } })
    fireEvent.click(screen.getByTestId('recon-partita-save'))
    await waitFor(() => expect(onLinked).toHaveBeenCalled())
    expect(writes[0]).toMatchObject({
      method: 'POST', path: '/fiscal-documents/',
      body: { kind: 'commercial', number: '0012-0099', amount: '55.00', customer_id: 7, credits: [{ ticket_id: 3, amount: '55.00' }] },
    })
  })

  it('links an existing document to the partita, and an "other" one needs its subtype', async () => {
    const { writes } = server([
      [/^GET \/fiscal-documents\//, { count: 1, results: [{ id: 51, kind: 'invoice', number: 'FT 9', issued_on: '2026-11-12', amount: '55.00', rt_serial: '' }] }],
      [/^POST \/fiscal-documents\/51\/credits\/$/, [{ id: 51 }, 201]],
    ])
    wrap(<PartitaDocumentFlyout ticket={ticket} customer={customer} details={details} onClose={vi.fn()} onLinked={vi.fn()} />)
    fireEvent.change(screen.getByTestId('recon-partita-kind'), { target: { value: 'other' } })
    fireEvent.change(screen.getByTestId('recon-partita-number'), { target: { value: 'AF-1' } })
    fireEvent.click(screen.getByTestId('recon-partita-save'))
    expect(await screen.findByTestId('recon-partita-error')).toHaveTextContent('sottotipo')

    fireEvent.click(screen.getByLabelText('Documento già registrato'))
    const combo = await screen.findByTestId('recon-partita-existing')
    fireEvent.click(combo)
    fireEvent.click(await screen.findByText(/FT 9/))
    fireEvent.click(screen.getByTestId('recon-partita-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ method: 'POST', path: '/fiscal-documents/51/credits/', body: { ticket_id: 3, amount: '55.00' } })
  })

  it('says when the documents to link could not be read, and reads them again on retry', async () => {
    let reads = 0
    server([
      [/^GET \/fiscal-documents\//, () => {
        reads += 1
        return reads === 1 ? [{ detail: 'Database non raggiungibile.' }, 500]
          : { count: 1, results: [{ id: 51, kind: 'invoice', number: 'FT 9', issued_on: '2026-11-12', amount: '55.00', rt_serial: '' }] }
      }],
    ])
    wrap(<PartitaDocumentFlyout ticket={ticket} customer={customer} details={details} onClose={vi.fn()} onLinked={vi.fn()} />)
    fireEvent.click(screen.getByLabelText('Documento già registrato'))
    const failure = await screen.findByTestId('recon-partita-existing-error')
    expect(failure).toHaveTextContent('Impossibile leggere i documenti del cliente.')
    expect(failure).toHaveTextContent('Database non raggiungibile.')
    fireEvent.click(screen.getByTestId('recon-partita-existing-error-retry'))
    await waitFor(() => expect(screen.queryByTestId('recon-partita-existing-error')).toBeNull())
    fireEvent.click(screen.getByTestId('recon-partita-existing'))
    expect(await screen.findByRole('option', { name: /FT 9/ })).toBeInTheDocument()
  })
})
