import { notifications } from '@mantine/notifications'
import { screen, waitFor } from '@testing-library/react'
import { expect } from 'vitest'

// The toasts as the user sees them, whatever shows them: NotificationProvider's addToast (mocked
// here, drawn the way it draws them) or notify of src/ui. Both put a Mantine notification
// `[data-test-subj="toast"]` with its colour in `data-toast-color`.
const COLORS = { success: 'green', error: 'red', danger: 'red', warning: 'yellow', info: 'blue', primary: 'blue' }

export const useNotificationContext = () => ({
  addToast: ({ title, text, color = 'success' }) => notifications.show({
    title, message: text ?? null, color: COLORS[color] ?? 'blue', autoClose: false, 'data-test-subj': 'toast', 'data-toast-color': COLORS[color] ?? 'blue',
  }),
})

export const clearToasts = () => notifications.clean()

const toastNodes = () => [...document.body.querySelectorAll('[data-test-subj="toast"]')]

// The last toast whose text has `text`; `color` (green, red, yellow) when given.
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
