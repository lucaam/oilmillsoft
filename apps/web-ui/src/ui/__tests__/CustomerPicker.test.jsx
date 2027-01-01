import { useRef, useState } from 'react'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { typeInto } from '../../test/type'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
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

// A form that refused its save: the error under the picker, the focus put on it by the page.
function Refused() {
  const field = useRef(null)
  return (
    <>
      <CustomerPicker ref={field} label="Cliente" value="" onChange={() => {}} error="Il cliente è obbligatorio" data-test-subj="picker" />
      <button type="button" onClick={() => field.current.focus()}>Registra pesata</button>
    </>
  )
}

// A fetch whose searches answer when the test says so, each by its text.
function heldSearches() {
  const waiting = new Map()
  const fetchMock = vi.fn((url) => new Promise((resolve) => {
    waiting.set(new URL(String(url), 'http://mill').searchParams.get('search'), (body) => resolve(json(body)))
  }))
  return {
    fetchMock,
    asked: (text) => waiting.has(text),
    answer: (text, body) => act(async () => { waiting.get(text)(body) }),
  }
}
// the live region beside the field (the probe's <output> is a status too): empty until a search is on its way
const announced = () => within(screen.getByTestId('picker').closest('.mantine-Select-root')).getByRole('status')

describe('CustomerPicker', () => {
  it('searches the server as the user types and returns the id of the choice', async () => {
    const fetchMock = vi.fn(async () => json({ count: 1, next: null, previous: null, results: [ROSSI] }))
    vi.stubGlobal('fetch', fetchMock)
    renderUi(<Probe />)
    const input = screen.getByTestId('picker')
    fireEvent.click(input)
    typeInto(input, 'ross')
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
    typeInto(input, 'luca')
    await waitFor(async () => expect(await shownOptions()).toEqual(['C0002 - Anna De Luca']))
    typeInto(input, '1')
    await waitFor(async () => expect(await shownOptions()).toEqual(['C0001', 'C0012']))
    typeInto(input, 'rossi')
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
    typeInto(input, 'mario')
    await waitFor(async () => expect(await shownOptions()).toEqual(['C0001 - Mario Rossi']))
  })

  it('keeps the error of a refused save in view when the page focuses it, and opens on a click or an arrow key', async () => {
    // the list opened from the keyboard scrolls to its option: jsdom has no scrollIntoView
    Element.prototype.scrollIntoView = vi.fn()
    onTestFinished(() => { delete Element.prototype.scrollIntoView })
    const fetchMock = vi.fn(async () => json({ results: [ROSSI] }))
    vi.stubGlobal('fetch', fetchMock)
    renderUi(<Refused />)
    const input = screen.getByTestId('picker')
    fireEvent.click(screen.getByRole('button', { name: 'Registra pesata' }))
    expect(input).toHaveFocus()
    expect(screen.getByText('Il cliente è obbligatorio')).toBeVisible()
    expect(screen.queryByRole('listbox')).toBeNull()
    // the customers it reads on mount come back, and the list still waits for the user
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    await act(async () => {})
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByText('Il cliente è obbligatorio')).toBeVisible()

    fireEvent.keyDown(input, { key: 'ArrowDown', code: 'ArrowDown' })
    expect(await shownOptions()).toEqual(['C0007 - Mario Rossi'])
    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    fireEvent.click(input)
    expect(await shownOptions()).toEqual(['C0007 - Mario Rossi'])
  })

  it('searches what is typed when the typing opens the list, never the whole list first', async () => {
    const fetchMock = vi.fn(async (url) => json({ results: String(url).includes('search=ross') ? [ROSSI] : [MARIO, ANNA] }))
    vi.stubGlobal('fetch', fetchMock)
    renderUi(<Probe />)
    typeInto(screen.getByTestId('picker'), 'ross')
    expect(await shownOptions()).toEqual(['C0007 - Mario Rossi'])
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(['/api/v1/customers/?search=ross&page_size=20'])
  })

  it('shows a loader until the first answer, then «Nessun cliente trovato» if there is none, and says the wait to a screen reader', async () => {
    const held = heldSearches()
    vi.stubGlobal('fetch', held.fetchMock)
    renderUi(<Probe />)
    expect(announced()).toHaveTextContent(/^Ricerca in corso$/) // the customers read on mount
    fireEvent.click(screen.getByTestId('picker'))
    expect(screen.getByTestId('customer-picker-searching')).toBeInTheDocument()
    expect(screen.queryByText('Nessun cliente trovato')).toBeNull()
    await waitFor(() => expect(held.asked('')).toBe(true))
    expect(screen.getByTestId('customer-picker-searching')).toBeInTheDocument() // the request on its way
    expect(screen.queryByText('Nessun cliente trovato')).toBeNull()
    expect(announced()).toHaveTextContent(/^Ricerca in corso$/)
    await held.answer('', { count: 0, next: null, previous: null, results: [] })
    expect(await screen.findByText('Nessun cliente trovato')).toBeInTheDocument()
    expect(screen.queryByTestId('customer-picker-searching')).toBeNull()
    expect(announced()).toHaveTextContent(/^$/)
  })

  it('never lets the answer of an older search replace a newer one, nor end its wait', async () => {
    const held = heldSearches()
    vi.stubGlobal('fetch', held.fetchMock)
    renderUi(<Probe />)
    const input = screen.getByTestId('picker')
    typeInto(input, 'ro')
    await waitFor(() => expect(held.asked('ro')).toBe(true))
    typeInto(input, 'ross')
    // «ro» answers while «ross» still waits for its turn
    await held.answer('ro', { results: [MARIO, ANNA] })
    expect(held.asked('ross')).toBe(false)
    expect(screen.queryAllByRole('option')).toEqual([])
    expect(announced()).toHaveTextContent(/^Ricerca in corso$/)
    expect(screen.getByTestId('customer-picker-searching')).toBeInTheDocument()
    await waitFor(() => expect(held.asked('ross')).toBe(true))
    await held.answer('ross', { results: [ROSSI] })
    expect(await shownOptions()).toEqual(['C0007 - Mario Rossi'])
    expect(announced()).toHaveTextContent(/^$/)
  })
})
