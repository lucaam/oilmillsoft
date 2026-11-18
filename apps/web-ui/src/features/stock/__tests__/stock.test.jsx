import { render } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import MillingDestinationField from '../MillingDestinationField'
import DestinationBadge from '../DestinationBadge'
import CustomerStockPanel, { customerStockTab } from '../CustomerStockPanel'
import StockPolicyPanel from '../StockPolicyPanel'

// E0 placeholders (amministrazione-sian-pacchetti.md §2, §4.5): the queue, the "Completa"
// dialog and the customer flyout stay as they are until F6+ADM-2, even with a T0B batch.
const ticket = { id: 11, status: 'completed', batch: { id: 31, sian_mode: 't0b', storage_tank: { id: 3, code: 'S1' } } }
const customer = { id: 7, customer_number: 'C0007' }

describe('stock slots (E0)', () => {
  it('render no destination field, no badge, no stock panel and no policy, and call no API', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const onChange = vi.fn()
    const { container } = render(
      <EuiProvider colorMode="light">
        <MillingDestinationField ticket={ticket} value={{ destination: null, tank_id: null }} onChange={onChange} user={{ role: 'tablet' }} isInvalid={false} />
        <DestinationBadge ticket={ticket} user={{ role: 'office' }} onChanged={vi.fn()} />
        <CustomerStockPanel customer={customer} user={{ role: 'office' }} onChanged={vi.fn()} />
        <StockPolicyPanel user={{ role: 'admin' }} onSaved={vi.fn()} />
      </EuiProvider>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(onChange).not.toHaveBeenCalled() // the value stays empty: the request is as before
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('add no tab to the customer flyout', () => {
    expect(customerStockTab({ user: { role: 'superuser' }, customer })).toBeNull()
  })
})
