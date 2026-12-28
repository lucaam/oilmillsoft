import { act } from 'react'
import { screen, waitFor } from '@testing-library/react'
import { notifications } from '@mantine/notifications'

// The toasts as the user sees them. `addToast` stands in for the one of a mocked
// NotificationProvider and shows the toast as the provider does (notifications.show, the same
// subjects as ui/notify), so a test reads the screen whatever the page calls.
const COLORS = { success: 'green', primary: 'blue', info: 'blue', warning: 'yellow', danger: 'red' }

export function addToast({ title, text, color = 'success' }) {
  const shown = COLORS[color] ?? 'blue'
  notifications.show({ title, message: text ?? null, color: shown, autoClose: false, 'data-test-subj': 'toast', 'data-toast-color': shown })
}

export function clearToasts() {
  act(() => notifications.clean())
}

// The toast whose text contains `text`, once it is on screen.
export async function toastWith(text) {
  let found = null
  await waitFor(() => {
    found = screen.queryAllByTestId('toast').find((node) => node.textContent.includes(text)) ?? null
    if (!found) throw new Error(`no toast with "${text}"`)
  })
  return found
}
