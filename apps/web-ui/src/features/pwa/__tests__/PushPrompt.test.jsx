import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import PushPrompt, { PUSH_PROMPT_DELAY_MS, PUSH_PROMPT_STORAGE_KEY } from '../PushPrompt'
import { ENABLED, json, pushBrowser, server } from './pushBrowser'

afterEach(() => window.localStorage.clear())

describe('PushPrompt', () => {
  const OFFICE = { id: 3, username: 'e2e.office', role: 'office' }
  const afterTheDelay = () => act(() => vi.advanceTimersByTimeAsync(PUSH_PROMPT_DELAY_MS))

  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => vi.useRealTimers())

  it('asks once per device, shortly after the login, and remembers the answer', async () => {
    pushBrowser()
    server(ENABLED)
    const first = renderUi(<PushPrompt user={OFFICE} />)
    await act(() => vi.advanceTimersByTimeAsync(PUSH_PROMPT_DELAY_MS - 100))
    expect(screen.queryByTestId('pwa-push-prompt-dismiss')).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(await screen.findByTestId('pwa-push-prompt')).toHaveTextContent('Ricevi gli avvisi di OilMill anche con l\'app chiusa.')
    fireEvent.click(screen.getByTestId('pwa-push-prompt-dismiss'))
    await waitFor(() => expect(screen.queryByTestId('pwa-push-prompt-dismiss')).toBeNull())
    expect(window.localStorage.getItem(PUSH_PROMPT_STORAGE_KEY)).toBe('answered')
    expect(JSON.stringify(window.localStorage)).not.toContain('e2e.office')
    first.unmount()

    const fetchMock = server(ENABLED)
    renderUi(<PushPrompt user={{ id: 4, username: 'e2e.tablet', role: 'tablet' }} />)
    await afterTheDelay()
    expect(screen.queryByTestId('pwa-push-prompt-enable')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('turns push on from its button, within the click', async () => {
    const registration = pushBrowser()
    server({ ...ENABLED, 'POST /notifications/push/': () => json({ subscribed: true }) })
    renderUi(<PushPrompt user={OFFICE} />)
    await afterTheDelay()
    fireEvent.click(await screen.findByTestId('pwa-push-prompt-enable'))
    expect(window.Notification.requestPermission).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByTestId('pwa-push-prompt-enable')).toBeNull())
    expect(registration.pushManager.subscribe).toHaveBeenCalledTimes(1)
    expect(window.localStorage.getItem(PUSH_PROMPT_STORAGE_KEY)).toBe('answered')
  })

  it('never shows for a viewer, and asks the server nothing', async () => {
    pushBrowser()
    const fetchMock = server(ENABLED)
    renderUi(<PushPrompt user={{ ...OFFICE, role: 'viewer' }} />)
    await afterTheDelay()
    expect(screen.queryByTestId('pwa-push-prompt-enable')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['a device already subscribed', { permission: 'granted', subscribed: true }],
    ['a permission already given', { permission: 'granted' }],
  ])('never shows for %s', async (_case, setup) => {
    const registration = pushBrowser(setup)
    server(ENABLED)
    renderUi(<PushPrompt user={OFFICE} />)
    await waitFor(() => expect(registration.pushManager.getSubscription).toHaveBeenCalled())
    await afterTheDelay()
    expect(screen.queryByTestId('pwa-push-prompt-enable')).toBeNull()
    expect(window.localStorage.getItem(PUSH_PROMPT_STORAGE_KEY)).toBeNull()
  })

  it('never shows where push cannot work, and never marks the device as asked', async () => {
    pushBrowser({ apis: false })
    server(ENABLED)
    renderUi(<PushPrompt user={OFFICE} />)
    await afterTheDelay()
    expect(screen.queryByTestId('pwa-push-prompt-enable')).toBeNull()
    expect(window.localStorage.getItem(PUSH_PROMPT_STORAGE_KEY)).toBeNull()
  })
})
