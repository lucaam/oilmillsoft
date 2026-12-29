import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import CustomerForm from '../CustomerForm'

vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn(), focusTarget: null, clearFocusTarget: vi.fn() }),
}))

const OFFICE = { id: 5, role: 'office', username: 'e2e.office' }
const reply = (status, body) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })

function stubLookup(answer) {
  const fetchMock = vi.fn(async (url) => (String(url).includes('/address/suggestions/') ? answer() : reply(200, {})))
  vi.stubGlobal('fetch', fetchMock)
  return () => fetchMock.mock.calls.filter(([url]) => String(url).includes('/address/suggestions/')).length
}

describe('the address lookup of the customer form', () => {
  it('goes away without an error when the installation turned it off', async () => {
    const lookups = stubLookup(() => reply(404, { code: 'address_lookup_disabled', detail: 'Ricerca indirizzi disattivata.' }))
    renderUi(<CustomerForm user={OFFICE} mode="create" onSaved={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByTestId('customer-form-address_search'), { target: { value: 'Via Roma 12 Bari' } })
    await waitFor(() => expect(screen.queryByTestId('customer-form-address_search')).not.toBeInTheDocument())
    expect(lookups()).toBe(1)
    expect(screen.queryByText(/non riuscit|Ricerca indirizzi disattivata/i)).not.toBeInTheDocument()
    expect(screen.getByTestId('customer-form-street_name')).toBeInTheDocument()
  })

  it('says when a lookup fails for another reason, and keeps the field', async () => {
    stubLookup(() => reply(503, { detail: 'Servizio non raggiungibile.' }))
    renderUi(<CustomerForm user={OFFICE} mode="create" onSaved={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByTestId('customer-form-address_search'), { target: { value: 'Via Roma 12 Bari' } })
    expect(await screen.findByText('Servizio non raggiungibile.')).toBeInTheDocument()
    expect(screen.getByTestId('customer-form-address_search')).toBeInTheDocument()
  })
})
