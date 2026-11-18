import { render } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import PaymentReminderAction from '../PaymentReminderAction'
import StaffAlertsPolicyPanel from '../StaffAlertsPolicyPanel'

// E0 placeholders (amministrazione-sian-pacchetti.md §2, §7.5): nothing until WP-NOT.
describe('staff notification slots (E0)', () => {
  it('render no reminder action and no policy panel, and call no API', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(
      <EuiProvider colorMode="light">
        <PaymentReminderAction credits={[{ id: 4, customer_id: 7, residual: '228.52' }]} user={{ role: 'office' }} onSent={vi.fn()} />
        <StaffAlertsPolicyPanel user={{ role: 'admin' }} onSaved={vi.fn()} />
      </EuiProvider>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
