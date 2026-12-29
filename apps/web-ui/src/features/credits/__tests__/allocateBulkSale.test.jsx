import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import AllocateModal from '../AllocateModal'

// The advance of a payment allocated to a bulk oil sale of the customer still to collect, besides the
// partite: POST /payments/{id}/allocations/ { bulk_sale_id, amount }.
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })

function server(routes) {
  const writes = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path: full, body: JSON.parse(init.body) })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? method === 'GET' && full.startsWith(pattern) : pattern.test(`${method} ${full}`)) {
        return Array.isArray(answer) && typeof answer[1] === 'number' ? response(answer[0], answer[1]) : response(answer)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  }))
  return { writes }
}

const payment = { id: 5, customer_id: 7, unallocated: '50.00' }
const credit = { id: 11, queue_number: 41, campaign: { label: '2026/27' }, residual: '30.00', due_date: '2026-11-10', created_at: '2026-11-01T10:00:00+01:00' }
const sale = (fields) => ({ id: 8, destination: 'sale', delivered_at: '2026-11-26T09:00:00+01:00', total_amount: '676.00', paid: '0.00',
  residual: '676.00', voided_at: null, ...fields })
const submissions = { send: (_key, call) => call('key-1') }

afterEach(() => vi.unstubAllGlobals())

describe('the allocation of an advance to a bulk oil sale', () => {
  it('offers the customer\'s open sales with their residual, and sends the sale and the amount', async () => {
    const { writes } = server([
      [/^POST \/payments\/5\/allocations\/$/, [{ id: 5, allocation_ids: [81] }, 201]],
      ['/purchases/bulk-sales/', page([sale({}), sale({ id: 9, voided_at: '2026-11-27T10:00:00+01:00' }), sale({ id: 10, destination: 'own_site' }),
        sale({ id: 12, residual: '0.00', paid: '676.00' })])],
    ])
    const onAllocated = vi.fn()
    renderUi(<AllocateModal payment={payment} credits={[credit]} submissions={submissions} onClose={vi.fn()} onAllocated={onAllocated} />)
    const select = screen.getByTestId('credits-allocate-credit')
    expect(select).toHaveValue('11')
    await waitFor(() => expect(within(select).getByRole('option', { name: /Vendita di sfuso #8/ })).toBeInTheDocument())
    expect(within(select).getByRole('option', { name: /Vendita di sfuso #8/ })).toHaveTextContent('residuo 676,00')
    expect(within(select).queryByRole('option', { name: /#9|#10|#12/ })).toBeNull()
    fireEvent.change(select, { target: { value: 'sale-8' } })
    expect(screen.getByTestId('credits-allocate-amount')).toHaveValue('50,00')
    fireEvent.change(screen.getByTestId('credits-allocate-amount'), { target: { value: '60' } })
    fireEvent.click(screen.getByTestId('credits-allocate-confirm'))
    expect(await screen.findByTestId('credits-allocate-error')).toHaveTextContent('residuo della vendita')
    expect(writes).toEqual([])
    fireEvent.change(screen.getByTestId('credits-allocate-amount'), { target: { value: '40' } })
    fireEvent.click(screen.getByTestId('credits-allocate-confirm'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ method: 'POST', path: '/payments/5/allocations/', body: { bulk_sale_id: 8, amount: '40.00' } })
    await waitFor(() => expect(onAllocated).toHaveBeenCalled())
  })

  it('proposes the sale when the customer has no open partita, and still allocates to the partite when the sales cannot be read', async () => {
    server([['/purchases/bulk-sales/', page([sale({ residual: '20.00' })])]])
    const { unmount } = renderUi(<AllocateModal payment={payment} credits={[]} submissions={submissions} onClose={vi.fn()} onAllocated={vi.fn()} />)
    await waitFor(() => expect(screen.getByTestId('credits-allocate-credit')).toHaveValue('sale-8'))
    expect(screen.getByTestId('credits-allocate-amount')).toHaveValue('20,00')
    unmount()
    const { writes } = server([
      [/^POST \/payments\/5\/allocations\/$/, [{ id: 5, allocation_ids: [80] }, 201]],
      ['/purchases/bulk-sales/', [{ detail: 'Non hai il permesso.' }, 403]],
    ])
    renderUi(<AllocateModal payment={payment} credits={[credit]} submissions={submissions} onClose={vi.fn()} onAllocated={vi.fn()} />)
    expect(await screen.findByTestId('credits-allocate-sales-error')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('credits-allocate-confirm'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/payments/5/allocations/', body: { credit_id: 11, amount: '30.00' } }]))
  })

  it('says there is nothing to allocate to when the customer has no open partita and no sale to collect', async () => {
    const { writes } = server([['/purchases/bulk-sales/', page([sale({ residual: '0.00', paid: '676.00' })])]])
    renderUi(<AllocateModal payment={payment} credits={[]} submissions={submissions} onClose={vi.fn()} onAllocated={vi.fn()} />)
    expect(await screen.findByTestId('credits-allocate-nothing')).toHaveTextContent('Nessuna partita aperta e nessuna vendita di sfuso da incassare.')
    expect(screen.getByTestId('credits-allocate-confirm')).toBeDisabled()
    expect(writes).toEqual([])
  })
})
