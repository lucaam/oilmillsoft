import { act, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))
// The slot of ADM-3, replaced by a marker that records its props (amministrazione-sian-
// pacchetti.md §2 F0: the mount in the "Conto deposito" tab of F6+ADM-2).
const { received } = vi.hoisted(() => ({ received: [] }))
vi.mock('../StockBottlingAction', async () => {
  const { EuiFlexItem } = await import('@elastic/eui')
  return {
    default: (props) => {
      received.push(props)
      return <EuiFlexItem grow={false} data-test-subj="bottling-slot" data-tanks={props.balances.length}>{props.customer.customer_number}</EuiFlexItem>
    },
  }
})

import CustomerStockPanel from '../../stock/CustomerStockPanel'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const customer = { id: 7, customer_number: 'C0007' }
const TANKS = [{ tank_id: 3, code: 'T001', sian_code: 'S1', opening_kg: '0.00', balance_kg: '490.00', balance_liters: '534.93' }]
const STATEMENT = {
  customer_id: 7,
  customer_number: 'C0007',
  campaign: { id: 5, label: '2026/2027' },
  tanks: TANKS,
  balance_kg: '490.00',
  totals: { balance_kg: '490.00' },
  movements: [],
}
let statementReads

beforeEach(() => {
  received.length = 0
  statementReads = 0
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (String(url).includes('/stock-statement/')) {
      statementReads += 1
      return json(STATEMENT)
    }
    if (String(url).includes('/campaigns/')) return json({ results: [{ id: 5, label: '2026/2027', is_current: true }] })
    return json({ detail: 'not mocked' }, 404)
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const renderPanel = (user) => render(<EuiProvider colorMode="light"><CustomerStockPanel customer={customer} user={user} onChanged={vi.fn()} /></EuiProvider>)

describe('StockBottlingAction in the customer deposit (F0 mount)', { timeout: 20_000 }, () => {
  it('sits next to the withdrawal with the customer, the user and the balances of the deposit', async () => {
    const office = { id: 3, role: 'office' }
    renderPanel(office)
    const slot = await screen.findByTestId('bottling-slot')
    await waitFor(() => expect(slot).toHaveAttribute('data-tanks', '1'))
    expect(slot).toHaveTextContent('C0007')
    // in the actions group, after the withdrawal button
    const withdraw = screen.getByTestId('stock-statement-withdraw')
    expect(withdraw.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(screen.getByTestId('stock-panel')).getByTestId('bottling-slot')).toBe(slot)

    const last = received.at(-1)
    expect(last.customer).toBe(customer)
    expect(last.user).toBe(office)
    expect(last.balances).toEqual(TANKS)
    // while the statement loads the balances are an empty list, never undefined
    expect(received[0].balances).toEqual([])
  })

  it('reloads the statement when the slot reports a change', async () => {
    renderPanel({ id: 3, role: 'office' })
    await screen.findByTestId('stock-balance-total')
    const before = statementReads
    await act(async () => { await received.at(-1).onChanged() })
    expect(statementReads).toBe(before + 1)
  })

  it('leaves its visibility to the slot: mounted also where the withdrawal is not offered', async () => {
    const viewer = { id: 9, role: 'viewer' }
    renderPanel(viewer)
    await screen.findByTestId('stock-balance-total')
    expect(screen.queryByTestId('stock-statement-withdraw')).toBeNull()
    expect(screen.getByTestId('bottling-slot')).toBeInTheDocument()
    expect(received.at(-1).user).toBe(viewer)
  })
})
