import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import LineDialog from '../LineDialog'

const LINES = [{ id: 1, code: 'L1', name: 'Linea 1' }, { id: 2, code: 'L2', name: 'Linea sinistra' }]
const QUEUED = { id: 12, queue_number: 8, status: 'queued', customer: { id: 22, customer_number: 'C0022' } }
const booked = (booking) => ({ ...QUEUED, booking: { id: 5, code: 'PR-5', slot_starts_at: '2026-11-13T10:00:00+01:00', ...booking } })
const radio = (subject) => within(screen.getByTestId(subject)).getByRole('radio')
const open = (ticket) => {
  const onConfirm = vi.fn()
  renderUi(<LineDialog ticket={ticket} lines={LINES} onConfirm={onConfirm} onClose={vi.fn()} />, { router: false })
  return onConfirm
}

describe('LineDialog', () => {
  it('proposes the line of the booking while that line is active', () => {
    const onConfirm = open(booked({ line_id: 2 }))
    expect(radio('queue-line-option-default')).toBeChecked()
    expect(screen.getByTestId('queue-line-option-default')).toHaveTextContent('Quella della prenotazione')
    expect(screen.queryByTestId('queue-line-booking-off')).toBeNull()
    fireEvent.click(screen.getByTestId('queue-line-confirm'))
    expect(onConfirm).toHaveBeenCalledWith(null)
  })

  it('asks the line of a partita booked on a line switched off since, as one without a booking', () => {
    const onConfirm = open(booked({ line_id: 9 }))
    expect(screen.getByTestId('queue-line-booking-off')).toHaveTextContent('La linea della prenotazione non è più attiva: scegli la linea.')
    for (const subject of ['queue-line-option-1', 'queue-line-option-2', 'queue-line-option-default']) expect(radio(subject)).not.toBeChecked()
    expect(screen.getByTestId('queue-line-option-default')).toHaveTextContent('Non indicata')
    expect(screen.getByTestId('queue-line-option-default')).not.toHaveTextContent('prenotazione')
    expect(screen.getByTestId('queue-line-confirm')).toBeDisabled()
    fireEvent.click(radio('queue-line-option-2'))
    fireEvent.click(screen.getByTestId('queue-line-confirm'))
    expect(onConfirm).toHaveBeenCalledWith(2)
  })

  it('keeps proposing the booking when the payload does not say its line', () => {
    open(booked({}))
    expect(radio('queue-line-option-default')).toBeChecked()
    expect(screen.getByTestId('queue-line-option-default')).toHaveTextContent('Quella della prenotazione')
  })

  it('chooses nothing for a partita without a booking', () => {
    open(QUEUED)
    expect(radio('queue-line-option-default')).not.toBeChecked()
    expect(screen.getByTestId('queue-line-option-default')).toHaveTextContent('Non indicata')
    expect(screen.queryByTestId('queue-line-booking-off')).toBeNull()
    expect(screen.getByTestId('queue-line-confirm')).toBeDisabled()
  })
})
