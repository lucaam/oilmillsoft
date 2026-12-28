import { useState } from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../test/renderUi'
import CustomerPicker from '../CustomerPicker'

const json = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })
const ROSSI = { id: 7, customer_number: 'C0007', full_name: 'Mario Rossi' }

function Probe({ initial = '' }) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <CustomerPicker label="Cliente" value={value} onChange={setValue} data-test-subj="picker" />
      <output data-test-subj="value">{String(value)}</output>
    </>
  )
}

describe('CustomerPicker', () => {
  it('searches the server as the user types and returns the id of the choice', async () => {
    const fetchMock = vi.fn(async () => json({ count: 1, next: null, previous: null, results: [ROSSI] }))
    vi.stubGlobal('fetch', fetchMock)
    renderUi(<Probe />)
    const input = screen.getByTestId('picker')
    fireEvent.click(input)
    fireEvent.change(input, { target: { value: 'ross' } })
    fireEvent.click(await screen.findByRole('option', { name: 'C0007 - Mario Rossi' }))
    expect(screen.getByTestId('value')).toHaveTextContent('7')
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain('/api/v1/customers/?search=ross&page_size=20')
  })

  it('shows the customer of a value set from outside', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(ROSSI)))
    renderUi(<Probe initial={7} />)
    await waitFor(() => expect(screen.getByTestId('picker')).toHaveValue('C0007 - Mario Rossi'))
  })
})
