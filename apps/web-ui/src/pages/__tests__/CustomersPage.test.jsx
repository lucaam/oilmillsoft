import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// the whole page renders (table, flyout, form): slow in jsdom when the suite runs in parallel
configure({ asyncUtilTimeout: 10_000 })

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn(), focusTarget: null, clearFocusTarget: vi.fn() }),
}))

// The "Contabilità" tab (fase-2-pagamenti-e-limiti.md §2.8): no tab today; here a feature
// that has one, to check how the flyout hosts it.
const { accountTab } = vi.hoisted(() => ({ accountTab: vi.fn() }))
vi.mock('../../features/credits/CustomerAccountPanel', () => ({
  customerAccountTab: accountTab,
  default: ({ customer }) => <p data-test-subj="account-panel">{`conto di ${customer.customer_number}`}</p>,
}))

import CustomersPage from '../CustomersPage'

const CUSTOMER = {
  id: 7, customer_number: 'C0007', first_name: 'Mario', last_name: 'Rossi', full_name: 'Mario Rossi',
  street_type: 'Via', street_name: 'Roma', street_number: '1', city: 'Bari', province: 'BA', country_code: 'IT',
  phone: '0801234567', tax_code: 'RSSMRA80A01H501U', data_quality: { needs_correction: false, issues: [] },
}

beforeEach(() => {
  accountTab.mockReset().mockReturnValue(null)
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ results: [CUSTOMER], next: null }) })))
})

afterEach(() => {
  vi.clearAllMocks()
})

// role queries are slow on a page this size: test ids and selectors instead
async function openEdit() {
  render(<EuiProvider colorMode="light"><CustomersPage user={{ role: 'office', username: 'e2e.office' }} /></EuiProvider>)
  const row = await screen.findByTestId('customer-row-C0007')
  fireEvent.click(within(row).getByTestId('customer-edit'))
  return waitFor(() => {
    const flyout = document.querySelector('[role="dialog"]')
    expect(flyout).not.toBeNull()
    return flyout
  })
}

const saveButton = (flyout) => within(flyout).queryByText('Salva cliente')

describe('customer edit flyout and the Phase 2 tabs', { timeout: 20_000 }, () => {
  it('is the form alone while no feature has a tab', async () => {
    const flyout = await openEdit()
    expect(accountTab).toHaveBeenCalledWith(expect.objectContaining({ customer: expect.objectContaining({ id: 7 }) }))
    expect(flyout.querySelector('[role="tablist"]')).toBeNull()
    expect(within(flyout).getByPlaceholderText('Rossi')).toHaveValue('Rossi')
    expect(saveButton(flyout)).toBeInTheDocument()
  })

  it("shows a feature's tab next to the form, and its panel instead of the form", async () => {
    accountTab.mockReturnValue({ id: 'account', labelKey: 'nav.credits', 'data-test-subj': 'credits-account-tab' })
    const flyout = await openEdit()

    fireEvent.click(within(flyout).getByTestId('credits-account-tab'))
    expect(within(flyout).getByTestId('account-panel')).toHaveTextContent('conto di C0007')
    expect(flyout.querySelector('form#customer-form')).not.toBeVisible() // kept, with what was typed
    expect(saveButton(flyout)).not.toBeInTheDocument()

    fireEvent.click(within(flyout).getByTestId('customer-form-tab'))
    expect(within(flyout).queryByTestId('account-panel')).not.toBeInTheDocument()
    expect(within(flyout).getByPlaceholderText('Rossi')).toBeVisible()
    expect(saveButton(flyout)).toBeInTheDocument()
  })
})
