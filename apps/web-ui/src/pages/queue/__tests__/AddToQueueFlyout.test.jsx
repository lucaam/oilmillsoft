import { fireEvent, render, screen, within } from '@testing-library/react'
import UiProvider from '../../../ui/UiProvider'
import { describe, expect, it, vi } from 'vitest'

// the picker reads the customers from the API: a button that picks C0022 is enough here
vi.mock('../../../ui/CustomerPicker', () => ({
  default: ({ onChange, error, 'data-test-subj': subj }) => <><button type="button" data-test-subj={subj} onClick={() => onChange(22)}>pick</button>{error}</>,
}))

import AddToQueueFlyout from '../AddToQueueFlyout'

function renderFlyout() {
  const onEnqueueManual = vi.fn(async () => true)
  render(
    <UiProvider env="test">
      <AddToQueueFlyout suggestions={[]} onEnqueueManual={onEnqueueManual} onEnqueueSuggestion={vi.fn()} onClose={vi.fn()} />
    </UiProvider>,
  )
  fireEvent.click(screen.getByTestId('queue-add-tab-manual'))
  fireEvent.click(screen.getByTestId('queue-quick-enqueue-customer'))
  const kg = screen.getByTestId('queue-quick-enqueue-kg')
  const submit = (value) => {
    fireEvent.change(kg, { target: { value } })
    fireEvent.click(screen.getByTestId('queue-quick-enqueue-submit'))
  }
  return { onEnqueueManual, submit }
}

describe('AddToQueueFlyout manual entry', () => {
  it('never sends 0 kg for an empty or unreadable quantity', async () => {
    const { onEnqueueManual, submit } = renderFlyout()
    submit('')
    expect(await screen.findByText('Inserisci i kg di olive.')).toBeInTheDocument()
    // the field takes digits and one decimal separator only
    for (const value of ['abc', '-5', '1e3']) {
      submit(value)
      expect(screen.getByTestId('queue-quick-enqueue-kg')).toHaveValue('')
    }
    for (const value of ['0', '12,345']) {
      submit(value)
      expect(await screen.findByText(/Quantità di olive non valida/)).toBeInTheDocument()
    }
    expect(onEnqueueManual).not.toHaveBeenCalled()
  })

  it('sends a valid quantity as a decimal string, with the comma read as the decimal point', async () => {
    const { onEnqueueManual, submit } = renderFlyout()
    submit('120,5')
    await vi.waitFor(() => expect(onEnqueueManual).toHaveBeenCalledWith({ customerId: 22, kg: '120.5' }))
  })
})

const SUGGESTIONS = [
  { customer_id: 30, customer_number: 'C0030', full_name: 'Cliente C0030', weighing_ids: [201, 202], weighings_count: 2, total_kg: '512.300', group: null, due_date: '2026-11-10T00:00:00+01:00', is_overdue: true },
  { customer_id: 31, customer_number: 'C0031', masked: 'M*** R***', weighing_ids: [203], weighings_count: 1, total_kg: '90.000', group: null, due_date: null, is_overdue: false },
]
const flyout = (props) => render(
  <UiProvider env="test">
    <AddToQueueFlyout suggestions={SUGGESTIONS} onEnqueueManual={vi.fn()} onEnqueueSuggestion={vi.fn()} onRetry={vi.fn()} onClose={vi.fn()} {...props} />
  </UiProvider>,
)

describe('AddToQueueFlyout suggestions', () => {
  it('lists every suggestion with its weighings, kilos and deadline, each with its own "Accoda"', () => {
    const onEnqueueSuggestion = vi.fn()
    flyout({ onEnqueueSuggestion })
    expect(screen.getByTestId('queue-add-tab-suggestions')).toHaveTextContent('Suggerimenti (2)')
    const [first, second] = screen.getAllByTestId('queue-suggestion-card')
    expect(first).toHaveTextContent('C0030')
    expect(first).toHaveTextContent('2 pesate · 512,3 kg')
    expect(within(first).getByTestId('queue-suggestion-due')).toHaveTextContent('Scaduta il 10/11/26')
    expect(second).toHaveTextContent('M*** R***')
    expect(second).toHaveTextContent('1 pesata · 90 kg')
    expect(within(second).queryByTestId('queue-suggestion-due')).toBeNull()
    fireEvent.click(within(second).getByTestId('queue-suggestion-enqueue'))
    expect(onEnqueueSuggestion).toHaveBeenCalledWith(SUGGESTIONS[1])
  })

  it('says Accoda makes a new partita or asks which one, as every join mode of the settings does', () => {
    flyout()
    expect(screen.getByText('Accoda mette le pesate validate in una partita nuova o, se le Impostazioni lo permettono, chiede in quale partita del cliente in coda aggiungerle.'))
      .toBeInTheDocument()
    expect(screen.queryByText(/stesso giorno/)).toBeNull()
  })

  it('keeps every "Accoda" still while one is sent, and shows the refusal on its suggestion', () => {
    const onEnqueueSuggestion = vi.fn()
    flyout({ onEnqueueSuggestion, busyKey: '30:null', suggestionErrors: { '31:null': 'Le pesate sono già in coda.' } })
    const [first, second] = screen.getAllByTestId('queue-suggestion-card')
    for (const card of [first, second]) expect(within(card).getByTestId('queue-suggestion-enqueue')).toBeDisabled()
    fireEvent.click(within(second).getByTestId('queue-suggestion-enqueue'))
    expect(onEnqueueSuggestion).not.toHaveBeenCalled()
    expect(within(second).getByTestId('queue-suggestion-error')).toHaveTextContent('Le pesate sono già in coda.')
    expect(within(first).queryByTestId('queue-suggestion-error')).toBeNull()
  })

  it('says the suggestions did not load, with a retry, and never shows that as an empty list', () => {
    const onRetry = vi.fn()
    flyout({ suggestions: [], suggestionsError: new Error('down'), onRetry })
    expect(screen.getByTestId('queue-suggestions-error')).toHaveTextContent('Impossibile caricare i suggerimenti.')
    expect(screen.queryByTestId('queue-suggestions-empty')).toBeNull()
    fireEvent.click(screen.getByTestId('queue-suggestions-retry'))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('puts the retry of the suggestions inside their error, as «Riprova»', () => {
    const onRetry = vi.fn()
    flyout({ suggestions: [], suggestionsError: new Error('down'), onRetry })
    const retry = within(screen.getByTestId('queue-suggestions-error')).getByRole('button', { name: 'Riprova' })
    expect(retry).toHaveAttribute('data-test-subj', 'queue-suggestions-retry')
    fireEvent.click(retry)
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('says when there is nothing to enqueue', () => {
    flyout({ suggestions: [] })
    expect(screen.getByTestId('queue-suggestions-empty')).toHaveTextContent('Nessuna pesata validata da accodare.')
    expect(screen.queryByTestId('queue-suggestion-card')).toBeNull()
  })

  it('asks for the customer before the kilos, and shows a refused enqueue in the form', async () => {
    const onEnqueueManual = vi.fn()
    flyout({ suggestions: [], onEnqueueManual, manualError: 'Inserimento in coda non riuscito.' })
    fireEvent.click(screen.getByTestId('queue-add-tab-manual'))
    expect(screen.getByTestId('queue-quick-enqueue-error')).toHaveTextContent('Inserimento in coda non riuscito.')
    fireEvent.change(screen.getByTestId('queue-quick-enqueue-kg'), { target: { value: '100' } })
    fireEvent.click(screen.getByTestId('queue-quick-enqueue-submit'))
    expect(await screen.findByText('Seleziona un cliente da inserire in coda.')).toBeInTheDocument()
    expect(onEnqueueManual).not.toHaveBeenCalled()
  })
})
