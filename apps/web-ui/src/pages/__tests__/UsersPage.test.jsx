import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../lib/undoStore'

configure({ asyncUtilTimeout: 10_000 })

const toasts = []
vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import UsersPage from '../UsersPage'

const USERS = [
  { id: 1, username: 'e2e.admin', first_name: 'E2E', last_name: 'Admin', email: '', role: 'admin', is_active: true },
  { id: 2, username: 'mario.office', first_name: 'Mario', last_name: 'Rossi', email: 'm@example.com', role: 'office', is_active: true },
  { id: 3, username: 'root', first_name: '', last_name: '', email: '', role: 'superuser', is_active: true },
  { id: 4, username: 'old.viewer', first_name: '', last_name: '', email: '', role: 'viewer', is_active: false },
]

let patchResponse
let fetchMock

beforeEach(() => {
  toasts.length = 0
  undoStore.setLastAction(null)
  patchResponse = { ok: true, status: 200, json: async () => ({ id: 2, role: 'tablet' }) }
  fetchMock = vi.fn(async (url, options = {}) => {
    if ((options.method || 'GET') === 'PATCH') return patchResponse
    return { ok: true, status: 200, json: async () => USERS }
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  undoStore.setLastAction(null)
  window.localStorage.clear()
})

const renderPage = (user = { role: 'admin', username: 'e2e.admin' }) => render(
  <EuiProvider colorMode="light">
    <MemoryRouter initialEntries={['/users']}>
      <UsersPage user={user} />
    </MemoryRouter>
  </EuiProvider>,
)

const row = (username) => screen.findByTestId(`users-row-${username}`)

describe('UsersPage', { timeout: 20_000 }, () => {
  it('changes a role only from the modal, after naming the change, and registers the undo after the answer', async () => {
    renderPage()
    fireEvent.click(within(await row('mario.office')).getByTestId('users-change-role'))
    const modal = await screen.findByTestId('users-role-modal')

    // no select in the row and nothing sent yet; confirming the same role is not possible
    expect(document.querySelector('tbody select')).toBeNull()
    expect(within(modal).getByTestId('users-role-confirm')).toBeDisabled()
    // an administrator never sees the superuser role
    expect(within(modal).queryByTestId('users-role-superuser')).toBeNull()

    fireEvent.click(within(modal).getByLabelText('Tablet'))
    expect(within(modal).getByTestId('users-role-summary')).toHaveTextContent('mario.office passa da Ufficio a Tablet.')
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(false)
    fireEvent.click(within(modal).getByTestId('users-role-confirm'))

    await waitFor(() => expect(screen.queryByTestId('users-role-modal')).toBeNull())
    const [url, options] = fetchMock.mock.calls.find(([, call]) => call?.method === 'PATCH')
    expect(url).toBe('/api/v1/users/2/update-role/')
    expect(JSON.parse(options.body)).toEqual({ role: 'tablet' })
    expect(undoStore.getLastAction()).toMatchObject({
      type: 'user_role_change',
      page: 'users',
      undo: { endpoint: '/users/2/update-role/', method: 'PATCH', body: { role: 'office' } },
    })
  })

  it('keeps the modal open with the reason and registers no undo when the server refuses', async () => {
    patchResponse = { ok: false, status: 400, json: async () => ({ detail: 'Non puoi cambiare ruolo o disattivare il tuo stesso account.' }) }
    renderPage()
    fireEvent.click(within(await row('mario.office')).getByTestId('users-change-role'))
    const modal = await screen.findByTestId('users-role-modal')
    fireEvent.click(within(modal).getByLabelText('Visualizzatore'))
    fireEvent.click(within(modal).getByTestId('users-role-confirm'))

    expect(await within(modal).findByTestId('users-role-error')).toHaveTextContent('Non puoi cambiare ruolo')
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('never leaves "Nuovo utente" loading when another account change is still running', async () => {
    let release
    patchResponse = new Promise((resolve) => { release = () => resolve({ ok: true, status: 200, json: async () => ({ id: 2, role: 'tablet' }) }) })
    renderPage()
    fireEvent.click(within(await row('mario.office')).getByTestId('users-change-role'))
    const modal = await screen.findByTestId('users-role-modal')
    fireEvent.click(within(modal).getByLabelText('Tablet'))
    fireEvent.click(within(modal).getByTestId('users-role-confirm'))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(true))

    // the role change is still running: the creation is refused by exclusive(), silently
    fireEvent.click(screen.getByTestId('users-new'))
    const flyout = await screen.findByTestId('users-create-flyout')
    fireEvent.change(within(flyout).getByTestId('users-create-username'), { target: { value: 'nuovo' } })
    fireEvent.change(within(flyout).getByTestId('users-create-password'), { target: { value: 'Password123!' } })
    fireEvent.submit(document.getElementById('create-user-form'))
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false)
    const submit = within(flyout).getByTestId('users-create-submit')
    release()
    await waitFor(() => expect(screen.queryByTestId('users-role-modal')).toBeNull())
    // before the fix `saving` stayed true: the button spun and stayed disabled for good
    await waitFor(() => expect(submit).toBeEnabled())
    expect(submit.querySelector('.euiLoadingSpinner')).toBeNull()
  })

  it('does not offer to change or delete oneself, nor a superuser to an administrator', async () => {
    renderPage()
    expect(within(await row('e2e.admin')).getByTestId('users-change-role')).toBeDisabled()
    expect(within(await row('root')).getByTestId('users-change-role')).toBeDisabled()
    expect(within(await row('mario.office')).getByTestId('users-change-role')).toBeEnabled()
    // the create form has no superuser either
    fireEvent.click(screen.getByTestId('users-new'))
    const options = [...(await screen.findByTestId('users-create-role')).querySelectorAll('option')].map((option) => option.value)
    expect(options).toEqual(['admin', 'office', 'tablet', 'forklift', 'viewer'])
  })

  it('offers the superuser role to a superuser', async () => {
    renderPage({ role: 'superuser', username: 'root' })
    fireEvent.click(within(await row('mario.office')).getByTestId('users-change-role'))
    expect(within(await screen.findByTestId('users-role-modal')).getByTestId('users-role-superuser')).toBeInTheDocument()
  })

  it('filters active and disabled accounts with the chips', async () => {
    renderPage()
    await row('old.viewer')
    fireEvent.click(screen.getByTestId('data-table-chip-disabled'))
    await waitFor(() => expect(screen.queryByTestId('users-row-mario.office')).toBeNull())
    expect(screen.getByTestId('users-row-old.viewer')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('data-table-chip-active'))
    await waitFor(() => expect(screen.queryByTestId('users-row-old.viewer')).toBeNull())
    expect(screen.getByTestId('users-row-mario.office')).toBeInTheDocument()
  })

  it('shows a failed load as an error with a retry, never as "no users"', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 503, json: async () => ({ detail: 'Servizio non disponibile.' }) }))
    renderPage()
    expect(await screen.findByTestId('data-table-error')).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByText('Nessun utente trovato.')).toBeNull()
    expect(screen.getByTestId('data-table-retry')).toBeInTheDocument()
  })
})
