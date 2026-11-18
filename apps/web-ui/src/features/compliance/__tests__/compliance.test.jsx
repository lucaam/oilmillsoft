import { render, renderHook } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import ComplianceBadges from '../ComplianceBadges'
import CustomerCompliancePanel, { customerComplianceTab } from '../CustomerCompliancePanel'
import useMillingStartGuard from '../useMillingStartGuard'
import OilCorrectionAction from '../OilCorrectionAction'
import CompliancePolicyPanel from '../CompliancePolicyPanel'
import ThresholdsPanel from '../ThresholdsPanel'
import useCustomerDocumentActions from '../useCustomerDocumentActions'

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

  // the contract E0 extends (amministrazione-sian-pacchetti.md §2, §12): a refusal is never retried
  it('never retries a start the server refused', async () => {
    const { result } = renderHook(() => useMillingStartGuard({ user: { role: 'tablet' } }))
    const refusal = { code: 'fascicolo_required', reason_required: true, overridable: true, total_kg: '390.00' }
    await expect(result.current.onStartRefused({ id: 4, status: 'queued' }, refusal)).resolves.toEqual({ retry: false })
  })
})

describe('compliance slots (E0, amministrazione-sian-pacchetti.md §2)', () => {
  const ticket = { id: 11, status: 'completed', batch: { id: 31, oil_liters: '41.25', oil_kg: '37.79' } }

  it('render no correction, no policy and no thresholds, and call no API', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(
      <EuiProvider colorMode="light">
        <OilCorrectionAction ticket={ticket} user={{ role: 'admin', policy_roles: { oil_correction_roles: 'staff' } }} onChanged={vi.fn()} />
        <CompliancePolicyPanel user={{ role: 'admin' }} onSaved={vi.fn()} />
        <ThresholdsPanel user={{ role: 'superuser' }} onSaved={vi.fn()} />
      </EuiProvider>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('add no action, no element and nothing after a new weighing to the weighings page', async () => {
    const { result, rerender } = renderHook(() => useCustomerDocumentActions({ user: { role: 'office' }, onChanged: vi.fn() }))
    const slot = result.current
    expect(slot.actions).toEqual([])
    expect(slot.element).toBeNull()
    await expect(slot.onWeighingCreated({ id: 5 })).resolves.toBeUndefined()
    rerender()
    expect(result.current).toBe(slot) // stable between renders
  })
})
