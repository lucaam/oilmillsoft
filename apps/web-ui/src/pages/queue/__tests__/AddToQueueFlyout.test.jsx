import { fireEvent, render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'

// the picker reads the customers from the API: a button that picks C0022 is enough here
vi.mock('../../../components/CustomerComboBox', () => ({
  default: ({ onChange, 'data-test-subj': subj }) => <button type="button" data-test-subj={subj} onClick={() => onChange('22')}>pick</button>,
}))

import AddToQueueFlyout from '../AddToQueueFlyout'

function renderFlyout() {
  const onEnqueueManual = vi.fn(async () => true)
  render(
    <EuiProvider colorMode="light">
      <AddToQueueFlyout suggestions={[]} onEnqueueManual={onEnqueueManual} onEnqueueSuggestion={vi.fn()} onClose={vi.fn()} />
    </EuiProvider>,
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
    for (const value of ['abc', '0', '-5', '12,345', '1e3']) {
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
