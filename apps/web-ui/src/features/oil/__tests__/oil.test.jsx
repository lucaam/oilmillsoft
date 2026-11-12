import { fireEvent, render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import OilQuantityField from '../OilQuantityField'
import OilSummary from '../OilSummary'

// WP0: the slots render the queue card's liters editor and summary exactly as before Phase 2
// (WP-OLIO adds kg, density and yield %).
const ticket = { id: 7, olives_kg: '333.50', status: 'completed' }
const batch = { id: 41, oil_liters: '52.40', oil_yield_l_per_kg: '0.157' }
const wrap = (node) => render(<EuiProvider colorMode="light">{node}</EuiProvider>)

describe('OilQuantityField (WP0)', () => {
  it('is the liters field of the card, with the yield of what is being typed', () => {
    wrap(<OilQuantityField ticket={ticket} batch={batch} value="66.7" unit="l" onChange={() => {}} />)
    const field = screen.getByTestId('queue-batch-liters')
    expect(field).toHaveValue(66.7)
    expect(field).toHaveAttribute('step', '0.01')
    expect(screen.getByLabelText('Litri di olio')).toBe(field)
    expect(screen.getByText('L')).toBeInTheDocument()
    expect(screen.getByText('Resa: 0,200 L/kg')).toBeInTheDocument() // 66.7 / 333.5
  })

  it('reports the typed value in liters and hands Enter and Escape to the card', () => {
    const onChange = vi.fn()
    const onSubmit = vi.fn()
    const onCancel = vi.fn()
    wrap(<OilQuantityField ticket={ticket} batch={batch} value="" unit="l" onChange={onChange} onSubmit={onSubmit} onCancel={onCancel} />)
    const field = screen.getByTestId('queue-batch-liters')
    fireEvent.change(field, { target: { value: '41.25' } })
    expect(onChange).toHaveBeenCalledWith({ value: '41.25', unit: 'l' })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('shows the error and the card controls after the unit, and takes the focus when asked', () => {
    wrap(
      <OilQuantityField ticket={ticket} batch={batch} value="" onChange={() => {}} isInvalid error="Inserisci i litri da salvare." autoFocus append={[<button key="save" type="button" data-test-subj="queue-batch-save">ok</button>]} />,
    )
    expect(screen.getByText('Inserisci i litri da salvare.')).toBeInTheDocument()
    expect(screen.getByTestId('queue-batch-liters')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByTestId('queue-batch-save')).toBeInTheDocument()
    expect(screen.getByTestId('queue-batch-liters')).toHaveFocus()
  })

  it('leaves the focus alone otherwise (every card used to grab it)', () => {
    wrap(<OilQuantityField ticket={ticket} batch={batch} value="" onChange={() => {}} />)
    expect(screen.getByTestId('queue-batch-liters')).not.toHaveFocus()
  })
})

describe('OilSummary (WP0)', () => {
  it('shows the recorded liters and the yield', () => {
    wrap(<OilSummary ticket={ticket} batch={batch} />)
    expect(screen.getByText('52,4 L')).toBeInTheDocument()
    expect(screen.getByText(/Resa: 0,157 L\/kg/)).toBeInTheDocument()
  })

  it('falls back to the stored yield without olives, and shows nothing without a batch', () => {
    const { container, rerender } = wrap(<OilSummary ticket={{ ...ticket, olives_kg: '0.00' }} batch={{ ...batch, oil_yield_l_per_kg: '0.150' }} />)
    expect(screen.getByText(/Resa: 0,150 L\/kg/)).toBeInTheDocument()
    rerender(<EuiProvider colorMode="light"><OilSummary ticket={ticket} batch={null} /></EuiProvider>)
    expect(container).toBeEmptyDOMElement()
  })
})
