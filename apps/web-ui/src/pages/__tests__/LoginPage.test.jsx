import { fireEvent, render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import LoginPage from '../LoginPage'

function Location() {
  const location = useLocation()
  return <output data-test-subj="location">{`${location.pathname}${location.search}`}</output>
}

function renderLogin(entry = '/', props = {}) {
  return render(
    <EuiProvider colorMode="light">
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="*" element={<><LoginPage hasUsers oidcEnabled oidcAllowLocalLogin {...props} /><Location /></>} />
        </Routes>
      </MemoryRouter>
    </EuiProvider>,
  )
}

describe('LoginPage and SSO', () => {
  it('offers SSO next to the password login when both are allowed', () => {
    renderLogin()
    expect(screen.getByTestId('login-sso')).toHaveTextContent('Accedi con SSO')
    expect(screen.getByTestId('login-username')).toBeInTheDocument()
    expect(screen.queryByTestId('login-sso-error')).not.toBeInTheDocument()
  })

  it('shows no SSO button while SSO is off', () => {
    renderLogin('/', { oidcEnabled: false })
    expect(screen.queryByTestId('login-sso')).not.toBeInTheDocument()
    expect(screen.getByTestId('login-username')).toBeInTheDocument()
  })

  it('translates the refusal code of the SSO callback and drops it from the address', () => {
    renderLogin('/?sso_error=no_role')
    expect(screen.getByTestId('login-sso-error')).toHaveTextContent('Accesso SSO non riuscito')
    expect(screen.getByTestId('login-sso-error')).toHaveTextContent('Il tuo account SSO non ha un ruolo in OilMill')
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/)
  })

  it('never prints an unknown or malformed code', () => {
    const { unmount } = renderLogin('/?sso_error=something_new')
    expect(screen.getByTestId('login-sso-error')).toHaveTextContent('Accesso SSO non riuscito: riprova.')
    unmount()

    renderLogin('/?sso_error=%3Cscript%3E')
    expect(screen.queryByTestId('login-sso-error')).not.toBeInTheDocument()
  })

  it('keeps the password form behind a link when the login is SSO only', () => {
    renderLogin('/', { oidcAllowLocalLogin: false })
    expect(screen.getByTestId('login-sso')).toBeInTheDocument()
    expect(screen.queryByTestId('login-username')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('login-local')) // break-glass superusers
    expect(screen.getByTestId('login-username')).toBeInTheDocument()
  })
})
