import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import undoStore from '../../../lib/undoStore'
import { earlierUndoIsBack, heldAnswer, registerEarlierUndo } from '../../../test/undo'
import UiProvider from '../../../ui/UiProvider'
import ChargesButton from '../ChargesButton'
import RevenuePartitaLines from '../RevenuePartitaLines'
import { lineDescription, parsePrice, parseQuantity, quantityText, unitPriceText } from '../pricingFormat'

const t = (key) => ({
  'price_list.per_unit.piece': '€/pz',
  'price_list.per_unit.quintal': '€/q.le',
  'price_list.per_unit.flat': '€',
  'price_list.units.piece': 'pz',
  'price_list.units.kg': 'kg',
  'price_list.charges.minimum_line': 'Integrazione al minimo',
}[key] ?? key)

const wrap = (node) => render(<UiProvider env="test">{node}</UiProvider>)
const office = { role: 'office', username: 'e2e.office' }
const completed = { id: 7, queue_number: 12, status: 'completed', customer: { customer_number: 'C0005' } }

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const MILLING = { id: null, kind: 'milling', item_id: 1, code: 'MOL', description: 'Molitura', unit: 'kg', quantity: '150.000', unit_price: '0.1200', amount: '18.00', is_automatic: true, minimum_applied: false, settled_in_oil: false }
const TINS = { id: 31, kind: 'manual', item_id: 3, code: 'LAT5', description: 'Latta da 5 L', unit: 'piece', quantity: '2.000', unit_price: '4.0000', amount: '8.00', is_automatic: false, minimum_applied: false, settled_in_oil: false }
const charges = (lines, extra = {}) => ({
  ticket_id: 7,
  status: 'completed',
  price_list: { id: 1, name: 'Listino E2E', valid_from: '2026-07-01' },
  lines,
  total: lines.reduce((sum, line) => sum + Number(line.amount), 0).toFixed(2),
  closed: false,
  closed_at: null,
  closed_by: null,
  can_add: true,
  available_items: [{ id: 3, code: 'LAT5', name: 'Latta da 5 L', kind: 'container', unit: 'piece', unit_price: '4.0000' }],
  ...extra,
})

beforeEach(() => undoStore.clearLastAction())
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('pricing helpers', () => {
  it('formats unit prices up to 4 decimals and quantities with their unit', () => {
    expect(unitPriceText('13.5000', 'quintal', t)).toBe('13,50 €/q.le')
    expect(unitPriceText('0.1350', 'kg', t)).toMatch(/^0,135 /)
    expect(unitPriceText(null, 'kg', t)).toBe('—')
    expect(quantityText('3.000', 'piece', t)).toBe('3 pz')
    expect(quantityText('1.000', 'flat', t)).toBe('1')
    expect(lineDescription({ minimum_applied: true, description: 'Integrazione al minimo' }, t)).toBe('Integrazione al minimo')
    expect(lineDescription({ description: 'Latta da 5 L (rossa)' }, t)).toBe('Latta da 5 L (rossa)')
  })

  it('parses positive quantities and prices with a dot or a comma', () => {
    expect(parseQuantity('2,5')).toBe('2.5')
    expect(parseQuantity('0')).toBeNull()
    expect(parseQuantity('-1')).toBeNull()
    expect(parseQuantity('1.2345')).toBeNull()
    expect(parseQuantity('abc')).toBeNull()
    expect(parsePrice('13,50')).toBe('13.50')
    expect(parsePrice('0.12345')).toBeNull()
    expect(parsePrice('1.234', 2)).toBeNull()
    expect(parsePrice('')).toBeNull()
  })
})

describe('ChargesButton', () => {
  it('is for the staff, on partite from the milling on', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container, rerender } = wrap(<ChargesButton ticket={completed} user={{ role: 'tablet' }} onChanged={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
    for (const [user, status] of [[{ role: 'forklift' }, 'completed'], [{ role: 'viewer' }, 'completed'], [office, 'queued'], [office, 'registered']]) {
      rerender(<UiProvider env="test"><ChargesButton ticket={{ ...completed, status }} user={user} onChanged={vi.fn()} /></UiProvider>)
      expect(container).toBeEmptyDOMElement()
    }
    rerender(<UiProvider env="test"><ChargesButton ticket={{ ...completed, status: 'milling' }} user={office} onChanged={vi.fn()} /></UiProvider>)
    expect(screen.getByTestId('charges-open')).toHaveTextContent('Addebiti')
    rerender(<UiProvider env="test"><ChargesButton ticket={{ ...completed, charges_closed_at: '2026-11-13T10:00:00+01:00' }} user={office} onChanged={vi.fn()} /></UiProvider>)
    expect(screen.getByTestId('charges-open')).toHaveTextContent('Addebiti (chiusi)')
    // back in the queue with charges: still reachable, to reopen or delete its lines
    rerender(<UiProvider env="test"><ChargesButton ticket={{ ...completed, status: 'queued', charges_closed_at: '2026-11-13T10:00:00+01:00' }} user={office} onChanged={vi.fn()} /></UiProvider>)
    expect(screen.getByTestId('charges-open')).toBeInTheDocument()
    rerender(<UiProvider env="test"><ChargesButton ticket={{ ...completed, status: 'queued', has_charges: true }} user={office} onChanged={vi.fn()} /></UiProvider>)
    expect(screen.getByTestId('charges-open')).toBeInTheDocument()
    rerender(<UiProvider env="test"><ChargesButton ticket={{ ...completed, status: 'queued', has_charges: true }} user={{ role: 'tablet' }} onChanged={vi.fn()} /></UiProvider>)
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled() // nothing is loaded before the flyout opens
  })

  it('reads has_charges when the queue serializer sends it, and works without it', () => {
    vi.stubGlobal('fetch', vi.fn())
    const cases = [
      // [ticket, visible]
      [{ ...completed, status: 'queued', has_charges: true }, true], // manual lines, back in the queue
      [{ ...completed, status: 'queued', has_charges: false }, false],
      [{ ...completed, status: 'queued' }, false], // no field: only closed charges tell
      [{ ...completed, status: 'queued', charges_closed_at: '2026-11-13T10:00:00+01:00' }, true],
      [{ ...completed, status: 'milling', has_charges: false }, true], // the statuses still apply
      [{ ...completed, status: 'completed' }, true],
      [{ ...completed, status: 'registered', has_charges: 'yes' }, false], // only a real true
    ]
    for (const [ticket, visible] of cases) {
      const { container, unmount } = wrap(<ChargesButton ticket={ticket} user={office} onChanged={vi.fn()} />)
      expect(Boolean(container.querySelector('[data-test-subj="charges-open"]')), JSON.stringify(ticket)).toBe(visible)
      unmount()
    }
  })

  it('adds a line, shows the total and registers the DELETE undo only after the ok', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(charges([MILLING])))
      .mockResolvedValueOnce(json({ ...charges([MILLING, TINS]), line: TINS }, 201))
    vi.stubGlobal('fetch', fetchMock)
    const onChanged = vi.fn()
    wrap(<ChargesButton ticket={completed} user={office} onChanged={onChanged} />)
    fireEvent.click(screen.getByTestId('charges-open'))
    const flyout = await screen.findByTestId('charges-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('charges-total')).toHaveTextContent('18,00'))
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/queue-tickets/7/charges/')
    // the table is named for a screen reader, without a stray caption under it
    expect(within(flyout).getByRole('table', { name: 'Righe di addebito' }).querySelector('caption > .mantine-VisuallyHidden-root')).toHaveTextContent('Righe di addebito')

    fireEvent.click(within(flyout).getByTestId('charges-item'))
    fireEvent.click(await screen.findByTestId('charges-item-option-LAT5'))
    fireEvent.change(within(flyout).getByTestId('charges-qty'), { target: { value: '2' } })
    expect(undoStore.getLastAction()).toBeNull()
    fireEvent.click(within(flyout).getByTestId('charges-add'))

    await waitFor(() => expect(within(flyout).getByTestId('charges-total')).toHaveTextContent('26,00'))
    const [url, options] = fetchMock.mock.calls[1]
    expect(url).toBe('/api/v1/queue-tickets/7/charges/')
    expect(JSON.parse(options.body)).toEqual({ item_id: 3, quantity: '2', note: '' })
    expect(undoStore.getLastAction()).toMatchObject({
      page: 'queue',
      undo: { endpoint: '/queue-tickets/7/charges/31/', method: 'DELETE' },
    })
    expect(onChanged).toHaveBeenCalled()
    expect(within(flyout).getAllByTestId(/charges-line-manual/)).toHaveLength(1)
  })

  it('shows the gross total when the list prices exclude VAT, and the VAT inside it otherwise', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(charges([MILLING, TINS], {
      prices_include_vat: false, total_gross: '28.48', vat_total: '2.48',
    }))))
    const { unmount } = wrap(<ChargesButton ticket={completed} user={office} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByTestId('charges-open'))
    let flyout = await screen.findByTestId('charges-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('charges-total-gross')).toHaveTextContent('Totale IVA inclusa 28,48'))
    expect(within(flyout).getByTestId('charges-total-gross')).toHaveTextContent('IVA 2,48')
    expect(within(flyout).getByTestId('charges-vat-mode')).toHaveTextContent('Prezzi IVA esclusa')
    unmount()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(charges([MILLING], {
      prices_include_vat: true, total_gross: '18.00', vat_total: '0.69',
    }))))
    wrap(<ChargesButton ticket={completed} user={office} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByTestId('charges-open'))
    flyout = await screen.findByTestId('charges-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('charges-vat-included')).toHaveTextContent('di cui IVA 0,69'))
    expect(within(flyout).queryByTestId('charges-total-gross')).toBeNull()
    expect(within(flyout).getByTestId('charges-vat-mode')).toHaveTextContent('Prezzi IVA inclusa')
  })

  it('hides the undo before while a line is on its way, and gives it back when it is refused', async () => {
    const answer = heldAnswer()
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(charges([MILLING])))
      .mockReturnValueOnce(answer.promise)
      .mockResolvedValueOnce(json(charges([MILLING])))
    vi.stubGlobal('fetch', fetchMock)
    registerEarlierUndo()
    wrap(<ChargesButton ticket={completed} user={office} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByTestId('charges-open'))
    const flyout = await screen.findByTestId('charges-flyout')
    await within(flyout).findByTestId('charges-add')
    fireEvent.click(within(flyout).getByTestId('charges-item'))
    fireEvent.click(await screen.findByTestId('charges-item-option-LAT5'))
    fireEvent.change(within(flyout).getByTestId('charges-qty'), { target: { value: '1' } })
    fireEvent.click(within(flyout).getByTestId('charges-add'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    answer.send(json({ detail: 'Gli addebiti della partita sono chiusi.', code: 'charges_closed' }, 409))
    expect(await screen.findByText('Gli addebiti della partita sono chiusi.')).toBeInTheDocument()
    expect(earlierUndoIsBack()).toBe(true)
  })

  it('registers no undo when the server refuses the line', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(charges([MILLING])))
      .mockResolvedValueOnce(json({ detail: 'Gli addebiti della partita sono chiusi.', code: 'charges_closed' }, 409))
      .mockResolvedValueOnce(json(charges([MILLING])))
    vi.stubGlobal('fetch', fetchMock)
    wrap(<ChargesButton ticket={completed} user={office} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByTestId('charges-open'))
    const flyout = await screen.findByTestId('charges-flyout')
    await within(flyout).findByTestId('charges-add')
    fireEvent.click(within(flyout).getByTestId('charges-item'))
    fireEvent.click(await screen.findByTestId('charges-item-option-LAT5'))
    fireEvent.change(within(flyout).getByTestId('charges-qty'), { target: { value: '1' } })
    fireEvent.click(within(flyout).getByTestId('charges-add'))
    expect(await screen.findByText('Gli addebiti della partita sono chiusi.')).toBeInTheDocument()
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('closes after the confirmation; reopening is for the admins', async () => {
    const closedCharges = charges([{ ...MILLING, id: 40 }], { closed: true, can_add: false, available_items: [], closed_at: '2026-11-13T10:00:00+01:00', closed_by: 'e2e.office' })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(charges([MILLING])))
      .mockResolvedValueOnce(json(closedCharges))
    vi.stubGlobal('fetch', fetchMock)
    const { unmount } = wrap(<ChargesButton ticket={completed} user={office} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByTestId('charges-open'))
    const close = await screen.findByTestId('charges-close')
    fireEvent.click(close)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await screen.findByTestId('charges-closed-callout')
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/queue-tickets/7/charges/close/')
    expect(screen.queryByTestId('charges-add')).not.toBeInTheDocument()
    expect(screen.queryByTestId('charges-reopen')).not.toBeInTheDocument() // the office does not reopen
    unmount()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(closedCharges)))
    wrap(<ChargesButton ticket={{ ...completed, charges_closed_at: closedCharges.closed_at }} user={{ role: 'admin' }} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByTestId('charges-open'))
    expect(await screen.findByTestId('charges-reopen')).toBeInTheDocument()
    expect(screen.queryByTestId('charges-line-delete')).not.toBeInTheDocument()
  })
})

describe('RevenuePartitaLines', () => {
  it('renders nothing without lines', () => {
    const { container } = wrap(<><RevenuePartitaLines lines={undefined} /><RevenuePartitaLines lines={[]} /></>)
    expect(container).toBeEmptyDOMElement()
  })

  it('lists the partita lines under the customer', () => {
    wrap(<RevenuePartitaLines lines={[
      { ...TINS, ticket_id: 7, queue_number: 12, closed: true },
      { id: null, kind: 'minimum', description: 'Integrazione al minimo', unit: 'kg', quantity: '50.000', unit_price: '0.1200', amount: '6.00', minimum_applied: true, ticket_id: 7, queue_number: 12, closed: false },
    ]} />)
    const rows = screen.getAllByTestId('revenue-partita-line')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Latta da 5 L')
    expect(rows[0]).toHaveTextContent('8,00')
    expect(rows[0]).toHaveTextContent('n. 12')
    expect(rows[1]).toHaveTextContent('Integrazione al minimo')
    expect(rows[1]).toHaveTextContent('6,00')
    expect(screen.queryByTestId('revenue-partita-line-milling')).not.toBeInTheDocument()
  })

  it('labels the milling line of a manual partita (no weighing stands for it)', () => {
    wrap(<RevenuePartitaLines lines={[
      { id: null, kind: 'milling', item_id: 1, code: 'MOL', description: 'Molitura', unit: 'kg', quantity: '333.500', unit_price: '0.2000', amount: '66.70', is_automatic: true, minimum_applied: false, ticket_id: 9, queue_number: 21, closed: false },
      { id: null, kind: 'milling', item_id: null, code: null, description: '', unit: 'kg', quantity: '100.000', unit_price: '0.1500', amount: '15.00', is_automatic: true, minimum_applied: false, ticket_id: 10, queue_number: 22, closed: false },
    ]} />)
    const rows = screen.getAllByTestId('revenue-partita-line')
    expect(rows.map((row) => row.getAttribute('data-kind'))).toEqual(['milling', 'milling'])
    expect(rows[0]).toHaveTextContent('Molitura')
    expect(rows[0]).toHaveTextContent('66,70')
    expect(rows[0]).toHaveTextContent('n. 21')
    expect(rows[1]).toHaveTextContent('Molitura') // no description: the label of the kind
    const badges = screen.getAllByTestId('revenue-partita-line-milling')
    expect(badges).toHaveLength(2)
    expect(badges[0]).toHaveTextContent('partita senza pesate')
    expect(badges[0]).toHaveAttribute('title', expect.stringContaining('kg indicati a mano'))
  })
})
