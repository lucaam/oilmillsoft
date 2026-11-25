import { fireEvent, render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import RootErrorBoundary from '../RootErrorBoundary'
import { oilmillEuiThemeOverrides } from '../../theme/oilmillEuiTheme'

function Broken() {
  throw new Error('theme exploded')
}

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('RootErrorBoundary', () => {
  it('shows the error with a way out instead of a white page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<RootErrorBoundary><Broken /></RootErrorBoundary>)
    expect(screen.getByTestId('root-error-boundary')).toHaveAttribute('role', 'alert')
    expect(screen.getByTestId('root-error-message')).toHaveTextContent('theme exploded')
    expect(screen.getByTestId('root-error-reload')).toBeInTheDocument()
    expect(screen.getByTestId('root-error-reset')).toHaveTextContent(/impostazioni locali|local settings/i)
  })

  it('catches EuiProvider itself throwing on an unknown colour mode (the white page)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <RootErrorBoundary>
        <EuiProvider colorMode="system" modify={oilmillEuiThemeOverrides}><p>page</p></EuiProvider>
      </RootErrorBoundary>,
    )
    expect(screen.getByTestId('root-error-boundary')).toBeInTheDocument()
    expect(screen.queryByText('page')).toBeNull()
  })

  it('the reset removes the interface preferences, then reloads', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload })
    window.localStorage.setItem('oilmill-color-mode', 'system')
    window.localStorage.setItem('oilmill-portal:abc', 'kept')
    render(<RootErrorBoundary><Broken /></RootErrorBoundary>)
    fireEvent.click(screen.getByTestId('root-error-reset'))
    expect(window.localStorage.getItem('oilmill-color-mode')).toBeNull()
    expect(window.localStorage.getItem('oilmill-portal:abc')).toBe('kept')
    expect(reload).toHaveBeenCalled()
  })

  it('renders its children when nothing throws', () => {
    render(<RootErrorBoundary><p>fine</p></RootErrorBoundary>)
    expect(screen.getByText('fine')).toBeInTheDocument()
    expect(screen.queryByTestId('root-error-boundary')).toBeNull()
  })
})
