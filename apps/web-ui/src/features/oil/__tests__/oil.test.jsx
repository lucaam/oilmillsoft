import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import OilQuantityField from '../OilQuantityField'
import OilSummary from '../OilSummary'
import { OIL_UNIT_STORAGE_KEY, loadOilSettings, readOilUnit, resetOilSettingsForTests, writeOilUnit } from '../oilSettings'
import { bothUnits, yieldPercent } from '../oilYield'

// F1 (fase-2-funzioni-competitor.md): oil in kg or litres, the other unit and the yield % in
// the help text, the summary "52,40 L · 48,00 kg · resa 14,39 %" and the low-yield badge.
const ticket = { id: 7, olives_kg: '333.50', status: 'completed' }
const batch = { id: 41, oil_liters: '52.40', oil_kg: '48.00', oil_density_kg_per_l: '0.9160', oil_measured_unit: 'l', yield_percent: '14.39', oil_yield_l_per_kg: '0.157' }
const wrap = (node) => render(<EuiProvider colorMode="light">{node}</EuiProvider>)

let settings
let requests
beforeEach(() => {
  resetOilSettingsForTests()
  window.localStorage.clear()
  settings = { oil_density_kg_per_l: '0.9160', expected_yield_percent: null }
  requests = 0
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (String(url).includes('/app-settings/')) requests += 1
    return { ok: true, status: 200, headers: new Headers(), json: async () => settings }
  }))
})

afterEach(() => {
  resetOilSettingsForTests()
})

describe('conversions (display only)', () => {
  it('gives the other unit with the density and the yield on the olives', () => {
    expect(bothUnits('52.4', 'l', 0.916)).toEqual({ kg: 48, liters: 52.4 })
    expect(bothUnits('48', 'kg', 0.916)).toEqual({ kg: 48, liters: 52.4 })
    expect(bothUnits('', 'kg', 0.916)).toBeNull()
    expect(bothUnits('-1', 'l', 0.916)).toBeNull()
    expect(yieldPercent(48, '333.50')).toBe(14.39)
    expect(yieldPercent(48, '0.00')).toBeNull()
  })

  it('remembers the unit on this device, litres by default', () => {
    expect(readOilUnit()).toBe('l')
    writeOilUnit('kg')
    expect(window.localStorage.getItem(OIL_UNIT_STORAGE_KEY)).toBe('kg')
    expect(readOilUnit()).toBe('kg')
    writeOilUnit('gallons')
    expect(readOilUnit()).toBe('kg')
  })

  it('reads the settings once for every field of the page', async () => {
    await Promise.all([loadOilSettings(), loadOilSettings(), loadOilSettings()])
    expect(requests).toBe(1)
  })
})

describe('OilQuantityField', () => {
  it('in litres: the field queue-batch-liters, the kilos and the yield % in the help text', async () => {
    wrap(<OilQuantityField ticket={ticket} batch={null} value="52.4" unit="l" onChange={() => {}} />)
    const field = screen.getByTestId('queue-batch-liters')
    expect(field).toHaveDisplayValue('52.4')
    expect(field).toHaveAttribute('step', '0.01')
    expect(field).toHaveAttribute('inputmode', 'decimal')
    expect(screen.getByLabelText('Litri di olio')).toBe(field)
    await waitFor(() => expect(screen.getByTestId('oil-help')).toHaveTextContent('pari a 48,00 kg · resa 14,39 %'))
  })

  it('in kilos: the field queue-batch-kg, the litres with the configured density', async () => {
    settings = { oil_density_kg_per_l: '0.9200' }
    wrap(<OilQuantityField ticket={ticket} batch={null} value="48" unit="kg" onChange={() => {}} />)
    expect(screen.getByTestId('queue-batch-kg')).toHaveDisplayValue('48')
    expect(screen.queryByTestId('queue-batch-liters')).toBeNull()
    await waitFor(() => expect(screen.getByTestId('oil-help')).toHaveTextContent('pari a 52,17 L · resa 14,39 %'))
  })

  it('uses the density the tablet now receives with the public fields: no estimate', async () => {
    settings = { mill_name: 'Frantoio', oil_density_kg_per_l: '0.9200', expected_yield_percent: '16.00' }
    wrap(<OilQuantityField ticket={ticket} batch={null} value="46" unit="kg" onChange={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('oil-help')).toHaveTextContent('pari a 50,00 L'))
    expect(screen.getByTestId('oil-help')).not.toHaveTextContent('circa')
  })

  it('says the density is an estimate when the role cannot read the settings (an older backend)', async () => {
    settings = { mill_name: 'Frantoio' } // the public fields only
    wrap(<OilQuantityField ticket={ticket} batch={null} value="48" unit="kg" onChange={() => {}} />)
    await waitFor(() => expect(requests).toBe(1))
    expect(screen.getByTestId('oil-help')).toHaveTextContent('circa 52,40 L (densità 0,9160 kg/L) · resa 14,39 %')
  })

  it('switches the unit keeping the number, and remembers it', () => {
    const onChange = vi.fn()
    wrap(<OilQuantityField ticket={ticket} batch={null} value="48" unit="l" onChange={onChange} />)
    fireEvent.click(screen.getByTestId('oil-unit-kg'))
    expect(onChange).toHaveBeenCalledWith({ value: '48', unit: 'kg' })
    expect(readOilUnit()).toBe('kg')
  })

  it('reports what is typed in its unit and hands Enter and Escape to the caller', () => {
    const onChange = vi.fn()
    const onSubmit = vi.fn()
    const onCancel = vi.fn()
    wrap(<OilQuantityField ticket={ticket} batch={batch} value="" unit="kg" onChange={onChange} onSubmit={onSubmit} onCancel={onCancel} />)
    const field = screen.getByTestId('queue-batch-kg')
    fireEvent.change(field, { target: { value: '41.25' } })
    expect(onChange).toHaveBeenCalledWith({ value: '41.25', unit: 'kg' })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('shows the error, takes the focus only when asked', () => {
    const { unmount } = wrap(<OilQuantityField ticket={ticket} batch={batch} value="" unit="l" onChange={() => {}} isInvalid error="Inserisci i litri da salvare." autoFocus />)
    expect(screen.getByText('Inserisci i litri da salvare.')).toBeInTheDocument()
    expect(screen.getByTestId('queue-batch-liters')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByTestId('queue-batch-liters')).toHaveFocus()
    unmount()
    wrap(<OilQuantityField ticket={ticket} batch={batch} value="" unit="l" onChange={() => {}} />)
    expect(screen.getByTestId('queue-batch-liters')).not.toHaveFocus()
  })
})

describe('OilSummary', () => {
  it('shows litres, kilos and the yield %, with the litres per kg under them', async () => {
    wrap(<OilSummary ticket={ticket} batch={batch} />)
    expect(screen.getByTestId('oil-summary')).toHaveTextContent('52,40 L · 48,00 kg · resa 14,39 %')
    expect(screen.getByText('Resa: 0,157 L/kg')).toBeInTheDocument()
    await act(async () => { await loadOilSettings() })
    expect(screen.queryByTestId('oil-yield-below')).toBeNull() // no expected yield configured
  })

  it('warns when the yield is below the expected one', async () => {
    settings = { oil_density_kg_per_l: '0.9160', expected_yield_percent: '16.00' }
    wrap(<OilSummary ticket={ticket} batch={batch} />)
    expect(await screen.findByTestId('oil-yield-below')).toHaveTextContent("Resa sotto l'attesa (16,00 %)")
  })

  it('warns on the tablet too, with the expected yield it receives with the public fields', async () => {
    settings = { mill_name: 'Frantoio', oil_density_kg_per_l: '0.9160', expected_yield_percent: '15.5' }
    wrap(<OilSummary ticket={ticket} batch={batch} />)
    expect(await screen.findByTestId('oil-yield-below')).toHaveTextContent("Resa sotto l'attesa (15,50 %)")
  })

  it('says when no oil was recorded, and shows nothing without a batch', () => {
    const { container, rerender } = wrap(<OilSummary ticket={ticket} batch={{ id: 41, oil_liters: '0.00', oil_kg: null }} />)
    expect(screen.getByTestId('oil-not-recorded')).toHaveTextContent('Olio non registrato')
    rerender(<EuiProvider colorMode="light"><OilSummary ticket={ticket} batch={null} /></EuiProvider>)
    expect(container).toBeEmptyDOMElement()
  })

  it('computes the yield from the kilos when the server sent none', () => {
    wrap(<OilSummary ticket={ticket} batch={{ ...batch, yield_percent: null }} />)
    expect(screen.getByTestId('oil-summary')).toHaveTextContent('resa 14,39 %')
  })
})
