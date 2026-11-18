import { render, renderHook } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import CreditBadge from '../CreditBadge'
import RecordPaymentButton from '../RecordPaymentButton'
import CustomerAccountPanel, { customerAccountTab } from '../CustomerAccountPanel'
import usePickupGuard from '../usePickupGuard'
import CreditsPolicyPanel from '../CreditsPolicyPanel'

// WP0 placeholders (fase-2-pagamenti-e-limiti.md §2.8): weighings, queue and customers stay as
// they are until WP-PAG, even with an overdue credit in the data.
const overdue = { state: 'overdue', residual: '228.52', overdue_days: 12 }
const customer = { id: 7, customer_number: 'C0007', customer_credit: overdue }
const ticket = { id: 3, status: 'collected', customer, customer_credit: overdue }

describe('credit slots (WP0)', () => {
  it('render no badge, no payment button and no account panel, and call no API', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(
      <EuiProvider colorMode="light">
        <CreditBadge credit={overdue} user={{ role: 'office' }} context="weighing" />
        <CreditBadge credit={overdue} customer={customer} user={{ role: 'admin' }} context="customer" />
        <RecordPaymentButton ticket={ticket} user={{ role: 'office' }} onChanged={vi.fn()} />
        <CustomerAccountPanel customer={customer} user={{ role: 'office' }} onChanged={vi.fn()} />
      </EuiProvider>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('add no tab to the customer flyout', () => {
    expect(customerAccountTab({ user: { role: 'superuser' }, customer })).toBeNull()
  })

  it('let every pickup go ahead with no warning (decision P-3: never a block)', async () => {
    const { result, rerender } = renderHook(() => usePickupGuard({ user: { role: 'tablet' } }))
    const guard = result.current
    await expect(guard.beforePickup(ticket)).resolves.toEqual({ proceed: true })
    expect(guard.afterPickup(ticket, { status: 'collected', warnings: [{ code: 'open_balance' }] })).toBeUndefined()
    expect(guard.element).toBeNull()
    rerender()
    expect(result.current).toBe(guard) // stable between renders
  })
})

describe('credit slots (E0, amministrazione-sian-pacchetti.md §2)', () => {
  it('render no policy panel and call no API', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(
      <EuiProvider colorMode="light"><CreditsPolicyPanel user={{ role: 'admin' }} onSaved={vi.fn()} /></EuiProvider>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
