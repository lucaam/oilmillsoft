import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import UiProvider from '../../../ui/UiProvider'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', async () => {
  const { addToast } = await import('../../../test/toasts')
  return { useNotificationContext: () => ({ addToast }) }
})
vi.mock('../../../features/credits/usePickupGuard', () => ({ default: () => ({ beforePickup: async () => ({ proceed: true }), afterPickup: () => {}, element: null }) }))
vi.mock('../../../features/compliance/useMillingStartGuard', () => ({ default: () => ({ beforeStart: async () => ({ proceed: true }), onStartRefused: async () => ({ retry: false }), element: null }) }))
// The ADM-2 slot as a marker that records its props and reports a T0B choice on a click.
const { fieldProps } = vi.hoisted(() => ({ fieldProps: [] }))
vi.mock('../../../features/stock/MillingDestinationField', () => ({
  default: (props) => {
    fieldProps.push(props)
    return (
      <div data-test-subj="slot-destination-field" data-ticket={props.ticket?.id} data-value={JSON.stringify(props.value)}>
        <button type="button" data-test-subj="slot-destination-t0b" onClick={() => props.onChange({ destination: 't0b', tank_id: 3 })}>T0B</button>
        {props.isInvalid && <span data-test-subj="slot-destination-error">{props.error}</span>}
      </div>
    )
  },
}))

import AdvanceDialog from '../AdvanceDialog'
import QueuePage from '../../QueuePage'
import { ConnectivityProvider } from '../../../offline/ConnectivityProvider'
import { resetOilSettingsForTests } from '../../../features/oil/oilSettings'
import { clearToasts } from '../../../test/toasts'

const customer = (number) => ({ id: Number(number.slice(1)), customer_number: number, full_name: `Cliente ${number}`, email: '', mobile: '' })
const ticket = (id, number, status, code, extra = {}) => ({
  id, queue_number: number, position: number, status, olives_kg: '275.00', customer: customer(code), batch: null, weighings: [], ...extra,
})
const MILLING = ticket(13, 9, 'milling', 'C0023', { batch: { id: 33, version: 1, oil_liters: null, sian_mode: '', storage_tank: null, started_at: '2026-11-19T08:00:00+01:00' } })
const QUEUED = ticket(12, 8, 'queued', 'C0022')
const QUEUED_2 = ticket(15, 10, 'queued', 'C0025')
const office = { id: 4, role: 'office', username: 'e2e.office' }
const wrap = (node) => render(<UiProvider env="test">{node}</UiProvider>)

beforeEach(() => {
  fieldProps.length = 0
  clearToasts()
  resetOilSettingsForTests()
  window.localStorage.clear()
})
afterEach(() => vi.unstubAllGlobals())

describe('AdvanceDialog', () => {
  it('asks the destination of the partita it completes and hands it to onConfirm with the oil', () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({}) })))
    const onConfirm = vi.fn()
    wrap(<AdvanceDialog preview={{ completed: MILLING, started: [QUEUED] }} user={office} onConfirm={onConfirm} onClose={vi.fn()} />)
    const field = screen.getByTestId('slot-destination-field')
    expect(field).toHaveAttribute('data-ticket', '13')
    expect(fieldProps.at(-1).user).toBe(office)
    fireEvent.click(screen.getByTestId('slot-destination-t0b'))
    fireEvent.change(screen.getByTestId('queue-batch-liters'), { target: { value: '41.25' } })
    fireEvent.click(screen.getByTestId('queue-advance-confirm'))
    expect(onConfirm).toHaveBeenCalledWith({ value: '41.25', unit: 'l' }, { destination: 't0b', tank_id: 3 }, null)
  })

  it('has no destination when nothing completes, and sends none', () => {
    const onConfirm = vi.fn()
    wrap(<AdvanceDialog preview={{ completed: null, started: [QUEUED] }} user={office} onConfirm={onConfirm} onClose={vi.fn()} />)
    expect(screen.queryByTestId('slot-destination-field')).toBeNull()
    fireEvent.click(screen.getByTestId('queue-advance-confirm'))
    expect(onConfirm).toHaveBeenCalledWith(null, { destination: null, tank_id: null }, null)
  })

  it("shows a refusal about the destination on the field, not in the dialog's callout", () => {
    wrap(<AdvanceDialog preview={{ completed: MILLING, started: [] }} user={office} destinationError="La botte non ha posto." onConfirm={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByTestId('slot-destination-error')).toHaveTextContent('La botte non ha posto.')
    expect(screen.queryByTestId('queue-advance-error')).toBeNull()
  })

  it('tells what was done and why some partite did not start, with only "Chiudi"', () => {
    const onClose = vi.fn()
    const result = {
      completed_id: 13,
      completed_queue_number: 9,
      started_queue_numbers: [10],
      skipped: [{ ticket_id: 12, code: 'fascicolo_required' }, { ticket_id: 77, code: 'stale_status' }, { ticket_id: 78, code: 'unknown_reason' }],
    }
    wrap(<AdvanceDialog preview={{ completed: MILLING, started: [QUEUED, QUEUED_2] }} user={office} result={result} onConfirm={vi.fn()} onClose={onClose} />)
    expect(screen.getByTestId('queue-advance-result')).toHaveTextContent('Completata #9, avviate #10.')
    const skipped = screen.getByTestId('queue-advance-skipped')
    // the partita of the preview by number and customer; an unknown one by id. A known stable
    // code (ADM-1's fascicolo_required, the queue's stale_status): its translation
    expect(within(skipped).getByTestId('queue-advance-skipped-12')).toHaveTextContent('#8 (C0022): Fascicolo richiesto prima della molitura.')
    expect(within(skipped).getByTestId('queue-advance-skipped-12')).not.toHaveTextContent('fascicolo_required')
    expect(within(skipped).getByTestId('queue-advance-skipped-77')).toHaveTextContent('Partita 77:')
    expect(within(skipped).getByTestId('queue-advance-skipped-77')).not.toHaveTextContent('stale_status')
    expect(within(skipped).getByTestId('queue-advance-skipped-78')).toHaveTextContent('Partita 78: unknown_reason')
    expect(screen.queryByTestId('queue-advance-confirm')).toBeNull()
    expect(screen.queryByTestId('slot-destination-field')).toBeNull()
    expect(screen.queryByTestId('queue-advance-warnings')).toBeNull()
    fireEvent.click(screen.getByTestId('queue-advance-close'))
    expect(onClose).toHaveBeenCalled()
  })

  it('tells the warnings of the answer with their partita, also an unknown code', () => {
    const result = {
      completed_id: 13,
      completed_queue_number: 9,
      started_queue_numbers: [8],
      skipped: [],
      warnings: [{ ticket_id: 13, code: 'tank_multiple_owners', severity: 'info', tank_id: 3, count: 2 }, { ticket_id: 12, code: 'NEW_RULE', severity: 'info' }],
    }
    wrap(<AdvanceDialog preview={{ completed: MILLING, started: [QUEUED] }} user={office} result={result} onConfirm={vi.fn()} onClose={vi.fn()} />)
    expect(screen.queryByTestId('queue-advance-skipped')).toBeNull()
    const warnings = screen.getByTestId('queue-advance-warnings')
    expect(within(warnings).getByTestId('queue-advance-warning-13-tank_multiple_owners')).toHaveTextContent('#9 (C0023): La botte contiene olio di più proprietari.')
    expect(within(warnings).getByTestId('queue-advance-warning-12-NEW_RULE')).toHaveTextContent('#8 (C0022): Avviso (NEW_RULE)')
  })

  describe('with more than one active line', () => {
    const LINES = [{ id: 1, code: 'L1', name: 'Linea 1' }, { id: 2, code: 'L2', name: 'Linea sinistra' }]
    const ON_L1 = { ...MILLING, batch: { ...MILLING.batch, line: { id: 1, code: 'L1', name: 'Linea 1' } } }
    const radio = (subject) => within(screen.getByTestId(subject)).getByRole('radio')

    it('asks the line before it advances, and hands the chosen one to onConfirm', () => {
      const onConfirm = vi.fn()
      wrap(<AdvanceDialog preview={{ completed: MILLING, started: [QUEUED] }} lines={LINES} user={office} onConfirm={onConfirm} onClose={vi.fn()} />)
      expect(screen.getByTestId('queue-advance-line-option-2')).toHaveTextContent('L2 · Linea sinistra')
      // the completed milling has no line: the chosen one goes on it and on the partita started
      expect(screen.getByTestId('queue-advance-line')).not.toHaveTextContent('liberata')
      expect(screen.getByTestId('queue-advance-confirm')).toBeDisabled()
      fireEvent.click(radio('queue-advance-line-option-2'))
      fireEvent.click(screen.getByTestId('queue-advance-confirm'))
      expect(onConfirm).toHaveBeenCalledWith(null, { destination: null, tank_id: null }, 2)
    })

    it('asks the line for a completed milling without one, even when nothing starts', () => {
      const onConfirm = vi.fn()
      wrap(<AdvanceDialog preview={{ completed: MILLING, started: [] }} lines={LINES} user={office} onConfirm={onConfirm} onClose={vi.fn()} />)
      expect(screen.getByTestId('queue-advance-line')).toBeInTheDocument()
      expect(screen.getByTestId('queue-advance-confirm')).toBeDisabled()
      fireEvent.click(radio('queue-advance-line-option-2'))
      fireEvent.click(screen.getByTestId('queue-advance-confirm'))
      expect(onConfirm).toHaveBeenCalledWith(null, { destination: null, tank_id: null }, 2)
    })

    it('sends no line when the operator leaves it unstated', () => {
      const onConfirm = vi.fn()
      wrap(<AdvanceDialog preview={{ completed: null, started: [QUEUED] }} lines={LINES} user={office} onConfirm={onConfirm} onClose={vi.fn()} />)
      expect(screen.getByTestId('queue-advance-line-option-default')).toHaveTextContent('Non indicata: nessuna linea registrata')
      fireEvent.click(radio('queue-advance-line-option-default'))
      fireEvent.click(screen.getByTestId('queue-advance-confirm'))
      expect(onConfirm).toHaveBeenCalledWith(null, { destination: null, tank_id: null }, null)
    })

    it('says the booked partite keep their line, the first other one takes the line freed if still free, the chosen one the rest', () => {
      wrap(<AdvanceDialog preview={{ completed: ON_L1, started: [QUEUED, QUEUED_2] }} lines={LINES} user={office} onConfirm={vi.fn()} onClose={vi.fn()} />)
      expect(screen.getByTestId('queue-advance-line')).toHaveTextContent('Le partite prenotate restano sulla linea della prenotazione, se è attiva; la linea liberata, L1, '
        + 'va alla prima delle altre se è ancora libera, le successive su quella scelta.')
    })

    it('says the line goes to the completed milling when no partita without a booking starts', () => {
      const BOOKED = { ...QUEUED, booking: { id: 3, code: 'PR-3', slot_starts_at: '2026-11-19T10:00:00+01:00' } }
      for (const started of [[], [BOOKED]]) {
        const { unmount } = wrap(<AdvanceDialog preview={{ completed: MILLING, started }} lines={LINES} user={office} onConfirm={vi.fn()} onClose={vi.fn()} />)
        expect(screen.getByTestId('queue-advance-line')).toHaveTextContent('La linea va alla molitura completata.')
        unmount()
      }
      wrap(<AdvanceDialog preview={{ completed: MILLING, started: [QUEUED] }} lines={LINES} user={office} onConfirm={vi.fn()} onClose={vi.fn()} />)
      expect(screen.getByTestId('queue-advance-line')).not.toHaveTextContent('molitura completata')
    })

    it('asks the line only where it may decide one: booked partite keep their booking\'s line, a line freed meets them', () => {
      const booked = (item, id) => ({ ...item, booking: { id, code: `PR-${id}`, slot_starts_at: '2026-11-19T10:00:00+01:00' } })
      const asked = (preview) => {
        const { unmount } = wrap(<AdvanceDialog preview={preview} lines={LINES} user={office} onConfirm={vi.fn()} onClose={vi.fn()} />)
        const shown = Boolean(screen.queryByTestId('queue-advance-line'))
        unmount()
        return shown
      }
      // booked only, and no line freed
      expect(asked({ completed: null, started: [booked(QUEUED, 3)] })).toBe(false)
      // booked on an active line keeps it; on a line switched off since, it mills as without a booking
      const onLine = (item, id, lineId) => ({ ...booked(item, id), booking: { ...booked(item, id).booking, line_id: lineId } })
      expect(asked({ completed: null, started: [onLine(QUEUED, 3, 1)] })).toBe(false)
      expect(asked({ completed: null, started: [onLine(QUEUED, 3, 9)] })).toBe(true)
      // a line freed and a booked partita: the server may skip one the preview counts and start a
      // later one on the chosen line, so the dialog asks
      expect(asked({ completed: ON_L1, started: [booked(QUEUED, 3), booked(QUEUED_2, 4)] })).toBe(true)
      expect(asked({ completed: ON_L1, started: [QUEUED, booked(QUEUED_2, 4)] })).toBe(true)
      // one partita without a booking takes the line freed: nothing to ask
      expect(asked({ completed: ON_L1, started: [QUEUED] })).toBe(false)
      // a booked one before it may be on the line freed: the other then takes the chosen one
      expect(asked({ completed: ON_L1, started: [booked(QUEUED, 3), QUEUED_2] })).toBe(true)
      expect(asked({ completed: null, started: [booked(QUEUED, 3), QUEUED_2] })).toBe(true)
    })

    it('asks the line when only booked partite start and one is booked on a line switched off since', () => {
      const onLine = (item, id, lineId) => ({ ...item, booking: { id, code: `PR-${id}`, slot_starts_at: '2026-11-19T10:00:00+01:00', line_id: lineId } })
      const { unmount } = wrap(<AdvanceDialog preview={{ completed: null, started: [onLine(QUEUED, 3, 1), onLine(QUEUED_2, 4, 2)] }} lines={LINES} user={office} onConfirm={vi.fn()} onClose={vi.fn()} />)
      expect(screen.queryByTestId('queue-advance-line')).toBeNull()
      unmount()
      const onConfirm = vi.fn()
      wrap(<AdvanceDialog preview={{ completed: null, started: [onLine(QUEUED, 3, 1), onLine(QUEUED_2, 4, 9)] }} lines={LINES} user={office} onConfirm={onConfirm} onClose={vi.fn()} />)
      expect(screen.getByTestId('queue-advance-line')).toBeInTheDocument()
      expect(screen.getByTestId('queue-advance-confirm')).toBeDisabled()
      fireEvent.click(radio('queue-advance-line-option-2'))
      fireEvent.click(screen.getByTestId('queue-advance-confirm'))
      expect(onConfirm).toHaveBeenCalledWith(null, { destination: null, tank_id: null }, 2)
    })

    it('does not ask when the line decides nothing: one partita takes the line freed, or one line only', () => {
      const onConfirm = vi.fn()
      const { unmount } = wrap(<AdvanceDialog preview={{ completed: ON_L1, started: [QUEUED] }} lines={LINES} user={office} onConfirm={onConfirm} onClose={vi.fn()} />)
      expect(screen.queryByTestId('queue-advance-line')).toBeNull()
      fireEvent.click(screen.getByTestId('queue-advance-confirm'))
      expect(onConfirm).toHaveBeenLastCalledWith(null, { destination: null, tank_id: null }, null)
      unmount()
      wrap(<AdvanceDialog preview={{ completed: MILLING, started: [QUEUED] }} lines={LINES.slice(0, 1)} user={office} onConfirm={onConfirm} onClose={vi.fn()} />)
      expect(screen.queryByTestId('queue-advance-line')).toBeNull()
      fireEvent.click(screen.getByTestId('queue-advance-confirm'))
      expect(onConfirm).toHaveBeenLastCalledWith(null, { destination: null, tank_id: null }, null)
    })

    it('asks the line when the capacity is unknown, whatever the completed milling frees', () => {
      wrap(<AdvanceDialog preview={{ completed: ON_L1, started: [], startsUnknown: true }} lines={LINES} user={office} onConfirm={vi.fn()} onClose={vi.fn()} />)
      expect(screen.getByTestId('queue-advance-line')).toHaveTextContent('liberata, L1')
    })

    it('shows a refusal of the line on its field', () => {
      wrap(<AdvanceDialog preview={{ completed: null, started: [QUEUED] }} lines={LINES} lineError="La linea scelta non esiste o non è più attiva: scegline un'altra." user={office} onConfirm={vi.fn()} onClose={vi.fn()} />)
      expect(screen.getByTestId('queue-advance-line')).toHaveTextContent("La linea scelta non esiste o non è più attiva: scegline un'altra.")
      expect(screen.queryByTestId('queue-advance-error')).toBeNull()
    })
  })

  it('tells the yield warning of the completed partita with its yield and bound, as the completion does', () => {
    const result = {
      completed_id: 13,
      completed_queue_number: 9,
      started_queue_numbers: [],
      skipped: [{ ticket_id: 12, code: 'fascicolo_required' }],
      warnings: [{ ticket_id: 13, code: 'yield_out_of_range', yield_percent: '24.10', min_percent: '10.00', max_percent: '22.00' }],
    }
    wrap(<AdvanceDialog preview={{ completed: MILLING, started: [QUEUED] }} user={office} result={result} onConfirm={vi.fn()} onClose={vi.fn()} />)
    const row = within(screen.getByTestId('queue-advance-warnings')).getByTestId('queue-advance-warning-13-yield_out_of_range')
    expect(row).toHaveTextContent("#9 (C0023): Resa 24,10 %, sopra la massima prevista (22,00 %): controlla l'olio registrato.")
    expect(row).not.toHaveTextContent('yield_out_of_range')
  })
})

// --- QueuePage: confirmAdvance with the destination and the skipped partite ---
const TRANSITIONS = { queued: ['milling'], milling: ['queued', 'completed'], completed: ['milling', 'collected'], collected: ['completed'] }
const reply = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
let advanceRequests
let advanceAnswers
let activeLines = []

function stubQueue() {
  advanceRequests = []
  vi.stubGlobal('fetch', vi.fn(async (input, options = {}) => {
    const url = String(input)
    if (url.includes('/advance-queue/')) {
      advanceRequests.push(JSON.parse(options.body))
      return advanceAnswers.shift() ?? reply({ completed_id: 13, completed_queue_number: 9, started_queue_numbers: [8], started_ids: [12] })
    }
    if (url.includes('scope=active')) return reply([{ ...MILLING, allowed_transitions: TRANSITIONS.milling }, { ...QUEUED, allowed_transitions: TRANSITIONS.queued }])
    if (url.includes('scope=archived')) return reply([])
    if (url.includes('/suggestions/')) return reply([])
    if (url.includes('/transitions/')) return reply({ transitions: TRANSITIONS, removable: ['queued'] })
    if (url.includes('/operations/insights/')) return reply({ kpis: {}, queue_snapshot: { milling_capacity: 1, free_milling_slots: 0 }, predictions: [] })
    if (url.includes('/app-settings/')) return reply({ oil_density_kg_per_l: '0.9160' })
    if (url.includes('/processing-lines/?active=true')) return reply(activeLines)
    if (url.includes('/auth/state/')) return reply({ authenticated: true, user: office })
    return reply({})
  }))
}

async function openAdvance() {
  render(
    <UiProvider env="test">
      <ConnectivityProvider user={office}>
        <QueuePage user={office} />
      </ConnectivityProvider>
    </UiProvider>,
  )
  await screen.findAllByTestId('queue-ticket-card')
  await waitFor(() => expect(screen.getByTestId('queue-advance')).toBeEnabled())
  fireEvent.click(screen.getByTestId('queue-advance'))
  return screen.findByTestId('queue-advance-dialog')
}

describe('QueuePage "Avanza…" with the destination', () => {
  it('sends the destination of the partita it completes in the advance body', async () => {
    advanceAnswers = []
    stubQueue()
    const dialog = await openAdvance()
    fireEvent.click(within(dialog).getByTestId('slot-destination-t0b'))
    fireEvent.click(within(dialog).getByTestId('queue-advance-confirm'))
    await waitFor(() => expect(advanceRequests).toHaveLength(1))
    expect(advanceRequests[0]).toEqual({ expected_completed_id: 13, destination: 't0b', tank_id: 3 })
    await waitFor(() => expect(screen.queryByTestId('queue-advance-dialog')).toBeNull())
  })

  it('shows a refusal about the tank on the destination field and keeps the dialog open', async () => {
    advanceAnswers = [reply({ code: 'tank_mixed_origin', detail: "La botte contiene olio di un'altra provenienza." }, 409)]
    stubQueue()
    const dialog = await openAdvance()
    fireEvent.click(within(dialog).getByTestId('slot-destination-t0b'))
    fireEvent.click(within(dialog).getByTestId('queue-advance-confirm'))
    // the stock's own text of the code, in the language of the page
    expect(await within(dialog).findByTestId('slot-destination-error')).toHaveTextContent('La botte contiene olio di provenienza diversa (BIO, DOP/IGP)')
    expect(within(dialog).queryByTestId('queue-advance-error')).toBeNull()
  })

  it('sends the line chosen with the advance, and shows a refusal of the line (400 invalid_processing_line) on its field', async () => {
    activeLines = [{ id: 1, code: 'L1', name: 'Linea 1' }, { id: 2, code: 'L2', name: 'Linea sinistra' }]
    advanceAnswers = [reply({ detail: 'La linea indicata non esiste o non è attiva.', code: 'invalid_processing_line', field: 'line_id' }, 400)]
    try {
      stubQueue()
      const dialog = await openAdvance()
      const option = await within(dialog).findByTestId('queue-advance-line-option-2')
      fireEvent.click(within(option).getByRole('radio'))
      fireEvent.click(within(dialog).getByTestId('queue-advance-confirm'))
      await waitFor(() => expect(advanceRequests).toHaveLength(1))
      expect(advanceRequests[0]).toEqual({ expected_completed_id: 13, line_id: 2 })
      expect(await within(dialog).findByText("La linea scelta non esiste o non è più attiva: scegline un'altra.")).toBeInTheDocument()
      expect(within(dialog).queryByTestId('queue-advance-error')).toBeNull()
      // the refused line can no longer be picked, and the confirm waits for another choice
      expect(within(within(dialog).getByTestId('queue-advance-line-option-2')).getByRole('radio')).toBeDisabled()
      expect(within(dialog).getByTestId('queue-advance-confirm')).toBeDisabled()
      // the operator picks another line: the error goes, the next request carries it
      fireEvent.click(within(within(dialog).getByTestId('queue-advance-line-option-1')).getByRole('radio'))
      expect(within(dialog).queryByText("La linea scelta non esiste o non è più attiva: scegline un'altra.")).toBeNull()
      fireEvent.click(within(dialog).getByTestId('queue-advance-confirm'))
      await waitFor(() => expect(advanceRequests).toHaveLength(2))
      expect(advanceRequests[1]).toEqual({ expected_completed_id: 13, line_id: 1 })
      await waitFor(() => expect(screen.queryByTestId('queue-advance-dialog')).toBeNull())
    } finally {
      activeLines = []
    }
  })

  it('leaves a refusal of an item line (400 invalid_line) to the dialog\'s error, never on the milling line', async () => {
    activeLines = [{ id: 1, code: 'L1', name: 'Linea 1' }, { id: 2, code: 'L2', name: 'Linea sinistra' }]
    advanceAnswers = [reply({ detail: 'La riga 1 non è valida.', code: 'invalid_line', line: 1 }, 400)]
    try {
      stubQueue()
      const dialog = await openAdvance()
      const option = await within(dialog).findByTestId('queue-advance-line-option-2')
      fireEvent.click(within(option).getByRole('radio'))
      fireEvent.click(within(dialog).getByTestId('queue-advance-confirm'))
      expect(await within(dialog).findByTestId('queue-advance-error')).toHaveTextContent('Riga non valida.')
      expect(within(dialog).queryByText("La linea scelta non esiste o non è più attiva: scegline un'altra.")).toBeNull()
      // the line chosen stays a choice
      expect(within(within(dialog).getByTestId('queue-advance-line-option-2')).getByRole('radio')).not.toBeDisabled()
      expect(within(dialog).getByTestId('queue-advance-confirm')).not.toBeDisabled()
    } finally {
      activeLines = []
    }
  })

  it('keeps the dialog open with the partite the guard left queued', async () => {
    advanceAnswers = [reply({ completed_id: 13, completed_queue_number: 9, started_queue_numbers: [], started_ids: [], skipped: [{ ticket_id: 12, code: 'fascicolo_required' }] })]
    stubQueue()
    const dialog = await openAdvance()
    fireEvent.click(within(dialog).getByTestId('queue-advance-confirm'))
    const skipped = await screen.findByTestId('queue-advance-skipped')
    expect(within(skipped).getByTestId('queue-advance-skipped-12')).toHaveTextContent('#8 (C0022)')
    expect(screen.getByTestId('queue-advance-result')).toHaveTextContent('Completata #9.')
    expect(advanceRequests[0]).toEqual({ expected_completed_id: 13 }) // no choice: the server decides
    fireEvent.click(screen.getByTestId('queue-advance-close'))
    await waitFor(() => expect(screen.queryByTestId('queue-advance-dialog')).toBeNull())
  })
})
