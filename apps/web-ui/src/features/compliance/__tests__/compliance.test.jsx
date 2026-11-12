import { render, renderHook } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import ComplianceBadges from '../ComplianceBadges'
import CustomerCompliancePanel, { customerComplianceTab } from '../CustomerCompliancePanel'
import useMillingStartGuard from '../useMillingStartGuard'

// WP0 placeholders (fase-2-pagamenti-e-limiti.md §1.2 R1, §2.8): weighings, queue and customers
// stay as they are until WP-LIM, even with a fascicolo warning in the data.
const warnings = [{ code: 'FASCICOLO_REQUIRED', severity: 'danger' }]
const customer = { id: 9, customer_number: 'C0009' }

describe('compliance slots (WP0)', () => {
  it('render no badge and no panel, and call no API', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(
      <EuiProvider colorMode="light">
        <ComplianceBadges compliance={warnings} user={{ role: 'office' }} context="weighing" />
        <ComplianceBadges compliance={warnings} user={{ role: 'admin' }} context="queue" />
        <CustomerCompliancePanel customer={customer} user={{ role: 'office' }} onChanged={vi.fn()} />
      </EuiProvider>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('add no tab to the customer flyout', () => {
    expect(customerComplianceTab({ user: { role: 'superuser' }, customer })).toBeNull()
  })

  it('start every milling with no confirmation and no extra request fields', async () => {
    const { result } = renderHook(() => useMillingStartGuard({ user: { role: 'tablet' } }))
    await expect(result.current.beforeStart({ id: 4, status: 'queued', compliance: warnings })).resolves.toEqual({ proceed: true })
    expect(result.current.element).toBeNull()
  })
})
