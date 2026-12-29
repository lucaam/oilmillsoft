import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderUi } from '../../test/renderUi'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../lib/undoStore'
import { earlierUndoIsBack, heldAnswer, registerEarlierUndo } from '../../test/undo'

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

const renderPage = (user = { role: 'admin', username: 'e2e.admin' }) => renderUi(<UsersPage user={user} />, { route: '/users' })

const row = (username) => screen.findByTestId(`users-row-${username}`)
// the ⋯ of a row
const openRowMenu = (target) => fireEvent.click(within(target).getAllByTestId('data-table-row-menu')[0])

describe('UsersPage', () => {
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
    fireEvent.submit(within(flyout).getByTestId('users-create-username').closest('form'))
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false)
    const submit = within(flyout).getByTestId('users-create-submit')
    release()
    await waitFor(() => expect(screen.queryByTestId('users-role-modal')).toBeNull())
    // before the fix `saving` stayed true: the button spun and stayed disabled for good
    await waitFor(() => expect(submit).toBeEnabled())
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

  it('creates an account with the form, then registers its undo after the answer', async () => {
    fetchMock.mockImplementation(async (url, options = {}) => {
      if (options.method === 'POST') return { ok: true, status: 201, json: async () => ({ id: 9, username: 'nuovo.utente', role: 'tablet' }) }
      return { ok: true, status: 200, json: async () => USERS }
    })
    renderPage()
    await row('mario.office')
    fireEvent.click(screen.getByTestId('users-new'))
    const flyout = await screen.findByTestId('users-create-flyout')
    fireEvent.change(within(flyout).getByTestId('users-create-username'), { target: { value: ' nuovo.utente ' } })
    fireEvent.change(within(flyout).getByTestId('users-create-password'), { target: { value: 'Password123!' } })
    fireEvent.change(within(flyout).getByTestId('users-create-role'), { target: { value: 'tablet' } })
    fireEvent.change(within(flyout).getByTestId('users-create-first-name'), { target: { value: 'Nadia' } })
    fireEvent.change(within(flyout).getByTestId('users-create-email'), { target: { value: 'nadia@example.org' } })
    expect(undoStore.getLastAction()).toBeNull()
    fireEvent.click(within(flyout).getByTestId('users-create-submit'))

    await waitFor(() => expect(screen.queryByTestId('users-create-flyout')).toBeNull())
    const [url, options] = fetchMock.mock.calls.find(([, call]) => call?.method === 'POST')
    expect(url).toBe('/api/v1/users/')
    expect(JSON.parse(options.body)).toEqual({ username: 'nuovo.utente', password: 'Password123!', first_name: 'Nadia', last_name: '', email: 'nadia@example.org', role: 'tablet' })
    expect(undoStore.getLastAction()).toMatchObject({ type: 'user_create', page: 'users', undo: { endpoint: '/users/9/delete/', method: 'DELETE' } })
  })

  it('keeps the form open with the refusal when the account cannot be created', async () => {
    fetchMock.mockImplementation(async (url, options = {}) => {
      if (options.method === 'POST') return { ok: false, status: 400, json: async () => ({ username: ['Esiste già un utente con questo username.'] }) }
      return { ok: true, status: 200, json: async () => USERS }
    })
    renderPage()
    await row('mario.office')
    fireEvent.click(screen.getByTestId('users-new'))
    const flyout = await screen.findByTestId('users-create-flyout')
    fireEvent.change(within(flyout).getByTestId('users-create-username'), { target: { value: 'mario.office' } })
    fireEvent.change(within(flyout).getByTestId('users-create-password'), { target: { value: 'Password123!' } })
    fireEvent.click(within(flyout).getByTestId('users-create-submit'))
    expect(await within(flyout).findByText(/Esiste già un utente con questo username/)).toBeInTheDocument()
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('resets a password from the row menu with the new password only', async () => {
    fetchMock.mockImplementation(async (url, options = {}) => {
      if (options.method === 'POST') return { ok: true, status: 200, json: async () => ({ detail: 'ok' }) }
      return { ok: true, status: 200, json: async () => USERS }
    })
    renderPage()
    await row('mario.office')
    openRowMenu(await row('mario.office'))
    fireEvent.click(await screen.findByTestId('users-reset-password'))
    const modal = await screen.findByTestId('users-reset-modal')
    expect(modal).toHaveTextContent('Reimposta la password di mario.office')
    fireEvent.change(within(modal).getByTestId('users-reset-new-password'), { target: { value: 'Password456!' } })
    fireEvent.click(within(modal).getByTestId('users-reset-submit'))
    await waitFor(() => expect(screen.queryByTestId('users-reset-modal')).toBeNull())
    const [url, options] = fetchMock.mock.calls.find(([, call]) => call?.method === 'POST')
    expect(url).toBe('/api/v1/users/2/reset-password/')
    expect(JSON.parse(options.body)).toEqual({ password: 'Password456!' })
    // a password is never undone
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('deletes an account only after the confirmation, with no undo', async () => {
    fetchMock.mockImplementation(async (url, options = {}) => {
      if (options.method === 'DELETE') return { ok: true, status: 204, json: async () => ({}) }
      return { ok: true, status: 200, json: async () => USERS }
    })
    renderPage()
    openRowMenu(await row('mario.office'))
    fireEvent.click(await screen.findByTestId('users-delete'))
    expect(await screen.findByText("Eliminare l'utente mario.office?")).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(true))
    expect(fetchMock.mock.calls.find(([, options]) => options?.method === 'DELETE')[0]).toBe('/api/v1/users/2/delete/')
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('offers to disable an account the server keeps for its regulatory history, instead of deleting it', async () => {
    fetchMock.mockImplementation(async (url, options = {}) => {
      if (options.method === 'DELETE') return { ok: false, status: 409, json: async () => ({ detail: "L'utente ha operazioni da conservare: disattivalo invece di eliminarlo.", code: 'user_has_regulatory_history', suggested_action: 'deactivate' }) }
      if (options.method === 'PATCH') return { ok: true, status: 200, json: async () => ({ id: 2, is_active: false }) }
      return { ok: true, status: 200, json: async () => USERS }
    })
    renderPage()
    openRowMenu(await row('mario.office'))
    fireEvent.click(await screen.findByTestId('users-delete'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    // the refusal becomes the offer to disable
    expect(await screen.findByText('mario.office ha operazioni da conservare e non si può eliminare: disattivarlo? Le sue sessioni vengono chiuse.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(false)
    fireEvent.click(screen.getByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(true))
    const [url, options] = fetchMock.mock.calls.find(([, call]) => call?.method === 'PATCH')
    expect(url).toBe('/api/v1/users/2/update-role/')
    expect(JSON.parse(options.body)).toEqual({ is_active: false })
  })

  it('lists the accounts of a bulk delete that are kept for their history as to disable', async () => {
    fetchMock.mockImplementation(async (url, options = {}) => {
      if (options.method === 'DELETE' && url.includes('/users/2/')) return { ok: false, status: 409, json: async () => ({ detail: "L'utente ha operazioni da conservare: disattivalo invece di eliminarlo.", code: 'user_has_regulatory_history', suggested_action: 'deactivate' }) }
      if (options.method === 'DELETE') return { ok: true, status: 204, json: async () => ({}) }
      return { ok: true, status: 200, json: async () => USERS }
    })
    renderPage()
    for (const username of ['mario.office', 'old.viewer']) fireEvent.click(within(await row(username)).getByRole('checkbox'))
    fireEvent.click(screen.getByTestId('users-bulk-delete'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    const toast = await screen.findByTestId('toast')
    expect(toast).toHaveAttribute('data-toast-color', 'yellow')
    expect(toast).toHaveTextContent('Da disattivare, con operazioni da conservare: mario.office')
    expect(screen.queryAllByTestId('toast').some((item) => item.getAttribute('data-toast-color') === 'red')).toBe(false)
  })

  it('disables an account after the confirmation and registers the undo that activates it again', async () => {
    renderPage()
    openRowMenu(await row('mario.office'))
    fireEvent.click(await screen.findByTestId('users-deactivate'))
    expect(await screen.findByText("Disattivare l'utente mario.office? Le sue sessioni vengono chiuse.")).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(true))
    const [url, options] = fetchMock.mock.calls.find(([, call]) => call?.method === 'PATCH')
    expect(url).toBe('/api/v1/users/2/update-role/')
    expect(JSON.parse(options.body)).toEqual({ is_active: false })
    expect(undoStore.getLastAction()).toMatchObject({ type: 'user_toggle_active', undo: { endpoint: '/users/2/update-role/', method: 'PATCH', body: { is_active: true } } })
  })

  describe('hides the undo before while an account change is on its way, and gives it back when it is refused', () => {
    const refusal = { ok: false, status: 400, json: async () => ({ detail: 'Richiesta non valida.' }) }
    const holding = (method) => {
      const answer = heldAnswer()
      fetchMock.mockImplementation(async (url, options = {}) => ((options.method || 'GET') === method ? answer.promise : { ok: true, status: 200, json: async () => USERS }))
      registerEarlierUndo()
      return answer
    }
    const whileOnItsWay = async (answer) => {
      await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
      answer.send(refusal)
      await waitFor(() => expect(earlierUndoIsBack()).toBe(true))
    }

    it('a role', async () => {
      const answer = holding('PATCH')
      renderPage()
      fireEvent.click(within(await row('mario.office')).getByTestId('users-change-role'))
      const modal = await screen.findByTestId('users-role-modal')
      fireEvent.click(within(modal).getByLabelText('Tablet'))
      fireEvent.click(within(modal).getByTestId('users-role-confirm'))
      await whileOnItsWay(answer)
    })

    it('an account disabled', async () => {
      const answer = holding('PATCH')
      renderPage()
      openRowMenu(await row('mario.office'))
      fireEvent.click(await screen.findByTestId('users-deactivate'))
      fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
      await whileOnItsWay(answer)
    })

    it('a new account', async () => {
      const answer = holding('POST')
      renderPage()
      await row('mario.office')
      fireEvent.click(screen.getByTestId('users-new'))
      const flyout = await screen.findByTestId('users-create-flyout')
      fireEvent.change(within(flyout).getByTestId('users-create-username'), { target: { value: 'nuovo.utente' } })
      fireEvent.change(within(flyout).getByTestId('users-create-password'), { target: { value: 'Password123!' } })
      fireEvent.click(within(flyout).getByTestId('users-create-submit'))
      await whileOnItsWay(answer)
    })
  })

  it('shows a failed load as an error with a retry, never as "no users"', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 503, json: async () => ({ detail: 'Servizio non disponibile.' }) }))
    renderPage()
    expect(await screen.findByTestId('data-table-error')).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByText('Nessun utente trovato.')).toBeNull()
    expect(screen.getByTestId('data-table-retry')).toBeInTheDocument()
  })
})
