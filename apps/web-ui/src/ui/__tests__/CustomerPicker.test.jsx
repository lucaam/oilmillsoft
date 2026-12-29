import { useState } from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../test/renderUi'
import { objectStore } from '../../offline/db'
import { bindReadCacheUser, saveSnapshot } from '../../offline/readCache'
import { rememberCustomers } from '../../offline/sessionCache'
import CustomerPicker from '../CustomerPicker'

const json = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })
const ROSSI = { id: 7, customer_number: 'C0007', full_name: 'Mario Rossi' }
const MARIO = { id: 1, customer_number: 'C0001', full_name: 'Mario Rossi', tax_code: 'RSSMRA80A01H501U' }
const ANNA = { id: 2, customer_number: 'C0002', full_name: 'Anna De Luca' }
const shownOptions = async () => (await screen.findAllByRole('option')).map((option) => option.textContent)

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

  it('without a network finds the customers of this session by name and the others by number only', async () => {
    bindReadCacheUser(5)
    await saveSnapshot('customer_index', [MARIO, ANNA, { id: 12, customer_number: 'C0012' }])
    rememberCustomers([ANNA])
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    renderUi(<Probe />)
    const input = screen.getByTestId('picker')
    fireEvent.click(input)
    fireEvent.change(input, { target: { value: 'luca' } })
    await waitFor(async () => expect(await shownOptions()).toEqual(['C0002 - Anna De Luca']))
    fireEvent.change(input, { target: { value: '1' } })
    await waitFor(async () => expect(await shownOptions()).toEqual(['C0001', 'C0012']))
    fireEvent.change(input, { target: { value: 'rossi' } })
    expect(await screen.findByText('Nessun cliente trovato')).toBeInTheDocument() // his name never reached the disk
    expect(screen.queryAllByRole('option')).toEqual([])
  })

  it('remembers what it found online: names in memory, ids and numbers in the index', async () => {
    bindReadCacheUser(5)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ results: [MARIO, ANNA] })))
    renderUi(<Probe />)
    const input = screen.getByTestId('picker')
    fireEvent.click(input)
    await waitFor(async () => expect(await shownOptions()).toEqual(['C0001 - Mario Rossi', 'C0002 - Anna De Luca']))
    await waitFor(async () => expect(JSON.stringify(await objectStore('snapshots').getAll())).toContain('C0001'))
    expect(JSON.stringify(await objectStore('snapshots').getAll())).not.toMatch(/Mario|Rossi|RSSMRA|Anna/)

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    fireEvent.change(input, { target: { value: 'mario' } })
    await waitFor(async () => expect(await shownOptions()).toEqual(['C0001 - Mario Rossi']))
  })
})
