import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const repair = vi.hoisted(() => ({ canRepair: vi.fn(async () => false), repairApp: vi.fn(async () => {}) }))
vi.mock('../../pwa/repair', () => repair)

const { default: RootErrorBoundary } = await import('../RootErrorBoundary')

function Broken() {
  throw new Error('theme exploded')
}

beforeEach(() => {
  repair.canRepair.mockReset().mockResolvedValue(false)
  repair.repairApp.mockReset().mockResolvedValue(undefined)
})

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

  it('offers to repair the app only when the browser keeps an app shell and the server answers', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<RootErrorBoundary><Broken /></RootErrorBoundary>)
    await vi.waitFor(() => expect(repair.canRepair).toHaveBeenCalled())
    // the answer of canRepair has been applied
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(screen.queryByTestId('root-error-repair')).toBeNull()
  })

  it('the repair button downloads the app again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    repair.canRepair.mockResolvedValue(true)
    render(<RootErrorBoundary><Broken /></RootErrorBoundary>)
    const button = await screen.findByTestId('root-error-repair')
    expect(button).toHaveTextContent("Ripara l'app")
    expect(screen.getByText(/Le operazioni in attesa restano/)).toBeInTheDocument()
    fireEvent.click(button)
    expect(repair.repairApp).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()
  })
})
