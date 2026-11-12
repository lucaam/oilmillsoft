import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../lib/undoStore'

const toasts = []
vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import UndoButton from '../UndoButton'

const action = (description = 'Ripristina cliente C0001') => ({
  type: 'customer_edit', page: 'customers', description,
  undo: { endpoint: '/customers/1/', method: 'PATCH', body: { mobile: '' } },
})

function renderButton() {
  return render(<EuiProvider colorMode="light"><UndoButton currentPage="customers" /></EuiProvider>)
}

afterEach(() => {
  toasts.length = 0
  act(() => undoStore.clearLastAction())
})

describe('UndoButton', () => {
  it('sends the registered undo request and clears it on success', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    act(() => undoStore.setLastAction(action()))
    renderButton()
    fireEvent.click(screen.getByTestId('undo-button'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/customers/1/')
    expect(options.method).toBe('PATCH')
    expect(JSON.parse(options.body)).toEqual({ mobile: '' })
  })

  it('drops an undo the server refuses (the record changed) and says why', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ detail: 'Il ticket è cambiato.' }) }))
    act(() => undoStore.setLastAction(action()))
    renderButton()
    fireEvent.click(screen.getByTestId('undo-button'))
    await waitFor(() => expect(toasts).toHaveLength(1))
    expect(toasts[0].title).toBe('Il ticket è cambiato.')
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('keeps the undo for a retry when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    act(() => undoStore.setLastAction(action()))
    renderButton()
    fireEvent.click(screen.getByTestId('undo-button'))
    await waitFor(() => expect(toasts).toHaveLength(1))
    expect(undoStore.getLastAction()?.description).toBe('Ripristina cliente C0001')
  })

  it('never clears an action registered while the undo was running', async () => {
    let resolve
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise((done) => { resolve = done })))
    act(() => undoStore.setLastAction(action('first')))
    renderButton()
    fireEvent.click(screen.getByTestId('undo-button'))
    act(() => undoStore.setLastAction(action('second')))
    await act(async () => resolve({ ok: true, status: 200, json: async () => ({}) }))
    expect(undoStore.getLastAction()?.description).toBe('second')
  })
})
