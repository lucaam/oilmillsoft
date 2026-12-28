import { notifications } from '@mantine/notifications'
import { describeError } from '../lib/api'

const AUTO_CLOSE_MS = { green: 4000, blue: 5000, yellow: 7000, red: 8000 }

// Transient feedback after an action: a toast, never a box left on the page. E2E read
// `[data-test-subj="toast"][data-toast-color="red"]`.
function show(color, title, message, options = {}) {
  return notifications.show({
    color,
    title,
    message: message ?? null,
    autoClose: options.autoClose ?? AUTO_CLOSE_MS[color],
    withBorder: true,
    'data-test-subj': 'toast',
    'data-toast-color': color,
    closeButtonProps: { 'data-test-subj': 'toast-close' },
    ...options,
  })
}

export const notify = {
  success: (title, message, options) => show('green', title, message, options),
  info: (title, message, options) => show('blue', title, message, options),
  warning: (title, message, options) => show('yellow', title, message, options),
  // an ApiError, an Error or a text; `fallback` when the error has no message of its own
  error: (error, fallback, options) => show('red', typeof error === 'string' ? error : describeError(error, fallback), null, options),
  hide: (id) => notifications.hide(id),
}
