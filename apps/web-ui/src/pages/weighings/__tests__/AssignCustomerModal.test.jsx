import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ConnectivityProvider } from '../../../offline/ConnectivityProvider'
import AssignCustomerModal from '../AssignCustomerModal'

const OFFICE = { id: 2, username: 'e2e.office', role: 'office' }
const C41 = { id: 41, customer_number: 'C0041', full_name: 'Cliente E2E 41' }
const answer = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })

let routes
let fetchMock
const posts = () => fetchMock.mock.calls
  .filter(([, options = {}]) => options.method === 'POST')
  .map(([url, options]) => ({ url: String(url), headers: options.headers || {}, body: JSON.parse(options.body) }))

beforeEach(() => {
  routes = {}
  fetchMock = vi.fn(async (url, options = {}) => {
    const path = String(url).replace('/api/v1', '')
    const handler = routes[`${options.method || 'GET'} ${path.split('?')[0]}`]
    if (handler) return typeof handler === 'function' ? handler() : answer(handler)
    if (path === '/customers/41/') return answer(C41)
    if (path.startsWith('/customers/?')) return answer({ count: 1, next: null, results: [C41] })
    if (path === '/auth/state/') return answer({ authenticated: true, user: OFFICE })
    throw new Error(`unexpected request: ${options.method || 'GET'} ${path}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})

function renderModal(weighing, onDone = vi.fn()) {
  render(
    <EuiProvider colorMode="light">
      <MemoryRouter>
        <ConnectivityProvider user={OFFICE}>
          <AssignCustomerModal weighing={weighing} onClose={vi.fn()} onDone={onDone} />
        </ConnectivityProvider>
      </MemoryRouter>
    </EuiProvider>,
  )
  return onDone
}

const W10 = { id: 10, version: 2, customer: C41, provisional: false }
const W9 = { id: 9, version: 3, customer: null, provisional: false }

describe('AssignCustomerModal', () => {
  it('changes the customer with If-Match on the version the operator saw', async () => {
    routes['POST /weighings/10/assign-customer/'] = { ...W10, version: 3 }
    const onDone = renderModal(W10)
    expect(await screen.findByTestId('assign-customer-modal')).toHaveTextContent('Pesata #10')
    await screen.findByDisplayValue('C0041 - Cliente E2E 41')
    fireEvent.click(screen.getByTestId('weighing-assign-submit'))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ ok: true })))
    const [call] = posts()
    expect(call.url).toBe('/api/v1/weighings/10/assign-customer/')
    expect(call.body).toEqual({ customer_id: 41 })
    expect(call.headers['If-Match']).toBe('"2"')
  })

  it('creates a customer with first and last name only, as a quick creation', async () => {
    routes['POST /weighings/9/assign-customer/'] = { ...W9, version: 4, customer: { id: 77, customer_number: 'C0077' } }
    const onDone = renderModal(W9)
    fireEvent.click(await screen.findByTestId('weighing-quick-customer'))
    fireEvent.change(screen.getByTestId('quick-customer-first-name'), { target: { value: ' Rapida ' } })
    fireEvent.change(screen.getByTestId('quick-customer-last-name'), { target: { value: 'Muletto' } })
    fireEvent.click(screen.getByTestId('quick-customer-submit'))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ ok: true, customerNumber: 'C0077' })))
    expect(posts()[0].body).toEqual({ create_customer: { first_name: 'Rapida', last_name: 'Muletto', quick_create: true } })
  })

  it('asks for both names before sending a quick creation', async () => {
    const onDone = renderModal(W9)
    fireEvent.click(await screen.findByTestId('weighing-quick-customer'))
    fireEvent.change(screen.getByTestId('quick-customer-first-name'), { target: { value: 'Rapida' } })
    fireEvent.click(screen.getByTestId('quick-customer-submit'))
    expect(await screen.findByText('Nome e cognome sono obbligatori per creare un nuovo cliente.')).toBeInTheDocument()
    expect(posts()).toHaveLength(0)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('asks for a customer before sending', async () => {
    const onDone = renderModal(W9)
    fireEvent.click(await screen.findByTestId('weighing-assign-submit'))
    expect(await screen.findByText('Seleziona un cliente da associare alla pesata.')).toBeInTheDocument()
    expect(posts()).toHaveLength(0)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('shows a refusal of the server in the modal, which stays open', async () => {
    routes['POST /weighings/10/assign-customer/'] = () => answer({ detail: 'Il cliente è disattivato.', code: 'customer_inactive' }, 400)
    const onDone = renderModal(W10)
    await screen.findByDisplayValue('C0041 - Cliente E2E 41')
    fireEvent.click(screen.getByTestId('weighing-assign-submit'))
    expect(await screen.findByText('Il cliente è disattivato.')).toBeInTheDocument()
    expect(screen.getByTestId('assign-customer-modal')).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled()
  })
})
