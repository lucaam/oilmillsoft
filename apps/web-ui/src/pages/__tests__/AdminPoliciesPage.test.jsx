import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The policy panels of the wave E, F, G and H packages (amministrazione-sian-pacchetti.md §1.3, §2
// E0 and F0; parere-ondata-g.md §0 G0-3; parere-ondata-h.md §0 H0-7), replaced by markers that
// record their props and can say "saved". The wave H page takes them from the slot index of each
// package, which re-exports these same modules.
const { received, marker } = vi.hoisted(() => {
  const panels = []
  return {
    received: panels,
    marker: (name) => ({
      default: ({ user, onSaved }) => {
        panels.push({ name, user })
        return <button type="button" data-test-subj={`panel-${name}`} onClick={() => onSaved()}>{name}</button>
      },
    }),
  }
})
vi.mock('../../features/compliance/CompliancePolicyPanel', () => marker('compliance'))
vi.mock('../../features/compliance/ThresholdsPanel', () => marker('thresholds'))
vi.mock('../../features/stock/StockPolicyPanel', () => marker('stock'))
vi.mock('../../features/credits/CreditsPolicyPanel', () => marker('credits'))
vi.mock('../../features/notifications/StaffAlertsPolicyPanel', () => marker('notifications'))
vi.mock('../../features/bottling/BottlingPolicyPanel', () => marker('bottling'))
vi.mock('../../features/sian/SianPolicyPanel', () => marker('sian'))
vi.mock('../../features/byproducts/ByProductsPolicyPanel', () => marker('byproducts'))
vi.mock('../../features/pomace/PomacePolicyPanel', () => marker('pomace'))
vi.mock('../../features/quality/QualityPolicyPanel', () => marker('quality'))
vi.mock('../../features/pomace/SpreadingPolicyPanel', () => marker('spreading'))
vi.mock('../../features/einvoicing/EInvoicingPolicyPanel', () => marker('einvoicing'))
vi.mock('../../features/haccp/HaccpPolicyPanel', () => marker('haccp'))
vi.mock('../../features/purchases/OwnAccountPolicyPanel', () => marker('own_account'))
vi.mock('../../features/cooperative/CooperativePolicyPanel', () => marker('cooperative'))
vi.mock('../../features/booking/BookingPolicyPanel', () => marker('booking'))
vi.mock('../../features/labels/LabelsPolicyPanel', () => marker('labels'))
vi.mock('../../features/retail/RetailPolicyPanel', () => marker('retail'))

import AdminPoliciesPage from '../AdminPoliciesPage'

const ADMIN = { id: 2, role: 'admin', username: 'e2e.admin', policy_roles: { oil_correction_roles: 'admins' } }

function renderPage(refreshUser = vi.fn()) {
  render(<EuiProvider colorMode="light"><MemoryRouter initialEntries={['/admin_policies']}><AdminPoliciesPage user={ADMIN} refreshUser={refreshUser} /></MemoryRouter></EuiProvider>)
  return refreshUser
}

beforeEach(() => {
  received.length = 0
})

describe('AdminPoliciesPage', () => {
  it('opens on the compliance section: its policy, then the legal thresholds', () => {
    renderPage()
    const panel = screen.getByTestId('admin-policies-panel-compliance')
    expect([...panel.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['compliance', 'thresholds'])
    expect(received.map((item) => item.name)).toEqual(['compliance', 'thresholds'])
    expect(received.every((item) => item.user === ADMIN)).toBe(true)
  })

  it.each([
    ['stock', 'stock'],
    ['credits', 'credits'],
    ['notifications', 'notifications'],
    ['bottling', 'bottling'],
    ['sian', 'sian'],
    ['quality', 'quality'],
    ['spreading', 'spreading'],
    ['einvoicing', 'einvoicing'],
    ['haccp', 'haccp'],
    ['own_account', 'own_account'],
    ['cooperative', 'cooperative'],
    ['booking', 'booking'],
    ['labels', 'labels'],
    ['retail', 'retail'],
  ])('shows the %s panel in its tab, alone', (tab, name) => {
    renderPage()
    fireEvent.click(screen.getByTestId(`admin-policies-tab-${tab}`))
    const panel = screen.getByTestId(`admin-policies-panel-${tab}`)
    expect(within(panel).getByTestId(`panel-${name}`)).toBeInTheDocument()
    expect(screen.queryByTestId('panel-compliance')).toBeNull()
    expect(screen.queryByTestId('panel-thresholds')).toBeNull()
    expect(within(panel).getAllByRole('button')).toHaveLength(1)
  })

  it('shows the by-products of the pit, then the pomace fields of WG-S (G0-3)', () => {
    renderPage()
    fireEvent.click(screen.getByTestId('admin-policies-tab-byproducts'))
    const panel = screen.getByTestId('admin-policies-panel-byproducts')
    expect([...panel.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['byproducts', 'pomace'])
    expect(received.filter((item) => ['byproducts', 'pomace'].includes(item.name)).every((item) => item.user === ADMIN)).toBe(true)
  })

  it('has the sections in their order, the wave F ones, then the wave G ones, then the wave H ones', () => {
    renderPage()
    const tabs = [...document.querySelectorAll('[data-test-subj^="admin-policies-tab-"]')]
    expect(tabs.map((tab) => tab.getAttribute('data-test-subj').replace('admin-policies-tab-', '')))
      .toEqual([
        'compliance', 'stock', 'credits', 'notifications', 'bottling', 'sian', 'byproducts', 'quality', 'spreading', 'einvoicing', 'haccp',
        'own_account', 'cooperative', 'booking', 'labels', 'retail',
      ])
    // the wave H sections by name; the plant one (WH-I, optional) stays hidden until its panel
    expect(['own_account', 'cooperative', 'booking', 'labels', 'retail'].map((id) => screen.getByTestId(`admin-policies-tab-${id}`).textContent))
      .toEqual(['Conto proprio', 'Cooperativa', 'Prenotazioni', 'Etichette', 'Banco'])
    expect(screen.queryByTestId('admin-policies-tab-plant')).toBeNull()
  })

  it.each([
    'quality', 'spreading', 'einvoicing', 'haccp', 'own_account', 'cooperative', 'booking', 'labels', 'retail',
  ])('reloads the user after the %s policy is saved', async (tab) => {
    const refreshUser = renderPage()
    fireEvent.click(screen.getByTestId(`admin-policies-tab-${tab}`))
    fireEvent.click(screen.getByTestId(`panel-${tab}`))
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
    expect(received.filter((item) => item.name === tab).every((item) => item.user === ADMIN)).toBe(true)
  })

  it('reloads the user after the SIAN policy is saved (sian_confirm_roles is a policy role)', async () => {
    const refreshUser = renderPage()
    fireEvent.click(screen.getByTestId('admin-policies-tab-sian'))
    fireEvent.click(screen.getByTestId('panel-sian'))
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
    expect(received.filter((item) => item.name === 'sian').every((item) => item.user === ADMIN)).toBe(true)
  })

  it('reloads the user after a saved policy (its policy_roles may have changed)', async () => {
    const refreshUser = renderPage()
    fireEvent.click(screen.getByTestId('panel-compliance'))
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
  })

  it('keeps the page when reloading the user fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const refreshUser = renderPage(vi.fn().mockRejectedValue(new Error('offline')))
    fireEvent.click(screen.getByTestId('panel-thresholds'))
    await waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('user reload failed'), expect.any(Error)))
    expect(refreshUser).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('admin-policies-panel-compliance')).toBeInTheDocument()
    warn.mockRestore()
  })
})
