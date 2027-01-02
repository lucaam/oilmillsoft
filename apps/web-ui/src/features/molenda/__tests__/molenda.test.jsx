import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import UiProvider from '../../../ui/UiProvider'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', async () => {
  const { addToast } = await import('../../../test/toasts')
  return { useNotificationContext: () => ({ addToast }) }
})

import undoStore from '../../../lib/undoStore'
import DeliveryButton from '../DeliveryButton'
import i18n from '../../../i18n'
import { clearToasts, findToast } from '../../../test/toasts'
import { clickArmed } from '../../../test/confirm'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const as = (role) => ({ role, username: `e2e.${role}` })
const wrap = (node) => render(<UiProvider env="test">{node}</UiProvider>)

const S1 = { id: 3, code: 'T001', sian_code: 'S1', name: 'Botte Nord', free_liters: '1158.75', retired_at: null, owners: [] }
const MILL_TANK = { id: 5, code: 'T005', sian_code: '', name: 'Botte del frantoio', free_liters: '400.00', retired_at: null, owners: [] }
const OLD_TANK = { id: 6, code: 'T006', sian_code: '', name: 'Ritirata', free_liters: '0.00', retired_at: '2026-10-01T08:00:00Z', owners: [] }
const ticket = (status, extra = {}) => ({ id: 7, queue_number: 12, status, customer: { customer_number: 'C0005' }, batch: { id: 31, sian_mode: 't0a', storage_tank: null }, settlement: null, ...extra })

// The server's preview, computed from the query as the backend would (10 % of 37,79 kg; the
// milling line of 55,00 € covered by default when paying in oil; T0B withdrawal oil - molenda).
let base
function preview(url) {
  const query = new URL(url, 'http://localhost').searchParams
  const payment = query.get('payment') || 'cash'
  const oil = payment === 'oil'
  const computed = oil ? '3.78' : '0.00'
  const molenda = oil ? (query.get('molenda_kg') ?? computed) : '0.00'
  const left = 37.79 - Number(molenda)
  const t0b = base.sian_mode === 't0b'
  const withdraw = t0b ? (query.get('withdraw_kg') ?? left.toFixed(2)) : null
  const covered = oil ? (query.has('covered') ? query.get('covered').split(',').filter(Boolean) : ['auto-milling']) : []
  const lines = [
    { key: 'auto-milling', id: null, kind: 'milling', description: 'Molitura', quantity: '275.000', unit: 'kg', amount: '55.00', covered: covered.includes('auto-milling') },
    { key: '31', id: 31, kind: 'manual', description: 'Latta da 5 L', quantity: '2.000', unit: 'piece', amount: '8.00', covered: covered.includes('31') },
  ]
  const coveredAmount = lines.filter((line) => line.covered).reduce((sum, line) => sum + Number(line.amount), 0)
  return {
    ticket_id: 7,
    status: 'completed',
    storage_tank: null,
    oil_kg: '37.79',
    oil_liters: '41.25',
    yield_percent: '13.74',
    payment_mode: payment,
    molenda_mode: 'percent',
    molenda_rate: '10.00',
    molenda_available: true,
    lines,
    total: '63.00',
    covered_amount: coveredAmount.toFixed(2),
    molenda_kg_computed: computed,
    molenda_kg: Number(molenda).toFixed(2),
    oil_returned_kg: t0b ? Number(withdraw).toFixed(2) : left.toFixed(2),
    withdraw_kg: withdraw,
    oil_kept_in_stock_kg: t0b ? (left - Number(withdraw)).toFixed(2) : '0.00',
    amount_settled_in_oil: coveredAmount.toFixed(2),
    amount_due_cash: (63 - coveredAmount).toFixed(2),
    warnings: [],
    blockers: [],
    ...base,
  }
}

let requests
let postAnswers
let noteAnswer
beforeEach(() => {
  requests = []
  postAnswers = []
  noteAnswer = null
  clearToasts()
  base = { sian_mode: 't0a' }
  undoStore.clearLastAction()
  vi.stubGlobal('fetch', vi.fn(async (input, options = {}) => {
    const url = String(input)
    const method = options.method || 'GET'
    requests.push({ url, method, body: options.body ? JSON.parse(options.body) : undefined, key: options.headers?.['Idempotency-Key'] ?? null })
    if (url.includes('/delivery/preview/')) return json(preview(url))
    if (url.includes('/delivery/undo/')) return postAnswers.shift() ?? json({ ticket_id: 7, status: 'completed', reversals: [] })
    if (url.includes('/delivery/') && method === 'POST') return postAnswers.shift() ?? json({ settlement: { id: 40, ticket_id: 7 }, movements: [], warnings: [] }, 201)
    if (url.includes('/storage-tanks/')) return json({ results: [S1, MILL_TANK, OLD_TANK], next: null })
    if (url.includes('/delivery-notes/')) return noteAnswer ?? json({ detail: 'Non trovato.', code: 'not_found' }, 404)
    return json({})
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  undoStore.clearLastAction()
})

const previews = () => requests.filter((request) => request.url.includes('/delivery/preview/')).map((request) => request.url.split('/delivery/preview/')[1])
const posts = () => requests.filter((request) => request.method === 'POST' && /\/delivery\/$/.test(request.url))

async function openModal(props = {}) {
  const onChanged = vi.fn()
  wrap(<DeliveryButton ticket={ticket('completed')} user={as('office')} onChanged={onChanged} {...props} />)
  fireEvent.click(screen.getByTestId('delivery-open'))
  const modal = await screen.findByTestId('delivery-modal')
  await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())
  return { modal, onChanged }
}
const statText = (modal, subject) => within(modal).getByTestId(subject).textContent
// the subject of a radio or a checkbox is on its wrapper: the input is inside
const radio = (modal, subject) => within(within(modal).getByTestId(subject)).getByRole('radio')
const checkbox = (modal, subject) => within(within(modal).getByTestId(subject)).getByRole('checkbox')

describe('DeliveryButton', () => {
  it('is for the staff on completed partite and collected ones without a delivery', () => {
    const { container, rerender } = wrap(<DeliveryButton ticket={ticket('completed')} user={as('tablet')} />)
    expect(container).toBeEmptyDOMElement()
    for (const role of ['forklift', 'viewer']) {
      rerender(<UiProvider env="test"><DeliveryButton ticket={ticket('completed')} user={as(role)} /></UiProvider>)
      expect(container).toBeEmptyDOMElement()
    }
    rerender(<UiProvider env="test"><DeliveryButton ticket={ticket('milling')} user={as('office')} /></UiProvider>)
    expect(container).toBeEmptyDOMElement()
    rerender(<UiProvider env="test"><DeliveryButton ticket={ticket('collected')} user={as('office')} /></UiProvider>)
    expect(screen.getByTestId('delivery-open')).toBeInTheDocument()
    rerender(<UiProvider env="test"><DeliveryButton ticket={ticket('collected', { settlement: { payment_mode: 'oil', molenda_kg: '3.78', oil_returned_kg: '34.01', amount_due_cash: '8.00', delivered_at: '2026-11-19T10:00:00+01:00' } })} user={as('admin')} /></UiProvider>)
    expect(screen.queryByTestId('delivery-open')).toBeNull()
    expect(screen.getByTestId('delivery-badge')).toHaveTextContent('Molenda 3,78 kg')
    expect(screen.getByTestId('delivery-undo')).toBeInTheDocument()
    expect(requests).toHaveLength(0) // nothing is read before the modal opens
  })

  it('shows what the customer pays gross, and says when only the net is known (review C2/D2)', async () => {
    // prices without VAT: the server's gross of the cash lines
    base = { sian_mode: 't0a', prices_include_vat: false, total_gross: '65.52', amount_due_cash_gross: '65.52' }
    const { modal } = await openModal()
    expect(statText(modal, 'delivery-cash-due')).toContain('65,52')
    expect(statText(modal, 'delivery-cash-due')).toContain('IVA inclusa')
    expect(within(modal).getByTestId('delivery-cash-due')).toHaveAttribute('data-vat-included', 'true')
  })

  it('falls back to the net amount, said so, when the gross is unknown', async () => {
    base = { sian_mode: 't0a', prices_include_vat: false, total_gross: null, amount_due_cash_gross: null }
    const { modal } = await openModal()
    expect(statText(modal, 'delivery-cash-due')).toContain('63,00')
    expect(statText(modal, 'delivery-cash-due')).toContain('IVA esclusa')
    expect(within(modal).getByTestId('delivery-cash-due')).toHaveAttribute('data-vat-included', 'false')
  })

  it('pays the milling in oil from the preview: 3,78 kg of molenda, 34,01 kg returned, the tins in cash', async () => {
    const { modal, onChanged } = await openModal()
    expect(within(modal).getByTestId('delivery-oil')).toHaveTextContent('37,79 kg')
    expect(within(modal).getByTestId('delivery-oil')).toHaveTextContent('41,25 L')
    expect(statText(modal, 'delivery-cash-due')).toContain('63,00')
    expect(radio(modal, 'delivery-payment-cash')).toBeChecked()
    expect(within(modal).queryByTestId('delivery-covered')).toBeNull() // cash pays every line

    fireEvent.click(radio(modal, 'delivery-payment-oil'))
    await waitFor(() => expect(statText(modal, 'delivery-molenda-kg')).toContain('3,78 kg'))
    expect(statText(modal, 'delivery-returned-kg')).toContain('34,01 kg')
    expect(statText(modal, 'delivery-cash-due')).toContain('8,00')
    expect(checkbox(modal, 'delivery-covered-auto-milling')).toBeChecked()
    expect(checkbox(modal, 'delivery-covered-31')).not.toBeChecked()
    expect(previews()).toEqual(['', '?payment=oil'])
    // the mill's tanks for the molenda, the retired one left out
    const tank = within(modal).getByTestId('delivery-tank')
    expect(tank).toHaveTextContent('Nessuna botte')
    expect(tank).toHaveTextContent('T005 · Botte del frantoio · liberi 400,00 L')
    expect(tank).not.toHaveTextContent('Ritirata')
    fireEvent.change(tank, { target: { value: '5' } })
    await waitFor(() => expect(previews().at(-1)).toBe('?payment=oil&tank_id=5'))
    await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())

    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    expect(posts()).toHaveLength(1)
    expect(posts()[0].body).toEqual({ payment_mode: 'oil', tank_id: 5 })
    expect(posts()[0].key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/)
    expect(await findToast('Consegna della partita n. 12 registrata')).toHaveAttribute('data-toast-color', 'green')
    expect(undoStore.getLastAction()).toBeNull() // a delivery is undone on the card, never with the undo
    expect(screen.queryByTestId('delivery-modal')).toBeNull()
  })

  it('sends the covered lines the office chose with the molenda at a value per kg', async () => {
    base = { sian_mode: 't0a', molenda_mode: 'value', molenda_rate: '14.5500', covered_selectable: true }
    const { modal } = await openModal()
    fireEvent.click(radio(modal, 'delivery-payment-oil'))
    // the coverage of the oil preview, once it is on screen
    await waitFor(() => expect(checkbox(modal, 'delivery-covered-auto-milling')).toBeChecked())
    await waitFor(() => expect(checkbox(modal, 'delivery-covered-31')).toBeEnabled())
    fireEvent.click(checkbox(modal, 'delivery-covered-31'))
    await waitFor(() => expect(previews().at(-1)).toBe('?payment=oil&covered=auto-milling%2C31'))
    await waitFor(() => expect(statText(modal, 'delivery-cash-due')).toContain('0,00'))
    await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toEqual({ payment_mode: 'oil', covered_line_ids: ['auto-milling', '31'] })
  })

  it('keeps the milling lines paid in oil with the molenda at a percent, and says so', async () => {
    const { modal } = await openModal()
    fireEvent.click(radio(modal, 'delivery-payment-oil'))
    await waitFor(() => expect(checkbox(modal, 'delivery-covered-auto-milling')).toBeChecked())
    await waitFor(() => expect(statText(modal, 'delivery-molenda-kg')).toContain('3,78 kg'))
    expect(checkbox(modal, 'delivery-covered-auto-milling')).toBeDisabled()
    expect(checkbox(modal, 'delivery-covered-31')).toBeDisabled()
    expect(within(modal).getByTestId('delivery-covered')).toHaveTextContent("Con la molenda a percentuale o a quintale l'olio paga le righe della molitura.")
  })

  it('tells a refusal of the lines paid in oil (400 covered_not_selectable) with its text', async () => {
    base = { sian_mode: 't0a', molenda_mode: 'value', molenda_rate: '14.5500', covered_selectable: true }
    postAnswers = [json({ code: 'covered_not_selectable', covered_keys: ['auto-milling'],
      detail: "Con la molenda a percentuale o a quintale l'olio paga le righe della molitura." }, 400)]
    const { modal } = await openModal()
    fireEvent.click(radio(modal, 'delivery-payment-oil'))
    await waitFor(() => expect(checkbox(modal, 'delivery-covered-31')).toBeEnabled())
    fireEvent.click(checkbox(modal, 'delivery-covered-31'))
    await waitFor(() => expect(previews().at(-1)).toBe('?payment=oil&covered=auto-milling%2C31'))
    await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    expect(await within(modal).findByTestId('delivery-error-covered_not_selectable'))
      .toHaveTextContent("l'olio paga solo le righe della molitura: chiudi e riapri la consegna")
  })

  it('disables the payment in oil without the molenda in the price list', async () => {
    base = { sian_mode: 't0a', molenda_available: false, molenda_mode: '' }
    const { modal } = await openModal()
    expect(radio(modal, 'delivery-payment-oil')).toBeDisabled()
    expect(within(modal).getByTestId('delivery-payment-help')).toHaveTextContent('molenda nel listino')
  })

  it('applies an override of the molenda only with its reason', async () => {
    const { modal } = await openModal()
    fireEvent.click(radio(modal, 'delivery-payment-oil'))
    await waitFor(() => expect(within(modal).getByTestId('delivery-override')).toBeEnabled())
    fireEvent.click(within(modal).getByTestId('delivery-override'))
    expect(within(modal).getByTestId('delivery-override-kg')).toHaveDisplayValue('3,78')
    fireEvent.change(within(modal).getByTestId('delivery-override-kg'), { target: { value: '4' } })
    await waitFor(() => expect(previews().at(-1)).toBe('?payment=oil&molenda_kg=4'))
    await waitFor(() => expect(statText(modal, 'delivery-molenda-kg')).toContain('4,00 kg'))
    expect(within(modal).getByTestId('delivery-confirm')).toBeDisabled() // no reason yet
    expect(modal).toHaveTextContent('Il motivo è obbligatorio.')
    fireEvent.change(within(modal).getByTestId('delivery-override-reason'), { target: { value: 'Arrotondamento' } })
    await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toEqual({ payment_mode: 'oil', molenda_kg: '4', override_reason: 'Arrotondamento' })
  })

  it('keeps the rest of a T0B partita in deposit: molenda 10 %, 10 kg taken, 24,01 kg kept', async () => {
    base = { sian_mode: 't0b', storage_tank: { id: 3, code: 'T001', sian_code: 'S1', name: 'Botte Nord' } }
    const { modal } = await openModal({ ticket: ticket('completed', { batch: { id: 31, sian_mode: 't0b', storage_tank: { id: 3, code: 'T001', sian_code: 'S1' } } }) })
    expect(within(modal).getByTestId('delivery-deposit-callout')).toHaveTextContent('Olio in deposito nella botte S1')
    fireEvent.click(radio(modal, 'delivery-payment-oil'))
    // the default withdrawal is the oil minus the molenda
    await waitFor(() => expect(within(modal).getByTestId('delivery-withdraw-kg')).toHaveDisplayValue('34,01'))
    expect(within(modal).getByTestId('delivery-tank')).toHaveTextContent('La stessa botte (S1)')
    fireEvent.change(within(modal).getByTestId('delivery-withdraw-kg'), { target: { value: '10' } })
    await waitFor(() => expect(statText(modal, 'delivery-kept-kg')).toContain('24,01 kg'))
    expect(statText(modal, 'delivery-returned-kg')).toContain('10,00 kg')
    expect(previews().at(-1)).toBe('?payment=oil&withdraw_kg=10')
    await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toEqual({ payment_mode: 'oil', withdraw_kg: '10' })
  })

  it('confirms the warnings of the server and sends only the ones that need it as acknowledge', async () => {
    postAnswers = [json({
      code: 'confirmation_required',
      detail: 'Conferma gli avvisi.',
      warnings: [{ code: 'molenda_without_tank', severity: 'warning' }, { code: 'SELF_INVOICE_REQUIRED', severity: 'info' }],
    }, 409)]
    const { modal, onChanged } = await openModal()
    fireEvent.click(radio(modal, 'delivery-payment-oil'))
    await waitFor(() => expect(statText(modal, 'delivery-molenda-kg')).toContain('3,78 kg'))
    await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))

    const warnings = await within(modal).findByTestId('delivery-warnings')
    expect(warnings).toHaveTextContent('Conferma questi avvisi per registrare la consegna')
    expect(within(warnings).getByTestId('delivery-warning-molenda_without_tank')).toHaveTextContent('Molenda senza botte')
    // an advisory of ADM-1 on the molenda, with its own text
    expect(within(warnings).getByTestId('delivery-warning-SELF_INVOICE_REQUIRED')).toHaveTextContent("richiede l'autofattura")
    expect(within(modal).getByTestId('delivery-confirm')).toHaveTextContent('Conferma e registra')
    expect(onChanged).not.toHaveBeenCalled()

    await clickArmed(within(modal).getByTestId('delivery-confirm'))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    const [first, second] = posts()
    expect(first.body).toEqual({ payment_mode: 'oil' })
    expect(second.body).toEqual({ payment_mode: 'oil', acknowledge: ['molenda_without_tank'] })
    expect(second.key).not.toBe(first.key)
  })

  it('sends no acknowledge on the second click of a double-click: the confirmation is armed only once its warning is shown', async () => {
    postAnswers = [json({ code: 'confirmation_required', detail: 'Conferma gli avvisi.', warnings: [{ code: 'molenda_without_tank', severity: 'warning' }] }, 409)]
    const { modal, onChanged } = await openModal()
    fireEvent.click(radio(modal, 'delivery-payment-oil'))
    await waitFor(() => expect(statText(modal, 'delivery-molenda-kg')).toContain('3,78 kg'))
    const confirm = within(modal).getByTestId('delivery-confirm')
    await waitFor(() => expect(confirm).toBeEnabled())
    fireEvent.click(confirm)
    const notice = await within(modal).findByRole('group', { name: 'Avvisi da confermare' })
    expect(notice).toBe(within(modal).getByTestId('delivery-confirmation'))
    expect(notice).toContainElement(within(modal).getByTestId('delivery-warning-molenda_without_tank'))
    expect(notice).toHaveFocus()
    fireEvent.click(confirm) // the second half of the double-click, on «Conferma e registra»
    await waitFor(() => expect(confirm).toBeEnabled(), { timeout: 2000 })
    expect(posts()).toHaveLength(1)
    fireEvent.click(confirm)
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    expect(posts().map((post) => post.body.acknowledge)).toEqual([undefined, ['molenda_without_tank']])
  })

  // the confirmation of both packages (ADM-1 FASCICOLO_NO_SALE next to ADM-2's own): open-ended
  // codes, acknowledge for most, confirmations with a reason for the ones with reason_required
  it('confirms every warning: unknown codes too, a reason where the server requires one', async () => {
    const asked = [
      { code: 'FASCICOLO_NO_SALE', severity: 'warning', kind: 'molenda', reason_required: true },
      { code: 'molenda_without_tank', severity: 'warning' },
      { code: 'NEW_RULE_2027', severity: 'warning' },
    ]
    postAnswers = [
      json({ code: 'confirmation_required', detail: 'Conferma gli avvisi.', warnings: asked }, 409),
      json({ code: 'confirmation_required', detail: 'Conferma gli avvisi.', warnings: asked.map((warning) => (warning.reason_required ? { ...warning, reason_invalid: true } : warning)) }, 409),
    ]
    const { modal, onChanged } = await openModal()
    fireEvent.click(radio(modal, 'delivery-payment-oil'))
    await waitFor(() => expect(statText(modal, 'delivery-molenda-kg')).toContain('3,78 kg'))
    await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))

    const warnings = await within(modal).findByTestId('delivery-warnings')
    expect(within(warnings).getByTestId('delivery-warning-FASCICOLO_NO_SALE')).toHaveTextContent('fascicolo aziendale valido')
    // a code nobody translated: a generic text with the code, never dropped
    expect(within(warnings).getByTestId('delivery-warning-NEW_RULE_2027')).toHaveTextContent('Avviso da confermare (NEW_RULE_2027)')
    // the reason is required: no confirmation until it has 10 characters
    const reason = within(warnings).getByTestId('delivery-confirm-reason-FASCICOLO_NO_SALE')
    expect(within(warnings).queryByTestId('delivery-confirm-reason-molenda_without_tank')).toBeNull()
    expect(within(modal).getByTestId('delivery-confirm')).toBeDisabled()
    fireEvent.change(reason, { target: { value: 'corto' } })
    expect(within(modal).getByTestId('delivery-confirm')).toBeDisabled()
    expect(warnings).toHaveTextContent('Il motivo deve avere da 10 a 200 caratteri.')
    fireEvent.change(reason, { target: { value: '  Fascicolo in rinnovo presso il CAA  ' } })
    await clickArmed(within(modal).getByTestId('delivery-confirm'))

    // the server refused the reason: the field says so, the modal stays
    await waitFor(() => expect(posts()).toHaveLength(2))
    await waitFor(() => expect(within(modal).getByTestId('delivery-warnings')).toHaveTextContent('Il motivo deve avere da 10 a 200 caratteri.'))
    expect(posts()[1].body).toEqual({
      payment_mode: 'oil',
      acknowledge: ['molenda_without_tank', 'NEW_RULE_2027'],
      confirmations: [{ code: 'FASCICOLO_NO_SALE', reason: 'Fascicolo in rinnovo presso il CAA' }],
    })
    fireEvent.change(within(modal).getByTestId('delivery-confirm-reason-FASCICOLO_NO_SALE'), { target: { value: 'Fascicolo in rinnovo presso il CAA, protocollo 41' } })
    await clickArmed(within(modal).getByTestId('delivery-confirm'))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    expect(posts()[2].body.confirmations).toEqual([{ code: 'FASCICOLO_NO_SALE', reason: 'Fascicolo in rinnovo presso il CAA, protocollo 41' }])
    expect(new Set(posts().map((post) => post.key)).size).toBe(3) // a new key for every answered attempt
  })

  it('refuses in the preview an oil correction waiting for its second approval, and tells why', async () => {
    const fetchMock = fetch
    vi.stubGlobal('fetch', vi.fn(async (input, options = {}) => {
      if (String(input).includes('/delivery/preview/')) return json({ detail: 'Correzione in attesa.', code: 'correction_pending', correction_id: 9 }, 409)
      return fetchMock(input, options)
    }))
    wrap(<DeliveryButton ticket={ticket('completed')} user={as('office')} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByTestId('delivery-open'))
    expect(await screen.findByTestId('delivery-error-correction_pending')).toHaveTextContent('correzione in attesa della seconda conferma')
    expect(screen.getByTestId('delivery-confirm')).toBeDisabled()
  })

  it('tells a stock refusal with the kg available and an ADM-1 refusal with its text', async () => {
    postAnswers = [
      json({ code: 'stock_negative', detail: 'Giacenza insufficiente.', tank_id: 3, available_kg: '12.50' }, 409),
      json({ code: 'threshold_missing', detail: 'Soglia mancante.' }, 409),
    ]
    const { modal } = await openModal()
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    expect(await within(modal).findByTestId('delivery-error-stock_negative')).toHaveTextContent('Giacenza del cliente insufficiente nella botte: disponibili 12,50 kg.')
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    expect(await within(modal).findByTestId('delivery-error-threshold_missing')).toHaveTextContent('Manca la soglia di legge')
  })

  it('names the SIAN term of a late registration refused without its reason, when the refusal says it', async () => {
    postAnswers = [
      json({ code: 'late_reason_required', detail: 'Indica il motivo.', field: 'late_reason', term_days: 7 }, 400),
      json({ code: 'late_reason_required', detail: 'Indica il motivo.', field: 'late_reason' }, 400),
    ]
    const { modal } = await openModal()
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    expect(await within(modal).findByTestId('delivery-error-late_reason_required'))
      .toHaveTextContent('Registrazione oltre il termine di 7 giorni: indica il motivo (da 10 a 200 caratteri).')
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    await waitFor(() => expect(within(modal).getByTestId('delivery-error-late_reason_required'))
      .toHaveTextContent('Registrazione tardiva: indica il motivo (da 10 a 200 caratteri).'))
  })

  it('shows a refusal with its code and keeps the modal open', async () => {
    postAnswers = [json({ code: 'reconciliation_open', detail: 'Riconciliazione aperta.', item_ids: [4] }, 409)]
    const { modal, onChanged } = await openModal()
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    expect(await within(modal).findByTestId('delivery-error-reconciliation_open'))
      .toHaveTextContent('Ci sono punti di riconciliazione aperti su questa partita')
    expect(onChanged).not.toHaveBeenCalled()
    expect(screen.getByTestId('delivery-modal')).toBeInTheDocument()
  })

  it('cannot confirm while the preview has blockers', async () => {
    base = { sian_mode: 't0a', blockers: [{ id: 4, code: 'missing_document' }] }
    const onChanged = vi.fn()
    wrap(<DeliveryButton ticket={ticket('completed')} user={as('office')} onChanged={onChanged} />)
    fireEvent.click(screen.getByTestId('delivery-open'))
    expect(await screen.findByTestId('delivery-blockers')).toHaveTextContent('missing_document')
    expect(screen.getByTestId('delivery-confirm')).toBeDisabled()
  })

  it('undoes a delivery after the confirmation, without registering an undo', async () => {
    const onChanged = vi.fn()
    const settled = ticket('collected', { settlement: { payment_mode: 'cash', molenda_kg: '0.00', oil_returned_kg: '37.79', amount_due_cash: '63.00', delivered_at: '2026-11-19T10:00:00+01:00' } })
    wrap(<DeliveryButton ticket={settled} user={as('office')} onChanged={onChanged} />)
    expect(screen.getByTestId('delivery-badge')).toHaveTextContent('Consegnata')
    fireEvent.click(screen.getByTestId('delivery-undo'))
    const confirm = await screen.findByTestId('confirmModalConfirmButton')
    // a destructive confirmation starts on "Annulla"
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('confirmModalCancelButton')))
    fireEvent.click(confirm)
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    expect(requests.filter((request) => request.url.includes('/delivery/undo/')).map((request) => request.method)).toEqual(['POST'])
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('promises the charges reopened only when the delivery closed them', async () => {
    const settlement = { payment_mode: 'cash', molenda_kg: '0.00', oil_returned_kg: '37.79', amount_due_cash: '63.00' }
    const confirmText = async (extra) => {
      const { unmount } = wrap(<DeliveryButton ticket={ticket('collected', { charges_closed_at: '2026-11-19T10:00:00+01:00', settlement: { ...settlement, ...extra } })} user={as('office')} />)
      fireEvent.click(screen.getByTestId('delivery-undo'))
      const text = (await screen.findByRole('dialog')).textContent
      unmount()
      return text
    }
    expect(await confirmText({ charges_closed_by_delivery: true })).toContain('gli addebiti riaperti e la partita torna "pronta"')
    expect(await confirmText({ charges_closed_by_delivery: false })).toContain('gli addebiti, chiusi prima della consegna, restano chiusi')
    // without the field: what the server does, never a promise
    expect(await confirmText({})).toContain('gli addebiti chiusi da questa consegna tornano aperti')
  })

  it('says in the confirmation whether the partita stays collected or is "pronta" again (status_after_undo)', async () => {
    const settlement = { payment_mode: 'cash', molenda_kg: '0.00', oil_returned_kg: '37.79', amount_due_cash: '63.00', charges_closed_by_delivery: true }
    const confirmText = async (extra) => {
      const { unmount } = wrap(<DeliveryButton ticket={ticket('collected', { charges_closed_at: '2026-11-19T10:00:00+01:00', settlement: { ...settlement, ...extra } })} user={as('office')} />)
      fireEvent.click(screen.getByTestId('delivery-undo'))
      const text = (await screen.findByRole('dialog')).textContent
      unmount()
      return text
    }
    // picked up before the delivery: it stays collected, never "pronta"
    const collected = await confirmText({ status_after_undo: 'collected' })
    expect(collected).toContain('gli addebiti riaperti; la partita, ritirata prima della consegna, resta ritirata.')
    expect(collected).not.toContain('pronta')
    expect(await confirmText({ status_after_undo: 'collected', charges_closed_by_delivery: false })).toContain('resta ritirata; gli addebiti, chiusi prima della consegna, restano chiusi')
    expect(await confirmText({ status_after_undo: 'collected', charges_closed_by_delivery: undefined })).toContain('tornano aperti; la partita, ritirata prima della consegna, resta ritirata')
    // back to "pronta", and the text of today without the field
    expect(await confirmText({ status_after_undo: 'completed' })).toContain('gli addebiti riaperti e la partita torna "pronta".')
    expect(await confirmText({})).toContain('gli addebiti riaperti e la partita torna "pronta".')
  })

  it('says after the undo which charges reopened, from its answer', async () => {
    const settlement = { payment_mode: 'cash', molenda_kg: '0.00', oil_returned_kg: '37.79', amount_due_cash: '63.00' }
    const undo = async (answerBody, closedByDelivery) => {
      postAnswers = [json(answerBody)]
      const settled = ticket('collected', { charges_closed_at: '2026-11-19T10:00:00+01:00', settlement: { ...settlement, charges_closed_by_delivery: closedByDelivery } })
      const { unmount } = wrap(<DeliveryButton ticket={settled} user={as('office')} onChanged={vi.fn()} />)
      fireEvent.click(screen.getByTestId('delivery-undo'))
      fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
      const toast = await findToast('Consegna della partita n. 12 annullata')
      unmount()
      clearToasts()
      return toast.textContent
    }
    const answer = (reopened) => ({ ticket_id: 7, status: 'completed', reversals: [], charges_reopened: reopened })
    expect(await undo(answer(true), true)).toContain('Gli addebiti chiusi dalla consegna sono di nuovo aperti.')
    const kept = await undo(answer(false), false)
    expect(kept).toContain('Gli addebiti, chiusi prima della consegna, restano chiusi.')
    expect(kept).not.toContain('di nuovo aperti')
    // the answer's word on the charges (charges_reopened), whatever this device's settlement says
    expect(await undo(answer(false), true)).toContain('Gli addebiti, chiusi prima della consegna, restano chiusi.')
    // where the answer says whether they are closed now, that wins
    expect(await undo({ ...answer(false), charges_closed: false }, false)).not.toContain('restano chiusi')
    expect(await undo({ ...answer(false), charges_closed: true }, false)).toContain('Gli addebiti, chiusi prima della consegna, restano chiusi.')
    // an answer without the field: nothing promised about the charges
    const silent = await undo({ ticket_id: 7, status: 'completed', reversals: [] }, true)
    expect(silent).not.toContain('addebiti')
  })

  it('says when the partita stays collected after the undo (it was picked up before the delivery)', async () => {
    postAnswers = [json({ ticket_id: 7, status: 'collected', reversals: [] })]
    const onChanged = vi.fn()
    const settled = ticket('collected', { settlement: { payment_mode: 'cash', molenda_kg: '0.00', oil_returned_kg: '37.79', amount_due_cash: '63.00' } })
    wrap(<DeliveryButton ticket={settled} user={as('office')} onChanged={onChanged} />)
    fireEvent.click(screen.getByTestId('delivery-undo'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    expect(await findToast('Consegna della partita n. 12 annullata: la partita era già ritirata e resta ritirata')).toHaveAttribute('data-toast-color', 'green')
  })

  it('names the partita as "partita" in English too when it stays collected after the undo', async () => {
    postAnswers = [json({ ticket_id: 7, status: 'collected', reversals: [] })]
    await i18n.changeLanguage('en')
    try {
      const settled = ticket('collected', { settlement: { payment_mode: 'cash', molenda_kg: '0.00', oil_returned_kg: '37.79', amount_due_cash: '63.00' } })
      wrap(<DeliveryButton ticket={settled} user={as('office')} onChanged={vi.fn()} />)
      fireEvent.click(screen.getByTestId('delivery-undo'))
      fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
      expect(await findToast('Delivery of partita #12 undone: the partita was already collected and stays collected')).toHaveAttribute('data-toast-color', 'green')
    } finally {
      await i18n.changeLanguage('it')
    }
  })

  it('says how much is allocated to the credit, an advance among it, when the undo is refused (409 credit_has_payments)', async () => {
    postAnswers = [json({ code: 'credit_has_payments', credit_id: 11, allocated: '30.00',
      detail: 'La partita ha incassi imputati: stornali o spostali prima di annullare la consegna.' }, 409)]
    const onChanged = vi.fn()
    const settled = ticket('collected', { settlement: { payment_mode: 'oil', molenda_kg: '3.78', oil_returned_kg: '34.01', amount_due_cash: '8.00' } })
    wrap(<DeliveryButton ticket={settled} user={as('office')} onChanged={onChanged} />)
    fireEvent.click(screen.getByTestId('delivery-undo'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    expect(await findToast('Alla partita sono imputati 30,00\u00a0€ di incassi, anche acconti: togli le imputazioni dal conto del cliente, poi annulla la consegna.'))
      .toHaveAttribute('data-toast-color', 'red')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('names the DDT that carries the withdrawal when the undo is refused (409 movement_in_ddt)', async () => {
    postAnswers = [json({ code: 'movement_in_ddt', movement_id: 88, note_id: 5, detail: 'Il ritiro è in un DDT emesso: annulla prima il DDT.' }, 409)]
    noteAnswer = json({ id: 5, kind: 'return', year: 2026, number: 12, label: '12/2026', issued_on: '2026-11-20', status: 'issued', lines: [] })
    const onChanged = vi.fn()
    const settled = ticket('collected', { settlement: { payment_mode: 'cash', molenda_kg: '0.00', oil_returned_kg: '37.79', amount_due_cash: '63.00' } })
    wrap(<DeliveryButton ticket={settled} user={as('office')} onChanged={onChanged} />)
    fireEvent.click(screen.getByTestId('delivery-undo'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    expect(await findToast('Il ritiro è nel DDT 12/2026 del 20/11/26: annulla prima il DDT in Confezionamento, poi la consegna.'))
      .toHaveAttribute('data-toast-color', 'red')
    expect(requests.filter((request) => request.url.includes('/delivery-notes/')).map((request) => request.url.replace(/^.*\/api\/v1/, ''))).toEqual(['/delivery-notes/5/'])
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('still says to void the DDT first when the DDT cannot be read', async () => {
    postAnswers = [json({ code: 'movement_in_ddt', movement_id: 88, note_id: 5, detail: 'Il ritiro è in un DDT emesso: annulla prima il DDT.' }, 409)]
    const settled = ticket('collected', { settlement: { payment_mode: 'cash', molenda_kg: '0.00', oil_returned_kg: '37.79', amount_due_cash: '63.00' } })
    wrap(<DeliveryButton ticket={settled} user={as('office')} />)
    fireEvent.click(screen.getByTestId('delivery-undo'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    expect(await findToast('Il ritiro è in un DDT emesso: annulla prima il DDT.')).toHaveAttribute('data-toast-color', 'red')
  })
})
