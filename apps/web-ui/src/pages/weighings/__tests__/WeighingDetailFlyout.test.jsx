import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ConnectivityProvider } from '../../../offline/ConnectivityProvider'
import { renderUi } from '../../../test/renderUi'
import WeighingDetailFlyout from '../WeighingDetailFlyout'

// The customer's DDT of a weighing whose document can no longer change: its action is gone, so the
// detail shows the document read-only.
const weighing = (change = {}) => ({
  id: 5, version: 4, gross_kg: '450.000', tare_kg: '40.000', net_kg: '410.000', box_count: 2, is_validated: true, customer_label: 'C0007 · Mario Rossi',
  occurred_at: '2026-11-20T10:00:00+01:00', source_key: 'manual', movement_key: 'entry', queue_ticket_id: null,
  customer_document: { number: 'DDT 45/2026', date: '2026-11-20' }, ...change,
})
const show = (w) => renderUi(
  <ConnectivityProvider user={{ id: 3, role: 'office' }}>
    <WeighingDetailFlyout weighing={w} perms={{}} onClose={() => {}} />
  </ConnectivityProvider>,
)

describe('WeighingDetailFlyout: the customer\'s DDT', () => {
  it('shows the document that can no longer change, with its date', () => {
    show(weighing({ customer_document_editable: false }))
    const entry = screen.getByTestId('weighing-detail-customer-document')
    expect(within(entry).getByText('DDT del cliente')).toBeInTheDocument()
    expect(entry).toHaveTextContent('DDT 45/2026 del 20/11/26')
  })

  it('shows its number alone without a date', () => {
    show(weighing({ customer_document_editable: false, customer_document: { number: 'DDT 46/2026', date: null } }))
    expect(screen.getByTestId('weighing-detail-customer-document')).toHaveTextContent(/DDT del clienteDDT 46\/2026$/)
  })

  it('leaves an editable document to its action, which names it, and shows nothing without a number', () => {
    const { unmount } = show(weighing({ customer_document_editable: true }))
    expect(screen.queryByTestId('weighing-detail-customer-document')).toBeNull()
    unmount()
    show(weighing({ customer_document_editable: false, customer_document: { number: '', date: null } }))
    expect(screen.queryByTestId('weighing-detail-customer-document')).toBeNull()
  })
})

describe('WeighingDetailFlyout: where the price comes from', () => {
  const priced = (change) => weighing({ is_validated: false, applied_price_per_kg: '0.1500', ...change })
  const withPerms = (w, perms) => renderUi(
    <ConnectivityProvider user={{ id: 3, role: 'office' }}>
      <WeighingDetailFlyout weighing={w} perms={perms} onClose={() => {}} />
    </ConnectivityProvider>,
  )

  it.each([
    ['manual', 'Scritto a mano'],
    ['auto', 'Dal listino del cliente'],
  ])('says where a price comes from (%s) under the field that edits it, and that a typed one is by hand', (source, text) => {
    withPerms(priced({ price_source: source }), { price: true })
    expect(screen.getByTestId('weighing-price-source')).toHaveTextContent(text)
    fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.20' } })
    expect(screen.getByTestId('weighing-price-source')).toHaveTextContent('Scritto a mano')
    fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '' } })
    expect(screen.queryByTestId('weighing-price-source')).toBeNull()
  })

  it('says it next to a price that only administrators change', () => {
    withPerms(priced({ is_validated: true, price_source: 'manual' }), { price: true })
    const readonly = screen.getByTestId('weighing-price-readonly')
    expect(within(readonly).getByTestId('weighing-price-source')).toHaveTextContent('Scritto a mano')
  })

  it('says nothing without a price', () => {
    withPerms(priced({ applied_price_per_kg: null, price_source: 'auto' }), { price: true })
    expect(screen.queryByTestId('weighing-price-source')).toBeNull()
  })
})
