// The domain review of wave E on the delivery (docs/specs/amministrazione-revisione-ondata-e.md):
// FASCICOLO_NO_SALE confirmed with a structured reason (A1, A8), the refusal of the block policy,
// the real date of a delivery registered later with its reason (B4), the molenda per quintal (B7).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', async () => {
  const { addToast } = await import('../../../pages/queue/__tests__/testToasts')
  return { useNotificationContext: () => ({ addToast }) }
})

import DeliveryButton from '../DeliveryButton'
import { clearToasts } from '../../../pages/queue/__tests__/testToasts'
import { confirmationBody } from '../DeliveryModal'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const wrap = (node) => render(<EuiProvider colorMode="light">{node}</EuiProvider>)
const ticket = { id: 7, queue_number: 12, status: 'completed', customer: { customer_number: 'C0005' }, batch: { id: 31, sian_mode: 't0a', storage_tank: null }, settlement: null }
const TANK = { id: 5, code: 'T005', sian_code: '', name: 'Botte del frantoio', free_liters: '400.00', retired_at: null, owners: [] }
const NO_SALE = { code: 'FASCICOLO_NO_SALE', severity: 'warning', kind: 'molenda', policy: 'confirm', reason_required: true,
  reason_codes: ['caa_pending', 'sian_verified', 'other'], campaign_id: 3 }

let requests
let postAnswers
let previewExtra
let previewError
let tankRequired
const daysAgo = (days) => {
  const day = new Date(Date.now() - days * 86_400_000)
  const pad = (value) => String(value).padStart(2, '0')
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

function preview(url) {
  const query = new URL(url, 'http://localhost').searchParams
  const oil = query.get('payment') === 'oil'
  const late = query.get('occurred_on') && query.get('occurred_on') < daysAgo(6)
  return {
    ticket_id: 7, status: 'completed', sian_mode: 't0a', storage_tank: null, oil_kg: '37.79', oil_liters: '41.25', yield_percent: '13.74',
    payment_mode: oil ? 'oil' : 'cash', molenda_mode: 'percent', molenda_rate: '10.00', molenda_available: true,
    lines: [{ key: 'auto-milling', id: null, kind: 'milling', description: 'Molitura', quantity: '275.000', unit: 'kg', amount: '55.00', covered: oil }],
    total: '55.00', covered_amount: oil ? '55.00' : '0.00', molenda_kg_computed: oil ? '3.78' : '0.00', molenda_kg: oil ? '3.78' : '0.00',
    oil_returned_kg: oil ? '34.01' : '37.79', withdraw_kg: null, oil_kept_in_stock_kg: '0.00', amount_settled_in_oil: oil ? '55.00' : '0.00',
    amount_due_cash: oil ? '0.00' : '55.00', blockers: [],
    warnings: late ? [{ code: 'late_registration', severity: 'info', days: 9, term_days: 6 }] : [],
    ...previewExtra,
  }
}

beforeEach(() => {
  requests = []
  postAnswers = []
  previewExtra = {}
  previewError = null
  tankRequired = false
  clearToasts()
  vi.stubGlobal('fetch', vi.fn(async (input, options = {}) => {
    const url = String(input)
    const method = options.method || 'GET'
    requests.push({ url, method, body: options.body ? JSON.parse(options.body) : undefined })
    if (url.includes('/delivery/preview/')) {
      if (previewError) return json(previewError, 409)
      // B1: with the tank required, an oil payment without one is refused by the preview
      const query = new URL(url, 'http://localhost').searchParams
      if (tankRequired && query.get('payment') === 'oil' && !query.get('tank_id')) {
        return json({ code: 'molenda_tank_required', detail: 'La molenda va caricata in una botte del frantoio.' }, 400)
      }
      return json(preview(url))
    }
    if (url.includes('/delivery/') && method === 'POST') return postAnswers.shift() ?? json({ settlement: { id: 40, ticket_id: 7 }, movements: [], warnings: [] }, 201)
    if (url.includes('/storage-tanks/')) return json({ results: [TANK], next: null })
    return json({})
  }))
})
afterEach(() => vi.unstubAllGlobals())

const posts = () => requests.filter((request) => request.method === 'POST' && /\/delivery\/$/.test(request.url))

async function openModal() {
  wrap(<DeliveryButton ticket={ticket} user={{ role: 'office', username: 'e2e.office' }} onChanged={vi.fn()} />)
  fireEvent.click(screen.getByTestId('delivery-open'))
  const modal = await screen.findByTestId('delivery-modal')
  await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())
  return modal
}

describe('confirmationBody with the structured reasons', () => {
  it('sends the code, the date and the note of a warning with reason_codes', () => {
    expect(confirmationBody([NO_SALE, { code: 'molenda_without_tank', severity: 'warning' }], {
      FASCICOLO_NO_SALE: { code: 'caa_pending', date: '2026-11-15', text: ' CAA di Andria ' },
    })).toEqual({
      acknowledge: ['molenda_without_tank'],
      confirmations: [{ code: 'FASCICOLO_NO_SALE', reason_code: 'caa_pending', reason_date: '2026-11-15', reason: 'CAA di Andria' }],
    })
  })
})

describe('DeliveryModal and the domain review of wave E', { timeout: 30_000 }, () => {
  it('confirms the molenda without a fascicolo with a structured reason', async () => {
    postAnswers = [json({ code: 'confirmation_required', detail: 'Conferma.', warnings: [NO_SALE] }, 409)]
    const modal = await openModal()
    fireEvent.click(within(within(modal).getByTestId('delivery-payment-oil')).getByRole('radio'))
    await waitFor(() => expect(within(modal).getByTestId('delivery-molenda-kg')).toHaveTextContent('3,78 kg'))
    fireEvent.change(within(modal).getByTestId('delivery-tank'), { target: { value: '5' } })
    await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    const structured = await within(modal).findByTestId('delivery-confirm-structured-FASCICOLO_NO_SALE')
    // "other" first: its text is required, so the confirmation waits
    expect(within(modal).getByTestId('delivery-confirm')).toBeDisabled()
    fireEvent.click(within(within(structured).getByTestId('delivery-confirm-reason-FASCICOLO_NO_SALE-code-caa_pending')).getByRole('radio'))
    expect(within(modal).getByTestId('delivery-confirm')).toBeDisabled() // the day of the request is required
    fireEvent.change(within(structured).getByTestId('delivery-confirm-reason-FASCICOLO_NO_SALE-date'), { target: { value: daysAgo(3) } })
    await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    await waitFor(() => expect(posts()).toHaveLength(2))
    expect(posts()[1].body).toMatchObject({
      payment_mode: 'oil', tank_id: 5,
      confirmations: [{ code: 'FASCICOLO_NO_SALE', reason_code: 'caa_pending', reason_date: daysAgo(3), reason: '' }],
    })
  })

  it('offers the tank when the policy requires one and the preview refuses the oil without it (B1)', async () => {
    tankRequired = true
    const modal = await openModal()
    fireEvent.click(within(within(modal).getByTestId('delivery-payment-oil')).getByRole('radio'))
    expect(await within(modal).findByTestId('delivery-error-molenda_tank_required')).toBeInTheDocument()
    expect(within(modal).getByTestId('delivery-confirm')).toBeDisabled()
    await waitFor(() => expect(within(modal).getByTestId('delivery-tank')).toHaveTextContent('T005'))
    fireEvent.change(within(modal).getByTestId('delivery-tank'), { target: { value: '5' } })
    await waitFor(() => expect(within(modal).getByTestId('delivery-molenda-kg')).toHaveTextContent('3,78 kg'))
    expect(within(modal).queryByTestId('delivery-error-molenda_tank_required')).toBeNull()
    await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())
  })

  it('tells the refusal of the block policy and still lets the cash delivery through', async () => {
    const modal = await openModal()
    previewError = { code: 'fascicolo_no_sale', detail: 'Molenda non consentita.', kind: 'molenda', overridable: false }
    fireEvent.click(within(within(modal).getByTestId('delivery-payment-oil')).getByRole('radio'))
    expect(await within(modal).findByTestId('delivery-error-fascicolo_no_sale')).toHaveTextContent(/pagamento in denaro/)
    expect(within(modal).getByTestId('delivery-confirm')).toBeDisabled()
  })

  it('sends the real date of a late delivery with the reason of the late registration', async () => {
    const modal = await openModal()
    fireEvent.change(within(modal).getByTestId('delivery-occurred-on'), { target: { value: daysAgo(9) } })
    const lateReason = await within(modal).findByTestId('delivery-late-reason')
    await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeDisabled())
    expect(requests.some((request) => request.url.includes(`occurred_on=${daysAgo(9)}`))).toBe(true)
    fireEvent.change(lateReason, { target: { value: 'Consegna registrata in ritardo dall\'ufficio' } })
    await waitFor(() => expect(within(modal).getByTestId('delivery-confirm')).toBeEnabled())
    fireEvent.click(within(modal).getByTestId('delivery-confirm'))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toMatchObject({ payment_mode: 'cash', occurred_on: daysAgo(9), late_reason: 'Consegna registrata in ritardo dall\'ufficio' })
  })

  it('shows the rate of a molenda per quintal of olives (B7)', async () => {
    previewExtra = { molenda_mode: 'quintal', molenda_rate: '1.50' }
    const modal = await openModal()
    expect(within(modal).getByTestId('delivery-oil')).toHaveTextContent('1,50 kg per quintale di olive')
  })
})
