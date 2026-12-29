import { act } from 'react'
import { notifications } from '@mantine/notifications'
import { screen, waitFor } from '@testing-library/react'
import { expect } from 'vitest'

// The toasts as the user sees them, whatever shows them: NotificationProvider's addToast (mocked
// with these, drawn the way it draws them) or notify of src/ui. Both put a Mantine notification
// `[data-test-subj="toast"]` with its colour in `data-toast-color`.
const COLORS = { success: 'green', error: 'red', danger: 'red', warning: 'yellow', info: 'blue', primary: 'blue' }

export function addToast({ title, text, color = 'success' }) {
  const shown = COLORS[color] ?? 'blue'
  notifications.show({ title, message: text ?? null, color: shown, autoClose: false, 'data-test-subj': 'toast', 'data-toast-color': shown })
}

// vi.mock('…/notifications/NotificationProvider', () => import('…/test/toasts'))
export const useNotificationContext = () => ({ addToast })

export const clearToasts = () => act(() => notifications.clean())

const toastNodes = () => [...document.body.querySelectorAll('[data-test-subj="toast"]')]

// The last toast whose text has `text` (a string or a RegExp), once it is on screen; `color`
// (green, red, yellow) when given.
export async function findToast(text, color) {
  let found = null
  await waitFor(() => {
    found = toastNodes().reverse().find((node) => (text instanceof RegExp ? text.test(node.textContent) : node.textContent.includes(text))) ?? null
    expect(found, `a toast with "${text}" (toasts: ${toastNodes().map((node) => node.textContent).join(' | ') || 'none'})`).not.toBeNull()
  })
  if (color) expect(found).toHaveAttribute('data-toast-color', color)
  return found
}

// No toast at all, now.
export const expectNoToast = () => expect(screen.queryAllByTestId('toast')).toEqual([])
