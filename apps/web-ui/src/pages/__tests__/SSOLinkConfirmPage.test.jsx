import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import SSOLinkConfirmPage from '../SSOLinkConfirmPage'

const reply = (status, body) => ({ ok: status < 400, status, json: async () => body })

// fetch answers per "METHOD path"; every call is recorded
function mockApi(routes) {
  const calls = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const key = `${init.method || 'GET'} ${url}`
    calls.push({ key, body: init.body ? JSON.parse(init.body) : undefined })
    const route = routes[key]
    if (!route) throw new Error(`unexpected request ${key}`)
    return typeof route === 'function' ? route() : route
  }))
  return calls
}

function renderPage(onAuthSuccess = vi.fn()) {
  render(
    <EuiProvider colorMode="light">
      <MemoryRouter initialEntries={['/confirm-oidc-link']}>
        <Routes>
          <Route path="/confirm-oidc-link" element={<SSOLinkConfirmPage onAuthSuccess={onAuthSuccess} />} />
          <Route path="/" element={<p data-test-subj="home">home</p>} />
        </Routes>
      </MemoryRouter>
    </EuiProvider>,
  )
  return onAuthSuccess
}

describe('SSOLinkConfirmPage', () => {
  it('asks for the password of the existing account and links it', async () => {
    const calls = mockApi({
      'GET /api/v1/auth/oidc/pending-link/': reply(200, { pending: true }),
      'POST /api/v1/auth/oidc/confirm-link/': reply(200, { user: { username: 'boss' } }),
    })
    const onAuthSuccess = renderPage()

    const field = await screen.findByTestId('sso-link-password')
    expect(screen.getByText(/stessa email del tuo account SSO/)).toBeInTheDocument()
    expect(screen.getByTestId('sso-link-confirm')).toBeDisabled() // nothing typed yet
    fireEvent.change(field, { target: { value: 'local-secret' } })
    fireEvent.click(screen.getByTestId('sso-link-confirm'))

    expect(await screen.findByTestId('home')).toBeInTheDocument()
    expect(calls.at(-1)).toEqual({ key: 'POST /api/v1/auth/oidc/confirm-link/', body: { password: 'local-secret' } })
    expect(onAuthSuccess).toHaveBeenCalledWith({ username: 'boss' })
  })

  it('says a wrong password in its own words and lets the person retry', async () => {
    mockApi({
      'GET /api/v1/auth/oidc/pending-link/': reply(200, { pending: true }),
      'POST /api/v1/auth/oidc/confirm-link/': reply(400, { detail: 'Password non corretta.', code: 'wrong_password' }),
    })
    const onAuthSuccess = renderPage()

    fireEvent.change(await screen.findByTestId('sso-link-password'), { target: { value: 'guess' } })
    fireEvent.click(screen.getByTestId('sso-link-confirm'))

    expect(await screen.findByTestId('sso-link-error')).toHaveTextContent('Password non corretta.')
    expect(screen.getByTestId('sso-link-password')).toHaveValue('') // cleared for the next try
    expect(onAuthSuccess).not.toHaveBeenCalled()
  })

  it.each([
    ['too_many_attempts', 429, 'Troppi tentativi: riprova più tardi.'],
    ['account_disabled', 400, 'Il tuo account è disattivato'], // only after the right password
  ])('ends with a way back to the login when the link is gone (%s)', async (code, status, text) => {
    mockApi({
      'GET /api/v1/auth/oidc/pending-link/': reply(200, { pending: true }),
      'POST /api/v1/auth/oidc/confirm-link/': reply(status, { detail: 'x', code }),
    })
    renderPage()

    fireEvent.change(await screen.findByTestId('sso-link-password'), { target: { value: 'guess' } })
    fireEvent.click(screen.getByTestId('sso-link-confirm'))

    expect(await screen.findByTestId('sso-link-error')).toHaveTextContent(text)
    expect(screen.queryByTestId('sso-link-password')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('sso-link-back'))
    expect(await screen.findByTestId('home')).toBeInTheDocument()
  })

  it('cancels the link and goes back to the login', async () => {
    const calls = mockApi({
      'GET /api/v1/auth/oidc/pending-link/': reply(200, { pending: true }),
      'POST /api/v1/auth/oidc/reject-link/': reply(200, { status: 'cancelled' }),
    })
    renderPage()

    fireEvent.click(await screen.findByTestId('sso-link-cancel'))

    expect(await screen.findByTestId('home')).toBeInTheDocument()
    expect(calls.map((call) => call.key)).toContain('POST /api/v1/auth/oidc/reject-link/')
  })

  it.each([
    ['nothing pending', reply(200, { pending: false })],
    ['SSO switched off', reply(404, { detail: 'Not found.' })],
  ])('goes home when there is %s', async (_, answer) => {
    mockApi({ 'GET /api/v1/auth/oidc/pending-link/': answer })
    renderPage()
    expect(await screen.findByTestId('home')).toBeInTheDocument()
  })

  it('reports a failed load instead of an empty page', async () => {
    mockApi({ 'GET /api/v1/auth/oidc/pending-link/': reply(502, null) })
    renderPage()
    await waitFor(() => expect(screen.getByTestId('sso-link-error')).toHaveTextContent('Impossibile caricare il collegamento SSO. (HTTP 502)'))
  })
})
