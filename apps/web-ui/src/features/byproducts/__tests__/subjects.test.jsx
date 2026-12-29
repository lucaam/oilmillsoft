import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import SaleFlyout from '../SaleFlyout'
import PomaceExitFlyout from '../../pomace/PomaceExitFlyout'
import PomacePolicyPanel from '../../pomace/PomacePolicyPanel'
import { SendModal } from '../../pomace/SpreadingForms'
import NcFlyout from '../../haccp/NcFlyout'

// Where each subject the E2E read lands in the DOM: a radio on its root (`... label` is clicked),
// a checkbox and a file on their input (check(), setInputFiles()), a picker on its wrapper with the
// combobox inside (as EuiComboBox put it).
const json = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })
const pit = { id: 3, code: 'NOC20', name: 'Nocciolino', kind: 'nocciolino', unit_weight_kg: '20.000', is_active: true, classification: 'by_product', stock_units: 5, stock_kg: '100.00' }

function server(routes) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const path = String(url).replace(/^.*\/api\/v1/, '').split('?')[0]
    const answer = Object.entries(routes).find(([prefix]) => path.startsWith(prefix))
    return json(answer ? answer[1] : { results: [], count: 0 })
  }))
}

afterEach(() => vi.unstubAllGlobals())

describe('the subjects of the migrated forms', { timeout: 20_000 }, () => {
  it('the sale: the customer picker on its wrapper, the document modes on their root', async () => {
    server({ '/admin-policy/credits/': { payment_document_policy: 'require' }, '/byproducts/price/': {}, '/fiscal-documents/': { results: [], count: 0 } })
    renderUi(<SaleFlyout products={[pit]} onClose={vi.fn()} onSaved={vi.fn()} />)
    const customer = screen.getByTestId('byprod-sale-customer')
    expect(customer.tagName).not.toBe('INPUT')
    expect(within(customer).getByRole('combobox')).toBeInTheDocument()
    const commercial = screen.getByTestId('payment-document-mode-commercial')
    expect(commercial.querySelector('label')).toHaveTextContent('Documento commerciale')
    expect(commercial.querySelector('input[type="radio"]')).toBeInTheDocument()
    fireEvent.click(within(screen.getByTestId('payment-document-mode-existing')).getByRole('radio'))
    const existing = await screen.findByTestId('payment-document-existing')
    expect(within(existing).getByRole('combobox')).toBeInTheDocument()
    expect(screen.getByTestId('payment-document-mode')).toContainElement(commercial)
  })

  it('the pomace exit: the counterparty on its wrapper, the FIR on its file input', () => {
    server({})
    renderUi(<PomaceExitFlyout onClose={vi.fn()} onSaved={vi.fn()} />)
    expect(within(screen.getByTestId('pomace-exit-counterparty')).getByRole('combobox')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('pomace-exit-destination'), { target: { value: 'waste' } })
    expect(screen.getByTestId('pomace-exit-fir-file')).toHaveAttribute('type', 'file')
    expect(screen.getByTestId('pomace-exit-kg').tagName).toBe('INPUT')
    expect(within(screen.getByTestId('pomace-exit-flyout')).getByTestId('pomace-exit-save')).toBeInTheDocument()
  })

  it('the pomace owner radios on their root, the spreading confirmation on its checkbox', async () => {
    server({ '/admin-policy/byproducts/': { sian_pomace_percent: null, pomace_ownership_default: 'mill', pomace_value_per_tonne: null } })
    const { unmount } = renderUi(<PomacePolicyPanel user={{ role: 'admin' }} />)
    const mill = await screen.findByTestId('policy-pomace-owner-mill')
    expect(mill.querySelector('label')).toHaveTextContent('frantoio')
    expect(within(mill).getByRole('radio')).toBeChecked()
    unmount()
    renderUi(<SendModal notice={{ id: 9, has_report: false }} onClose={vi.fn()} onSaved={vi.fn()} />)
    const confirm = screen.getByTestId('spreading-send-confirm-report')
    expect(confirm).toHaveAttribute('type', 'checkbox')
    fireEvent.click(confirm)
    expect(confirm).toBeChecked()
  })

  it('the lots of a non-conformity: the wrapper holds the chosen lots, its input the search', async () => {
    server({ '/storage-tanks/': [], '/bottling/lots/': { results: [{ id: 9, lot_code: 'L26-0003' }], count: 1 } })
    renderUi(<NcFlyout user={{ role: 'office' }} proposal={{ description: 'x', lot_ids: [9], tank_ids: [], entry_ids: [] }} onClose={vi.fn()} onSaved={vi.fn()} />)
    const lots = screen.getByTestId('haccp-nc-lots')
    await waitFor(() => expect(lots).toHaveTextContent('L26-0003'))
    expect(within(lots).getByTestId('haccp-nc-lots-search').tagName).toBe('INPUT')
  })
})
